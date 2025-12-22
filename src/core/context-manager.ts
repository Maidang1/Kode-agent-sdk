/**
 * Context Manager v3 - 智能上下文压缩
 * 
 * 改进：
 * 1. 基于消息重要性评分
 * 2. 保留关键的 tool_use/tool_result 对
 * 3. 更智能的摘要生成
 */

import { Message, Timeline, ContentBlock } from './types';
import { Store, HistoryWindow, CompressionRecord, RecoveredFile } from '../infra/store';
import { Sandbox } from '../infra/sandbox';

export interface ContextUsage {
  totalTokens: number;
  messageCount: number;
  shouldCompress: boolean;
}

export interface CompressionResult {
  summary: Message;
  removedMessages: Message[];
  retainedMessages: Message[];
  windowId: string;
  compressionId: string;
  ratio: number;
}

export interface ContextManagerOptions {
  maxTokens?: number;
  compressToTokens?: number;
  compressionModel?: string;
  compressionPrompt?: string;
  /** 消息重要性权重配置 */
  importanceWeights?: ImportanceWeights;
}

export interface ImportanceWeights {
  /** 用户消息权重 */
  userMessage: number;
  /** 助手文本消息权重 */
  assistantText: number;
  /** 工具调用权重 */
  toolUse: number;
  /** 工具结果权重 */
  toolResult: number;
  /** 系统消息权重 */
  systemMessage: number;
  /** 错误结果权重（通常更重要） */
  errorResult: number;
}

const DEFAULT_WEIGHTS: ImportanceWeights = {
  userMessage: 1.0,
  assistantText: 0.6,
  toolUse: 0.8,
  toolResult: 0.9,
  systemMessage: 0.5,
  errorResult: 1.2,
};

export interface FilePoolState {
  getAccessedFiles(): Array<{ path: string; mtime: number }>;
}

interface ScoredMessage {
  message: Message;
  index: number;
  score: number;
  tokenCount: number;
  isToolPair: boolean;
  pairedWith?: number;
}

/**
 * ContextManager v3 - 智能上下文管理器
 */
export class ContextManager {
  private readonly maxTokens: number;
  private readonly compressToTokens: number;
  private readonly compressionModel: string;
  private readonly compressionPrompt: string;
  private readonly weights: ImportanceWeights;

  constructor(
    private readonly store: Store,
    private readonly agentId: string,
    opts?: ContextManagerOptions
  ) {
    this.maxTokens = opts?.maxTokens ?? 50_000;
    this.compressToTokens = opts?.compressToTokens ?? 30_000;
    this.compressionModel = opts?.compressionModel ?? 'claude-3-haiku';
    this.compressionPrompt = opts?.compressionPrompt ?? 'Summarize the conversation history concisely';
    this.weights = { ...DEFAULT_WEIGHTS, ...opts?.importanceWeights };
  }

  /**
   * 分析上下文使用情况
   */
  analyze(messages: Message[]): ContextUsage {
    const totalTokens = this.estimateTokens(messages);

    return {
      totalTokens,
      messageCount: messages.length,
      shouldCompress: totalTokens > this.maxTokens,
    };
  }

