/**
 * Hooks 模块 - 生命周期钩子管理
 * 
 * 提供类型安全的钩子定义和执行
 */

import { ToolCall, ToolOutcome, HookDecision, PostHookResult, ToolContext, Message, Bookmark } from './types';
import { ModelResponse } from '../infra/provider';

// ============================================================================
// 类型定义
// ============================================================================

/**
 * 模型请求上下文
 */
export interface PreModelRequest {
  messages: Message[];
  tools?: any[];
  system?: string;
  maxTokens?: number;
  temperature?: number;
}

/**
 * 消息变更快照
 */
export interface MessagesSnapshot {
  agentId: string;
  messages: Array<{
    role: string;
    content: any[];
  }>;
  lastBookmark?: Bookmark;
}

/**
 * 钩子定义接口
 */
export interface Hooks {
  /** 工具执行前钩子 */
  preToolUse?: (call: ToolCall, ctx: ToolContext) => HookDecision | Promise<HookDecision>;
  /** 工具执行后钩子 */
  postToolUse?: (outcome: ToolOutcome, ctx: ToolContext) => PostHookResult | Promise<PostHookResult>;
  /** 模型调用前钩子 */
  preModel?: (request: PreModelRequest) => void | Promise<void>;
  /** 模型调用后钩子 */
  postModel?: (response: ModelResponse) => void | Promise<void>;
  /** 消息变更钩子 */
  messagesChanged?: (snapshot: MessagesSnapshot) => void | Promise<void>;
}

/**
 * 已注册钩子信息
 */
export interface RegisteredHook {
  origin: 'agent' | 'toolTune';
  names: Array<'preToolUse' | 'postToolUse' | 'preModel' | 'postModel' | 'messagesChanged'>;
}

// ============================================================================
// HookManager 实现
// ============================================================================

/**
 * 钩子管理器
 */
export class HookManager {
  private hooks: Array<{ hooks: Hooks; origin: 'agent' | 'toolTune' }> = [];

  /**
   * 注册钩子
   */
  register(hooks: Hooks, origin: 'agent' | 'toolTune' = 'agent'): void {
    this.hooks.push({ hooks, origin });
  }

  /**
   * 取消注册钩子
   */
  unregister(hooks: Hooks): boolean {
    const index = this.hooks.findIndex(h => h.hooks === hooks);
    if (index !== -1) {
      this.hooks.splice(index, 1);
      return true;
    }
    return false;
  }

  /**
   * 获取已注册的钩子信息
   */
  getRegistered(): ReadonlyArray<RegisteredHook> {
    return this.hooks.map(({ hooks, origin }) => ({
      origin,
      names: [
        hooks.preToolUse && 'preToolUse',
        hooks.postToolUse && 'postToolUse',
        hooks.preModel && 'preModel',
        hooks.postModel && 'postModel',
        hooks.messagesChanged && 'messagesChanged',
      ].filter(Boolean) as RegisteredHook['names'],
    }));
  }

  /**
   * 清空所有钩子
   */
  clear(): void {
    this.hooks = [];
  }

  /**
   * 执行 preToolUse 钩子
   */
  async runPreToolUse(call: ToolCall, ctx: ToolContext): Promise<HookDecision> {
    for (const { hooks } of this.hooks) {
      if (hooks.preToolUse) {
        try {
          const result = await hooks.preToolUse(call, ctx);
          if (result) return result;
        } catch (error) {
          console.error('[HookManager] preToolUse hook error:', error);
          // 钩子错误不应阻止工具执行
        }
      }
    }
    return undefined;
  }

  /**
   * 执行 postToolUse 钩子
   */
  async runPostToolUse(outcome: ToolOutcome, ctx: ToolContext): Promise<ToolOutcome> {
    let current = outcome;

    for (const { hooks } of this.hooks) {
      if (hooks.postToolUse) {
        try {
          const result = await hooks.postToolUse(current, ctx);
          if (result && typeof result === 'object') {
            if ('replace' in result) {
              current = result.replace;
            } else if ('update' in result) {
              current = { ...current, ...result.update };
            }
          }
        } catch (error) {
          console.error('[HookManager] postToolUse hook error:', error);
        }
      }
    }

    return current;
  }

