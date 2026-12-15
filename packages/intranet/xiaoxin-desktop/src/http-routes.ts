/**
 * Authenticated Host HTTP routes under `/api/xiaoxin-desktop/*` registered on `ctx.connection.fetch`.
 * Uses exclusively `GET` and `POST` exact paths per `HostConnectionFetch`.
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-connection'
import type { XiaoxinConfigStore } from './config-store.ts'
import { probeCloudHub, probeModelNode, type XiaoxinLoopbackBridge } from './loopback-bridge.ts'
import type {
  IntranetAuthMode,
  IntranetEndpointUrlMode,
  IntranetModelProtocol,
  StandaloneServicesConfig,
  UpsertIntranetModelInput,
} from './types.ts'

/** Optional extra route hooks attached by memory and toolbox modules in later slices. */
export interface XiaoxinRouteExtensions {
  /** Optional startup gate awaited before any route reads `bridge.origin`. */
  readonly ensureReady?: () => Promise<void>
  readonly memory?: {
    list(url: URL): Promise<unknown>
    save(body: Record<string, unknown>): Promise<unknown>
    remove(body: Record<string, unknown>): Promise<unknown>
  }
  readonly toolbox?: {
    snapshot(): Promise<unknown>
    importSkill(body: Record<string, unknown>): Promise<unknown>
    deleteSkill(body: Record<string, unknown>): Promise<unknown>
    saveMcpServers(body: Record<string, unknown>): Promise<unknown>
    saveCustomPreset(body: Record<string, unknown>): Promise<unknown>
    deleteCustomPreset(body: Record<string, unknown>): Promise<unknown>
    installPlugin(body: Record<string, unknown>): Promise<unknown>
    toggleBundledPlugin(body: Record<string, unknown>): Promise<unknown>
    mountHubMcp(body: Record<string, unknown>): Promise<unknown>
    pullHubCatalog(): Promise<unknown>
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  })
}

async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  const parsed: unknown = await request.json()
  if (!isRecord(parsed)) throw new Error('请求体必须为 JSON 对象')
  return parsed
}

function parseAuthMode(value: unknown): IntranetAuthMode {
  if (value === 'none' || value === 'bearer' || value === 'verbatim' || value === 'custom-header') return value
  return 'verbatim'
}

function parseProtocol(value: unknown): IntranetModelProtocol {
  return value === 'anthropic-messages' ? 'anthropic-messages' : 'openai-completions'
}

function parseUrlMode(value: unknown): IntranetEndpointUrlMode {
  return value === 'exact' ? 'exact' : 'base'
}

/**
 * Mount all `/api/xiaoxin-desktop/*` Fetch routes on `ctx.connection.fetch`.
 * @param ctx - Host Cordis context with `connection` available.
 * @param store - durable Xiaoxin config & secret store.
 * @param bridge - running local loopback bridge.
 * @param extensions - optional memory & toolbox handlers.
 * @returns disposer that unregisters every route.
 */
