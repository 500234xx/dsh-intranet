/** 配置页通过 Host 的 settings RPC 写入 intranet provider，不访问 DeepSeek 账号。 */

import { randomUUID } from 'node:crypto'
import type { ProductEvent } from '@deepseek-ai/dsh-client-product-analytics/types'
import {
  intranetProviderConfig,
  INTRANET_PROVIDER_ID,
  normalizeIntranetSetup,
  readIntranetProvider,
  type IntranetSetupInput,
} from '@deepseek-ai/dsh-app-boot/src/intranet-desktop.ts'

/** 启动时决定是否打开配置页，以及语言和主题。 */
export interface WelcomeState {
  /** 模型名、地址、Key 都已写入。保留旧字段名，调用方不用再看登录态。 */
  readonly hasApiKey: boolean
  readonly loggedIn: false
  readonly writable: true
  readonly localePreference: string | null
  readonly themePreference: 'light' | 'dark' | 'system'
  readonly model: string
  readonly baseURL: string
  readonly authorization: string
}

/** 配置页需要的读取和写入。 */
export interface DesktopWelcomeBackend {
  /** @returns 当前 intranet provider 和界面偏好。 */
  read(): Promise<WelcomeState>
  /** @returns 已保存的界面语言，不请求账号或模型。 */
  readLocalePreference(): Promise<string | null>
  /** 测试替身用来接收启动事件。内网版实现不提供这个方法。 */
  report?(event: ProductEvent): Promise<void>
  /** 测试替身用来打开或关闭上报。内网版实现不提供这个方法。 */
  analyticsEnabled?(): Promise<boolean>
  /**
   * 写入 provider `intranet` 并把它设为默认模型。
   * @param input - 三项原始输入。
   * @returns 安全的写入结果。
   */
  save(input: IntranetSetupInput): Promise<{ ok: boolean; reason?: 'required' | 'base-url' | 'failed' }>
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * 连接本机 Host。每个请求显式带 cookie，不使用 cookie jar。
 * @param hostUrl - 正在运行的 Desktop Host；只用它的 origin。
 * @param cookie - `authenticateWebHost` 返回的 Cookie。
 * @param send - Host 请求的 HTTP 客户端。
 * @returns 配置读写。
 */
export function connectDesktopWelcome(
  hostUrl: string,
  cookie: string,
  send: (input: string, init?: RequestInit) => Promise<Response> = fetch,
): DesktopWelcomeBackend {
  const origin = new URL(hostUrl).origin
  const invoke = async (request: { namespace: string; method: string; args: Record<string, unknown> }): Promise<unknown> => {
    const rpcId = randomUUID()
    const method = `${request.namespace}/${request.method}`
    const response = await send(new URL(`/api/${method}`, origin).href, {
      method: 'POST', redirect: 'error',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ type: 'client-request', rpcId, method, payload: { args: request.args } }),
    })
    if (!response.ok) throw new Error('desktop welcome: Web request failed')
    const envelope: unknown = await response.json()
    if (!record(envelope) || envelope.type !== 'server-response' || envelope.rpcId !== rpcId
      || !record(envelope.result) || envelope.result.ok !== true) {
      throw new Error('desktop welcome: Web RPC failed')
    }
    return envelope.result.value
  }
  const namespacesOf = async (): Promise<{ ns?: unknown; value?: unknown }[]> => {
    const settings = await invoke({ namespace: 'settings', method: 'describe', args: {} })
    if (!record(settings) || !Array.isArray(settings.namespaces)) throw new Error('desktop welcome: missing settings namespaces')
    return settings.namespaces.filter(record)
  }
  const localePreference = (namespaces: readonly { ns?: unknown; value?: unknown }[]): string | null => {
    const locale = namespaces.find(item => item.ns === 'locale')
    if (!record(locale) || !record(locale.value)
      || (locale.value.preference !== undefined && typeof locale.value.preference !== 'string')) {
      throw new Error('desktop welcome: invalid locale preference')
    }
    return locale.value.preference ?? null
  }
  const themePreference = (namespaces: readonly { ns?: unknown; value?: unknown }[]): WelcomeState['themePreference'] => {
    const theme = namespaces.find(item => item.ns === 'ui-theme')
    if (theme === undefined) return 'system'
    const preference = record(theme) && record(theme.value) ? theme.value.preference : undefined
    if (preference === 'light' || preference === 'dark' || preference === 'system') return preference
    console.warn('desktop appearance: invalid Host theme preference; using system appearance')
    return 'system'
  }
  const read = async (): Promise<WelcomeState> => {
    const namespaces = await namespacesOf()
    const intranet = readIntranetProvider(namespaces)
    return {
      hasApiKey: intranet.complete,
      loggedIn: false,
      writable: true,
      localePreference: localePreference(namespaces),
      themePreference: themePreference(namespaces),
      model: intranet.model,
      baseURL: intranet.baseURL,
      authorization: intranet.authorization,
    }
  }
  return {
    read,
    async readLocalePreference() {
      return localePreference(await namespacesOf())
    },
    async save(input) {
      const normalized = normalizeIntranetSetup(input)
      if (!normalized.ok) return { ok: false, reason: normalized.reason }
      try {
        const provider = intranetProviderConfig(normalized.value)
        await invoke({
          namespace: 'settings', method: 'mutate',
          args: { ns: 'llm-pi-ai', ops: [{ op: 'set', path: ['providers', INTRANET_PROVIDER_ID], value: provider }] },
        })
        await invoke({
          namespace: 'settings', method: 'mutate',
          args: {
            ns: 'agent-default-model',
            ops: [
              { op: 'set', path: ['provider'], value: INTRANET_PROVIDER_ID },
              { op: 'set', path: ['model'], value: normalized.value.model },
            ],
          },
        })
        return { ok: true }
      } catch {
        // 失败原因可能含有 Key，界面只显示固定文案。
        return { ok: false, reason: 'failed' }
      }
    },
  }
}
