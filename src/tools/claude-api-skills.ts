import { globalToolRegistry, ToolInstance, ToolDescriptor } from './registry';
import { ToolContext } from '../core/types';

/**
 * Claude API Skills 配置
 */
export interface ClaudeAPISkillsConfig {
  /**
   * Anthropic API Key
   */
  apiKey: string;

  /**
   * API Base URL (可选)
   */
  baseUrl?: string;

  /**
   * 包含的 skills（白名单）
   */
  include?: string[];

  /**
   * 排除的 skills（黑名单）
   */
  exclude?: string[];
}

/**
 * Claude API Skill 元数据
 */
export interface ClaudeAPISkill {
  skill_id: string;
  name: string;
  description: string;
  version?: string;
  type: 'skill';
}

/**
 * 从 Claude API 获取可用的 Skills
 */
export async function getClaudeAPISkills(config: ClaudeAPISkillsConfig): Promise<ToolInstance[]> {
  const baseUrl = config.baseUrl || 'https://api.anthropic.com';
  
  try {
    // 获取可用的 Skills 列表
    const response = await fetch(`${baseUrl}/v1/skills`, {
      headers: {
        'Authorization': `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
        'anthropic-version': '2023-06-01'
      }
    });
    
    if (!response.ok) {
      throw new Error(`Failed to fetch skills: ${response.status} ${response.statusText}`);
    }
    
    const data = await response.json() as any;
    const skills: ClaudeAPISkill[] = data.skills || [];
    
    // 过滤 Skills
    let filteredSkills = skills;
    if (config.include) {
      filteredSkills = filteredSkills.filter(skill => 
        config.include!.includes(skill.skill_id) || config.include!.includes(skill.name)
      );
    }
    if (config.exclude) {
      filteredSkills = filteredSkills.filter(skill => 
        !config.exclude!.includes(skill.skill_id) && !config.exclude!.includes(skill.name)
      );
    }
    
    // 转换为 ToolInstance[]
    const toolInstances: ToolInstance[] = filteredSkills.map((skill) => {
      const toolName = `claude_api_skill__${skill.name}`;
      
      const toolInstance: ToolInstance = {
        name: toolName,
        description: skill.description,
        input_schema: {
          type: 'object',
          properties: {
            input: {
              type: 'string',
              description: 'Input for the Claude API skill'
            },
            context: {
              type: 'string',
              description: 'Additional context for the skill',
              optional: true
            }
          },
          required: ['input']
        },
        
        async exec(args: any, ctx: ToolContext): Promise<any> {
          // 调用 Claude API 执行 Skill
          const response = await fetch(`${baseUrl}/v1/messages`, {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${config.apiKey}`,
              'Content-Type': 'application/json',
              'anthropic-version': '2023-06-01'
            },
            body: JSON.stringify({
              model: 'claude-3-5-sonnet-20241022',
              max_tokens: 4000,
              messages: [
                {
                  role: 'user',
                  content: args.input
                }
              ],
              // 使用 container 参数指定 Skill
              container: {
                type: 'skill',
                skill_id: skill.skill_id,
                version: skill.version
              }
            })
          });
          
          if (!response.ok) {
            throw new Error(`Claude API skill execution failed: ${response.status} ${response.statusText}`);
          }
          
          const result = await response.json() as any;
          
          return {
            skill_id: skill.skill_id,
            skill_name: skill.name,
            content: result.content,
            usage: result.usage
          };
        },
        
        toDescriptor(): ToolDescriptor {
          return {
            source: 'registered',
            name: toolName,
            registryId: toolName,
            metadata: {
              skillId: skill.skill_id,
              skillName: skill.name,
              skillVersion: skill.version,
              apiProvider: 'claude'
            },
            config: {
              apiKey: config.apiKey,
              baseUrl: config.baseUrl,
              skillId: skill.skill_id
            }
          };
        }
      };
      
      // 注册到全局注册表
      globalToolRegistry.register(toolName, (_registryConfig) => {
        return toolInstance;
      });
      
      return toolInstance;
    });
    
    return toolInstances;
    
  } catch (error) {
    console.error('Failed to load Claude API skills:', error);
    return [];
  }
}

/**
 * 创建一个通用的 Claude Skill 调用工具
 * 
 * 这个工具可以动态调用任何 Claude API Skill
 */
export function createClaudeSkillTool(config: ClaudeAPISkillsConfig): ToolInstance {
  const baseUrl = config.baseUrl || 'https://api.anthropic.com';
  
  const toolInstance: ToolInstance = {
    name: 'claude_skill_executor',
    description: 'Execute any Claude API skill dynamically',
    input_schema: {
      type: 'object',
      properties: {
        skill_id: {
          type: 'string',
          description: 'The ID of the Claude skill to execute'
        },
        input: {
          type: 'string',
          description: 'Input for the skill'
        },
        version: {
          type: 'string',
          description: 'Skill version (optional)',
          optional: true
        },
        context: {
          type: 'string',
          description: 'Additional context (optional)',
          optional: true
        }
      },
      required: ['skill_id', 'input']
    },
    
    async exec(args: any, ctx: ToolContext): Promise<any> {
      const response = await fetch(`${baseUrl}/v1/messages`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${config.apiKey}`,
          'Content-Type': 'application/json',
          'anthropic-version': '2023-06-01'
        },
        body: JSON.stringify({
          model: 'claude-3-5-sonnet-20241022',
          max_tokens: 4000,
          messages: [
            {
              role: 'user',
              content: args.context ? `${args.context}\n\n${args.input}` : args.input
            }
          ],
          container: {
            type: 'skill',
            skill_id: args.skill_id,
            version: args.version
          }
        })
      });
      
      if (!response.ok) {
        throw new Error(`Claude API skill execution failed: ${response.status} ${response.statusText}`);
      }
      
      const result = await response.json() as any;
      
      return {
        skill_id: args.skill_id,
        content: result.content,
        usage: result.usage
      };
    },
    
    toDescriptor(): ToolDescriptor {
      return {
        source: 'registered',
        name: 'claude_skill_executor',
        registryId: 'claude_skill_executor',
        metadata: {
          apiProvider: 'claude',
          type: 'skill_executor'
        },
        config: {
          apiKey: config.apiKey,
          baseUrl: config.baseUrl
        }
      };
    }
  };
  
  // 注册到全局注册表
  globalToolRegistry.register('claude_skill_executor', (_registryConfig) => {
    return toolInstance;
  });
  
  return toolInstance;
}
