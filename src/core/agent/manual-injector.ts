/**
 * 工具手册注入模块
 * 
 * 负责收集工具说明并注入到系统提示中
 */

import { ToolInstance } from '../../tools/registry';
import { EventBus } from '../events';

export interface ToolPrompt {
  name: string;
  prompt: string;
}

/**
 * 工具手册注入器
 */
export class ManualInjector {
  constructor(
    private readonly tools: Map<string, ToolInstance>,
    private readonly events: EventBus
  ) {}

  /**
   * 收集所有工具的使用说明
   */
  collectPrompts(): ToolPrompt[] {
    const prompts: ToolPrompt[] = [];

    for (const tool of this.tools.values()) {
      if (tool.prompt) {
        const promptText = typeof tool.prompt === 'string' ? tool.prompt : undefined;
        if (promptText) {
          prompts.push({
            name: tool.name,
            prompt: promptText,
          });
        }
      }
    }

    return prompts;
  }

  /**
   * 渲染工具手册
   */
  renderManual(prompts: ToolPrompt[]): string {
    if (prompts.length === 0) return '';

    const sections = prompts.map(({ name, prompt }) => {
      return `**${name}**\n${prompt}`;
    });

    return `\n\n### Tools Manual\n\nThe following tools are available for your use. Please read their usage guidance carefully:\n\n${sections.join('\n\n')}`;
  }

  /**
   * 注入工具手册到系统提示
   */
  inject(systemPrompt: string | undefined): string {
    const prompts = this.collectPrompts();
    if (prompts.length === 0) return systemPrompt || '';

    const manual = this.renderManual(prompts);

    // 发出 Monitor 事件
    this.events.emitMonitor({
      channel: 'monitor',
      type: 'tool_manual_updated',
      tools: prompts.map(p => p.name),
      timestamp: Date.now(),
    });

    return (systemPrompt || '') + manual;
  }

  /**
   * 刷新工具手册（移除旧的并重新注入）
   */
  refresh(systemPrompt: string | undefined): string {
    // 移除旧的 Tools Manual 部分
    const manualPattern = /\n\n### Tools Manual\n\n[\s\S]*$/;
    const cleanedPrompt = (systemPrompt || '').replace(manualPattern, '');

    return this.inject(cleanedPrompt);
  }
}

/**
 * 根据错误类型生成建议
 */
export function getErrorRecommendations(errorType: string, toolName: string): string[] {
  switch (errorType) {
    case 'validation':
      return [
        '检查工具参数是否符合schema要求',
        '确认所有必填参数已提供',
        '检查参数类型是否正确',
        '参考工具手册中的参数说明'
      ];
    case 'runtime':
      return [
        '检查系统资源是否可用',
        '确认文件/路径是否存在且有权限',
        '考虑添加错误处理逻辑',
        '可以重试该操作'
      ];
    case 'logical':
      if (toolName.startsWith('fs_')) {
        return [
          '确认文件内容是否符合预期',
          '检查文件是否被外部修改',
          '验证路径和模式是否正确',
          '可以先用 fs_read 确认文件状态'
        ];
      } else if (toolName.startsWith('bash_')) {
        return [
          '检查命令语法是否正确',
          '确认命令在沙箱环境中可执行',
          '查看stderr输出了解详细错误',
          '考虑调整超时时间或拆分命令'
        ];
      } else {
        return [
          '检查工具逻辑是否符合预期',
          '验证输入数据的完整性',
          '考虑重试或使用替代方案',
          '查看错误详情调整策略'
        ];
      }
    default:
      return [
        '查看错误信息调整输入',
        '考虑使用替代工具',
        '必要时寻求人工协助'
      ];
  }
}
