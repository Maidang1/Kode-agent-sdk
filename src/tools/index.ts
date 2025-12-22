// 统一的工具定义 API (v2.0 推荐)
export { tool, tools } from './tool';
export type { ToolDefinition, EnhancedToolContext } from './tool';

// 简化的工具定义 API (保留兼容)
export { defineTool, defineTools, extractTools } from './define';
export type { SimpleToolDef, ToolAttributes, ParamDef } from './define';

// MCP 集成
export { getMCPTools, disconnectMCP, disconnectAllMCP } from './mcp';
export type { MCPConfig, MCPTransportType } from './mcp';

// Claude Skills 集成
export { getClaudeSkills, loadClaudeSkill } from './claude-skills';
export type { ClaudeSkillConfig, ClaudeSkillMetadata } from './claude-skills';

// Claude API Skills 集成
export { getClaudeAPISkills, createClaudeSkillTool } from './claude-api-skills';
export type { ClaudeAPISkillsConfig, ClaudeAPISkill } from './claude-api-skills';

// 工具注册表
export { ToolRegistry, globalToolRegistry } from './registry';
export type { ToolInstance, ToolDescriptor, ToolFactory, ToolSource } from './registry';

// 内置工具
export * as builtin from './builtin';
