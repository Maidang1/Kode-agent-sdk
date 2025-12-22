/**
 * 统一工具定义 API
 * 
 * 合并 define.ts 和 tool.ts 的功能，提供单一入口
 */

import { z, ZodType } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { globalToolRegistry, ToolInstance, ToolDescriptor } from './registry';
import { ToolContext } from '../core/types';
import { Hooks } from '../core/hooks';

// ============================================================================
// 类型定义
// ============================================================================

/**
 * 工具上下文增强接口
 */
export interface EnhancedToolContext extends ToolContext {
  /** 发射自定义事件 */
  emit(eventType: string, data?: any): void;
}

/**
 * 工具属性
 */
export interface ToolAttributes {
  /** 工具是否为只读 */
  readonly?: boolean;
  /** 工具是否无副作用 */
  noEffect?: boolean;
  /** 是否可缓存 */
  cacheable?: boolean;
  /** 缓存 TTL（毫秒） */
  cacheTTL?: number;
  /** 超时时间（毫秒） */
  timeout?: number;
  /** 是否支持并发 */
  concurrent?: boolean;
  /** 版本号 */
  version?: string;
  /** 标签 */
  tags?: string[];
}

/**
 * 参数定义（简化版）
 */
export interface ParamDef {
  type: 'string' | 'number' | 'boolean' | 'object' | 'array';
  description?: string;
  required?: boolean;
  default?: any;
  enum?: any[];
  items?: ParamDef;
  properties?: Record<string, ParamDef>;
}

/**
 * 工具定义选项
 */
export interface ToolOptions<TArgs = any, TResult = any> {
  /** 工具名称 */
  name: string;
  /** 工具描述 */
  description: string;
  /** 
   * 参数定义方式（三选一）：
   * 1. params - 简化的参数定义
   * 2. schema - Zod schema
   * 3. inputSchema - 原始 JSON Schema
   */
  params?: Record<string, ParamDef>;
  schema?: ZodType<TArgs>;
  inputSchema?: any;
  /** 工具属性 */
  attributes?: ToolAttributes;
  /** 使用说明 */
  prompt?: string;
  /** 生命周期钩子 */
  hooks?: Hooks;
  /** 执行函数 */
  execute: (args: TArgs, ctx: EnhancedToolContext) => Promise<TResult> | TResult;
}

// ============================================================================
// Schema 生成
// ============================================================================

/**
 * 从简化参数定义生成 JSON Schema
 */
function generateSchemaFromParams(params?: Record<string, ParamDef>): any {
  if (!params) {
    return { type: 'object', properties: {} };
  }

  const properties: Record<string, any> = {};
  const required: string[] = [];

  for (const [key, def] of Object.entries(params)) {
    const prop: any = { type: def.type };

    if (def.description) prop.description = def.description;
    if (def.enum) prop.enum = def.enum;
    if (def.default !== undefined) prop.default = def.default;

    if (def.type === 'array' && def.items) {
      prop.items = generateSchemaProp(def.items);
    }

    if (def.type === 'object' && def.properties) {
      const nested = generateSchemaFromParams(def.properties);
      prop.properties = nested.properties;
      if (nested.required?.length > 0) {
        prop.required = nested.required;
      }
    }

    properties[key] = prop;

    if (def.required !== false) {
      required.push(key);
    }
  }

  return {
    type: 'object',
    properties,
    ...(required.length > 0 ? { required } : {}),
  };
}

function generateSchemaProp(def: ParamDef): any {
  const prop: any = { type: def.type };
  if (def.description) prop.description = def.description;
  if (def.enum) prop.enum = def.enum;

  if (def.type === 'array' && def.items) {
    prop.items = generateSchemaProp(def.items);
  }

  if (def.type === 'object' && def.properties) {
    const nested = generateSchemaFromParams(def.properties);
    prop.properties = nested.properties;
    if (nested.required?.length > 0) {
      prop.required = nested.required;
    }
  }

  return prop;
}

// ============================================================================
// 核心 API
// ============================================================================

/**
 * 创建工具实例
 * 
 * @example
 * ```ts
 * // 方式 1: 简化参数定义
 * const greet = createTool({
 *   name: 'greet',
 *   description: 'Greet a person',
 *   params: {
 *     name: { type: 'string', description: 'Person name' },
 *     formal: { type: 'boolean', required: false }
 *   },
 *   execute: async (args) => `Hello, ${args.name}!`
 * });
 * 
 * // 方式 2: Zod schema
 * const add = createTool({
 *   name: 'add',
 *   description: 'Add two numbers',
 *   schema: z.object({
 *     a: z.number(),
 *     b: z.number()
 *   }),
 *   execute: async (args) => args.a + args.b
 * });
 * 
 * // 方式 3: 原始 JSON Schema
 * const multiply = createTool({
 *   name: 'multiply',
 *   description: 'Multiply numbers',
 *   inputSchema: {
 *     type: 'object',
 *     properties: { a: { type: 'number' }, b: { type: 'number' } },
 *     required: ['a', 'b']
 *   },
 *   execute: async (args) => args.a * args.b
 * });
 * ```
 */
