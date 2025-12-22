/**
 * 重试机制模块
 * 
 * 提供指数退避重试、断路器等可靠性工具
 */

import { Result, ok, err } from './errors/index';
import { AgentError } from './errors/index';

// ============================================================================
// 重试配置
// ============================================================================

export interface RetryConfig {
  /** 最大重试次数 */
  maxAttempts: number;
  /** 退避策略 */
  backoff: 'exponential' | 'linear' | 'constant';
  /** 初始延迟（毫秒） */
  initialDelayMs: number;
  /** 最大延迟（毫秒） */
  maxDelayMs: number;
  /** 延迟乘数（指数退避时使用） */
  multiplier: number;
  /** 抖动因子（0-1，用于避免惊群效应） */
  jitter: number;
  /** 判断错误是否可重试 */
  isRetryable?: (error: Error) => boolean;
  /** 重试前回调 */
  onRetry?: (attempt: number, error: Error, delayMs: number) => void;
}

export const DEFAULT_RETRY_CONFIG: RetryConfig = {
  maxAttempts: 3,
  backoff: 'exponential',
  initialDelayMs: 1000,
  maxDelayMs: 30000,
  multiplier: 2,
  jitter: 0.1,
};

// ============================================================================
// 重试执行器
// ============================================================================

export interface RetryResult<T> {
  success: boolean;
  value?: T;
  error?: Error;
  attempts: number;
  totalDelayMs: number;
}

/**
 * 计算下一次重试的延迟时间
 */
function calculateDelay(attempt: number, config: RetryConfig): number {
  let delay: number;

  switch (config.backoff) {
    case 'exponential':
      delay = config.initialDelayMs * Math.pow(config.multiplier, attempt - 1);
      break;
    case 'linear':
      delay = config.initialDelayMs * attempt;
      break;
    case 'constant':
    default:
      delay = config.initialDelayMs;
  }

  // 应用最大延迟限制
  delay = Math.min(delay, config.maxDelayMs);

  // 应用抖动
  if (config.jitter > 0) {
    const jitterRange = delay * config.jitter;
    delay += (Math.random() * 2 - 1) * jitterRange;
  }

  return Math.max(0, Math.round(delay));
}

/**
 * 默认的可重试判断
 */
function defaultIsRetryable(error: Error): boolean {
  // AgentError 自带 retryable 标记
  if (error instanceof AgentError) {
    return error.retryable;
  }

  // 检查 error 对象上的 retryable 属性
  if ('retryable' in error && typeof (error as any).retryable === 'boolean') {
    return (error as any).retryable;
  }

  // 网络错误通常可重试
  if (error.message.includes('ECONNRESET') ||
      error.message.includes('ETIMEDOUT') ||
      error.message.includes('ENOTFOUND') ||
      error.message.includes('fetch failed')) {
    return true;
  }

  return false;
}

/**
 * 带重试的异步函数执行
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  config: Partial<RetryConfig> = {}
): Promise<RetryResult<T>> {
  const cfg: RetryConfig = { ...DEFAULT_RETRY_CONFIG, ...config };
  const isRetryable = cfg.isRetryable || defaultIsRetryable;

  let lastError: Error | undefined;
  let totalDelayMs = 0;

  for (let attempt = 1; attempt <= cfg.maxAttempts; attempt++) {
    try {
      const value = await fn();
      return {
        success: true,
        value,
        attempts: attempt,
        totalDelayMs,
      };
    } catch (e) {
      lastError = e instanceof Error ? e : new Error(String(e));

      // 最后一次尝试或不可重试，直接返回
      if (attempt >= cfg.maxAttempts || !isRetryable(lastError)) {
        return {
          success: false,
          error: lastError,
          attempts: attempt,
          totalDelayMs,
        };
      }

      // 计算延迟并等待
      const delayMs = calculateDelay(attempt, cfg);
      totalDelayMs += delayMs;

      cfg.onRetry?.(attempt, lastError, delayMs);

      await sleep(delayMs);
    }
  }

  return {
    success: false,
    error: lastError,
    attempts: cfg.maxAttempts,
    totalDelayMs,
  };
}

/**
 * 带重试的异步函数执行（返回 Result 类型）
 */
export async function tryWithRetry<T>(
  fn: () => Promise<T>,
  config: Partial<RetryConfig> = {}
): Promise<Result<T, Error>> {
  const result = await withRetry(fn, config);
  return result.success ? ok(result.value!) : err(result.error!);
}

// ============================================================================
// 断路器
// ============================================================================

export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface CircuitBreakerConfig {
  /** 触发断路的失败次数阈值 */
  failureThreshold: number;
  /** 断路器打开后的恢复时间（毫秒） */
  recoveryTimeMs: number;
  /** 半开状态下允许的测试请求数 */
  halfOpenRequests: number;
  /** 成功率阈值（0-1），低于此值触发断路 */
  successRateThreshold?: number;
  /** 统计窗口大小 */
  windowSize?: number;
}

