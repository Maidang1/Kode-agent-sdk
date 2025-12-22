/**
 * 环形缓冲区实现
 * 
 * 用于固定大小的事件历史存储，避免内存无限增长
 */

export class RingBuffer<T> {
  private buffer: Array<T | undefined>;
  private head = 0;
  private tail = 0;
  private _size = 0;

  constructor(private readonly capacity: number) {
    if (capacity <= 0) {
      throw new Error('RingBuffer capacity must be positive');
    }
    this.buffer = new Array(capacity);
  }

  /**
   * 添加元素到缓冲区
   * 如果缓冲区已满，会覆盖最旧的元素
   */
  push(item: T): T | undefined {
    let evicted: T | undefined;

    if (this._size === this.capacity) {
      // 缓冲区已满，覆盖最旧的元素
      evicted = this.buffer[this.head];
      this.head = (this.head + 1) % this.capacity;
    } else {
      this._size++;
    }

    this.buffer[this.tail] = item;
    this.tail = (this.tail + 1) % this.capacity;

    return evicted;
  }

  /**
   * 获取最旧的元素（不移除）
   */
  peek(): T | undefined {
    if (this._size === 0) return undefined;
    return this.buffer[this.head];
  }

  /**
   * 移除并返回最旧的元素
   */
  shift(): T | undefined {
    if (this._size === 0) return undefined;

    const item = this.buffer[this.head];
    this.buffer[this.head] = undefined;
    this.head = (this.head + 1) % this.capacity;
    this._size--;

    return item;
  }

  /**
   * 获取指定索引的元素（0 是最旧的）
   */
  get(index: number): T | undefined {
    if (index < 0 || index >= this._size) return undefined;
    const actualIndex = (this.head + index) % this.capacity;
    return this.buffer[actualIndex];
  }

  /**
   * 获取最新的元素
   */
  last(): T | undefined {
    if (this._size === 0) return undefined;
    const lastIndex = (this.tail - 1 + this.capacity) % this.capacity;
    return this.buffer[lastIndex];
  }

  /**
   * 获取最新的 n 个元素
   */
  lastN(n: number): T[] {
    const count = Math.min(n, this._size);
    const result: T[] = [];

    for (let i = 0; i < count; i++) {
      const index = (this.tail - 1 - i + this.capacity) % this.capacity;
      result.unshift(this.buffer[index]!);
    }

    return result;
  }

  /**
   * 当前元素数量
   */
  get size(): number {
    return this._size;
  }

  /**
   * 缓冲区是否为空
   */
  get isEmpty(): boolean {
    return this._size === 0;
  }

  /**
   * 缓冲区是否已满
   */
  get isFull(): boolean {
    return this._size === this.capacity;
  }

  /**
   * 清空缓冲区
   */
  clear(): void {
    this.buffer = new Array(this.capacity);
    this.head = 0;
    this.tail = 0;
    this._size = 0;
  }

  /**
   * 转换为数组（从最旧到最新）
   */
  toArray(): T[] {
    const result: T[] = [];
    for (let i = 0; i < this._size; i++) {
      const index = (this.head + i) % this.capacity;
      result.push(this.buffer[index]!);
    }
    return result;
  }

  /**
   * 过滤元素
   */
  filter(predicate: (item: T, index: number) => boolean): T[] {
    const result: T[] = [];
    for (let i = 0; i < this._size; i++) {
      const index = (this.head + i) % this.capacity;
      const item = this.buffer[index]!;
      if (predicate(item, i)) {
        result.push(item);
      }
    }
    return result;
  }

  /**
   * 查找元素
   */
  find(predicate: (item: T, index: number) => boolean): T | undefined {
    for (let i = 0; i < this._size; i++) {
      const index = (this.head + i) % this.capacity;
      const item = this.buffer[index]!;
      if (predicate(item, i)) {
        return item;
      }
    }
    return undefined;
  }

  /**
   * 遍历元素
   */
  forEach(callback: (item: T, index: number) => void): void {
    for (let i = 0; i < this._size; i++) {
      const index = (this.head + i) % this.capacity;
      callback(this.buffer[index]!, i);
    }
  }

  /**
   * 迭代器支持
   */
  *[Symbol.iterator](): Iterator<T> {
    for (let i = 0; i < this._size; i++) {
      const index = (this.head + i) % this.capacity;
      yield this.buffer[index]!;
    }
  }
}

/**
 * LRU 缓存实现
 */
export class LRUCache<K, V> {
  private cache = new Map<K, V>();

  constructor(private readonly maxSize: number) {
    if (maxSize <= 0) {
      throw new Error('LRUCache maxSize must be positive');
    }
  }

  get(key: K): V | undefined {
    const value = this.cache.get(key);
    if (value !== undefined) {
      // 移到最后（最近使用）
      this.cache.delete(key);
      this.cache.set(key, value);
    }
    return value;
  }

  set(key: K, value: V): void {
    // 如果已存在，先删除
    if (this.cache.has(key)) {
      this.cache.delete(key);
    } else if (this.cache.size >= this.maxSize) {
      // 删除最旧的（第一个）
      const firstKey = this.cache.keys().next().value;
      if (firstKey !== undefined) {
        this.cache.delete(firstKey);
      }
    }
    this.cache.set(key, value);
  }

  has(key: K): boolean {
    return this.cache.has(key);
  }

  delete(key: K): boolean {
    return this.cache.delete(key);
  }

  clear(): void {
    this.cache.clear();
  }

  get size(): number {
    return this.cache.size;
  }

  keys(): IterableIterator<K> {
    return this.cache.keys();
  }

  values(): IterableIterator<V> {
    return this.cache.values();
  }

  entries(): IterableIterator<[K, V]> {
    return this.cache.entries();
  }
}
