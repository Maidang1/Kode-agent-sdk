import { 
  Agent, 
  getClaudeSkills, 
  getClaudeAPISkills, 
  createClaudeSkillTool,
  ClaudeSkillConfig,
  ClaudeAPISkillsConfig 
} from '../src';

/**
 * 综合示例：同时使用本地 Skills 和 Claude API Skills
 */

async function main() {
  console.log('🎯 Claude Skills 综合示例');
  
  // 1. 加载本地 Skills
  console.log('\n📁 加载本地 Skills...');
  const localSkills = await getClaudeSkills({
    skillsPath: './example-skills',
    recursive: true
  });
  
  console.log(`✅ 加载了 ${localSkills.length} 个本地 Skills`);
  
  // 2. 加载 Claude API Skills（如果有 API Key）
  let apiSkills: any[] = [];
  let skillExecutor: any = null;
  
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (apiKey) {
    console.log('\n🌐 加载 Claude API Skills...');
    
    try {
      apiSkills = await getClaudeAPISkills({
        apiKey,
        // 可以指定只加载特定的 skills
        // include: ['code-review', 'documentation']
      });
      
      console.log(`✅ 加载了 ${apiSkills.length} 个 API Skills`);
      
      // 创建通用 Skill 执行器
      skillExecutor = createClaudeSkillTool({ apiKey });
      console.log('✅ 创建了通用 Skill 执行器');
      
    } catch (error) {
      console.log('⚠️  Claude API Skills 加载失败:', error.message);
    }
  } else {
    console.log('ℹ️  跳过 Claude API Skills（未设置 ANTHROPIC_API_KEY）');
  }
  
  // 3. 合并所有工具
  const allTools = [
    ...localSkills,
    ...apiSkills,
    ...(skillExecutor ? [skillExecutor] : [])
  ];
  
  console.log(`\n🔧 总共可用工具: ${allTools.length} 个`);
  
  // 4. 创建 Agent
  const agent = new Agent({
    name: 'SkillsMasterAgent',
    template: `你是一个拥有丰富技能的 AI 助手。

你可以使用以下类型的技能：
1. **本地技能** - 从本地 SKILL.md 文件加载的技能
2. **Claude API 技能** - 从 Claude API 获取的官方技能
3. **动态技能执行器** - 可以动态调用任何 Claude API 技能

当用户提出请求时，请：
- 分析请求的性质
- 选择最合适的技能
- 如果需要，可以组合使用多个技能
- 提供详细和有用的回答

可用的技能包括：
${allTools.map(tool => `- ${tool.name}: ${tool.description}`).join('\n')}`,
    
    tools: allTools,
    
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
      if (event.args) {
        console.log(`   参数: ${JSON.stringify(event.args, null, 2)}`);
      }
    } else if (event.type === 'tool_result') {
      console.log(`✅ 工具结果: ${JSON.stringify(event.result, null, 2)}`);
    }
  });
  
  // 5. 测试不同类型的 Skills
  console.log('\n💬 测试本地 Skills...');
  await agent.send('请帮我审查这段代码：\n```python\ndef calculate(x, y):\n    return x + y\n```');
  
  console.log('\n\n---\n');
  
  console.log('💬 测试文档生成...');
  await agent.send('为一个名为 "data-processor" 的 Python 项目生成 README，主要功能是数据清洗和转换。');
  
  if (skillExecutor) {
    console.log('\n\n---\n');
    console.log('💬 测试动态 Skill 执行器...');
    await agent.send('使用 claude_skill_executor 工具，skill_id 为 "code-analysis"，分析这段 JavaScript 代码的复杂度：\n```javascript\nfunction fibonacci(n) {\n  if (n <= 1) return n;\n  return fibonacci(n-1) + fibonacci(n-2);\n}\n```');
  }
  
  console.log('\n\n🎉 Claude Skills 综合示例完成！');
  
  // 6. 显示使用统计
  console.log('\n📊 使用统计:');
  console.log(`- 本地 Skills: ${localSkills.length} 个`);
  console.log(`- API Skills: ${apiSkills.length} 个`);
  console.log(`- 总工具数: ${allTools.length} 个`);
}

/**
 * 高级用法示例：Skills 组合和工作流
 */
async function advancedExample() {
  console.log('\n🚀 高级用法：Skills 工作流');
  
  // 创建一个专门的工作流 Agent
  const workflowAgent = new Agent({
    name: 'WorkflowAgent',
    template: `你是一个工作流专家，可以将复杂任务分解为多个步骤，并使用不同的技能来完成。

当用户提出复杂请求时，请：
1. 分析任务的组成部分
2. 制定执行计划
3. 按顺序使用相应的技能
4. 整合结果并提供最终输出

例如，对于"创建一个完整的项目"请求，你可能需要：
- 使用代码生成技能创建代码
- 使用代码审查技能检查质量
- 使用文档生成技能创建文档
- 使用测试生成技能创建测试`,
    
    tools: await getClaudeSkills({
      skillsPath: './example-skills',
      recursive: true
    }),
    
    model: {
      provider: 'anthropic',
      name: 'claude-3-5-sonnet-20241022',
    }
  });
  
  workflowAgent.on('progress', (event) => {
    if (event.type === 'text') {
      process.stdout.write(event.content);
    } else if (event.type === 'tool_call') {
      console.log(`\n🔧 执行步骤: ${event.name}`);
    }
  });
  
  await workflowAgent.send(`请帮我创建一个完整的 Node.js 工具项目：
  
项目要求：
- 项目名称：file-organizer
- 功能：自动整理文件夹中的文件
- 需要包含：代码、文档、测试

请按照以下步骤执行：
1. 先生成核心代码
2. 审查代码质量
3. 生成项目文档
4. 提供使用指南`);
  
  console.log('\n\n🎉 高级工作流示例完成！');
}

// 运行示例
if (require.main === module) {
  main()
    .then(() => advancedExample())
    .catch(console.error);
}

export { main as runComprehensiveSkillsExample };
