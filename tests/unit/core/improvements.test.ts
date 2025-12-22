/**
 * 改进功能测试
 */

import { ToolRunner } from '../../../src/core/agent/tool-runner';
import { TestRunner, expect } from '../../helpers/utils';
import { RingBuffer, LRUCache } from '../../../src/core/ring-buffer';
import { Counter, Gauge, Histogram, Timer, MetricsRegistry } from '../../../src/core/metrics';
import { withRetry, CircuitBreaker } from '../../../src/core/retry';
import { ok, err, isOk, isErr, unwrap, unwrapOr, tryCatch, ToolError, ModelError } from '../../../src/core/errors/index';

const ringBufferRunner = new TestRunner('RingBuffer');

ringBufferRunner
  .test('基本 push 和 get 操作', () => {
    const buffer = new RingBuffer<number>(3);
    buffer.push(1);
    buffer.push(2);
    buffer.push(3);

    expect.toEqual(buffer.size, 3);
    expect.toEqual(buffer.get(0), 1);
    expect.toEqual(buffer.get(1), 2);
    expect.toEqual(buffer.get(2), 3);
  })

  .test('超出容量时覆盖最旧元素', () => {
    const buffer = new RingBuffer<number>(3);
    buffer.push(1);
    buffer.push(2);
    buffer.push(3);
    const evicted = buffer.push(4);

    expect.toEqual(evicted, 1);
    expect.toEqual(buffer.size, 3);
    expect.toEqual(buffer.get(0), 2);
    expect.toEqual(buffer.get(1), 3);
    expect.toEqual(buffer.get(2), 4);
  })

  .test('toArray 返回正确顺序', () => {
    const buffer = new RingBuffer<string>(5);
    buffer.push('a');
    buffer.push('b');
    buffer.push('c');

    expect.toDeepEqual(buffer.toArray(), ['a', 'b', 'c']);
  })

  .test('lastN 返回最新的 n 个元素', () => {
    const buffer = new RingBuffer<number>(5);
    for (let i = 1; i <= 5; i++) buffer.push(i);

    expect.toDeepEqual(buffer.lastN(3), [3, 4, 5]);
    expect.toDeepEqual(buffer.lastN(10), [1, 2, 3, 4, 5]);
  })

  .run();

const lruRunner = new TestRunner('LRUCache');

lruRunner
  .test('基本 get 和 set', () => {
    const cache = new LRUCache<string, number>(3);
    cache.set('a', 1);
    cache.set('b', 2);
    cache.set('c', 3);

    expect.toEqual(cache.get('a'), 1);
    expect.toEqual(cache.get('b'), 2);
    expect.toEqual(cache.get('c'), 3);
  })

  .test('超出容量时淘汰最久未使用', () => {
    const cache = new LRUCache<string, number>(3);
    cache.set('a', 1);
    cache.set('b', 2);
    cache.set('c', 3);
    
    // 访问 a，使其变为最近使用
    cache.get('a');
    
    // 添加新元素，应该淘汰 b
    cache.set('d', 4);

    expect.toEqual(cache.has('a'), true);
    expect.toEqual(cache.has('b'), false);
    expect.toEqual(cache.has('c'), true);
    expect.toEqual(cache.has('d'), true);
  })

  .run();

const metricsRunner = new TestRunner('Metrics');

metricsRunner
  .test('Counter 递增', () => {
    const counter = new Counter('test_counter', 'Test counter');
    counter.inc();
    counter.inc(5);

    expect.toEqual(counter.get(), 6);
  })

  .test('Gauge 设置和增减', () => {
    const gauge = new Gauge('test_gauge', 'Test gauge');
    gauge.set(10);
    expect.toEqual(gauge.get(), 10);

    gauge.inc(5);
    expect.toEqual(gauge.get(), 15);

    gauge.dec(3);
    expect.toEqual(gauge.get(), 12);
  })

  .test('Histogram 统计', () => {
    const histogram = new Histogram('test_histogram', 'Test histogram');
    histogram.observe(1);
    histogram.observe(2);
    histogram.observe(3);
    histogram.observe(4);
    histogram.observe(5);

    expect.toEqual(histogram.getCount(), 5);
    expect.toEqual(histogram.getSum(), 15);
    expect.toEqual(histogram.getMean(), 3);
    expect.toEqual(histogram.getMin(), 1);
    expect.toEqual(histogram.getMax(), 5);
  })

  .test('Timer 计时', async () => {
    const timer = new Timer('test_timer', 'Test timer');
    
    const result = await timer.time(async () => {
      await new Promise(resolve => setTimeout(resolve, 10));
      return 'done';
    });

    expect.toEqual(result, 'done');
    expect.toBeGreaterThanOrEqual(timer.getStats().count, 1);
  })

  .test('MetricsRegistry 创建和获取', () => {
    const registry = new MetricsRegistry();
    const counter = registry.createCounter('requests', 'Total requests');
    const gauge = registry.createGauge('connections', 'Active connections');

    counter.inc(10);
    gauge.set(5);

    const all = registry.getAll();
    expect.toEqual(all.counters['requests'], 10);
    expect.toEqual(all.gauges['connections'], 5);
  })

  .run();