export function createTool<TArgs = any, TResult = any>(
  options: ToolOptions<TArgs, TResult>
): ToolInstance {
  const { name, description, params, schema, inputSchema, attributes, prompt, hooks, execute } = options;

  // 确定 input_schema
  let finalSchema: any;
  let zodSchema: any = undefined;

  if (inputSchema) {
    finalSchema = inputSchema;
  } else if (schema) {
    zodSchema = schema;
    // 使用 any 避免 zod 类型推断问题
    finalSchema = zodToJsonSchema(schema as any, { target: 'openApi3', $refStrategy: 'none' });
  } else if (params) {
    finalSchema = generateSchemaFromParams(params);
  } else {
    finalSchema = { type: 'object', properties: {} };
  }

  const toolInstance: ToolInstance = {
    name,
    description,
    input_schema: finalSchema,
    prompt,
    hooks,

    async exec(args: any, ctx: ToolContext): Promise<any> {
      try {
        // Zod 验证
        if (zodSchema) {
          const parseResult = zodSchema.safeParse(args);
          if (!parseResult.success) {
            return {
              ok: false,
              error: `Invalid parameters: ${parseResult.error.message}`,
              _validationError: true,
            };
          }
          args = parseResult.data;
        }

        // 增强上下文
        const enhancedCtx: EnhancedToolContext = {
          ...ctx,
          emit(eventType: string, data?: any) {
            ctx.agent?.events?.emitMonitor({
              type: 'tool_custom_event' as any,
              toolName: name,
              eventType,
              data,
              timestamp: Date.now(),
            } as any);
          },
        };

        // 执行工具
        const result = await execute(args, enhancedCtx);

        // 检查返回值
        if (result && typeof result === 'object' && 'ok' in result && (result as any).ok === false) {
          return result;
        }

        return result;
      } catch (error: any) {
        return {
          ok: false,
          error: error?.message || String(error),
          _thrownError: true,
        };
      }
    },

    toDescriptor(): ToolDescriptor {
      return {
        source: 'registered',
        name,
        registryId: name,
        metadata: {
          version: attributes?.version,
          tags: attributes?.tags,
          cacheable: attributes?.cacheable,
          cacheTTL: attributes?.cacheTTL,
          timeout: attributes?.timeout,
          concurrent: attributes?.concurrent,
          access: attributes?.readonly ? 'read' : 'write',
          mutates: !attributes?.readonly,
          safe: attributes?.noEffect,
          prompt,
        },
      };
    },
  };

  // 自动注册
  globalToolRegistry.register(name, () => toolInstance);

  return toolInstance;
}

/**
 * 批量创建工具
 */
export function createTools(definitions: ToolOptions[]): ToolInstance[] {
  return definitions.map(def => createTool(def));
}

// ============================================================================
// 快捷方式
// ============================================================================

/**
 * 快速创建只读工具
 */
export function createReadOnlyTool<TArgs = any, TResult = any>(
  options: Omit<ToolOptions<TArgs, TResult>, 'attributes'> & { attributes?: Omit<ToolAttributes, 'readonly' | 'noEffect'> }
): ToolInstance {
  return createTool({
    ...options,
    attributes: {
      ...(options.attributes || {}),
      readonly: true,
      noEffect: true,
    },
  } as ToolOptions<TArgs, TResult>);
}

/**
 * 快速创建带 Zod schema 的工具
 */
export function createTypedTool<TArgs, TResult = any>(
  name: string,
  description: string,
  schema: ZodType<TArgs>,
  execute: (args: TArgs, ctx: EnhancedToolContext) => Promise<TResult> | TResult,
  options?: Partial<Omit<ToolOptions<TArgs, TResult>, 'name' | 'description' | 'schema' | 'execute'>>
): ToolInstance {
  return createTool({
    name,
    description,
    schema: schema as any,
    execute,
    ...options,
  } as ToolOptions<TArgs, TResult>);
}

// ============================================================================
// 装饰器支持（实验性）
// ============================================================================

const toolConfigs = new WeakMap<any, Map<string, ToolOptions>>();

/**
 * 工具方法装饰器
 */
export function Tool(config: Omit<ToolOptions, 'name' | 'execute'>) {
  return function (
    target: any,
    propertyKey: string,
    descriptor: PropertyDescriptor
  ) {
    const originalMethod = descriptor.value;

    let configs = toolConfigs.get(target.constructor);
    if (!configs) {
      configs = new Map();
      toolConfigs.set(target.constructor, configs);
    }

    configs.set(propertyKey, {
      ...config,
      name: propertyKey,
      execute: originalMethod,
    });
  };
}

/**
 * 从装饰器类提取工具
 */
export function extractToolsFromClass(instance: any): ToolInstance[] {
  const configs = toolConfigs.get(instance.constructor);
  if (!configs) return [];

  const tools: ToolInstance[] = [];
  for (const [methodName, config] of configs) {
    tools.push(
      createTool({
        ...config,
        execute: config.execute.bind(instance),
      })
    );
  }

  return tools;
}

// ============================================================================
// 导出兼容性别名
// ============================================================================

/** @deprecated 使用 createTool 代替 */
export const defineTool = createTool;

/** @deprecated 使用 createTools 代替 */
export const defineTools = createTools;

/** @deprecated 使用 createTool 代替 */
export const tool = createTool;

/** @deprecated 使用 createTools 代替 */
export const tools = createTools;
