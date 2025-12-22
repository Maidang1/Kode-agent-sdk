import { Agent, getClaudeSkills, loadClaudeSkill } from '../src';
import { join } from 'path';

/**
 * 示例：加载和使用 Claude Skills
 * 
 * 演示如何：
 * 1. 从目录批量加载 Skills
 * 2. 加载单个 Skill 文件
 * 3. 在 Agent 中使用 Skills
 */

async function main() {
  console.log('🎯 Claude Skills 示例');
  
  // 创建示例 Skills 目录和文件
  await createExampleSkills();
  
  // 1. 从目录批量加载 Skills
  console.log('\n📁 从目录加载 Skills...');
  const skillsFromDir = await getClaudeSkills({
    skillsPath: './example-skills',
    recursive: true,
    exclude: ['deprecated-skill'] // 排除某些 skills
  });
  
  console.log(`✅ 加载了 ${skillsFromDir.length} 个 Skills:`);
  skillsFromDir.forEach(skill => {
    console.log(`  - ${skill.name}: ${skill.description}`);
  });
  
  // 2. 加载单个 Skill 文件
  console.log('\n📄 加载单个 Skill 文件...');
  try {
    const singleSkill = await loadClaudeSkill('./example-skills/code-review/SKILL.md');
    console.log(`✅ 加载 Skill: ${singleSkill.name}`);
  } catch (error) {
    console.log('ℹ️  单个文件加载跳过（文件不存在）');
  }
  
  // 3. 在 Agent 中使用 Skills
  console.log('\n🤖 创建带 Skills 的 Agent...');
  
  const agent = new Agent({
    name: 'SkillsAgent',
    template: `你是一个拥有多种技能的 AI 助手。
    
你可以使用以下技能来帮助用户：
- 代码审查技能
- 文档生成技能
- 数据分析技能

当用户的请求与某个技能相关时，请主动使用相应的技能。`,
    
    tools: skillsFromDir, // 使用加载的 Skills
    
    model: {
      provider: 'anthropic',
      name: 'claude-3-5-sonnet-20241022',
    }
  });
  
  // 订阅事件
  agent.on('progress', (event) => {
    if (event.type === 'text') {
      process.stdout.write(event.content);
    } else if (event.type === 'tool_call') {
      console.log(`\n🔧 调用工具: ${event.name}`);
    } else if (event.type === 'tool_result') {
      console.log(`✅ 工具结果: ${JSON.stringify(event.result, null, 2)}`);
    }
  });
  
  // 测试 Skills
  console.log('\n💬 测试 Skills...');
  
  await agent.send('请帮我审查一下这段代码的质量：\n```javascript\nfunction add(a, b) { return a + b; }\n```');
  
  console.log('\n\n---\n');
  
  await agent.send('请为我的项目生成一个 README 文档，项目名称是 "awesome-tool"，主要功能是数据处理。');
  
  console.log('\n\n🎉 Claude Skills 示例完成！');
}

/**
 * 创建示例 Skills 文件
 */
async function createExampleSkills() {
  const fs = require('fs').promises;
  const { existsSync } = require('fs');
  
  // 创建目录结构
  const skillsDir = './example-skills';
  if (!existsSync(skillsDir)) {
    await fs.mkdir(skillsDir, { recursive: true });
  }
  
  // 代码审查 Skill
  const codeReviewDir = join(skillsDir, 'code-review');
  if (!existsSync(codeReviewDir)) {
    await fs.mkdir(codeReviewDir, { recursive: true });
  }
  
  await fs.writeFile(join(codeReviewDir, 'SKILL.md'), `---
name: code-review
description: 专业的代码审查技能，提供代码质量分析和改进建议
version: 1.0.0
author: KODE SDK
tags: [code, review, quality]
parameters:
  code:
    type: string
    description: 需要审查的代码
  language:
    type: string
    description: 编程语言
    default: javascript
---

# 代码审查技能

你是一个专业的代码审查专家。当用户请求代码审查时，请：

## 审查标准

1. **代码质量**
   - 可读性和清晰度
   - 命名规范
   - 代码结构

2. **最佳实践**
   - 性能优化
   - 安全性考虑
   - 错误处理

3. **改进建议**
   - 具体的修改建议
   - 解释改进原因
   - 提供优化后的代码示例

## 输出格式

请按以下格式提供审查结果：

### 🔍 代码审查报告

**总体评分**: [1-10分]

**主要问题**:
- 问题1: 描述和建议
- 问题2: 描述和建议

**优化建议**:
\`\`\`[language]
// 优化后的代码
\`\`\`

**总结**: 简要总结和下一步建议
`);
  
  // 文档生成 Skill
  const docsDir = join(skillsDir, 'docs-generator');
  if (!existsSync(docsDir)) {
    await fs.mkdir(docsDir, { recursive: true });
  }
  
  await fs.writeFile(join(docsDir, 'SKILL.md'), `---
name: docs-generator
description: 自动生成项目文档，包括 README、API 文档等
version: 1.0.0
parameters:
  project_name:
    type: string
    description: 项目名称
  description:
    type: string
    description: 项目描述
  features:
    type: array
    description: 主要功能列表
---

# 文档生成技能

你是一个专业的技术文档编写专家。当用户需要生成项目文档时，请：

## 文档类型

1. **README.md** - 项目主文档
2. **API 文档** - 接口说明
3. **用户指南** - 使用说明
4. **开发者文档** - 开发指南

## README 模板

生成的 README 应包含：

\`\`\`markdown
# {项目名称}

{项目描述}

## 特性

- 特性1
- 特性2
- 特性3

## 安装

\`\`\`bash
npm install {项目名称}
\`\`\`

## 使用方法

{使用示例}

## API 文档

{API 说明}

## 贡献

欢迎贡献代码！请阅读 [贡献指南](CONTRIBUTING.md)。

## 许可证

MIT License
\`\`\`

请根据用户提供的信息生成相应的文档。
`);
  
  console.log('✅ 示例 Skills 文件已创建');
}

// 运行示例
if (require.main === module) {
  main().catch(console.error);
}

export { main as runClaudeSkillsExample };
