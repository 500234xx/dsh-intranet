/** Typed browser Fetch client for `/api/xiaoxin-desktop/*` Host routes. */

import type {
  CustomPresetRecord,
  IntranetAuthMode,
  LocalMcpServerSpec,
  MemoryListResult,
  MemoryWriteInput,
  ProbeResult,
  StandaloneServicesConfig,
  ToolboxSnapshot,
  UpdateCloudHubInput,
  UpsertIntranetModelInput,
  XiaoxinConfigSnapshot,
} from '../types.ts'

/** Fetch function signature allowing deterministic injection in unit tests. */
export type XiaoxinFetch = (input: string, init?: RequestInit) => Promise<Response>

/** Outcome envelope returned by mutating `/api/xiaoxin-desktop/*` routes. */
export interface XiaoxinMutationResult<T = XiaoxinConfigSnapshot> {
  readonly ok: boolean
  readonly error?: string
  readonly snapshot?: T
  readonly probe?: ProbeResult
}

/** Typed client operations against the Host `/api/xiaoxin-desktop/*` routes. */
export interface XiaoxinDesktopApi {
  getConfig(): Promise<XiaoxinConfigSnapshot>
  upsertModel(input: UpsertIntranetModelInput): Promise<XiaoxinMutationResult>
  deleteModel(id: string): Promise<XiaoxinMutationResult>
  setDefaultModel(provider: string, model: string): Promise<XiaoxinMutationResult>
  probeModel(payload: Record<string, unknown>): Promise<ProbeResult>
  probeHub(baseUrl: string, apiKey?: string): Promise<ProbeResult>
  saveHub(input: UpdateCloudHubInput): Promise<XiaoxinMutationResult>
  syncHub(): Promise<XiaoxinMutationResult>
  saveServices(services: Partial<Record<keyof StandaloneServicesConfig, {
    readonly enabled: boolean
    readonly baseUrl: string
    readonly authMode: IntranetAuthMode
    readonly authHeaderName?: string
    readonly apiKey?: string
    readonly clearApiKey?: boolean
  }>>): Promise<XiaoxinMutationResult>
  listMemories(params?: { category?: string; query?: string; project?: string }): Promise<MemoryListResult>
  saveMemory(input: MemoryWriteInput & { id?: string }): Promise<{ ok: boolean; error?: string }>
  deleteMemory(id: string): Promise<{ ok: boolean; error?: string }>
  getToolbox(): Promise<ToolboxSnapshot>
  importSkill(
    payload: { id?: string; content?: string; zipBase64?: string },
  ): Promise<{ ok: boolean; error?: string; snapshot?: ToolboxSnapshot }>
  deleteSkill(id: string): Promise<{ ok: boolean; error?: string; snapshot?: ToolboxSnapshot }>
  saveMcpServers(
    mcpServers: Readonly<Record<string, LocalMcpServerSpec>>,
  ): Promise<{ ok: boolean; error?: string; snapshot?: ToolboxSnapshot }>
  saveCustomPreset(preset: Omit<CustomPresetRecord, 'updatedAt'>): Promise<{ ok: boolean; error?: string; snapshot?: ToolboxSnapshot }>
  deleteCustomPreset(id: string): Promise<{ ok: boolean; error?: string; snapshot?: ToolboxSnapshot }>
  installPlugin(specifier: string): Promise<{ ok: boolean; error?: string; result?: unknown }>
  toggleBundledPlugin(
    npmName: string,
    enabled: boolean,
  ): Promise<{ ok: boolean; error?: string; requiresRestart?: boolean; snapshot?: ToolboxSnapshot }>
  mountHubMcp(
    serviceId: string,
  ): Promise<{ ok: boolean; error?: string; serverName?: string; url?: string; snapshot?: ToolboxSnapshot }>
  pullHubCatalog(): Promise<ToolboxSnapshot>
}

async function readJson<T>(response: Response): Promise<T> {
  return await response.json() as T
}

/**
 * Create a browser API client backed by the same-origin Host Fetch endpoint.
 * @param fetcher - optional fetch implementation override for unit tests.
 * @returns typed API client.
 */
