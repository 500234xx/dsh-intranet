/**
 * Shared types for the Xiaoxin Desktop geek intranet extension.
 * Browser-safe: contains zero Node.js runtime imports.
 */

/** Wire protocol spoken by one direct intranet LLM node. */
export type IntranetModelProtocol = 'openai-completions' | 'anthropic-messages'

/** How the local loopback proxy constructs the upstream URL for an LLM request. */
export type IntranetEndpointUrlMode = 'base' | 'exact'

/** How credentials are attached to outbound HTTP requests for a model or service node. */
export type IntranetAuthMode = 'none' | 'bearer' | 'verbatim' | 'custom-header'

/** One Web-aligned five-element direct intranet LLM route managed by Xiaoxin Desktop. */
export interface IntranetModelNode {
  /** Stable slug used both as the local route id and as the `llm-pi-ai` provider key. */
  readonly id: string
  /** User-facing display label shown in settings and model pickers. */
  readonly displayName: string
  /** Upstream model identifier sent in request payloads (e.g. `qwen38-27b`). */
  readonly modelId: string
  /** Wire protocol spoken by the upstream gateway. */
  readonly protocol: IntranetModelProtocol
  /** Whether `endpointUrl` is a base prefix (`base`) or exact full URL (`exact`). */
  readonly urlMode: IntranetEndpointUrlMode
  /** Upstream HTTP(S) base URL or exact endpoint URL. */
  readonly endpointUrl: string
  /** Outbound authentication header strategy. */
  readonly authMode: IntranetAuthMode
  /** Custom HTTP header name when `authMode` is `custom-header` (e.g. `TSAK-Authorization`). */
  readonly authHeaderName?: string
  /** Credential store reference name holding the secret value on disk. */
  readonly apiKeyRef?: string
  /** Projected flag indicating whether a non-empty secret is currently stored (never carries the secret). */
  readonly hasApiKey?: boolean
  /** Optional JSON object shallow-merged into outgoing chat/messages request bodies. */
  readonly extraBody?: Readonly<Record<string, unknown>>
  /** Advertised context window in tokens (defaults to 128000). */
  readonly contextWindow: number
  /** Advertised max output tokens (defaults to 16384). */
  readonly maxTokens: number
  /** Whether this route is active and synced into `llm-pi-ai`. */
  readonly enabled: boolean
}

/** Optional unidirectional outbound connection to an existing `dsh-web-intranet` hub. */
export interface CloudHubConfig {
  /** Whether outbound pull from the Web hub is enabled. */
  readonly enabled: boolean
  /** Base HTTP(S) URL of the `dsh-web-intranet` platform (e.g. `http://<intranet-host>:8000`). */
  readonly baseUrl: string
  /** Credential reference holding the user's `ak-*` or bearer token. */
  readonly apiKeyRef: string
  /** Projected flag indicating whether a hub token is currently stored. */
  readonly hasApiKey?: boolean
  /** Logical model tier IDs last pulled from the hub (e.g. `dsh-fast`, `dsh-default`). */
  readonly syncedModels: readonly string[]
  /** Auto-negotiated Web hub Open-Gateway prefix (e.g. `/services/platform` or empty string). */
  readonly openApiPrefix?: string
  /** Epoch milliseconds of the last successful outbound model sync. */
  readonly lastSyncedAt?: number
}

/** Standalone local-intranet endpoint for one open-gateway capability when no Web hub is connected. */
export interface StandaloneServiceEndpoint {
  /** Whether this standalone service override is active. */
  readonly enabled: boolean
  /** Base HTTP(S) endpoint URL for this capability. */
  readonly baseUrl: string
  /** Outbound authentication header strategy. */
  readonly authMode: IntranetAuthMode
  /** Custom HTTP header name when `authMode` is `custom-header`. */
  readonly authHeaderName?: string
  /** Credential reference name for this service. */
  readonly apiKeyRef?: string
  /** Projected flag indicating whether a secret is stored. */
  readonly hasApiKey?: boolean
}

/** Per-capability standalone service overrides consulted ahead of the optional Web hub. */
export interface StandaloneServicesConfig {
  readonly ocr?: StandaloneServiceEndpoint
  readonly speech?: StandaloneServiceEndpoint
  readonly doc?: StandaloneServiceEndpoint
  readonly kb?: StandaloneServiceEndpoint
}

/** Complete durable configuration document persisted under `$DSH_HOME/xiaoxin-desktop.json`. */
export interface XiaoxinDesktopConfig {
  readonly schemaVersion: 1
  /** Default direct intranet node id (or `xiaoxin-cloud` when hub tier is default). */
  readonly defaultProvider?: string
  /** Default model id associated with `defaultProvider`. */
  readonly defaultModel?: string
  readonly models: readonly IntranetModelNode[]
  readonly cloudHub: CloudHubConfig
  readonly services: StandaloneServicesConfig
}

/** Public status snapshot returned to Welcome and Settings UI (zero secret values). */
export interface XiaoxinConfigSnapshot {
  readonly config: XiaoxinDesktopConfig
  /** Live loopback bridge origin, e.g. `http://127.0.0.1:18935`. */
  readonly bridgeOrigin: string
  /** Live loopback Open-Gateway base URL, e.g. `http://127.0.0.1:18935/api/open/v1`. */
  readonly openApiBaseUrl: string
  /** Whether at least one usable direct intranet model or connected Web hub exists. */
  readonly hasConfiguredRoute: boolean
}

