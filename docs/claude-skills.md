# Claude Skills 集成

KODE SDK 现在支持加载和使用 Claude Skills，让你的 Agent 具备更强大的专业能力。

## 功能特性

- 📁 **本地 Skills** - 从 SKILL.md 文件加载自定义技能
- 🌐 **Claude API Skills** - 直接使用 Anthropic 官方技能
- 🔧 **动态执行器** - 运行时动态调用任何技能
- 🔄 **自动注册** - 技能自动注册到工具系统
- 📊 **元数据支持** - 完整的技能描述和参数定义

## 快速开始

### 1. 本地 Skills

从本地 SKILL.md 文件加载技能：

```typescript
import { getClaudeSkills, Agent } from '@shareai-lab/kode-sdk';

// 加载 Skills 目录
const skills = await getClaudeSkills({
  skillsPath: './skills',
  recursive: true,
  exclude: ['deprecated-skill']
});

// 在 Agent 中使用
const agent = new Agent({
  name: 'SkillsAgent',
  tools: skills,
  template: '你是一个拥有专业技能的 AI 助手...'
});
```

### 2. Claude API Skills

使用 Anthropic 官方技能：

```typescript
import { getClaudeAPISkills } from '@shareai-lab/kode-sdk';

// 需要 Anthropic API Key
const apiSkills = await getClaudeAPISkills({
  apiKey: process.env.ANTHROPIC_API_KEY,
  include: ['code-review', 'documentation'] // 可选：指定技能
});
```

### 3. 动态技能执行器

运行时调用任何技能：

```typescript
import { createClaudeSkillTool } from '@shareai-lab/kode-sdk';

const skillExecutor = createClaudeSkillTool({
  apiKey: process.env.ANTHROPIC_API_KEY
});

// 在 Agent 中使用
const agent = new Agent({
  tools: [skillExecutor],
  // ...
});

// 调用时指定 skill_id
await agent.send('使用 claude_skill_executor，skill_id 为 "code-analysis"，分析这段代码...');
```

## SKILL.md 文件格式

本地技能文件应遵循以下格式：

```markdown
---
name: my-skill
description: 技能描述
version: 1.0.0
author: 作者名
tags: [tag1, tag2]
parameters:
  input:
    type: string
    description: 输入参数
  options:
    type: object
    description: 可选参数
---

# 技能名称

这里是技能的详细说明和指令...

## 使用方法

详细的使用说明...

## 示例

具体的使用示例...
```

## 目录结构示例

```
project/
├── skills/
│   ├── code-review/
│   │   └── SKILL.md
│   ├── docs-generator/
│   │   └── SKILL.md
│   └── data-analysis/
│       ├── SKILL.md
│       └── examples/
│           └── sample.py
└── src/
    └── main.ts
```

## API 参考

### getClaudeSkills(config)

从本地目录加载技能。

**参数：**
- `skillsPath: string` - Skills 目录路径
- `include?: string[]` - 包含的技能列表（白名单）
- `exclude?: string[]` - 排除的技能列表（黑名单）
- `recursive?: boolean` - 是否递归搜索子目录

### getClaudeAPISkills(config)

从 Claude API 获取官方技能。

**参数：**
- `apiKey: string` - Anthropic API Key
- `baseUrl?: string` - API 基础 URL
- `include?: string[]` - 包含的技能列表
- `exclude?: string[]` - 排除的技能列表

### loadClaudeSkill(skillPath)

加载单个技能文件。

**参数：**
- `skillPath: string` - SKILL.md 文件路径

### createClaudeSkillTool(config)

创建动态技能执行器。

**参数：**
- `apiKey: string` - Anthropic API Key
- `baseUrl?: string` - API 基础 URL

## 运行示例

```bash
# 基础示例
npm run example:claude-skills

# 综合示例（本地 + API）
npm run example:comprehensive-skills
```

## 最佳实践

1. **技能组织** - 将相关技能放在同一目录下
2. **命名规范** - 使用清晰的技能名称和描述
3. **参数定义** - 明确定义技能的输入参数
4. **错误处理** - 在技能中包含适当的错误处理逻辑
5. **版本管理** - 为技能指定版本号便于管理

## 故障排除

### 技能加载失败
- 检查 SKILL.md 文件格式是否正确
- 确认文件路径和权限
- 查看控制台错误信息

### API 技能调用失败
- 验证 Anthropic API Key 是否有效
- 检查网络连接和 API 限制
- 确认技能 ID 是否正确

### 技能执行错误
- 检查输入参数是否符合要求
- 查看技能的具体错误信息
- 确认技能的依赖是否满足

## 更多示例

查看 `examples/` 目录中的完整示例：

- `05-claude-skills.ts` - 基础 Skills 使用
- `06-comprehensive-skills.ts` - 综合 Skills 示例

## 贡献

欢迎贡献更多的技能模板和使用示例！请参考 [贡献指南](../CONTRIBUTING.md)。