  /**
   * 智能压缩上下文
   */
  async compress(
    messages: Message[],
    events: Timeline[],
    filePool?: FilePoolState,
    sandbox?: Sandbox
  ): Promise<CompressionResult | undefined> {
    const usage = this.analyze(messages);
    if (!usage.shouldCompress) return undefined;

    const timestamp = Date.now();
    const windowId = `window-${timestamp}`;
    const compressionId = `comp-${timestamp}`;

    // 1. 保存历史窗口
    const window: HistoryWindow = {
      id: windowId,
      messages,
      events,
      stats: {
        messageCount: messages.length,
        tokenCount: usage.totalTokens,
        eventCount: events.length,
      },
      timestamp,
    };
    await this.store.saveHistoryWindow(this.agentId, window);

    // 2. 智能选择保留的消息
    const { retained, removed } = this.selectMessages(messages, this.compressToTokens);

    // 3. 生成智能摘要
    const summaryText = this.generateSmartSummary(removed);
    const summary: Message = {
      role: 'system',
      content: [
        {
          type: 'text',
          text: `<context-summary timestamp="${new Date().toISOString()}" window="${windowId}">\n${summaryText}\n</context-summary>`,
        },
      ],
    };

    // 4. 保存文件快照
    const recoveredPaths: string[] = [];
    if (filePool && sandbox) {
      const accessed = filePool.getAccessedFiles().slice(0, 5);
      for (const { path, mtime } of accessed) {
        recoveredPaths.push(path);
        try {
          const content = await sandbox.fs.read(path);
          const file: RecoveredFile = { path, content, mtime, timestamp };
          await this.store.saveRecoveredFile(this.agentId, file);
        } catch (err) {
          const file: RecoveredFile = {
            path,
            content: `// Failed to read file: ${err instanceof Error ? err.message : String(err)}`,
            mtime,
            timestamp,
          };
          await this.store.saveRecoveredFile(this.agentId, file);
        }
      }
    }

    // 5. 保存压缩记录
    const ratio = retained.length / messages.length;
    const record: CompressionRecord = {
      id: compressionId,
      windowId,
      config: {
        model: this.compressionModel,
        prompt: this.compressionPrompt,
        threshold: this.maxTokens,
      },
      summary: summaryText.slice(0, 500),
      ratio,
      recoveredFiles: recoveredPaths,
      timestamp,
    };
    await this.store.saveCompressionRecord(this.agentId, record);

    return {
      summary,
      removedMessages: removed,
      retainedMessages: retained,
      windowId,
      compressionId,
      ratio,
    };
  }

  /**
   * 智能选择保留的消息
   */
  private selectMessages(
    messages: Message[],
    targetTokens: number
  ): { retained: Message[]; removed: Message[] } {
    // 1. 为每条消息评分
    const scored = this.scoreMessages(messages);

    // 2. 标记工具调用对
    this.markToolPairs(scored);

    // 3. 按重要性排序（保留原始顺序信息）
    const sortedByScore = [...scored].sort((a, b) => b.score - a.score);

    // 4. 选择消息直到达到目标 token 数
    const selectedIndices = new Set<number>();
    let currentTokens = 0;

    // 始终保留最后几条消息（最近的上下文）
    const recentCount = Math.min(5, messages.length);
    for (let i = messages.length - recentCount; i < messages.length; i++) {
      selectedIndices.add(i);
      currentTokens += scored[i].tokenCount;
    }

    // 按重要性添加更多消息
    for (const item of sortedByScore) {
      if (selectedIndices.has(item.index)) continue;
      if (currentTokens + item.tokenCount > targetTokens) continue;

      selectedIndices.add(item.index);
      currentTokens += item.tokenCount;

      // 如果是工具对的一部分，也添加配对消息
      if (item.pairedWith !== undefined && !selectedIndices.has(item.pairedWith)) {
        const paired = scored[item.pairedWith];
        if (currentTokens + paired.tokenCount <= targetTokens) {
          selectedIndices.add(item.pairedWith);
          currentTokens += paired.tokenCount;
        }
      }
    }

    // 5. 按原始顺序分离保留和移除的消息
    const retained: Message[] = [];
    const removed: Message[] = [];

    for (let i = 0; i < messages.length; i++) {
      if (selectedIndices.has(i)) {
        retained.push(messages[i]);
      } else {
        removed.push(messages[i]);
      }
    }

    return { retained, removed };
  }

  /**
   * 为消息评分
   */
  private scoreMessages(messages: Message[]): ScoredMessage[] {
    return messages.map((message, index) => {
      const tokenCount = this.estimateMessageTokens(message);
      let score = 0;

      // 基础权重
      if (message.role === 'user') {
        score = this.weights.userMessage;
      } else if (message.role === 'system') {
        score = this.weights.systemMessage;
      } else if (message.role === 'assistant') {
        const hasToolUse = message.content.some(b => b.type === 'tool_use');
        const hasText = message.content.some(b => b.type === 'text');
        
        if (hasToolUse) {
          score = this.weights.toolUse;
        } else if (hasText) {
          score = this.weights.assistantText;
        }
      }

      // 检查是否包含工具结果
      const hasToolResult = message.content.some(b => b.type === 'tool_result');
      const hasError = message.content.some(b => 
        b.type === 'tool_result' && (b as any).is_error
      );

      if (hasToolResult) {
        score = hasError ? this.weights.errorResult : this.weights.toolResult;
      }

      // 位置加权：越新的消息越重要
      const positionBonus = (index / messages.length) * 0.3;
      score += positionBonus;

      return {
        message,
        index,
        score,
        tokenCount,
        isToolPair: false,
      };
    });
  }

