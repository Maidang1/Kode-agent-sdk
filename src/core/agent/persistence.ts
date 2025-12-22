/**
 * Agent 持久化模块
 * 
 * 负责消息、工具记录、元信息的持久化
 */

import { Message, Bookmark, ToolCallRecord, AgentInfo, BreakpointState } from '../types';
import { Store } from '../../infra/store';
import { HookManager } from '../hooks';
import { ToolDescriptor } from '../../tools/registry';
import { PermissionConfig, TodoConfig, SubAgentConfig } from '../template';
import { ContextManagerOptions } from '../context-manager';
import { ModelConfig } from '../../infra/provider';

const CONFIG_VERSION = 'v2.7.0';

export interface AgentMetadata {
  agentId: string;
  templateId: string;
  templateVersion?: string;
  sandboxConfig?: any;
  modelConfig?: ModelConfig;
  tools: ToolDescriptor[];
  exposeThinking: boolean;
  permission?: PermissionConfig;
  todo?: TodoConfig;
  subagents?: SubAgentConfig;
  context?: ContextManagerOptions;
  createdAt: string;
  updatedAt: string;
  configVersion: string;
  metadata?: Record<string, any>;
  lineage?: string[];
  breakpoint?: BreakpointState;
}

export interface PersistenceContext {
  agentId: string;
  templateId: string;
  templateVersion?: string;
  sandboxConfig?: any;
  modelConfig?: ModelConfig;
  tools: ToolDescriptor[];
  exposeThinking: boolean;
  permission?: PermissionConfig;
  todoConfig?: TodoConfig;
  subagents?: SubAgentConfig;
  contextOptions?: ContextManagerOptions;
  createdAt: string;
  configMetadata?: Record<string, any>;
  lineage: string[];
  getBreakpoint: () => BreakpointState;
}

/**
 * Agent 持久化管理器
 */
export class PersistenceManager {
  constructor(
    private readonly store: Store,
    private readonly hooks: HookManager
  ) {}

  /**
   * 保存消息历史
   */
  async saveMessages(
    agentId: string,
    messages: Message[],
    lastBookmark?: Bookmark
  ): Promise<void> {
    await this.store.saveMessages(agentId, messages);

    // 触发 hooks
    const snapshot = {
      agentId,
      messages: messages.map(msg => ({
        role: msg.role,
        content: msg.content.map(block => ({ ...block })),
      })),
      lastBookmark,
    };
    await this.hooks.runMessagesChanged(snapshot);
  }

  /**
   * 加载消息历史
   */
  async loadMessages(agentId: string): Promise<Message[]> {
    return await this.store.loadMessages(agentId);
  }

  /**
   * 保存工具调用记录
   */
  async saveToolRecords(agentId: string, records: ToolCallRecord[]): Promise<void> {
    await this.store.saveToolCallRecords(agentId, records);
  }

  /**
   * 加载工具调用记录
   */
  async loadToolRecords(agentId: string): Promise<ToolCallRecord[]> {
    return await this.store.loadToolCallRecords(agentId);
  }

  /**
   * 保存 Agent 元信息
   */
  async saveInfo(ctx: PersistenceContext, messageCount: number, lastSfpIndex: number, lastBookmark?: Bookmark): Promise<void> {
    const metadata: AgentMetadata = {
      agentId: ctx.agentId,
      templateId: ctx.templateId,
      templateVersion: ctx.templateVersion,
      sandboxConfig: ctx.sandboxConfig,
      modelConfig: ctx.modelConfig,
      tools: ctx.tools,
      exposeThinking: ctx.exposeThinking,
      permission: ctx.permission,
      todo: ctx.todoConfig,
      subagents: ctx.subagents,
      context: ctx.contextOptions,
      createdAt: ctx.createdAt,
      updatedAt: new Date().toISOString(),
      configVersion: CONFIG_VERSION,
      metadata: ctx.configMetadata,
      lineage: ctx.lineage,
      breakpoint: ctx.getBreakpoint(),
    };

    const info: AgentInfo = {
      agentId: ctx.agentId,
      templateId: ctx.templateId,
      createdAt: ctx.createdAt,
      lineage: ctx.lineage,
      configVersion: CONFIG_VERSION,
      messageCount,
      lastSfpIndex,
      lastBookmark,
    };

    (info as any).metadata = metadata;
    await this.store.saveInfo(ctx.agentId, info);
  }

  /**
   * 加载 Agent 元信息
   */
  async loadInfo(agentId: string): Promise<AgentInfo | undefined> {
    return await this.store.loadInfo(agentId);
  }

  /**
   * 检查 Agent 是否存在
   */
  async exists(agentId: string): Promise<boolean> {
    return await this.store.exists(agentId);
  }
}

/**
 * 工具记录规范化
 */
export function normalizeToolRecord(record: ToolCallRecord): ToolCallRecord {
  const timestamp = record.updatedAt ?? record.createdAt ?? Date.now();
  const auditTrail = record.auditTrail && record.auditTrail.length > 0
    ? record.auditTrail.map(entry => ({ ...entry }))
    : [{ state: record.state, timestamp }];
  return { ...record, auditTrail };
}
