// Core
export {
  Agent,
  AgentConfig,
  AgentDependencies,
  CompleteResult,
  StreamOptions,
  SubscribeOptions,
  SendOptions,
} from './core/agent';
export { AgentPool } from './core/pool';
export { Room } from './core/room';
export { Scheduler, AgentSchedulerHandle } from './core/scheduler';
export { EventBus } from './core/events';
export { HookManager, Hooks, PreModelRequest, MessagesSnapshot, createToolFilter, createResultTransformer, createLoggingHooks, combineHooks } from './core/hooks';
export { ContextManager, ContextManagerOptions, ImportanceWeights } from './core/context-manager';
export { FilePool } from './core/file-pool';
export {
  AgentTemplateRegistry,
  AgentTemplateDefinition,
  PermissionConfig,
  SubAgentConfig,
  TodoConfig,
} from './core/template';
export { TodoService, TodoItem, TodoSnapshot } from './core/todo';
export { TimeBridge } from './core/time-bridge';
export { BreakpointManager } from './core/agent/breakpoint-manager';
export { PermissionManager } from './core/agent/permission-manager';
export { MessageQueue } from './core/agent/message-queue';
export { TodoManager } from './core/agent/todo-manager';
export { ToolRunner, ToolRunnerConfig, TaskPriority } from './core/agent/tool-runner';
export { StreamProcessor, StreamingContext, StreamingResult, extractFinalText } from './core/agent/streaming';
export { PersistenceManager, PersistenceContext, AgentMetadata, normalizeToolRecord } from './core/agent/persistence';
export { ManualInjector, ToolPrompt, getErrorRecommendations } from './core/agent/manual-injector';
export {
  permissionModes,
  PermissionModeRegistry,
  PermissionModeHandler,
  PermissionEvaluationContext,
  PermissionDecision,
} from './core/permission-modes';
export {
  Checkpointer,
  Checkpoint,
  CheckpointMetadata,
  AgentState,
  MemoryCheckpointer,
} from './core/checkpointer';
export { FileCheckpointer, RedisCheckpointer } from './core/checkpointers';

// Errors
export {
  Result,
  ok,
  err,
  isOk,
  isErr,
  unwrap,
  unwrapOr,
  tryCatch,
  tryCatchSync,
  AgentError,
  ToolError,
  ToolErrorCode,
  ModelError,
  ModelErrorCode,
  ResumeError,
  ResumeErrorCode,
  ValidationError,
  ValidationErrorCode,
  SystemError,
  SystemErrorCode,
  assert,
  assertDefined,
} from './core/errors/index';

// Retry & Reliability
export {
  RetryConfig,
  RetryResult,
  withRetry,
  tryWithRetry,
  CircuitBreaker,
  CircuitBreakerConfig,
  CircuitState,
  withTimeout,
  batchWithRetry,
} from './core/retry';

// Data Structures
export { RingBuffer, LRUCache } from './core/ring-buffer';

// Metrics
export {
  Counter,
  Gauge,
  Histogram,
  Timer,
  MetricsRegistry,
  AgentMetrics,
  createAgentMetrics,
  globalRegistry,
} from './core/metrics';

// Types
export * from './core/types';

// Infrastructure
export { Store, JSONStore } from './infra/store';
export { Sandbox, LocalSandbox, SandboxKind } from './infra/sandbox';
export {
  ModelProvider,
  ModelConfig,
  ModelResponse,
  ModelStreamChunk,
  AnthropicProvider,
  OpenRouterProvider,
  createModelProvider,
} from './infra/provider';
export { SandboxFactory } from './infra/sandbox-factory';

// Tools
export { FsRead } from './tools/fs_read';
export { FsWrite } from './tools/fs_write';
export { FsEdit } from './tools/fs_edit';
export { FsGlob } from './tools/fs_glob';
export { FsGrep } from './tools/fs_grep';
export { FsMultiEdit } from './tools/fs_multi_edit';
export { BashRun } from './tools/bash_run';
export { BashLogs } from './tools/bash_logs';
export { BashKill } from './tools/bash_kill';
export { createTaskRunTool, AgentTemplate } from './tools/task_run';
export { TodoRead } from './tools/todo_read';
export { TodoWrite } from './tools/todo_write';
export { builtin } from './tools/builtin';
export { ToolInstance, ToolDescriptor, ToolRegistry, globalToolRegistry } from './tools/registry';

// Unified Tool API (recommended)
export {
  createTool,
  createTools,
  createReadOnlyTool,
  createTypedTool,
  ToolOptions,
  ToolAttributes,
  ParamDef,
  EnhancedToolContext,
  Tool,
  extractToolsFromClass,
  // Deprecated aliases for backward compatibility
  defineTool,
  defineTools,
  tool,
  tools,
} from './tools/unified';

// Legacy Tool APIs (deprecated, use unified API instead)
export { extractTools, SimpleToolDef } from './tools/define';
export { ToolDefinition } from './tools/tool';

export { getMCPTools, disconnectMCP, disconnectAllMCP, MCPConfig, MCPTransportType } from './tools/mcp';
export { getClaudeSkills, loadClaudeSkill, ClaudeSkillConfig, ClaudeSkillMetadata } from './tools/claude-skills';
export { getClaudeAPISkills, createClaudeSkillTool, ClaudeAPISkillsConfig, ClaudeAPISkill } from './tools/claude-api-skills';
export { ToolKit, toolMethod } from './tools/toolkit';
export {
  inferFromExample,
  schema,
  patterns,
  SchemaBuilder,
  mergeSchemas,
  extendSchema,
} from './tools/type-inference';

// Utils
export { generateAgentId } from './utils/agent-id';
