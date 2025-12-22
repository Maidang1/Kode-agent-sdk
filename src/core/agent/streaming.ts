/**
 * Agent 流式处理模块
 * 
 * 负责处理模型流式响应和事件发射
 */

import { ContentBlock, Message } from '../types';
import { EventBus } from '../events';
import { ModelStreamChunk } from '../../infra/provider';

export interface StreamingContext {
  stepCount: number;
  exposeThinking: boolean;
  events: EventBus;
}

export interface StreamingResult {
  assistantBlocks: ContentBlock[];
  toolBlocks: ContentBlock[];
}

/**
 * 流式响应处理器
 */
export class StreamProcessor {
  private assistantBlocks: ContentBlock[] = [];
  private currentBlockIndex = -1;
  private currentToolBuffer = '';
  private textBuffers = new Map<number, string>();

  constructor(private readonly ctx: StreamingContext) {}

  /**
   * 开始流式处理
   */
  start(): void {
    if (this.ctx.exposeThinking) {
      this.ctx.events.emitProgress({
        channel: 'progress',
        type: 'think_chunk_start',
        step: this.ctx.stepCount,
      });
    }
  }

  /**
   * 处理单个流式块
   */
  processChunk(chunk: ModelStreamChunk): void {
    switch (chunk.type) {
      case 'content_block_start':
        this.handleBlockStart(chunk);
        break;
      case 'content_block_delta':
        this.handleBlockDelta(chunk);
        break;
      case 'content_block_stop':
        this.handleBlockStop();
        break;
      case 'message_delta':
        this.handleMessageDelta(chunk);
        break;
    }
  }

  /**
   * 结束流式处理
   */
  finish(): StreamingResult {
    if (this.ctx.exposeThinking) {
      this.ctx.events.emitProgress({
        channel: 'progress',
        type: 'think_chunk_end',
        step: this.ctx.stepCount,
      });
    }

    const toolBlocks = this.assistantBlocks.filter(block => block.type === 'tool_use');

    return {
      assistantBlocks: this.assistantBlocks,
      toolBlocks,
    };
  }

  private handleBlockStart(chunk: ModelStreamChunk): void {
    if (chunk.content_block?.type === 'text') {
      this.currentBlockIndex = chunk.index ?? 0;
      this.assistantBlocks[this.currentBlockIndex] = { type: 'text', text: '' };
      this.ctx.events.emitProgress({
        channel: 'progress',
        type: 'text_chunk_start',
        step: this.ctx.stepCount,
      });
    } else if (chunk.content_block?.type === 'tool_use') {
      this.currentBlockIndex = chunk.index ?? 0;
      this.currentToolBuffer = '';
      this.assistantBlocks[this.currentBlockIndex] = {
        type: 'tool_use',
        id: (chunk.content_block as any).id,
        name: (chunk.content_block as any).name,
        input: {},
      };
    }
  }

  private handleBlockDelta(chunk: ModelStreamChunk): void {
    if (chunk.delta?.type === 'text_delta') {
      const text = chunk.delta.text ?? '';
      const existing = this.textBuffers.get(this.currentBlockIndex) ?? '';
      this.textBuffers.set(this.currentBlockIndex, existing + text);

      if (this.assistantBlocks[this.currentBlockIndex]?.type === 'text') {
        (this.assistantBlocks[this.currentBlockIndex] as any).text = existing + text;
      }

      this.ctx.events.emitProgress({
        channel: 'progress',
        type: 'text_chunk',
        step: this.ctx.stepCount,
        delta: text,
      });
    } else if (chunk.delta?.type === 'input_json_delta') {
      this.currentToolBuffer += chunk.delta.partial_json ?? '';
      try {
        const parsed = JSON.parse(this.currentToolBuffer);
        if (this.assistantBlocks[this.currentBlockIndex]?.type === 'tool_use') {
          (this.assistantBlocks[this.currentBlockIndex] as any).input = parsed;
        }
      } catch {
        // continue buffering
      }
    }
  }

  private handleBlockStop(): void {
    if (this.assistantBlocks[this.currentBlockIndex]?.type === 'text') {
      const fullText = this.textBuffers.get(this.currentBlockIndex) ?? '';
      this.ctx.events.emitProgress({
        channel: 'progress',
        type: 'text_chunk_end',
        step: this.ctx.stepCount,
        text: fullText,
      });
    }
    this.currentBlockIndex = -1;
    this.currentToolBuffer = '';
  }

  private handleMessageDelta(chunk: ModelStreamChunk): void {
    const inputTokens = (chunk.usage as any)?.input_tokens ?? 0;
    const outputTokens = (chunk.usage as any)?.output_tokens ?? 0;

    if (inputTokens || outputTokens) {
      this.ctx.events.emitMonitor({
        channel: 'monitor',
        type: 'token_usage',
        inputTokens,
        outputTokens,
        totalTokens: inputTokens + outputTokens,
      });
    }
  }
}

/**
 * 从消息中提取最终文本
 */
export function extractFinalText(messages: Message[]): string {
  const lastAssistant = [...messages].reverse().find(msg => msg.role === 'assistant');
  if (!lastAssistant) return '';

  return lastAssistant.content
    .filter((block): block is Extract<ContentBlock, { type: 'text' }> => block.type === 'text')
    .map(block => block.text)
    .join('\n');
}
