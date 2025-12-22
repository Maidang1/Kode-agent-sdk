/**
 * 指标收集模块
 * 
 * 提供可观测性支持，可集成 OpenTelemetry
 */

// ============================================================================
// 基础指标类型
// ============================================================================

export interface MetricLabels {
  [key: string]: string | number | boolean;
}

export interface MetricValue {
  value: number;
  timestamp: number;
  labels?: MetricLabels;
}

// ============================================================================
// Counter - 只增计数器
// ============================================================================

export class Counter {
  private value = 0;
  private readonly history: MetricValue[] = [];
  private readonly maxHistory: number;

  constructor(
    readonly name: string,
    readonly description: string,
    options?: { maxHistory?: number }
  ) {
    this.maxHistory = options?.maxHistory ?? 1000;
  }

  inc(amount = 1, labels?: MetricLabels): void {
    this.value += amount;
    this.record(this.value, labels);
  }

  get(): number {
    return this.value;
  }

  reset(): void {
    this.value = 0;
    this.history.length = 0;
  }

  getHistory(): MetricValue[] {
    return [...this.history];
  }

  private record(value: number, labels?: MetricLabels): void {
    this.history.push({ value, timestamp: Date.now(), labels });
    if (this.history.length > this.maxHistory) {
      this.history.shift();
    }
  }
}

// ============================================================================
// Gauge - 可增可减的度量
// ============================================================================

export class Gauge {
  private value = 0;
  private readonly history: MetricValue[] = [];
  private readonly maxHistory: number;

  constructor(
    readonly name: string,
    readonly description: string,
    options?: { maxHistory?: number }
  ) {
    this.maxHistory = options?.maxHistory ?? 1000;
  }

  set(value: number, labels?: MetricLabels): void {
    this.value = value;
    this.record(value, labels);
  }

  inc(amount = 1, labels?: MetricLabels): void {
    this.value += amount;
    this.record(this.value, labels);
  }

  dec(amount = 1, labels?: MetricLabels): void {
    this.value -= amount;
    this.record(this.value, labels);
  }

  get(): number {
    return this.value;
  }

  getHistory(): MetricValue[] {
    return [...this.history];
  }

  private record(value: number, labels?: MetricLabels): void {
    this.history.push({ value, timestamp: Date.now(), labels });
    if (this.history.length > this.maxHistory) {
      this.history.shift();
    }
  }
}

// ============================================================================
// Histogram - 分布统计
// ============================================================================

export interface HistogramBuckets {
  [bound: string]: number;
}

export class Histogram {
  private values: number[] = [];
  private sum = 0;
  private count = 0;
  private readonly buckets: number[];
  private readonly bucketCounts: Map<number, number>;
  private readonly maxValues: number;

  constructor(
    readonly name: string,
    readonly description: string,
    options?: {
      buckets?: number[];
      maxValues?: number;
    }
  ) {
    this.buckets = options?.buckets ?? [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];
    this.bucketCounts = new Map(this.buckets.map(b => [b, 0]));
    this.maxValues = options?.maxValues ?? 10000;
  }

  observe(value: number, labels?: MetricLabels): void {
    this.values.push(value);
    this.sum += value;
    this.count++;

    // 更新桶计数
    for (const bucket of this.buckets) {
      if (value <= bucket) {
        this.bucketCounts.set(bucket, (this.bucketCounts.get(bucket) || 0) + 1);
      }
    }

    // 限制历史大小
    if (this.values.length > this.maxValues) {
      this.values.shift();
    }
  }

  getSum(): number {
    return this.sum;
  }

  getCount(): number {
    return this.count;
  }

  getMean(): number {
    return this.count > 0 ? this.sum / this.count : 0;
  }

  getPercentile(p: number): number {
    if (this.values.length === 0) return 0;
    
    const sorted = [...this.values].sort((a, b) => a - b);
    const index = Math.ceil((p / 100) * sorted.length) - 1;
    return sorted[Math.max(0, index)];
  }

  getMin(): number {
    return this.values.length > 0 ? Math.min(...this.values) : 0;
  }

  getMax(): number {
    return this.values.length > 0 ? Math.max(...this.values) : 0;
  }

  getBuckets(): HistogramBuckets {
    const result: HistogramBuckets = {};
    for (const [bound, count] of this.bucketCounts) {
      result[`le_${bound}`] = count;
    }
    result['le_+Inf'] = this.count;
    return result;
  }

  reset(): void {
    this.values = [];
    this.sum = 0;
    this.count = 0;
    for (const bucket of this.buckets) {
      this.bucketCounts.set(bucket, 0);
    }
  }

  getStats() {
    return {
      count: this.count,
      sum: this.sum,
      mean: this.getMean(),
      min: this.getMin(),
      max: this.getMax(),
      p50: this.getPercentile(50),
      p90: this.getPercentile(90),
      p99: this.getPercentile(99),
    };
  }
}

