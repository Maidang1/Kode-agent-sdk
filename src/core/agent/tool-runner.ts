/**
 * 工具执行器模块
 * 
 * 提供带优先级队列、分组并发和背压机制的工具执行
 */

export type TaskPriority = 'high' | 'normal' | 'low';

export interface QueuedTask<T> {
  id: string;
  priority: TaskPriority;
  group?: string;
  task: () => Promise<T>;
  resolve: (value: T) => void;
  reject: (error: Error) => void;
  createdAt: number;
}

export interface ToolRunnerConfig {
  /** 最大并发数 */
  concurrency: number;
  /** 队列最大长度（背压） */
  maxQueueSize?: number;
  /** 同组任务是否串行执行 */
  serialGroups?: boolean;
}

const PRIORITY_ORDER: Record<TaskPriority, number> = {
  high: 0,
  normal: 1,
  low: 2,
};

/**
 * 增强版工具执行器
 * 
 * 特性：
 * - 优先级队列（高优先级任务先执行）
 * - 分组并发控制（同组任务可串行）
 * - 背压机制（队列满时拒绝新任务）
 */
export class ToolRunner {
  private active = 0;
  private readonly queue: Array<QueuedTask<any>> = [];
  private readonly groupActive = new Map<string, number>();
  private readonly config: Required<ToolRunnerConfig>;

  constructor(config: number | ToolRunnerConfig) {
    if (typeof config === 'number') {
      this.config = {
        concurrency: config,
        maxQueueSize: 1000,
        serialGroups: false,
      };
    } else {
      this.config = {
        concurrency: config.concurrency,
        maxQueueSize: config.maxQueueSize ?? 1000,
        serialGroups: config.serialGroups ?? false,
      };
    }

    if (!Number.isFinite(this.config.concurrency) || this.config.concurrency <= 0) {
      throw new Error('ToolRunner requires a positive concurrency limit');
    }
  }

  /**
   * 基础执行（兼容旧 API）
   */
  run<T>(task: () => Promise<T>): Promise<T> {
    return this.submit({ task });
  }

  /**
   * 提交任务到队列
   */
  submit<T>(options: {
    task: () => Promise<T>;
    priority?: TaskPriority;
    group?: string;
    id?: string;
  }): Promise<T> {
    const { task, priority = 'normal', group, id } = options;

    // 背压检查
    if (this.queue.length >= this.config.maxQueueSize) {
      return Promise.reject(new Error('Task queue is full (backpressure)'));
    }

    return new Promise<T>((resolve, reject) => {
      const queuedTask: QueuedTask<T> = {
        id: id || `task-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
        priority,
        group,
        task,
        resolve,
        reject,
        createdAt: Date.now(),
      };

      // 按优先级插入队列
      this.insertByPriority(queuedTask);
      this.flush();
    });
  }

  /**
   * 清空队列
   */
  clear(): void {
    // 拒绝所有等待中的任务
    for (const task of this.queue) {
      task.reject(new Error('Task queue cleared'));
    }
    this.queue.length = 0;
  }

  /**
   * 获取队列状态
   */
  getStats() {
    return {
      active: this.active,
      queued: this.queue.length,
      maxQueueSize: this.config.maxQueueSize,
      concurrency: this.config.concurrency,
      groupsActive: Object.fromEntries(this.groupActive),
    };
  }

  /**
   * 等待所有任务完成
   */
  async drain(): Promise<void> {
    while (this.active > 0 || this.queue.length > 0) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  }

  private insertByPriority<T>(task: QueuedTask<T>): void {
    const taskOrder = PRIORITY_ORDER[task.priority];

    // 找到第一个优先级更低的任务位置
    let insertIndex = this.queue.length;
    for (let i = 0; i < this.queue.length; i++) {
      if (PRIORITY_ORDER[this.queue[i].priority] > taskOrder) {
        insertIndex = i;
        break;
      }
    }

    this.queue.splice(insertIndex, 0, task);
  }

  private flush(): void {
    while (this.queue.length > 0 && this.active < this.config.concurrency) {
      const task = this.findNextTask();
      if (!task) break;

      this.executeTask(task);
    }
  }

  private findNextTask(): QueuedTask<any> | undefined {
    if (!this.config.serialGroups) {
      return this.queue.shift();
    }

    // 串行分组模式：找到第一个可执行的任务
    for (let i = 0; i < this.queue.length; i++) {
      const task = this.queue[i];
      
      // 无分组或分组当前无活跃任务
      if (!task.group || !this.groupActive.has(task.group) || this.groupActive.get(task.group) === 0) {
        this.queue.splice(i, 1);
        return task;
      }
    }

    return undefined;
  }

  private executeTask<T>(task: QueuedTask<T>): void {
    this.active++;
    
    if (task.group) {
      this.groupActive.set(task.group, (this.groupActive.get(task.group) || 0) + 1);
    }

    task.task()
      .then(task.resolve)
      .catch(task.reject)
      .finally(() => {
        this.active--;
        
        if (task.group) {
          const count = this.groupActive.get(task.group) || 1;
          if (count <= 1) {
            this.groupActive.delete(task.group);
          } else {
            this.groupActive.set(task.group, count - 1);
          }
        }

        this.flush();
      });
  }
}

/**
 * 创建带超时的任务包装器
 */
export function withTaskTimeout<T>(
  task: () => Promise<T>,
  timeoutMs: number,
  taskName?: string
): () => Promise<T> {
  return () => new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Task ${taskName || 'unknown'} timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    task()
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
