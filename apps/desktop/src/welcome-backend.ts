/** Native intranet welcome operations using authenticated Host HTTP and RPC APIs. */

import { randomUUID } from 'node:crypto'
import type {
  WelcomeActionResult,
  WelcomeDirectModelInput,
  WelcomeHubInput,
  WelcomeProbeResult,
} from './welcome-api.ts'

const LOCAL_BRIDGE_TOKEN_ENV = 'XIAOXIN_LOCAL_BRIDGE_TOKEN'

/** Metadata needed before the native intranet welcome window or workspace becomes visible. */
export interface WelcomeState {
  /** True when at least one Xiaoxin direct model or connected Web hub is configured. */
  readonly hasConfiguredRoute: boolean
  /** True when at least one native `llm-pi-ai` provider credential is configured. */
  readonly hasApiKey: boolean
  readonly localePreference: string | null
  /** Effective Host theme preference; absent or invalid optional theme settings use system appearance. */
  readonly themePreference: 'light' | 'dark' | 'system'
}

/** Narrow operations available to the native intranet welcome flow. */
export interface DesktopWelcomeBackend {
  /** @returns Intranet route presence, native provider key presence, and shared language/theme preferences. */
  read(): Promise<WelcomeState>
  /** @returns The saved UI language without model provider or intranet route requests. */
  readLocalePreference(): Promise<string | null>
  /**
   * Persist a five-element direct intranet model as the default route via `/api/xiaoxin-desktop/models/upsert`.
   * @param input - user-entered direct intranet model parameters.
   * @returns safe write outcome without credential values.
   */
  saveDirectModel(input: WelcomeDirectModelInput): Promise<WelcomeActionResult>
  /**
   * Probe a direct intranet model endpoint with a minimal `max_tokens=1` request.
   * @param input - user-entered direct intranet model parameters.
   * @returns probe outcome with latency and human-readable status message.
   */
  probeDirectModel(input: WelcomeDirectModelInput): Promise<WelcomeProbeResult>
  /**
   * Save and sync an optional outbound Xiaoxin Web hub connection via `/api/xiaoxin-desktop/hub/save`.
   * @param input - Web hub URL and `ak-*` key.
   * @returns safe write outcome without credential values.
   */
  connectHub(input: WelcomeHubInput): Promise<WelcomeActionResult>
  /**
   * Probe an optional Xiaoxin Web hub outbound and list discovered model tiers.
   * @param input - Web hub URL and `ak-*` key.
   * @returns probe outcome including discovered shared model tiers on success.
   */
  probeHub(input: WelcomeHubInput): Promise<WelcomeProbeResult>
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseProbeResult(payload: unknown): WelcomeProbeResult {
  if (!record(payload)) {
    return { ok: false, latencyMs: 0, message: 'Host returned an invalid probe payload' }
  }
  const ok = payload.ok === true
  const latencyMs = typeof payload.latencyMs === 'number' && Number.isFinite(payload.latencyMs) ? payload.latencyMs : 0
  const message = typeof payload.message === 'string' && payload.message !== ''
    ? payload.message
    : typeof payload.error === 'string' && payload.error !== ''
      ? payload.error
      : ok ? 'OK' : 'Probe failed'
  const status = typeof payload.status === 'number' ? payload.status : undefined
  const models = Array.isArray(payload.models)
    ? payload.models.filter((item): item is string => typeof item === 'string')
    : undefined
  return {
    ok,
    latencyMs,
    message,
    ...(status === undefined ? {} : { status }),
    ...(models === undefined ? {} : { models }),
  }
}

/**
 * Connect the native HTTP client to the Desktop Host; every request sends `cookie` explicitly and uses no cookie jar.
 * @param hostUrl - URL of the running Desktop Host; only its origin is used.
 * @param cookie - Cookie header returned by `authenticateWebHost` for this Host.
 * @param send - HTTP client for Host requests.
 * @returns metadata reads and intranet model/hub setup operations over authenticated Host endpoints.
 */
export function connectDesktopWelcome(
  hostUrl: string,
  cookie: string,
  send: (input: string, init?: RequestInit) => Promise<Response> = fetch,
): DesktopWelcomeBackend {
  const origin = new URL(hostUrl).origin

  const invoke = async (
    request: { namespace: string; method: string; args: Record<string, unknown> },
    signal?: AbortSignal,
  ): Promise<unknown> => {
    const rpcId = randomUUID()
    const method = `${request.namespace}/${request.method}`
    const response = await send(new URL(`/api/${method}`, origin).href, {
      method: 'POST',
      redirect: 'error',
      ...(signal === undefined ? {} : { signal }),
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

  const postXiaoxin = async (path: string, body: Record<string, unknown>): Promise<{ status: number; ok: boolean; payload: unknown }> => {
    const response = await send(new URL(path, origin).href, {
      method: 'POST',
      redirect: 'error',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify(body),
    })
    let payload: unknown = null
    try {
      payload = await response.json()
    } catch {
      payload = null
    }
    return { status: response.status, ok: response.ok, payload }
  }

  const localePreference = (namespaces: unknown[]): string | null => {
    const locale: unknown = namespaces.find((item: unknown) => record(item) && item.ns === 'locale')
    if (locale === undefined) return null
    if (!record(locale) || !record(locale.value)
      || (locale.value.preference !== undefined && typeof locale.value.preference !== 'string')) {
      throw new Error('desktop welcome: invalid locale preference')
    }
    return locale.value.preference ?? null
  }

  const themePreference = (namespaces: unknown[]): WelcomeState['themePreference'] => {
    const theme = namespaces.find(item => record(item) && item.ns === 'ui-theme')
    if (theme === undefined) return 'system'
    const preference = record(theme) && record(theme.value) ? theme.value.preference : undefined
    if (preference === 'light' || preference === 'dark' || preference === 'system') return preference
    console.warn('desktop appearance: invalid Host theme preference; using system appearance')
    return 'system'
  }

  const readHasConfiguredRoute = async (): Promise<boolean> => {
    try {
      const response = await send(new URL('/api/xiaoxin-desktop/config', origin).href, {
        method: 'GET',
        redirect: 'error',
        headers: { cookie },
      })
      if (!response.ok) return false
      const payload: unknown = await response.json()
      return record(payload) && payload.hasConfiguredRoute === true
    } catch {
      return false
    }
  }

  const read = async (): Promise<WelcomeState> => {
    const settings = await invoke({ namespace: 'settings', method: 'describe', args: {} })
    if (!record(settings) || !Array.isArray(settings.namespaces)) {
      throw new Error('desktop welcome: missing settings namespaces')
    }
    const providers = await invoke({ namespace: 'llm', method: 'listConfigurableProviders', args: {} })
    if (!Array.isArray(providers)) throw new Error('desktop welcome: invalid provider directory')
    const namespaces = settings.namespaces
    const refs = providers.flatMap((provider: unknown) => {
      if (!record(provider) || typeof provider.settingsNs !== 'string' || !Array.isArray(provider.settingsPath)) {
        throw new Error('desktop welcome: invalid provider settings address')
      }
      const namespace: unknown = namespaces.find((item: unknown) => record(item) && item.ns === provider.settingsNs)
      let value: unknown = record(namespace) ? namespace.value : undefined
      for (const key of provider.settingsPath as unknown[]) {
        if (typeof key !== 'string') throw new Error('desktop welcome: invalid provider settings path')
        value = record(value) ? value[key] : undefined
      }
      if (!record(value) || typeof value.apiKeyEnv !== 'string') return []
      if (value.apiKeyEnv === LOCAL_BRIDGE_TOKEN_ENV) return []
      return [value.apiKeyEnv]
    })
    const unique = [...new Set(refs)]
    const states: Record<string, unknown> = {}
    // credentials.describe accepts at most 64 references per request.
    for (let offset = 0; offset < unique.length; offset += 64) {
      const batch = await invoke({ namespace: 'credentials', method: 'describe', args: { refs: unique.slice(offset, offset + 64) } })
      if (!record(batch)) throw new Error('desktop welcome: invalid credential metadata')
      Object.assign(states, batch)
    }
    const hasConfiguredRoute = await readHasConfiguredRoute()
    return {
      hasConfiguredRoute,
      hasApiKey: Object.values(states).some(value => record(value) && value.configured === true),
      localePreference: localePreference(namespaces),
      themePreference: themePreference(namespaces),
    }
  }

  return {
    read,
    async readLocalePreference() {
      const settings = await invoke({ namespace: 'settings', method: 'describe', args: {} })
      if (!record(settings) || !Array.isArray(settings.namespaces)) {
        throw new Error('desktop welcome: missing settings namespaces')
      }
      return localePreference(settings.namespaces)
    },
    async saveDirectModel(input) {
      try {
        const { ok, payload } = await postXiaoxin('/api/xiaoxin-desktop/models/upsert', {
          displayName: input.displayName ?? input.modelId,
          modelId: input.modelId,
          protocol: input.protocol,
          urlMode: input.urlMode,
          endpointUrl: input.endpointUrl,
          authMode: input.authMode,
          ...(input.authHeaderName === undefined ? {} : { authHeaderName: input.authHeaderName }),
          ...(input.apiKey === undefined ? {} : { apiKey: input.apiKey }),
          ...(input.extraBody === undefined ? {} : { extraBody: input.extraBody }),
          setAsDefault: true,
        })
        if (ok && record(payload) && payload.ok === true) return { ok: true }
        const error = record(payload) && typeof payload.error === 'string' ? payload.error : undefined
        return error === undefined ? { ok: false } : { ok: false, error }
      } catch {
        return { ok: false }
      }
    },
    async probeDirectModel(input) {
      try {
        const { payload } = await postXiaoxin('/api/xiaoxin-desktop/llm/probe', {
          modelId: input.modelId,
          protocol: input.protocol,
          urlMode: input.urlMode,
          endpointUrl: input.endpointUrl,
          authMode: input.authMode,
          ...(input.authHeaderName === undefined ? {} : { authHeaderName: input.authHeaderName }),
          ...(input.apiKey === undefined ? {} : { apiKey: input.apiKey }),
          ...(input.extraBody === undefined ? {} : { extraBody: input.extraBody }),
        })
        return parseProbeResult(payload)
      } catch {
        return { ok: false, latencyMs: 0, message: 'Host probe request failed' }
      }
    },
    async connectHub(input) {
      try {
        const { ok, payload } = await postXiaoxin('/api/xiaoxin-desktop/hub/save', {
          enabled: true,
          baseUrl: input.baseUrl,
          apiKey: input.apiKey,
          syncModels: true,
          setAsDefault: true,
        })
        if (ok && record(payload) && payload.ok === true) return { ok: true }
        const error = record(payload) && typeof payload.error === 'string' ? payload.error : undefined
        return error === undefined ? { ok: false } : { ok: false, error }
      } catch {
        return { ok: false }
      }
    },
    async probeHub(input) {
      try {
        const { payload } = await postXiaoxin('/api/xiaoxin-desktop/hub/probe', {
          baseUrl: input.baseUrl,
          apiKey: input.apiKey,
        })
        return parseProbeResult(payload)
      } catch {
        return { ok: false, latencyMs: 0, message: 'Host hub probe request failed' }
      }
    },
  }
}