export const DEFAULT_CIRCUIT_CONFIG: CircuitBreakerConfig = {
  failureThreshold: 5,
  recoveryTimeMs: 30000,
  halfOpenRequests: 3,
  successRateThreshold: 0.5,
  windowSize: 10,
};

export class CircuitBreaker {
  private state: CircuitState = 'CLOSED';
  private failures = 0;
  private successes = 0;
  private lastFailureTime = 0;
  private halfOpenAttempts = 0;
  private readonly results: boolean[] = [];

  constructor(
    private readonly name: string,
    private readonly config: CircuitBreakerConfig = DEFAULT_CIRCUIT_CONFIG
  ) {}

  getState(): CircuitState {
    this.checkRecovery();
    return this.state;
  }

  getStats() {
    return {
      state: this.state,
      failures: this.failures,
      successes: this.successes,
      successRate: this.getSuccessRate(),
    };
  }

  async execute<T>(fn: () => Promise<T>): Promise<T> {
    this.checkRecovery();

    if (this.state === 'OPEN') {
      throw new Error(`Circuit breaker [${this.name}] is OPEN`);
    }

    if (this.state === 'HALF_OPEN' && this.halfOpenAttempts >= this.config.halfOpenRequests) {
      throw new Error(`Circuit breaker [${this.name}] is HALF_OPEN, waiting for test results`);
    }

    if (this.state === 'HALF_OPEN') {
      this.halfOpenAttempts++;
    }

    try {
      const result = await fn();
      this.recordSuccess();
      return result;
    } catch (error) {
      this.recordFailure();
      throw error;
    }
  }

  reset() {
    this.state = 'CLOSED';
    this.failures = 0;
    this.successes = 0;
    this.halfOpenAttempts = 0;
    this.results.length = 0;
  }

  private checkRecovery() {
    if (this.state === 'OPEN') {
      const elapsed = Date.now() - this.lastFailureTime;
      if (elapsed >= this.config.recoveryTimeMs) {
        this.state = 'HALF_OPEN';
        this.halfOpenAttempts = 0;
      }
    }
  }

  private recordSuccess() {
    this.successes++;
    this.recordResult(true);

    if (this.state === 'HALF_OPEN') {
      // 半开状态下成功，检查是否可以关闭断路器
      if (this.getSuccessRate() >= (this.config.successRateThreshold || 0.5)) {
        this.state = 'CLOSED';
        this.failures = 0;
        this.halfOpenAttempts = 0;
      }
    }
  }

  private recordFailure() {
    this.failures++;
    this.lastFailureTime = Date.now();
    this.recordResult(false);

    if (this.state === 'HALF_OPEN') {
      // 半开状态下失败，重新打开断路器
      this.state = 'OPEN';
      this.halfOpenAttempts = 0;
    } else if (this.state === 'CLOSED') {
      // 检查是否需要打开断路器
      if (this.failures >= this.config.failureThreshold) {
        this.state = 'OPEN';
      } else if (this.config.successRateThreshold !== undefined) {
        const rate = this.getSuccessRate();
        if (this.results.length >= (this.config.windowSize || 10) && rate < this.config.successRateThreshold) {
          this.state = 'OPEN';
        }
      }
    }
  }

  private recordResult(success: boolean) {
    this.results.push(success);
    const windowSize = this.config.windowSize || 10;
    if (this.results.length > windowSize) {
      this.results.shift();
    }
  }

  private getSuccessRate(): number {
    if (this.results.length === 0) return 1;
    const successCount = this.results.filter(Boolean).length;
    return successCount / this.results.length;
  }
}

// ============================================================================
// 工具函数
// ============================================================================

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * 创建带超时的 Promise
 */
export function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  message = 'Operation timed out'
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(message));
    }, timeoutMs);

    promise
      .then(value => {
        clearTimeout(timer);
        resolve(value);
      })
      .catch(error => {
        clearTimeout(timer);
        reject(error);
      });
  });
}

/**
 * 批量执行带重试
 */
export async function batchWithRetry<T, R>(
  items: T[],
  fn: (item: T) => Promise<R>,
  options: {
    concurrency?: number;
    retryConfig?: Partial<RetryConfig>;
    stopOnError?: boolean;
  } = {}
): Promise<Array<Result<R, Error>>> {
  const { concurrency = 3, retryConfig, stopOnError = false } = options;
  const results: Array<Result<R, Error>> = [];
  const queue = [...items];
  let stopped = false;

  const worker = async () => {
    while (queue.length > 0 && !stopped) {
      const item = queue.shift()!;
      const result = await tryWithRetry(() => fn(item), retryConfig);
      results.push(result);

      if (!result.ok && stopOnError) {
        stopped = true;
      }
    }
  };

  const workers = Array(Math.min(concurrency, items.length))
    .fill(null)
    .map(() => worker());

  await Promise.all(workers);
  return results;
}
