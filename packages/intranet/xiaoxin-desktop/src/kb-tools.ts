/**
 * Registers company knowledge base tools (`xiaoxin_kb_spaces`, `xiaoxin_kb_search`) on `ctx.tools`,
 * routing all requests through the local `127.0.0.1:18935/api/open/v1/kb/*` loopback bridge.
 */

import type { Context } from '@deepseek-ai/cordis'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-tools'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function callKbGateway(
  url: string,
  init: RequestInit,
  fetcher: typeof fetch,
): Promise<{ readonly ok: boolean; readonly status: number; readonly data: JsonValue }> {
  const response = await fetcher(url, init)
  const text = await response.text()
  let parsed: JsonValue = text
  try {
    parsed = JSON.parse(text) as JsonValue
  } catch {
    parsed = text
  }
  return { ok: response.ok, status: response.status, data: parsed }
}

/**
 * Create the two Xiaoxin enterprise KB tool definitions backed by the local loopback bridge.
 * @param getOpenApiBaseUrl - resolver returning the live loopback `/api/open/v1` base URL.
 * @param fetcher - optional fetch implementation override for unit tests.
 * @returns `[xiaoxin_kb_spaces, xiaoxin_kb_search]` tool definitions.
 */
export function createXiaoxinKbTools(
  getOpenApiBaseUrl: () => string,
  fetcher: typeof fetch = fetch,
): readonly ToolDefinition[] {
  const kbSpacesTool: ToolDefinition = {
    name: 'xiaoxin_kb_spaces',
    description: '列出当前内网环境可用的企业公共知识库空间清单（经本机 127.0.0.1 回环开放网关访问）。',
    parameters: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          status: { type: 'number' },
          data: {},
        },
        required: ['ok', 'status', 'data'],
      },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    },
    isConcurrencySafe: () => true,
    async execute(_args, exec) {
      const endpoint = `${getOpenApiBaseUrl().replace(/\/+$/u, '')}/kb/spaces`
      return callKbGateway(endpoint, { method: 'GET', signal: exec.signal }, fetcher)
    },
  }

  const kbSearchTool: ToolDefinition = {
    name: 'xiaoxin_kb_search',
    description: '在企业公共知识库中按关键词语义检索规章制度、标准规范与案例片段（经本机 127.0.0.1 回环开放网关访问）。',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '检索关键词或问题陈述' },
        space_id: { type: 'string', description: '可选：限定知识库空间 ID' },
        top_k: { type: 'number', description: '可选：返回片段数量（默认 6，最大 20）' },
      },
      required: ['query'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          status: { type: 'number' },
          data: {},
        },
        required: ['ok', 'status', 'data'],
      },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const input = isRecord(args) ? args : {}
      const query = typeof input.query === 'string' ? input.query.trim() : ''
      if (query === '') {
        return { ok: false, status: 400, data: { error: 'query 不能为空' } }
      }
      const topK = typeof input.top_k === 'number' && Number.isFinite(input.top_k)
        ? Math.max(1, Math.min(20, Math.round(input.top_k)))
        : 6
      const endpoint = `${getOpenApiBaseUrl().replace(/\/+$/u, '')}/kb/search`
      return callKbGateway(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          query,
          top_k: topK,
          ...(typeof input.space_id === 'string' && input.space_id.trim() !== '' ? { space_id: input.space_id.trim() } : {}),
        }),
        signal: exec.signal,
      }, fetcher)
    },
  }

  return [kbSpacesTool, kbSearchTool]
}

/**
 * Register Xiaoxin enterprise KB tools on `ctx.tools` when available.
 * @param ctx - Host Cordis context.
 * @param getOpenApiBaseUrl - resolver returning the live loopback `/api/open/v1` base URL.
 * @returns disposer unregistering both tools.
 */
export function registerXiaoxinKbTools(
  ctx: Context,
  getOpenApiBaseUrl: () => string,
): () => void {
  const tools = ctx.get('tools')
  if (tools === undefined) return () => {}
  const disposers = createXiaoxinKbTools(getOpenApiBaseUrl).map(definition => tools.register(definition))
  return () => {
    for (const dispose of disposers) dispose()
  }
}