const resultRunner = new TestRunner('Result 类型');

resultRunner
  .test('ok 和 err 创建', () => {
    const success = ok(42);
    const failure = err(new Error('failed'));

    expect.toEqual(isOk(success), true);
    expect.toEqual(isErr(success), false);
    expect.toEqual(isOk(failure), false);
    expect.toEqual(isErr(failure), true);
  })

  .test('unwrap 和 unwrapOr', () => {
    const success = ok(42);
    const failure = err(new Error('failed'));

    expect.toEqual(unwrap(success), 42);
    expect.toEqual(unwrapOr(success, 0), 42);
    expect.toEqual(unwrapOr(failure, 0), 0);
  })

  .test('tryCatch 捕获异常', async () => {
    const success = await tryCatch(async () => 42);
    const failure = await tryCatch(async () => {
      throw new Error('oops');
    });

    expect.toEqual(isOk(success), true);
    expect.toEqual(isErr(failure), true);
  })

  .run();

const errorRunner = new TestRunner('错误类型');

errorRunner
  .test('ToolError 创建', () => {
    const error = ToolError.notFound('my_tool');
    expect.toEqual(error.code, 'TOOL_NOT_FOUND');
    expect.toEqual(error.toolName, 'my_tool');
    expect.toEqual(error.category, 'tool');
  })

  .test('ModelError 创建', () => {
    const error = ModelError.rateLimited(5000);
    expect.toEqual(error.code, 'MODEL_RATE_LIMITED');
    expect.toEqual(error.retryable, true);
    expect.toEqual(error.category, 'model');
  })

  .run();

const retryRunner = new TestRunner('Retry 机制');

retryRunner
  .test('成功时不重试', async () => {
    let attempts = 0;
    const result = await withRetry(async () => {
      attempts++;
      return 'success';
    }, { maxAttempts: 3 });

    expect.toEqual(result.success, true);
    expect.toEqual(result.value, 'success');
    expect.toEqual(result.attempts, 1);
  })

  .test('失败后重试', async () => {
    let attempts = 0;
    const result = await withRetry(async () => {
      attempts++;
      if (attempts < 3) {
        const error = new Error('temporary');
        (error as any).retryable = true;
        throw error;
      }
      return 'success';
    }, { maxAttempts: 5, initialDelayMs: 10 });

    expect.toEqual(result.success, true);
    expect.toEqual(result.attempts, 3);
  })

  .test('达到最大重试次数后失败', async () => {
    const result = await withRetry(async () => {
      const error = new Error('always fails');
      (error as any).retryable = true;
      throw error;
    }, { maxAttempts: 2, initialDelayMs: 10 });

    expect.toEqual(result.success, false);
    expect.toEqual(result.attempts, 2);
  })

  .run();

const circuitRunner = new TestRunner('CircuitBreaker');

circuitRunner
  .test('初始状态为 CLOSED', () => {
    const breaker = new CircuitBreaker('test', { failureThreshold: 3, recoveryTimeMs: 100, halfOpenRequests: 1 });
    expect.toEqual(breaker.getState(), 'CLOSED');
  })

  .test('成功执行不改变状态', async () => {
    const breaker = new CircuitBreaker('test', { failureThreshold: 3, recoveryTimeMs: 100, halfOpenRequests: 1 });
    
    await breaker.execute(async () => 'ok');
    await breaker.execute(async () => 'ok');

    expect.toEqual(breaker.getState(), 'CLOSED');
    expect.toEqual(breaker.getStats().successes, 2);
  })

  .test('达到失败阈值后打开断路器', async () => {
    const breaker = new CircuitBreaker('test', { failureThreshold: 2, recoveryTimeMs: 100, halfOpenRequests: 1 });
    
    // 触发两次失败
    try { await breaker.execute(async () => { throw new Error('fail'); }); } catch {}
    try { await breaker.execute(async () => { throw new Error('fail'); }); } catch {}

    expect.toEqual(breaker.getState(), 'OPEN');
  })

  .run();
