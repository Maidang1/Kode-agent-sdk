/**
 * 统一错误处理模块
 * 
 * 提供结构化的错误类型和 Result 类型
 */

// ============================================================================
// Result 类型 - 替代 try-catch 的函数式错误处理
// ============================================================================

export type Result<T, E = Error> = 
  | { ok: true; value: T }
  | { ok: false; error: E };

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function err<E>(error: E): Result<never, E> {
  return { ok: false, error };
}

export function isOk<T, E>(result: Result<T, E>): result is { ok: true; value: T } {
  return result.ok;
}

export function isErr<T, E>(result: Result<T, E>): result is { ok: false; error: E } {
  return !result.ok;
}

export function unwrap<T, E>(result: Result<T, E>): T {
  if (result.ok) return result.value;
  throw result.error;
}

export function unwrapOr<T, E>(result: Result<T, E>, defaultValue: T): T {
  return result.ok ? result.value : defaultValue;
}

export async function tryCatch<T>(fn: () => Promise<T>): Promise<Result<T, Error>> {
  try {
    return ok(await fn());
  } catch (e) {
    return err(e instanceof Error ? e : new Error(String(e)));
  }
}

export function tryCatchSync<T>(fn: () => T): Result<T, Error> {
  try {
    return ok(fn());
  } catch (e) {
    return err(e instanceof Error ? e : new Error(String(e)));
  }
}

// ============================================================================
// 基础错误类
// ============================================================================

export abstract class AgentError extends Error {
  abstract readonly code: string;
  abstract readonly category: 'tool' | 'model' | 'resume' | 'system' | 'validation';
  readonly timestamp = Date.now();
  readonly retryable: boolean;
  readonly cause?: Error;

  constructor(message: string, options?: { retryable?: boolean; cause?: Error }) {
    super(message);
    this.retryable = options?.retryable ?? false;
    this.cause = options?.cause;
    this.name = this.constructor.name;
  }

  toJSON() {
    return {
      name: this.name,
      code: this.code,
      category: this.category,
      message: this.message,
      retryable: this.retryable,
      timestamp: this.timestamp,
      stack: this.stack,
    };
  }
}

// ============================================================================
// 工具错误
// ============================================================================

export type ToolErrorCode =
  | 'TOOL_NOT_FOUND'
  | 'TOOL_VALIDATION_FAILED'
  | 'TOOL_EXECUTION_FAILED'
  | 'TOOL_TIMEOUT'
  | 'TOOL_ABORTED'
  | 'TOOL_PERMISSION_DENIED';

export class ToolError extends AgentError {
  readonly category = 'tool' as const;

  constructor(
    readonly code: ToolErrorCode,
    message: string,
    readonly toolName: string,
    options?: { retryable?: boolean; cause?: Error; input?: any }
  ) {
    super(message, options);
    this.input = options?.input;
  }

  readonly input?: any;

  static notFound(toolName: string): ToolError {
    return new ToolError('TOOL_NOT_FOUND', `Tool not found: ${toolName}`, toolName);
  }

  static validationFailed(toolName: string, details: string, input?: any): ToolError {
    return new ToolError(
      'TOOL_VALIDATION_FAILED',
      `Validation failed for ${toolName}: ${details}`,
      toolName,
      { input }
    );
  }

  static executionFailed(toolName: string, cause: Error): ToolError {
    return new ToolError(
      'TOOL_EXECUTION_FAILED',
      `Execution failed for ${toolName}: ${cause.message}`,
      toolName,
      { retryable: true, cause }
    );
  }

  static timeout(toolName: string, timeoutMs: number): ToolError {
    return new ToolError(
      'TOOL_TIMEOUT',
      `Tool ${toolName} timed out after ${timeoutMs}ms`,
      toolName,
      { retryable: true }
    );
  }

  static aborted(toolName: string): ToolError {
    return new ToolError('TOOL_ABORTED', `Tool ${toolName} was aborted`, toolName);
  }

  static permissionDenied(toolName: string, reason?: string): ToolError {
    return new ToolError(
      'TOOL_PERMISSION_DENIED',
      `Permission denied for ${toolName}${reason ? `: ${reason}` : ''}`,
      toolName
    );
  }
}

// ============================================================================
// 模型错误
// ============================================================================

export type ModelErrorCode =
  | 'MODEL_REQUEST_FAILED'
  | 'MODEL_RATE_LIMITED'
  | 'MODEL_CONTEXT_OVERFLOW'
  | 'MODEL_INVALID_RESPONSE'
  | 'MODEL_AUTH_FAILED'
  | 'MODEL_UNAVAILABLE';

export class ModelError extends AgentError {
  readonly category = 'model' as const;

  constructor(
    readonly code: ModelErrorCode,
    message: string,
    options?: { retryable?: boolean; cause?: Error; statusCode?: number }
  ) {
    super(message, options);
    this.statusCode = options?.statusCode;
  }