  /**
   * 标记工具调用对
   */
  private markToolPairs(scored: ScoredMessage[]): void {
    const toolUseIds = new Map<string, number>();

    // 第一遍：收集所有 tool_use 的位置
    for (const item of scored) {
      for (const block of item.message.content) {
        if (block.type === 'tool_use') {
          toolUseIds.set(block.id, item.index);
        }
      }
    }

    // 第二遍：匹配 tool_result
    for (const item of scored) {
      for (const block of item.message.content) {
        if (block.type === 'tool_result') {
          const useIndex = toolUseIds.get((block as any).tool_use_id);
          if (useIndex !== undefined) {
            item.isToolPair = true;
            item.pairedWith = useIndex;
            scored[useIndex].isToolPair = true;
            scored[useIndex].pairedWith = item.index;
          }
        }
      }
    }
  }

  /**
   * 生成智能摘要
   */
  private generateSmartSummary(messages: Message[]): string {
    const sections: string[] = [];

    // 按类型分组
    const userMessages: string[] = [];
    const toolCalls: Array<{ name: string; success: boolean; summary: string }> = [];
    const keyDecisions: string[] = [];

    for (const msg of messages) {
      if (msg.role === 'user') {
        const text = this.extractText(msg);
        if (text) userMessages.push(text.slice(0, 100));
      }

      for (const block of msg.content) {
        if (block.type === 'tool_use') {
          toolCalls.push({
            name: block.name,
            success: true,
            summary: this.summarizeToolInput(block.input),
          });
        }
        if (block.type === 'tool_result') {
          const lastTool = toolCalls[toolCalls.length - 1];
          if (lastTool) {
            lastTool.success = !(block as any).is_error;
          }
        }
      }
    }

    // 构建摘要
    if (userMessages.length > 0) {
      sections.push(`## User Requests\n${userMessages.map((m, i) => `${i + 1}. ${m}`).join('\n')}`);
    }

    if (toolCalls.length > 0) {
      const toolSummary = toolCalls.map(t => 
        `- ${t.name}: ${t.success ? '✓' : '✗'} ${t.summary}`
      ).join('\n');
      sections.push(`## Tool Executions\n${toolSummary}`);
    }

    if (keyDecisions.length > 0) {
      sections.push(`## Key Decisions\n${keyDecisions.join('\n')}`);
    }

    return sections.join('\n\n') || 'Previous context compressed.';
  }

  /**
   * 估算消息的 token 数
   */
  private estimateMessageTokens(message: Message): number {
    return message.content.reduce((sum, block) => {
      if (block.type === 'text') {
        return sum + Math.ceil(block.text.length / 4);
      }
      return sum + Math.ceil(JSON.stringify(block).length / 4);
    }, 0);
  }

  /**
   * 估算消息列表的总 token 数
   */
  private estimateTokens(messages: Message[]): number {
    return messages.reduce((sum, msg) => sum + this.estimateMessageTokens(msg), 0);
  }

  /**
   * 提取消息中的文本
   */
  private extractText(message: Message): string {
    return message.content
      .filter((b): b is Extract<ContentBlock, { type: 'text' }> => b.type === 'text')
      .map(b => b.text)
      .join('\n');
  }

  /**
   * 摘要工具输入
   */
  private summarizeToolInput(input: any): string {
    if (!input) return '';
    
    const str = typeof input === 'string' ? input : JSON.stringify(input);
    return str.length > 50 ? str.slice(0, 50) + '...' : str;
  }

  /**
   * 恢复历史窗口
   */
  async loadHistory(): Promise<HistoryWindow[]> {
    return await this.store.loadHistoryWindows(this.agentId);
  }

  /**
   * 加载压缩记录
   */
  async loadCompressions(): Promise<CompressionRecord[]> {
    return await this.store.loadCompressionRecords(this.agentId);
  }

  /**
   * 加载恢复的文件
   */
  async loadRecoveredFiles(): Promise<RecoveredFile[]> {
    return await this.store.loadRecoveredFiles(this.agentId);
  }
}