export function registerXiaoxinHttpRoutes(
  ctx: Context,
  store: XiaoxinConfigStore,
  bridge: XiaoxinLoopbackBridge,
  extensions: XiaoxinRouteExtensions = {},
): () => Promise<void> {
  const connection = ctx.get('connection')
  if (connection === undefined) return () => Promise.resolve()

  const disposers: Array<() => Promise<void>> = []
  const mount = (
    path: string,
    methods: readonly ('GET' | 'POST')[],
    handler: (request: Request) => Promise<Response>,
  ): void => {
    disposers.push(connection.fetch.register({
      path,
      methods,
      requestBody: 'buffered',
      fetch: async (request) => {
        try {
          if (extensions.ensureReady !== undefined) await extensions.ensureReady()
          return await handler(request)
        } catch (error) {
          return jsonResponse({
            ok: false,
            error: error instanceof Error ? error.message : String(error),
          }, 400)
        }
      },
    }))
  }

  mount('/api/xiaoxin-desktop/config', ['GET'], async () => {
    return jsonResponse(await store.snapshot(bridge.origin))
  })

  mount('/api/xiaoxin-desktop/models/upsert', ['POST'], async (request) => {
    const body = await readJsonBody(request)
    const input: UpsertIntranetModelInput = {
      ...(typeof body.id === 'string' && body.id.trim() !== '' ? { id: body.id.trim() } : {}),
      displayName: typeof body.displayName === 'string' ? body.displayName : '',
      modelId: typeof body.modelId === 'string' ? body.modelId : '',
      protocol: parseProtocol(body.protocol),
      urlMode: parseUrlMode(body.urlMode),
      endpointUrl: typeof body.endpointUrl === 'string' ? body.endpointUrl : '',
      authMode: parseAuthMode(body.authMode),
      ...(typeof body.authHeaderName === 'string' ? { authHeaderName: body.authHeaderName } : {}),
      ...(typeof body.apiKey === 'string' ? { apiKey: body.apiKey } : {}),
      ...(body.clearApiKey === true ? { clearApiKey: true } : {}),
      ...(isRecord(body.extraBody) ? { extraBody: body.extraBody } : {}),
      ...(typeof body.contextWindow === 'number' ? { contextWindow: body.contextWindow } : {}),
      ...(typeof body.maxTokens === 'number' ? { maxTokens: body.maxTokens } : {}),
      ...(typeof body.enabled === 'boolean' ? { enabled: body.enabled } : {}),
      ...(body.setAsDefault === true ? { setAsDefault: true } : {}),
    }
    const saved = await store.upsertModel(input, bridge.origin)
    return jsonResponse({ ok: true, model: saved, snapshot: await store.snapshot(bridge.origin) })
  })

  mount('/api/xiaoxin-desktop/models/delete', ['POST'], async (request) => {
    const body = await readJsonBody(request)
    const id = typeof body.id === 'string' ? body.id.trim() : ''
    if (id === '') throw new Error('缺少模型节点 id')
    await store.deleteModel(id, bridge.origin)
    return jsonResponse({ ok: true, snapshot: await store.snapshot(bridge.origin) })
  })

  mount('/api/xiaoxin-desktop/models/default', ['POST'], async (request) => {
    const body = await readJsonBody(request)
    const provider = typeof body.provider === 'string' ? body.provider : ''
    const model = typeof body.model === 'string' ? body.model : ''
    await store.setDefaultModel(provider, model, bridge.origin)
    return jsonResponse({ ok: true, snapshot: await store.snapshot(bridge.origin) })
  })

  mount('/api/xiaoxin-desktop/llm/probe', ['POST'], async (request) => {
    const body = await readJsonBody(request)
    const nodeId = typeof body.id === 'string' ? body.id.trim() : ''
    const existing = nodeId !== '' ? store.getConfig().models.find(item => item.id === nodeId) : undefined
    const inlineKey = typeof body.apiKey === 'string' && body.apiKey.trim() !== '' ? body.apiKey.trim() : undefined
    const secret = inlineKey ?? (existing !== undefined ? await store.resolveSecret(existing.apiKeyRef) : undefined)
    const probeTarget = {
      modelId: typeof body.modelId === 'string' && body.modelId.trim() !== '' ? body.modelId.trim() : (existing?.modelId ?? ''),
      protocol: body.protocol !== undefined ? parseProtocol(body.protocol) : (existing?.protocol ?? 'openai-completions'),
      urlMode: body.urlMode !== undefined ? parseUrlMode(body.urlMode) : (existing?.urlMode ?? 'base'),
      endpointUrl: typeof body.endpointUrl === 'string' && body.endpointUrl.trim() !== ''
        ? body.endpointUrl.trim()
        : (existing?.endpointUrl ?? ''),
      authMode: body.authMode !== undefined ? parseAuthMode(body.authMode) : (existing?.authMode ?? 'verbatim'),
      ...(typeof body.authHeaderName === 'string' && body.authHeaderName.trim() !== ''
        ? { authHeaderName: body.authHeaderName.trim() }
        : existing?.authHeaderName !== undefined ? { authHeaderName: existing.authHeaderName } : {}),
      ...(isRecord(body.extraBody)
        ? { extraBody: body.extraBody }
        : existing?.extraBody !== undefined ? { extraBody: existing.extraBody } : {}),
    }
    const result = await probeModelNode(probeTarget, secret)
    return jsonResponse(result)
  })

  mount('/api/xiaoxin-desktop/hub/probe', ['POST'], async (request) => {
    const body = await readJsonBody(request)
    const current = store.getConfig().cloudHub
    const baseUrl = typeof body.baseUrl === 'string' && body.baseUrl.trim() !== '' ? body.baseUrl.trim() : current.baseUrl
    const inlineKey = typeof body.apiKey === 'string' && body.apiKey.trim() !== '' ? body.apiKey.trim() : undefined
    const token = inlineKey ?? await store.resolveSecret(current.apiKeyRef)
    const result = await probeCloudHub(baseUrl, token)
    return jsonResponse(result)
  })

  mount('/api/xiaoxin-desktop/hub/save', ['POST'], async (request) => {
    const body = await readJsonBody(request)
    const enabled = body.enabled === true
    const baseUrl = typeof body.baseUrl === 'string' ? body.baseUrl.trim() : ''
    const inlineKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : undefined
    let syncedModels: readonly string[] | undefined
    let openApiPrefix: string | undefined
    let lastSyncedAt: number | undefined
    if (enabled && body.syncModels !== false) {
      const token = (inlineKey && inlineKey !== '') ? inlineKey : await store.resolveSecret(store.getConfig().cloudHub.apiKeyRef)
      const probe = await probeCloudHub(baseUrl, token)
      if (!probe.ok) {
        return jsonResponse({ ok: false, error: probe.message, probe }, 400)
      }
      syncedModels = probe.models
      openApiPrefix = probe.openApiPrefix
      lastSyncedAt = Date.now()
    }
    await store.updateCloudHub({
      enabled,
      baseUrl,
      ...(inlineKey !== undefined && inlineKey !== '' ? { apiKey: inlineKey } : {}),
      ...(body.clearApiKey === true ? { clearApiKey: true } : {}),
      ...(syncedModels === undefined ? {} : { syncedModels }),
      ...(openApiPrefix === undefined ? {} : { openApiPrefix }),
      ...(lastSyncedAt === undefined ? {} : { lastSyncedAt }),
      ...(body.setAsDefault === true ? { setAsDefault: true } : {}),
    }, bridge.origin)
    return jsonResponse({ ok: true, snapshot: await store.snapshot(bridge.origin) })
  })

  mount('/api/xiaoxin-desktop/hub/sync', ['POST'], async () => {
    const current = store.getConfig().cloudHub
    const token = await store.resolveSecret(current.apiKeyRef)
    const probe = await probeCloudHub(current.baseUrl, token)
    if (!probe.ok) return jsonResponse({ ok: false, error: probe.message, probe }, 400)
    await store.updateCloudHub({
      enabled: true,
      baseUrl: current.baseUrl,
      ...(probe.models === undefined ? {} : { syncedModels: probe.models }),
      ...(probe.openApiPrefix === undefined ? {} : { openApiPrefix: probe.openApiPrefix }),
      lastSyncedAt: Date.now(),
    }, bridge.origin)
    return jsonResponse({ ok: true, probe, snapshot: await store.snapshot(bridge.origin) })
  })

  mount('/api/xiaoxin-desktop/services/save', ['POST'], async (request) => {
    const body = await readJsonBody(request)
    const input: Partial<Record<keyof StandaloneServicesConfig, {
      readonly enabled: boolean
      readonly baseUrl: string
      readonly authMode: IntranetAuthMode
      readonly authHeaderName?: string
      readonly apiKey?: string
      readonly clearApiKey?: boolean
    }>> = {}
    for (const kind of ['ocr', 'speech', 'doc', 'kb'] as const) {
      const raw = body[kind]
      if (!isRecord(raw)) continue
      input[kind] = {
        enabled: raw.enabled === true,
        baseUrl: typeof raw.baseUrl === 'string' ? raw.baseUrl : '',
        authMode: parseAuthMode(raw.authMode),
        ...(typeof raw.authHeaderName === 'string' ? { authHeaderName: raw.authHeaderName } : {}),
        ...(typeof raw.apiKey === 'string' ? { apiKey: raw.apiKey } : {}),
        ...(raw.clearApiKey === true ? { clearApiKey: true } : {}),
      }
    }
    await store.updateServices(input)
    return jsonResponse({ ok: true, snapshot: await store.snapshot(bridge.origin) })
  })

  if (extensions.memory !== undefined) {
    const memory = extensions.memory
    mount('/api/xiaoxin-desktop/memory/list', ['GET'], async (request) => {
      return jsonResponse(await memory.list(new URL(request.url)))
    })
    mount('/api/xiaoxin-desktop/memory/save', ['POST'], async (request) => {
      return jsonResponse(await memory.save(await readJsonBody(request)))
    })
    mount('/api/xiaoxin-desktop/memory/delete', ['POST'], async (request) => {
      return jsonResponse(await memory.remove(await readJsonBody(request)))
    })
  }

  if (extensions.toolbox !== undefined) {
    const toolbox = extensions.toolbox
    mount('/api/xiaoxin-desktop/toolbox/snapshot', ['GET'], async () => {
      return jsonResponse(await toolbox.snapshot())
    })
    mount('/api/xiaoxin-desktop/toolbox/skill-import', ['POST'], async (request) => {
      return jsonResponse(await toolbox.importSkill(await readJsonBody(request)))
    })
    mount('/api/xiaoxin-desktop/toolbox/skill-delete', ['POST'], async (request) => {
      return jsonResponse(await toolbox.deleteSkill(await readJsonBody(request)))
    })
    mount('/api/xiaoxin-desktop/toolbox/mcp-save', ['POST'], async (request) => {
      return jsonResponse(await toolbox.saveMcpServers(await readJsonBody(request)))
    })
    mount('/api/xiaoxin-desktop/toolbox/preset-save', ['POST'], async (request) => {
      return jsonResponse(await toolbox.saveCustomPreset(await readJsonBody(request)))
    })
    mount('/api/xiaoxin-desktop/toolbox/preset-delete', ['POST'], async (request) => {
      return jsonResponse(await toolbox.deleteCustomPreset(await readJsonBody(request)))
    })
    mount('/api/xiaoxin-desktop/toolbox/plugin-install', ['POST'], async (request) => {
      return jsonResponse(await toolbox.installPlugin(await readJsonBody(request)))
    })
    mount('/api/xiaoxin-desktop/toolbox/bundled-plugin-toggle', ['POST'], async (request) => {
      return jsonResponse(await toolbox.toggleBundledPlugin(await readJsonBody(request)))
    })
    mount('/api/xiaoxin-desktop/toolbox/hub-mcp-mount', ['POST'], async (request) => {
      return jsonResponse(await toolbox.mountHubMcp(await readJsonBody(request)))
    })
    mount('/api/xiaoxin-desktop/toolbox/hub-catalog', ['GET'], async () => {
      return jsonResponse(await toolbox.pullHubCatalog())
    })
  }

  return async () => {
    await Promise.allSettled(disposers.splice(0).map(dispose => dispose()))
  }
}