  /**
   * 执行 preModel 钩子
   */
  async runPreModel(request: PreModelRequest): Promise<void> {
    for (const { hooks } of this.hooks) {
      if (hooks.preModel) {
        try {
          await hooks.preModel(request);
        } catch (error) {
          console.error('[HookManager] preModel hook error:', error);
        }
      }
    }
  }

  /**
   * 执行 postModel 钩子
   */
  async runPostModel(response: ModelResponse): Promise<void> {
    for (const { hooks } of this.hooks) {
      if (hooks.postModel) {
        try {
          await hooks.postModel(response);
        } catch (error) {
          console.error('[HookManager] postModel hook error:', error);
        }
      }
    }
  }

  /**
   * 执行 messagesChanged 钩子
   */
  async runMessagesChanged(snapshot: MessagesSnapshot): Promise<void> {
    for (const { hooks } of this.hooks) {
      if (hooks.messagesChanged) {
        try {
          await hooks.messagesChanged(snapshot);
        } catch (error) {
          console.error('[HookManager] messagesChanged hook error:', error);
        }
      }
    }
  }
}

// ============================================================================
// 钩子工具函数
// ============================================================================

/**
 * 创建工具过滤钩子
 */
export function createToolFilter(
  filter: (call: ToolCall) => boolean,
  action: 'deny' | 'ask',
  reason?: string
): Hooks {
  return {
    preToolUse: (call) => {
      if (filter(call)) {
        return action === 'deny'
          ? { decision: 'deny', reason }
          : { decision: 'ask', meta: { reason } };
      }
      return undefined;
    },
  };
}

/**
 * 创建工具结果转换钩子
 */
export function createResultTransformer(
  transform: (outcome: ToolOutcome) => ToolOutcome | undefined
): Hooks {
  return {
    postToolUse: (outcome) => {
      const transformed = transform(outcome);
      return transformed ? { replace: transformed } : undefined;
    },
  };
}

/**
 * 创建日志钩子
 */
export function createLoggingHooks(
  logger: {
    log: (message: string, data?: any) => void;
    error?: (message: string, data?: any) => void;
  }
): Hooks {
  return {
    preToolUse: (call) => {
      logger.log(`[Tool] Starting: ${call.name}`, { id: call.id, args: call.args });
      return undefined;
    },
    postToolUse: (outcome) => {
      if (outcome.ok) {
        logger.log(`[Tool] Completed: ${outcome.name}`, { id: outcome.id, durationMs: outcome.durationMs });
      } else {
        (logger.error || logger.log)(`[Tool] Failed: ${outcome.name}`, { id: outcome.id, content: outcome.content });
      }
      return undefined;
    },
    preModel: (request) => {
      logger.log(`[Model] Request`, { messageCount: request.messages.length, toolCount: request.tools?.length });
    },
    postModel: (response) => {
      logger.log(`[Model] Response`, { usage: response.usage, stopReason: response.stop_reason });
    },
  };
}

/**
 * 组合多个钩子
 */
export function combineHooks(...hooksList: Hooks[]): Hooks {
  return {
    preToolUse: async (call, ctx) => {
      for (const hooks of hooksList) {
        if (hooks.preToolUse) {
          const result = await hooks.preToolUse(call, ctx);
          if (result) return result;
        }
      }
      return undefined;
    },
    postToolUse: async (outcome, ctx) => {
      let current = outcome;
      for (const hooks of hooksList) {
        if (hooks.postToolUse) {
          const result = await hooks.postToolUse(current, ctx);
          if (result && typeof result === 'object') {
            if ('replace' in result) {
              current = result.replace;
            } else if ('update' in result) {
              current = { ...current, ...result.update };
            }
          }
        }
      }
      return { replace: current };
    },
    preModel: async (request) => {
      for (const hooks of hooksList) {
        if (hooks.preModel) {
          await hooks.preModel(request);
        }
      }
    },
    postModel: async (response) => {
      for (const hooks of hooksList) {
        if (hooks.postModel) {
          await hooks.postModel(response);
        }
      }
    },
    messagesChanged: async (snapshot) => {
      for (const hooks of hooksList) {
        if (hooks.messagesChanged) {
          await hooks.messagesChanged(snapshot);
        }
      }
    },
  };
}