/** Input payload when saving or updating a direct intranet model node. */
export interface UpsertIntranetModelInput {
  readonly id?: string
  readonly displayName: string
  readonly modelId: string
  readonly protocol: IntranetModelProtocol
  readonly urlMode: IntranetEndpointUrlMode
  readonly endpointUrl: string
  readonly authMode: IntranetAuthMode
  readonly authHeaderName?: string
  /** Plaintext secret to store or rotate; omitted preserves any existing stored secret. */
  readonly apiKey?: string
  /** When true, deletes any existing stored secret for this node. */
  readonly clearApiKey?: boolean
  readonly extraBody?: Readonly<Record<string, unknown>>
  readonly contextWindow?: number
  readonly maxTokens?: number
  readonly enabled?: boolean
  /** When true, also sets this node as the default agent model. */
  readonly setAsDefault?: boolean
}

/** Input payload when updating the optional unidirectional Web hub connection. */
export interface UpdateCloudHubInput {
  readonly enabled: boolean
  readonly baseUrl: string
  /** Plaintext `ak-*` or bearer token; omitted preserves existing stored token. */
  readonly apiKey?: string
  readonly clearApiKey?: boolean
  readonly syncModels?: boolean
  readonly setAsDefault?: boolean
}

/** Result of probing an LLM node or Web hub outbound. */
export interface ProbeResult {
  readonly ok: boolean
  readonly status?: number
  readonly latencyMs: number
  readonly message: string
  readonly targetUrl?: string
  readonly models?: readonly string[]
  /** Negotiated Open-Gateway prefix (`'/services/platform'` or `''`) when probing a Web hub. */
  readonly openApiPrefix?: string
}

/** Seven memory categories compatible with local `.dsh-meow/memory.db`. */
export type MemoryCategoryKey = 'user' | 'soul' | 'rules' | 'fact' | 'project' | 'lesson' | 'topic'

/** Category metadata shown in the Personal Memory UI. */
export interface MemoryCategoryMeta {
  readonly key: MemoryCategoryKey
  readonly label: string
  readonly description: string
  readonly hasProject: boolean
  readonly hasGoal: boolean
  readonly projectRequired?: boolean
}

/** One persisted personal memory entry from local `.dsh-meow/memory.db`. */
export interface MemoryRecord {
  readonly id: string
  readonly category: MemoryCategoryKey
  readonly title: string
  readonly content: string
  readonly importance: 1 | 2 | 3
  readonly keywords: readonly string[]
  readonly status: string
  readonly project: string
  readonly goal: string
  readonly sourceSession: string
  readonly hitCount: number
  readonly createdAt: number
  readonly updatedAt: number
  readonly sourceLabel: string
}

/** Response envelope for listing local personal memories. */
export interface MemoryListResult {
  readonly dbExists: boolean
  readonly dbPath: string
  readonly total: number
  readonly counts: Readonly<Record<MemoryCategoryKey, number>>
  readonly projects: readonly string[]
  readonly items: readonly MemoryRecord[]
}

/** Input for creating or editing a local personal memory record. */
export interface MemoryWriteInput {
  readonly category: MemoryCategoryKey
  readonly title?: string
  readonly content: string
  readonly importance?: number
  readonly keywords?: readonly string[]
  readonly project?: string
  readonly goal?: string
}

/** One locally installed `SKILL.md` entry in `$DSH_HOME/skills/`. */
export interface InstalledSkillRecord {
  readonly id: string
  readonly name: string
  readonly description: string
  readonly dirPath: string
  readonly builtin: boolean
  readonly files: readonly string[]
}

/** One user-authored custom digital employee preset under `$DSH_HOME/custom-presets/`. */
export interface CustomPresetRecord {
  readonly id: string
  readonly title: string
  readonly description: string
  readonly systemPrompt: string
  readonly skills: readonly string[]
  readonly updatedAt: number
}

/** Local `mcpServers` map entry stored in `$DSH_HOME/mcp-servers.json`. */
export interface LocalMcpServerSpec {
  readonly transport?: 'stdio' | 'streamable-http' | 'sse'
  readonly command?: string
  readonly args?: readonly string[]
  readonly cwd?: string
  readonly env?: Readonly<Record<string, string>>
  readonly url?: string
  readonly headers?: Readonly<Record<string, string>>
  readonly disabled?: boolean
}

/** Status projection of one curated Web-parity plugin bundled with Xiaoxin Desktop. */
export interface BundledPluginStatus {
  readonly id: string
  readonly npmName: string
  readonly version: string
  readonly title: string
  readonly description: string
  readonly source: 'community' | 'official'
  readonly defaultEnabled: boolean
  readonly installed: boolean
  readonly enabled: boolean
}

/** Remote catalog item pulled outbound from an optional connected Web hub. */
export interface CloudCatalogItem {
  readonly id: string
  readonly kind: 'service' | 'plugin' | 'skill' | 'mcp' | 'preset' | 'app'
  readonly title: string
  readonly description: string
  readonly version: string
  readonly category?: string
  readonly status?: string
  readonly mcpTools?: readonly string[]
  readonly mcpMounted?: boolean
  readonly downloadUrl?: string
}

/** Complete Desktop Toolbox state snapshot. */
export interface ToolboxSnapshot {
  readonly skillsDir: string
  readonly bridgeOpenApiUrl?: string
  readonly bundledPlugins: readonly BundledPluginStatus[]
  readonly skills: readonly InstalledSkillRecord[]
  readonly mcpServers: Readonly<Record<string, LocalMcpServerSpec>>
  readonly customPresets: readonly CustomPresetRecord[]
  readonly cloudHubConnected: boolean
  readonly cloudCatalogStatus: 'disconnected' | 'available' | 'error'
  readonly cloudCatalogMessage?: string
  readonly cloudCatalog: readonly CloudCatalogItem[]
}