// ============================================================================
// Timer - 计时器（基于 Histogram）
// ============================================================================

export class Timer {
  private readonly histogram: Histogram;

  constructor(
    name: string,
    description: string,
    options?: { buckets?: number[] }
  ) {
    // 默认使用毫秒级别的桶
    const defaultBuckets = [1, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000];
    this.histogram = new Histogram(name, description, {
      buckets: options?.buckets ?? defaultBuckets,
    });
  }

  /**
   * 开始计时，返回结束函数
   */
  start(): () => number {
    const startTime = Date.now();
    return () => {
      const duration = Date.now() - startTime;
      this.histogram.observe(duration);
      return duration;
    };
  }

  /**
   * 记录一个持续时间
   */
  record(durationMs: number): void {
    this.histogram.observe(durationMs);
  }

  /**
   * 包装异步函数并自动计时
   */
  async time<T>(fn: () => Promise<T>): Promise<T> {
    const end = this.start();
    try {
      return await fn();
    } finally {
      end();
    }
  }

  getStats() {
    return this.histogram.getStats();
  }
}

// ============================================================================
// MetricsRegistry - 指标注册表
// ============================================================================

export class MetricsRegistry {
  private counters = new Map<string, Counter>();
  private gauges = new Map<string, Gauge>();
  private histograms = new Map<string, Histogram>();
  private timers = new Map<string, Timer>();

  createCounter(name: string, description: string): Counter {
    if (this.counters.has(name)) {
      return this.counters.get(name)!;
    }
    const counter = new Counter(name, description);
    this.counters.set(name, counter);
    return counter;
  }

  createGauge(name: string, description: string): Gauge {
    if (this.gauges.has(name)) {
      return this.gauges.get(name)!;
    }
    const gauge = new Gauge(name, description);
    this.gauges.set(name, gauge);
    return gauge;
  }

  createHistogram(name: string, description: string, buckets?: number[]): Histogram {
    if (this.histograms.has(name)) {
      return this.histograms.get(name)!;
    }
    const histogram = new Histogram(name, description, { buckets });
    this.histograms.set(name, histogram);
    return histogram;
  }

  createTimer(name: string, description: string): Timer {
    if (this.timers.has(name)) {
      return this.timers.get(name)!;
    }
    const timer = new Timer(name, description);
    this.timers.set(name, timer);
    return timer;
  }

  getAll() {
    return {
      counters: Object.fromEntries(
        Array.from(this.counters.entries()).map(([k, v]) => [k, v.get()])
      ),
      gauges: Object.fromEntries(
        Array.from(this.gauges.entries()).map(([k, v]) => [k, v.get()])
      ),
      histograms: Object.fromEntries(
        Array.from(this.histograms.entries()).map(([k, v]) => [k, v.getStats()])
      ),
      timers: Object.fromEntries(
        Array.from(this.timers.entries()).map(([k, v]) => [k, v.getStats()])
      ),
    };
  }

  reset(): void {
    for (const counter of this.counters.values()) counter.reset();
    for (const histogram of this.histograms.values()) histogram.reset();
  }
}

// ============================================================================
// Agent 专用指标
// ============================================================================

export interface AgentMetrics {
  toolExecutionTime: Timer;
  modelLatency: Timer;
  tokenUsage: Counter;
  inputTokens: Counter;
  outputTokens: Counter;
  errorCount: Counter;
  toolCallCount: Counter;
  stepCount: Counter;
  activeTools: Gauge;
  queuedTasks: Gauge;
}

export function createAgentMetrics(registry: MetricsRegistry): AgentMetrics {
  return {
    toolExecutionTime: registry.createTimer(
      'agent_tool_execution_time_ms',
      'Time spent executing tools in milliseconds'
    ),
    modelLatency: registry.createTimer(
      'agent_model_latency_ms',
      'Model API latency in milliseconds'
    ),
    tokenUsage: registry.createCounter(
      'agent_token_usage_total',
      'Total tokens used'
    ),
    inputTokens: registry.createCounter(
      'agent_input_tokens_total',
      'Total input tokens'
    ),
    outputTokens: registry.createCounter(
      'agent_output_tokens_total',
      'Total output tokens'
    ),
    errorCount: registry.createCounter(
      'agent_errors_total',
      'Total number of errors'
    ),
    toolCallCount: registry.createCounter(
      'agent_tool_calls_total',
      'Total number of tool calls'
    ),
    stepCount: registry.createCounter(
      'agent_steps_total',
      'Total number of agent steps'
    ),
    activeTools: registry.createGauge(
      'agent_active_tools',
      'Number of currently executing tools'
    ),
    queuedTasks: registry.createGauge(
      'agent_queued_tasks',
      'Number of tasks in queue'
    ),
  };
}

// 全局默认注册表
export const globalRegistry = new MetricsRegistry();
