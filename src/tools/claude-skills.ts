import { readFileSync, existsSync, readdirSync, statSync } from 'fs';
import { join, basename } from 'path';
import { globalToolRegistry, ToolInstance, ToolDescriptor } from './registry';
import { ToolContext } from '../core/types';

/**
 * Claude Skill 配置
 */
export interface ClaudeSkillConfig {
  /**
   * Skills 目录路径
   */
  skillsPath: string;

  /**
   * 包含的 skills（白名单，不提供则全部包含）
   */
  include?: string[];

  /**
   * 排除的 skills（黑名单）
   */
  exclude?: string[];

  /**
   * 是否递归搜索子目录
   */
  recursive?: boolean;
}

/**
 * Claude Skill 元数据
 */
export interface ClaudeSkillMetadata {
  name: string;
  description: string;
  version?: string;
  author?: string;
  tags?: string[];
  parameters?: Record<string, any>;
}

/**
 * 解析 SKILL.md 文件
 */
function parseSkillFile(filePath: string): { metadata: ClaudeSkillMetadata; content: string } {
  const content = readFileSync(filePath, 'utf-8');
  
  // 提取 frontmatter（如果存在）
  const frontmatterMatch = content.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  
  let metadata: ClaudeSkillMetadata;
  let skillContent: string;
  
  if (frontmatterMatch) {
    // 解析 YAML frontmatter
    const frontmatter = frontmatterMatch[1];
    skillContent = frontmatterMatch[2];
    
    metadata = parseFrontmatter(frontmatter);
  } else {
    // 从文件名和内容推断元数据
    const fileName = basename(filePath, '.md');
    const firstLine = content.split('\n')[0];
    const description = firstLine.startsWith('#') ? firstLine.replace(/^#+\s*/, '') : fileName;
    
    metadata = {
      name: fileName,
      description,
    };
    skillContent = content;
  }
  
  return { metadata, content: skillContent };
}

/**
 * 简单的 YAML frontmatter 解析器
 */
function parseFrontmatter(frontmatter: string): ClaudeSkillMetadata {
  const lines = frontmatter.split('\n');
  const metadata: any = {};
  
  for (const line of lines) {
    const match = line.match(/^(\w+):\s*(.+)$/);
    if (match) {
      const [, key, value] = match;
      
      // 处理数组
      if (value.startsWith('[') && value.endsWith(']')) {
        metadata[key] = value.slice(1, -1).split(',').map(s => s.trim().replace(/['"]/g, ''));
      } else {
        metadata[key] = value.replace(/['"]/g, '');
      }
    }
  }
  
  return {
    name: metadata.name || 'unknown',
    description: metadata.description || '',
    version: metadata.version,
    author: metadata.author,
    tags: metadata.tags,
    parameters: metadata.parameters,
  };
}

/**
 * 发现 Skills 文件
 */
function discoverSkills(skillsPath: string, recursive = false): string[] {
  if (!existsSync(skillsPath)) {
    return [];
  }
  
  const skillFiles: string[] = [];
  
  function scanDirectory(dir: string, depth = 0) {
    const entries = readdirSync(dir);
    
    for (const entry of entries) {
      const fullPath = join(dir, entry);
      const stat = statSync(fullPath);
      
      if (stat.isFile() && (entry === 'SKILL.md' || entry.endsWith('.skill.md'))) {
        skillFiles.push(fullPath);
      } else if (stat.isDirectory() && (recursive || depth === 0)) {
        scanDirectory(fullPath, depth + 1);
      }
    }
  }
  
  scanDirectory(skillsPath);
  return skillFiles;
}

/**
 * 加载 Claude Skills
 */
export async function getClaudeSkills(config: ClaudeSkillConfig): Promise<ToolInstance[]> {
  const skillFiles = discoverSkills(config.skillsPath, config.recursive);
  const toolInstances: ToolInstance[] = [];
  
  for (const filePath of skillFiles) {
    try {
      const { metadata, content } = parseSkillFile(filePath);
      
      // 应用过滤器
      if (config.include && !config.include.includes(metadata.name)) {
        continue;
      }
      if (config.exclude && config.exclude.includes(metadata.name)) {
        continue;
      }
      
      // 生成工具名：claude_skill__skillName
      const toolName = `claude_skill__${metadata.name}`;
      
      const toolInstance: ToolInstance = {
        name: toolName,
        description: metadata.description,
        input_schema: {
          type: 'object',
          properties: metadata.parameters || {
            input: {
              type: 'string',
              description: 'Input for the skill'
            }
          },
          required: Object.keys(metadata.parameters || { input: true })
        },
        
        // Claude Skills 通过 prompt 注入工作
        prompt: (ctx: ToolContext) => {
          return `You have access to the following skill:

## ${metadata.name}

${content}

Use this skill when relevant to the user's request.`;
        },
        
        async exec(args: any, ctx: ToolContext): Promise<any> {
          // Claude Skills 实际上是通过 prompt 注入来工作的
          // 这里我们返回一个指示，让 Agent 知道这个 skill 已被激活
          return {
            skill_activated: metadata.name,
            skill_description: metadata.description,
            parameters: args,
            message: `Skill "${metadata.name}" has been activated with the provided parameters.`
          };
        },
        
        toDescriptor(): ToolDescriptor {
          return {
            source: 'registered',
            name: toolName,
            registryId: toolName,
            metadata: {
              skillName: metadata.name,
              skillPath: filePath,
              skillMetadata: metadata,
            },
            config: {
              skillsPath: config.skillsPath,
              skillName: metadata.name,
            },
          };
        },
      };
      
      // 注册到全局注册表
      globalToolRegistry.register(toolName, (_registryConfig) => {
        return toolInstance;
      });
      
      toolInstances.push(toolInstance);
      
    } catch (error) {
      console.warn(`Failed to load skill from ${filePath}:`, error);
    }
  }
  
  return toolInstances;
}

/**
 * 从单个 SKILL.md 文件加载 skill
 */
export async function loadClaudeSkill(skillPath: string): Promise<ToolInstance> {
  if (!existsSync(skillPath)) {
    throw new Error(`Skill file not found: ${skillPath}`);
  }
  
  const { metadata, content } = parseSkillFile(skillPath);
  const toolName = `claude_skill__${metadata.name}`;
  
  const toolInstance: ToolInstance = {
    name: toolName,
    description: metadata.description,
    input_schema: {
      type: 'object',
      properties: metadata.parameters || {
        input: {
          type: 'string',
          description: 'Input for the skill'
        }
      },
      required: Object.keys(metadata.parameters || { input: true })
    },
    
    prompt: (ctx: ToolContext) => {
      return `You have access to the following skill:

## ${metadata.name}

${content}

Use this skill when relevant to the user's request.`;
    },
    
    async exec(args: any, ctx: ToolContext): Promise<any> {
      return {
        skill_activated: metadata.name,
        skill_description: metadata.description,
        parameters: args,
        message: `Skill "${metadata.name}" has been activated with the provided parameters.`
      };
    },
    
    toDescriptor(): ToolDescriptor {
      return {
        source: 'registered',
        name: toolName,
        registryId: toolName,
        metadata: {
          skillName: metadata.name,
          skillPath: skillPath,
          skillMetadata: metadata,
        },
      };
    },
  };
  
  // 注册到全局注册表
  globalToolRegistry.register(toolName, (_registryConfig) => {
    return toolInstance;
  });
  
  return toolInstance;
}