  readonly statusCode?: number;

  static requestFailed(cause: Error, statusCode?: number): ModelError {
    const retryable = statusCode ? statusCode >= 500 : true;
    return new ModelError(
      'MODEL_REQUEST_FAILED',
      `Model request failed: ${cause.message}`,
      { retryable, cause, statusCode }
    );
  }

  static rateLimited(retryAfterMs?: number): ModelError {
    return new ModelError(
      'MODEL_RATE_LIMITED',
      `Rate limited${retryAfterMs ? `, retry after ${retryAfterMs}ms` : ''}`,
      { retryable: true }
    );
  }

  static contextOverflow(tokenCount: number, maxTokens: number): ModelError {
    return new ModelError(
      'MODEL_CONTEXT_OVERFLOW',
      `Context overflow: ${tokenCount} tokens exceeds limit of ${maxTokens}`,
      { retryable: false }
    );
  }

  static invalidResponse(details: string): ModelError {
    return new ModelError(
      'MODEL_INVALID_RESPONSE',
      `Invalid model response: ${details}`,
      { retryable: true }
    );
  }

  static authFailed(): ModelError {
    return new ModelError('MODEL_AUTH_FAILED', 'Authentication failed', { retryable: false });
  }

  static unavailable(): ModelError {
    return new ModelError('MODEL_UNAVAILABLE', 'Model service unavailable', { retryable: true });
  }
}

// ============================================================================
// Resume 错误
// ============================================================================

export type ResumeErrorCode =
  | 'SESSION_NOT_FOUND'
  | 'AGENT_NOT_FOUND'
  | 'TEMPLATE_NOT_FOUND'
  | 'TEMPLATE_VERSION_MISMATCH'
  | 'SANDBOX_INIT_FAILED'
  | 'CORRUPTED_DATA';

export class ResumeError extends AgentError {
  readonly category = 'resume' as const;

  constructor(readonly code: ResumeErrorCode, message: string) {
    super(message, { retryable: false });
  }
}

// ============================================================================
// 验证错误
// ============================================================================

export type ValidationErrorCode =
  | 'INVALID_CONFIG'
  | 'INVALID_INPUT'
  | 'MISSING_REQUIRED'
  | 'TYPE_MISMATCH';

export class ValidationError extends AgentError {
  readonly category = 'validation' as const;

  constructor(
    readonly code: ValidationErrorCode,
    message: string,
    readonly field?: string,
    readonly expected?: string,
    readonly received?: string
  ) {
    super(message, { retryable: false });
  }

  static invalidConfig(field: string, details: string): ValidationError {
    return new ValidationError('INVALID_CONFIG', `Invalid config for ${field}: ${details}`, field);
  }

  static invalidInput(field: string, expected: string, received: string): ValidationError {
    return new ValidationError(
      'INVALID_INPUT',
      `Invalid input for ${field}: expected ${expected}, got ${received}`,
      field,
      expected,
      received
    );
  }

  static missingRequired(field: string): ValidationError {
    return new ValidationError('MISSING_REQUIRED', `Missing required field: ${field}`, field);
  }
}

// ============================================================================
// 系统错误
// ============================================================================

export type SystemErrorCode =
  | 'INTERNAL_ERROR'
  | 'STORAGE_FAILED'
  | 'NETWORK_ERROR'
  | 'RESOURCE_EXHAUSTED';

export class SystemError extends AgentError {
  readonly category = 'system' as const;

  constructor(
    readonly code: SystemErrorCode,
    message: string,
    options?: { retryable?: boolean; cause?: Error }
  ) {
    super(message, options);
  }

  static internal(message: string, cause?: Error): SystemError {
    return new SystemError('INTERNAL_ERROR', message, { cause });
  }

  static storageFailed(operation: string, cause?: Error): SystemError {
    return new SystemError(
      'STORAGE_FAILED',
      `Storage operation failed: ${operation}`,
      { retryable: true, cause }
    );
  }

  static networkError(cause: Error): SystemError {
    return new SystemError('NETWORK_ERROR', `Network error: ${cause.message}`, {
      retryable: true,
      cause,
    });
  }

  static resourceExhausted(resource: string): SystemError {
    return new SystemError('RESOURCE_EXHAUSTED', `Resource exhausted: ${resource}`, {
      retryable: true,
    });
  }
}

// ============================================================================
// 断言工具
// ============================================================================

export function assert(condition: any, code: ResumeErrorCode, message: string): asserts condition {
  if (!condition) {
    throw new ResumeError(code, message);
  }
}

export function assertDefined<T>(
  value: T | undefined | null,
  message: string
): asserts value is T {
  if (value === undefined || value === null) {
    throw new ValidationError('MISSING_REQUIRED', message);
  }
}