export function createXiaoxinDesktopApi(fetcher: XiaoxinFetch = (input, init) => fetch(input, init)): XiaoxinDesktopApi {
  const get = async <T>(path: string): Promise<T> => {
    const response = await fetcher(path, { method: 'GET', credentials: 'same-origin' })
    if (!response.ok) throw new Error(String(response.status))
    return readJson<T>(response)
  }

  const post = async <T>(path: string, body: unknown): Promise<T> => {
    const response = await fetcher(path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    return readJson<T>(response)
  }

  return {
    getConfig: () => get<XiaoxinConfigSnapshot>('/api/xiaoxin-desktop/config'),
    upsertModel: input => post<XiaoxinMutationResult>('/api/xiaoxin-desktop/models/upsert', input),
    deleteModel: id => post<XiaoxinMutationResult>('/api/xiaoxin-desktop/models/delete', { id }),
    setDefaultModel: (provider, model) => post<XiaoxinMutationResult>('/api/xiaoxin-desktop/models/default', { provider, model }),
    probeModel: payload => post<ProbeResult>('/api/xiaoxin-desktop/llm/probe', payload),
    probeHub: (baseUrl, apiKey) => post<ProbeResult>('/api/xiaoxin-desktop/hub/probe', {
      baseUrl,
      ...(apiKey === undefined || apiKey === '' ? {} : { apiKey }),
    }),
    saveHub: input => post<XiaoxinMutationResult>('/api/xiaoxin-desktop/hub/save', input),
    syncHub: () => post<XiaoxinMutationResult>('/api/xiaoxin-desktop/hub/sync', {}),
    saveServices: services => post<XiaoxinMutationResult>('/api/xiaoxin-desktop/services/save', services),
    listMemories: (params = {}) => {
      const search = new URLSearchParams()
      if (params.category) search.set('category', params.category)
      if (params.query) search.set('q', params.query)
      if (params.project) search.set('project', params.project)
      const qs = search.toString()
      return get<MemoryListResult>(`/api/xiaoxin-desktop/memory/list${qs === '' ? '' : `?${qs}`}`)
    },
    saveMemory: input => post<{ ok: boolean; error?: string }>('/api/xiaoxin-desktop/memory/save', input),
    deleteMemory: id => post<{ ok: boolean; error?: string }>('/api/xiaoxin-desktop/memory/delete', { id }),
    getToolbox: () => get<ToolboxSnapshot>('/api/xiaoxin-desktop/toolbox/snapshot'),
    importSkill: payload => post<{ ok: boolean; error?: string; snapshot?: ToolboxSnapshot }>('/api/xiaoxin-desktop/toolbox/skill-import', payload),
    deleteSkill: id => post<{ ok: boolean; error?: string; snapshot?: ToolboxSnapshot }>('/api/xiaoxin-desktop/toolbox/skill-delete', { id }),
    saveMcpServers: mcpServers => post<{ ok: boolean; error?: string; snapshot?: ToolboxSnapshot }>('/api/xiaoxin-desktop/toolbox/mcp-save', { mcpServers }),
    saveCustomPreset: preset => post<{ ok: boolean; error?: string; snapshot?: ToolboxSnapshot }>('/api/xiaoxin-desktop/toolbox/preset-save', preset),
    deleteCustomPreset: id => post<{ ok: boolean; error?: string; snapshot?: ToolboxSnapshot }>('/api/xiaoxin-desktop/toolbox/preset-delete', { id }),
    installPlugin: specifier => post<{ ok: boolean; error?: string; result?: unknown }>('/api/xiaoxin-desktop/toolbox/plugin-install', { specifier }),
    toggleBundledPlugin: (npmName, enabled) => post<{ ok: boolean; error?: string; requiresRestart?: boolean; snapshot?: ToolboxSnapshot }>('/api/xiaoxin-desktop/toolbox/bundled-plugin-toggle', { npmName, enabled }),
    mountHubMcp: serviceId => post<{ ok: boolean; error?: string; serverName?: string; url?: string; snapshot?: ToolboxSnapshot }>('/api/xiaoxin-desktop/toolbox/hub-mcp-mount', { serviceId }),
    pullHubCatalog: () => get<ToolboxSnapshot>('/api/xiaoxin-desktop/toolbox/hub-catalog'),
  }
}
