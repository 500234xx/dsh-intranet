/**
 * Durable configuration and secret store for Xiaoxin Desktop (`$DSH_HOME/xiaoxin-desktop.json`).
 * Syncs managed five-element intranet model nodes and optional unidirectional Web hub routes
 * into `llm-pi-ai` and `agent-default-model` without disturbing user-authored native providers.
 */

import { copyFileSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { credentialRef, isCredentialRefName } from '@deepseek-ai/dsh-credentials'
import type {} from '@deepseek-ai/dsh-credentials'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'
import type { SettingsPathOp } from '@deepseek-ai/dsh-settings'
import type {} from '@deepseek-ai/dsh-settings'
import type {
  CloudHubConfig,
  IntranetAuthMode,
  IntranetEndpointUrlMode,
  IntranetModelNode,
  IntranetModelProtocol,
  StandaloneServiceEndpoint,
  StandaloneServicesConfig,
  UpsertIntranetModelInput,
  XiaoxinConfigSnapshot,
  XiaoxinDesktopConfig,
} from './types.ts'

/** Environment variable placeholder used so `llm-pi-ai` routes through the local loopback bridge. */
export const LOCAL_BRIDGE_TOKEN_ENV = 'XIAOXIN_LOCAL_BRIDGE_TOKEN'

/** Credential reference holding the optional `dsh-web-intranet` hub `ak-*` key. */
export const CLOUD_HUB_KEY_REF = 'XIAOXIN_CLOUD_HUB_API_KEY'

/** Provider id created in `llm-pi-ai` when connected to a `dsh-web-intranet` Web hub. */
export const CLOUD_HUB_PROVIDER_ID = 'xiaoxin-cloud'

const DEFAULT_CONTEXT_WINDOW = 128_000
const DEFAULT_MAX_TOKENS = 16_384
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,47}$/u

interface PersistedConfigDocument extends XiaoxinDesktopConfig {
  readonly managedProviderIds?: readonly string[]
}

/** Minimal Host services consumed by {@link XiaoxinConfigStore}. */
export interface XiaoxinConfigStoreHostServices {
  readonly credentials?: Pick<Context['credentials'], 'resolve' | 'set' | 'unset'>
  readonly settings?: Pick<Context['settings'], 'mutate' | 'update'> & {
    readonly describe?: () => ReadonlyArray<{ readonly ns: string; readonly value: unknown }>
  }
  readonly logger?: { readonly warn?: (...args: unknown[]) => void }
}

/** Options for constructing a {@link XiaoxinConfigStore}. */
export interface XiaoxinConfigStoreOptions {
  /** Override `$DSH_HOME` directory (primarily for deterministic tests). */
  readonly dshHome?: string
  /** Optional Cordis context providing `credentials` and `settings`. */
  readonly ctx?: Context
  /** Optional explicit service handles for unit tests without a full Cordis root. */
  readonly services?: XiaoxinConfigStoreHostServices
}

function emptyConfig(): PersistedConfigDocument {
  return {
    schemaVersion: 1,
    models: [],
    cloudHub: {
      enabled: false,
      baseUrl: '',
      apiKeyRef: CLOUD_HUB_KEY_REF,
      syncedModels: [],
    },
    services: {},
    managedProviderIds: [],
  }
}

/**
 * Normalize an arbitrary node name or id into a stable lowercase hyphenated slug.
 * @param raw - candidate id or display name.
 * @param fallback - fallback slug when `raw` produces an empty identifier.
 * @returns valid provider slug matching `[a-z0-9][a-z0-9-]*`.
 */
export function normalizeNodeSlug(raw: string | undefined, fallback = 'intranet'): string {
  const cleaned = (raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, 48)
  if (cleaned !== '' && SLUG_RE.test(cleaned)) return cleaned
  return fallback
}

/**
 * Build a POSIX-safe credential reference name for one intranet model node.
 * @param nodeId - validated node slug.
 * @returns credential ref accepted by `ctx.credentials`.
 */
export function modelCredentialRef(nodeId: string): string {
  const token = nodeId.toUpperCase().replace(/[^A-Z0-9]+/gu, '_')
  return `XIAOXIN_MODEL_${token}_KEY`
}

/**
 * Build a POSIX-safe credential reference name for one standalone open-gateway service.
 * @param kind - capability bucket name.
 * @returns credential ref accepted by `ctx.credentials`.
 */
export function serviceCredentialRef(kind: keyof StandaloneServicesConfig): string {
  return `XIAOXIN_SERVICE_${kind.toUpperCase()}_KEY`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function sanitizeProtocol(value: unknown): IntranetModelProtocol {
  return value === 'anthropic-messages' ? 'anthropic-messages' : 'openai-completions'
}

function sanitizeUrlMode(value: unknown): IntranetEndpointUrlMode {
  return value === 'exact' ? 'exact' : 'base'
}

function sanitizeAuthMode(value: unknown): IntranetAuthMode {
  if (value === 'none' || value === 'bearer' || value === 'verbatim' || value === 'custom-header') return value
  return 'verbatim'
}

function sanitizePositiveInt(value: unknown, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value)
  return Number.isSafeInteger(num) && num > 0 ? num : fallback
}

function sanitizeServiceEndpoint(
  value: unknown,
  kind: keyof StandaloneServicesConfig,
): StandaloneServiceEndpoint | undefined {
  if (!isRecord(value)) return undefined
  const baseUrl = typeof value.baseUrl === 'string' ? value.baseUrl.trim() : ''
  const authMode = sanitizeAuthMode(value.authMode)
  const authHeaderName = typeof value.authHeaderName === 'string' && value.authHeaderName.trim() !== ''
    ? value.authHeaderName.trim()
    : undefined
  const apiKeyRef = typeof value.apiKeyRef === 'string' && isCredentialRefName(value.apiKeyRef)
    ? value.apiKeyRef
    : serviceCredentialRef(kind)
  return {
    enabled: value.enabled === true,
    baseUrl,
    authMode,
    ...(authHeaderName === undefined ? {} : { authHeaderName }),
    apiKeyRef,
  }
}

function parsePersistedDocument(raw: unknown): PersistedConfigDocument {
  if (!isRecord(raw)) return emptyConfig()
  const models: IntranetModelNode[] = []
  if (Array.isArray(raw.models)) {
    const seen = new Set<string>()
    for (const item of raw.models) {
      if (!isRecord(item)) continue
      const id = normalizeNodeSlug(typeof item.id === 'string' ? item.id : undefined, '')
      if (id === '' || seen.has(id)) continue
      seen.add(id)
      const modelId = typeof item.modelId === 'string' ? item.modelId.trim() : ''
      const endpointUrl = typeof item.endpointUrl === 'string' ? item.endpointUrl.trim() : ''
      if (modelId === '' || endpointUrl === '') continue
      const authHeaderName = typeof item.authHeaderName === 'string' && item.authHeaderName.trim() !== ''
        ? item.authHeaderName.trim()
        : undefined
      const apiKeyRef = typeof item.apiKeyRef === 'string' && isCredentialRefName(item.apiKeyRef)
        ? item.apiKeyRef
        : modelCredentialRef(id)
      const extraBody = isRecord(item.extraBody) ? item.extraBody : undefined
      models.push({
        id,
        displayName: typeof item.displayName === 'string' && item.displayName.trim() !== '' ? item.displayName.trim() : modelId,
        modelId,
        protocol: sanitizeProtocol(item.protocol),
        urlMode: sanitizeUrlMode(item.urlMode),
        endpointUrl,
        authMode: sanitizeAuthMode(item.authMode),
        ...(authHeaderName === undefined ? {} : { authHeaderName }),
        apiKeyRef,
        ...(extraBody === undefined ? {} : { extraBody }),
        contextWindow: sanitizePositiveInt(item.contextWindow, DEFAULT_CONTEXT_WINDOW),
        maxTokens: sanitizePositiveInt(item.maxTokens, DEFAULT_MAX_TOKENS),
        enabled: item.enabled !== false,
      })
    }
  }

  const rawHub = isRecord(raw.cloudHub) ? raw.cloudHub : {}
  const openApiPrefix = typeof rawHub.openApiPrefix === 'string'
    ? rawHub.openApiPrefix.trim().replace(/\/+$/u, '')
    : undefined
  const cloudHub: CloudHubConfig = {
    enabled: rawHub.enabled === true,
    baseUrl: typeof rawHub.baseUrl === 'string' ? rawHub.baseUrl.trim() : '',
    apiKeyRef: typeof rawHub.apiKeyRef === 'string' && isCredentialRefName(rawHub.apiKeyRef)
      ? rawHub.apiKeyRef
      : CLOUD_HUB_KEY_REF,
    syncedModels: Array.isArray(rawHub.syncedModels)
      ? rawHub.syncedModels.filter((entry): entry is string => typeof entry === 'string' && entry.trim() !== '')
      : [],
    ...(openApiPrefix === undefined ? {} : { openApiPrefix }),
    ...(typeof rawHub.lastSyncedAt === 'number' && Number.isFinite(rawHub.lastSyncedAt)
      ? { lastSyncedAt: rawHub.lastSyncedAt }
      : {}),
  }

  const rawServices = isRecord(raw.services) ? raw.services : {}
  const ocr = sanitizeServiceEndpoint(rawServices.ocr, 'ocr')
  const speech = sanitizeServiceEndpoint(rawServices.speech, 'speech')
  const doc = sanitizeServiceEndpoint(rawServices.doc, 'doc')
  const kb = sanitizeServiceEndpoint(rawServices.kb, 'kb')
  const services: StandaloneServicesConfig = {
    ...(ocr === undefined ? {} : { ocr }),
    ...(speech === undefined ? {} : { speech }),
    ...(doc === undefined ? {} : { doc }),
    ...(kb === undefined ? {} : { kb }),
  }

  const defaultProvider = typeof raw.defaultProvider === 'string' && raw.defaultProvider.trim() !== ''
    ? raw.defaultProvider.trim()
    : undefined
  const defaultModel = typeof raw.defaultModel === 'string' && raw.defaultModel.trim() !== ''
    ? raw.defaultModel.trim()
    : undefined
  const managedProviderIds = Array.isArray(raw.managedProviderIds)
    ? raw.managedProviderIds.filter((entry): entry is string => typeof entry === 'string' && entry.trim() !== '')
    : models.map(model => model.id)

  return {
    schemaVersion: 1,
    ...(defaultProvider === undefined ? {} : { defaultProvider }),
    ...(defaultModel === undefined ? {} : { defaultModel }),
    models,
    cloudHub,
    services,
    managedProviderIds,
  }
}

/**
 * Manages durable Xiaoxin Desktop configuration, local secrets, and live synchronization
 * into the DSH `llm-pi-ai` and `agent-default-model` settings namespaces.
 */
export class XiaoxinConfigStore {
  /** Resolved `$DSH_HOME` directory owned by this store. */
  readonly dshHome: string
  /** Absolute path to `$DSH_HOME/xiaoxin-desktop.json`. */
  readonly configPath: string
  /** Absolute path to the fallback local secrets file `$DSH_HOME/.xiaoxin-secrets.json`. */
  readonly secretsPath: string
  private readonly ctx: Context | undefined
  private readonly hostServices: XiaoxinConfigStoreHostServices | undefined
  private doc: PersistedConfigDocument
  private corruptedOnDisk = false

  /** @param options - optional `$DSH_HOME` override and Cordis Host context. */
  constructor(options: XiaoxinConfigStoreOptions = {}) {
    this.dshHome = options.dshHome ?? resolveDshHome()
    this.configPath = join(this.dshHome, 'xiaoxin-desktop.json')
    this.secretsPath = join(this.dshHome, '.xiaoxin-secrets.json')
    this.ctx = options.ctx
    this.hostServices = options.services
    this.doc = this.readFromDisk()
  }

  private getCredentials(): XiaoxinConfigStoreHostServices['credentials'] {
    return this.hostServices?.credentials ?? this.ctx?.get('credentials')
  }

  private getSettings(): XiaoxinConfigStoreHostServices['settings'] {
    return this.hostServices?.settings ?? this.ctx?.get('settings')
  }

  private warn(message: string, error: unknown): void {
    const logger = this.hostServices?.logger ?? this.ctx?.logger
    logger?.warn?.(message, error)
  }

  private readFromDisk(): PersistedConfigDocument {
    if (!existsSync(this.configPath)) return emptyConfig()
    try {
      const parsed: unknown = JSON.parse(readFileSync(this.configPath, 'utf8'))
      return parsePersistedDocument(parsed)
    } catch (error) {
      this.corruptedOnDisk = true
      this.warn(`xiaoxin-desktop: failed to parse ${this.configPath}; preserving file on disk`, error)
      return emptyConfig()
    }
  }

  /**
   * Seed the local-bridge dummy credential (`XIAOXIN_LOCAL_BRIDGE_TOKEN`) in `ctx.credentials`
   * so `llm-pi-ai` resolves it cleanly against the immutable `LaunchEnvironmentSnapshot`.
   */
  async ensureLocalBridgeCredential(): Promise<void> {
    const credentials = this.getCredentials()
    if (credentials === undefined) return
    const ref = credentialRef(LOCAL_BRIDGE_TOKEN_ENV)
    const existing = await credentials.resolve(ref).catch(() => undefined)
    if (existing !== undefined && existing.value.trim() !== '') return
    await credentials.set(ref, 'xiaoxin-local-bridge')
  }

  private readSecretFallbackFile(): Record<string, string> {
    if (!existsSync(this.secretsPath)) return {}
    try {
      const parsed: unknown = JSON.parse(readFileSync(this.secretsPath, 'utf8'))
      if (!isRecord(parsed)) return {}
      const out: Record<string, string> = {}
      for (const [key, value] of Object.entries(parsed)) {
        if (typeof value === 'string' && value.length > 0) out[key] = value
      }
      return out
    } catch {
      return {}
    }
  }

  private async writeSecretFallbackFile(secrets: Record<string, string>): Promise<void> {
    await writeFileAtomic(this.secretsPath, `${JSON.stringify(secrets, null, 2)}\n`, {
      mode: 0o600,
      dirMode: 0o700,
    })
  }

  /**
   * Return the current in-memory configuration document (without plaintext secrets).
   * @returns current configuration document.
   */
  getConfig(): XiaoxinDesktopConfig {
    return {
      schemaVersion: 1,
      ...(this.doc.defaultProvider === undefined ? {} : { defaultProvider: this.doc.defaultProvider }),
      ...(this.doc.defaultModel === undefined ? {} : { defaultModel: this.doc.defaultModel }),
      models: this.doc.models,
      cloudHub: this.doc.cloudHub,
      services: this.doc.services,
    }
  }

  /**
   * Resolve one credential reference to its stored plaintext secret strictly in memory.
   * @param ref - credential reference name.
   * @returns secret string, or undefined when unconfigured.
   */
  async resolveSecret(ref: string | undefined): Promise<string | undefined> {
    if (ref === undefined || !isCredentialRefName(ref)) return undefined
    const credentials = this.getCredentials()
    if (credentials !== undefined) {
      try {
        const resolved = await credentials.resolve(credentialRef(ref))
        if (resolved !== undefined && resolved.value.trim() !== '') return resolved.value
      } catch {
        // Fall through to local secret store or process env.
      }
    }
    const local = this.readSecretFallbackFile()
    if (local[ref] !== undefined && local[ref].trim() !== '') return local[ref]
    const envVal = process.env[ref]
    return envVal !== undefined && envVal.trim() !== '' ? envVal : undefined
  }

  /**
   * Persist or remove one credential reference using `ctx.credentials` when writable,
   * falling back to mode-0600 `$DSH_HOME/.xiaoxin-secrets.json` for writes only.
   * Clearing a secret propagates `ctx.credentials.unset` errors (Fail-Loud).
   * @param ref - credential reference name.
   * @param value - non-empty secret value to store, or `undefined` to unset.
   */
  async storeSecret(ref: string, value: string | undefined): Promise<void> {
    if (!isCredentialRefName(ref)) throw new TypeError(`Invalid credential ref: ${ref}`)
    const trimmed = value?.trim()
    const isClearing = trimmed === undefined || trimmed === ''
    const credentials = this.getCredentials()
    let storedInCredentials = false
    if (credentials !== undefined) {
      if (isClearing) {
        await credentials.unset(credentialRef(ref))
        storedInCredentials = true
      } else {
        try {
          await credentials.set(credentialRef(ref), trimmed)
          storedInCredentials = true
        } catch (error) {
          this.warn(`xiaoxin-desktop: ctx.credentials.set failed for ${ref}; falling back to mode-0600 secret file`, error)
          storedInCredentials = false
        }
      }
    }
    const local = this.readSecretFallbackFile()
    if (isClearing || storedInCredentials) {
      if (ref in local) {
        const cleaned = Object.fromEntries(Object.entries(local).filter(([key]) => key !== ref))
        await this.writeSecretFallbackFile(cleaned)
      }
    } else {
      local[ref] = trimmed
      await this.writeSecretFallbackFile(local)
    }
  }

  /**
   * Build the public UI snapshot (with `hasApiKey` booleans and zero plaintext secrets).
   * @param bridgeOrigin - live loopback bridge origin (`http://127.0.0.1:<port>`).
   * @returns snapshot ready for Welcome and Settings UI.
   */
  async snapshot(bridgeOrigin: string): Promise<XiaoxinConfigSnapshot> {
    const models = await Promise.all(this.doc.models.map(async node => ({
      ...node,
      hasApiKey: (await this.resolveSecret(node.apiKeyRef)) !== undefined,
    })))
    const hubHasKey = (await this.resolveSecret(this.doc.cloudHub.apiKeyRef)) !== undefined
    const cloudHub: CloudHubConfig = {
      ...this.doc.cloudHub,
      hasApiKey: hubHasKey,
    }
    const projectService = async (
      endpoint: StandaloneServiceEndpoint | undefined,
    ): Promise<StandaloneServiceEndpoint | undefined> => {
      if (endpoint === undefined) return undefined
      return {
        ...endpoint,
        hasApiKey: (await this.resolveSecret(endpoint.apiKeyRef)) !== undefined,
      }
    }
    const [ocr, speech, doc, kb] = await Promise.all([
      projectService(this.doc.services.ocr),
      projectService(this.doc.services.speech),
      projectService(this.doc.services.doc),
      projectService(this.doc.services.kb),
    ])
    const services: StandaloneServicesConfig = {
      ...(ocr === undefined ? {} : { ocr }),
      ...(speech === undefined ? {} : { speech }),
      ...(doc === undefined ? {} : { doc }),
      ...(kb === undefined ? {} : { kb }),
    }
    const hasEnabledDirect = models.some(node => node.enabled && node.endpointUrl.trim() !== '')
    const hasConnectedHub = cloudHub.enabled && cloudHub.baseUrl.trim() !== '' && hubHasKey
    return {
      config: {
        schemaVersion: 1,
        ...(this.doc.defaultProvider === undefined ? {} : { defaultProvider: this.doc.defaultProvider }),
        ...(this.doc.defaultModel === undefined ? {} : { defaultModel: this.doc.defaultModel }),
        models,
        cloudHub,
        services,
      },
      bridgeOrigin,
      openApiBaseUrl: `${bridgeOrigin}/api/open/v1`,
      hasConfiguredRoute: hasEnabledDirect || hasConnectedHub,
    }
  }

  private async persist(): Promise<void> {
    if (this.corruptedOnDisk && existsSync(this.configPath)) {
      const backupPath = `${this.configPath}.corrupted-${String(Date.now())}.bak`
      try {
        copyFileSync(this.configPath, backupPath)
        this.warn(`xiaoxin-desktop: backed up corrupted config to ${backupPath}`, undefined)
      } catch (error) {
        this.warn(`xiaoxin-desktop: failed to back up corrupted config ${this.configPath}`, error)
      }
      this.corruptedOnDisk = false
    }
    await writeFileAtomic(this.configPath, `${JSON.stringify(this.doc, null, 2)}\n`, {
      mode: 0o600,
      dirMode: 0o700,
    })
  }

  /**
   * Create or update one direct five-element intranet model node and sync `llm-pi-ai`.
   * @param input - user-provided node fields and optional plaintext key.
   * @param bridgeOrigin - live loopback bridge origin for settings sync.
   * @returns saved model node.
   */
  async upsertModel(input: UpsertIntranetModelInput, bridgeOrigin: string): Promise<IntranetModelNode> {
    const modelId = input.modelId.trim()
    const endpointUrl = input.endpointUrl.trim()
    if (modelId === '') throw new Error('模型名称不能为空')
    if (endpointUrl === '') throw new Error('API 地址不能为空')
    let parsedUrl: URL
    try {
      parsedUrl = new URL(endpointUrl)
    } catch {
      throw new Error('API 地址格式无效，请以 http:// 或 https:// 开头')
    }
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      throw new Error('API 地址仅支持 http:// 或 https://')
    }

    const authMode = sanitizeAuthMode(input.authMode)
    const authHeaderName = authMode === 'custom-header' ? input.authHeaderName?.trim() : undefined
    if (authMode === 'custom-header' && (!authHeaderName || /[\r\n:]/u.test(authHeaderName))) {
      throw new Error('自定义鉴权请求头名称不能为空且不能包含冒号或换行符')
    }

    const requestedId = input.id?.trim()
    const fallbackSlug = this.doc.models.length === 0 ? 'intranet' : normalizeNodeSlug(modelId, 'intranet-model')
    let id = normalizeNodeSlug(requestedId && requestedId !== '' ? requestedId : fallbackSlug, 'intranet')
    if (!requestedId && this.doc.models.some(existing => existing.id === id)) {
      let suffix = 2
      while (this.doc.models.some(existing => existing.id === `${id}-${String(suffix)}`)) suffix += 1
      id = `${id}-${String(suffix)}`
    }

    const existing = this.doc.models.find(item => item.id === id)
    const apiKeyRef = existing?.apiKeyRef ?? modelCredentialRef(id)
    if (input.clearApiKey === true) {
      await this.storeSecret(apiKeyRef, undefined)
    } else if (input.apiKey !== undefined && input.apiKey.trim() !== '') {
      await this.storeSecret(apiKeyRef, input.apiKey.trim())
    }

    const nextNode: IntranetModelNode = {
      id,
      displayName: input.displayName.trim() || modelId,
      modelId,
      protocol: sanitizeProtocol(input.protocol),
      urlMode: sanitizeUrlMode(input.urlMode),
      endpointUrl,
      authMode,
      ...(authHeaderName === undefined ? {} : { authHeaderName }),
      apiKeyRef,
      ...(input.extraBody !== undefined && Object.keys(input.extraBody).length > 0 ? { extraBody: input.extraBody } : {}),
      contextWindow: sanitizePositiveInt(input.contextWindow, existing?.contextWindow ?? DEFAULT_CONTEXT_WINDOW),
      maxTokens: sanitizePositiveInt(input.maxTokens, existing?.maxTokens ?? DEFAULT_MAX_TOKENS),
      enabled: input.enabled ?? existing?.enabled ?? true,
    }

    const nextModels = existing === undefined
      ? [...this.doc.models, nextNode]
      : this.doc.models.map(item => (item.id === id ? nextNode : item))
    const shouldSetDefault = input.setAsDefault === true || this.doc.defaultProvider === undefined
    this.doc = {
      ...this.doc,
      models: nextModels,
      ...(shouldSetDefault
        ? { defaultProvider: nextNode.id, defaultModel: nextNode.modelId }
        : this.doc.defaultProvider === nextNode.id
          ? { defaultModel: nextNode.modelId }
          : {}),
    }
    await this.persist()
    await this.syncToHarnessSettings(bridgeOrigin)
    return nextNode
  }

  /**
   * Delete one managed direct intranet model node, remove its secret, and clean up `llm-pi-ai`.
   * @param nodeId - node slug to delete.
   * @param bridgeOrigin - live loopback bridge origin.
   */
  async deleteModel(nodeId: string, bridgeOrigin: string): Promise<void> {
    const existing = this.doc.models.find(item => item.id === nodeId)
    if (existing === undefined) return
    if (existing.apiKeyRef !== undefined) {
      await this.storeSecret(existing.apiKeyRef, undefined)
    }
    const remaining = this.doc.models.filter(item => item.id !== nodeId)
    let defaultProvider = this.doc.defaultProvider
    let defaultModel = this.doc.defaultModel
    if (defaultProvider === nodeId) {
      const next = remaining.find(item => item.enabled)
      if (next !== undefined) {
        defaultProvider = next.id
        defaultModel = next.modelId
      } else if (this.doc.cloudHub.enabled && this.doc.cloudHub.syncedModels[0] !== undefined) {
        defaultProvider = CLOUD_HUB_PROVIDER_ID
        defaultModel = this.doc.cloudHub.syncedModels[0]
      } else {
        defaultProvider = undefined
        defaultModel = undefined
      }
    }
    this.doc = {
      ...this.doc,
      models: remaining,
      ...(defaultProvider === undefined ? {} : { defaultProvider }),
      ...(defaultModel === undefined ? {} : { defaultModel }),
    }
    if (defaultProvider === undefined) {
      const { defaultProvider: _p, defaultModel: _m, ...rest } = this.doc
      this.doc = rest
    }
    await this.persist()
    await this.syncToHarnessSettings(bridgeOrigin)
  }

  /**
   * Set the default provider and model pair in both local config and `agent-default-model`.
   * @param provider - provider id (managed node id or `xiaoxin-cloud`).
   * @param model - model identifier.
   * @param bridgeOrigin - live loopback bridge origin.
   */
  async setDefaultModel(provider: string, model: string, bridgeOrigin: string): Promise<void> {
    const p = provider.trim()
    const m = model.trim()
    if (p === '' || m === '') throw new Error('默认提供方与模型名称不能为空')
    this.doc = { ...this.doc, defaultProvider: p, defaultModel: m }
    await this.persist()
    await this.syncToHarnessSettings(bridgeOrigin)
  }

  /**
   * Update optional unidirectional `dsh-web-intranet` hub settings and optionally synced model tiers.
   * @param update - hub parameters.
   * @param bridgeOrigin - live loopback bridge origin.
   * @returns persisted cloud hub configuration.
   */
  async updateCloudHub(
    update: {
      readonly enabled: boolean
      readonly baseUrl: string
      readonly apiKey?: string
      readonly clearApiKey?: boolean
      readonly syncedModels?: readonly string[]
      readonly openApiPrefix?: string
      readonly lastSyncedAt?: number
      readonly setAsDefault?: boolean
    },
    bridgeOrigin: string,
  ): Promise<CloudHubConfig> {
    const baseUrl = update.baseUrl.trim().replace(/\/+$/u, '')
    if (update.enabled && baseUrl !== '') {
      let parsed: URL
      try {
        parsed = new URL(baseUrl)
      } catch {
        throw new Error('底座地址格式无效，请以 http:// 或 https:// 开头')
      }
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('底座地址仅支持 http:// 或 https://')
      }
    }
    if (update.clearApiKey === true) {
      await this.storeSecret(CLOUD_HUB_KEY_REF, undefined)
    } else if (update.apiKey !== undefined && update.apiKey.trim() !== '') {
      await this.storeSecret(CLOUD_HUB_KEY_REF, update.apiKey.trim())
    }
    const syncedModels = update.syncedModels ?? this.doc.cloudHub.syncedModels
    const baseUrlChanged = baseUrl !== this.doc.cloudHub.baseUrl
    const openApiPrefix = update.openApiPrefix !== undefined
      ? update.openApiPrefix.trim().replace(/\/+$/u, '')
      : (baseUrlChanged ? undefined : this.doc.cloudHub.openApiPrefix)
    const lastSyncedAt = update.lastSyncedAt ?? this.doc.cloudHub.lastSyncedAt
    const cloudHub: CloudHubConfig = {
      enabled: update.enabled,
      baseUrl,
      apiKeyRef: CLOUD_HUB_KEY_REF,
      syncedModels,
      ...(openApiPrefix === undefined ? {} : { openApiPrefix }),
      ...(lastSyncedAt === undefined ? {} : { lastSyncedAt }),
    }
    const defaultFromHub = update.setAsDefault === true && update.enabled && syncedModels[0] !== undefined
    this.doc = {
      ...this.doc,
      cloudHub,
      ...(defaultFromHub ? { defaultProvider: CLOUD_HUB_PROVIDER_ID, defaultModel: syncedModels[0] } : {}),
    }
    await this.persist()
    await this.syncToHarnessSettings(bridgeOrigin)
    return cloudHub
  }

  /**
   * Persist a newly negotiated Web hub Open-Gateway prefix (`'/services/platform'` or `''`)
   * without touching credentials or re-syncing unrelated provider settings.
   * @param openApiPrefix - negotiated Open-Gateway URL prefix.
   */
  async setCloudHubOpenApiPrefix(openApiPrefix: string): Promise<void> {
    const normalized = openApiPrefix.trim().replace(/\/+$/u, '')
    if (this.doc.cloudHub.openApiPrefix === normalized) return
    this.doc = {
      ...this.doc,
      cloudHub: {
        ...this.doc.cloudHub,
        openApiPrefix: normalized,
      },
    }
    await this.persist()
  }

  /**
   * Update standalone local intranet service overrides (`ocr`, `speech`, `doc`, `kb`).
   * @param input - map of service updates with optional plaintext secrets.
   * @returns persisted standalone service endpoints map.
   */
  async updateServices(
    input: Partial<Record<keyof StandaloneServicesConfig, {
      readonly enabled: boolean
      readonly baseUrl: string
      readonly authMode: IntranetAuthMode
      readonly authHeaderName?: string
      readonly apiKey?: string
      readonly clearApiKey?: boolean
    }>>,
  ): Promise<StandaloneServicesConfig> {
    const validated: Array<{
      readonly kind: keyof StandaloneServicesConfig
      readonly ref: string
      readonly endpoint: StandaloneServiceEndpoint
      readonly clearApiKey: boolean
      readonly apiKey: string | undefined
    }> = []

    // Phase 1: Validate every field before writing any secret or mutating state (Fail-Loud).
    for (const kind of ['ocr', 'speech', 'doc', 'kb'] as const) {
      const entry = input[kind]
      if (entry === undefined) continue
      const baseUrl = entry.baseUrl.trim().replace(/\/+$/u, '')
      if (entry.enabled) {
        if (baseUrl === '') {
          throw new Error(`启用 ${kind} 单点服务前必须填写地址`)
        }
        let parsed: URL
        try {
          parsed = new URL(baseUrl)
        } catch {
          throw new Error(`${kind} 服务端点地址格式无效，请以 http:// 或 https:// 开头`)
        }
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          throw new Error(`${kind} 服务端点仅支持 http:// 或 https://`)
        }
      }
      const authMode = sanitizeAuthMode(entry.authMode)
      const authHeaderName = authMode === 'custom-header' ? entry.authHeaderName?.trim() : undefined
      if (authMode === 'custom-header') {
        if (authHeaderName === undefined || authHeaderName === '' || /[\r\n:]/u.test(authHeaderName)) {
          throw new Error(`${kind} 服务使用自定义请求头鉴权时必须提供合法的请求头名称`)
        }
      }
      const ref = serviceCredentialRef(kind)
      validated.push({
        kind,
        ref,
        clearApiKey: entry.clearApiKey === true,
        apiKey: entry.apiKey !== undefined && entry.apiKey.trim() !== '' ? entry.apiKey.trim() : undefined,
        endpoint: {
          enabled: entry.enabled,
          baseUrl,
          authMode,
          ...(authHeaderName === undefined || authHeaderName === '' ? {} : { authHeaderName }),
          apiKeyRef: ref,
        },
      })
    }

    // Phase 2: Commit validated secrets and configuration atomically.
    const next: Record<string, StandaloneServiceEndpoint> = { ...this.doc.services }
    for (const item of validated) {
      if (item.clearApiKey) {
        await this.storeSecret(item.ref, undefined)
      } else if (item.apiKey !== undefined) {
        await this.storeSecret(item.ref, item.apiKey)
      }
      next[item.kind] = item.endpoint
    }
    this.doc = {
      ...this.doc,
      services: next,
    }
    await this.persist()
    return this.doc.services
  }

  /**
   * Synchronize all enabled managed routes into `llm-pi-ai` and `agent-default-model` via `ctx.settings`.
   * Seeds `XIAOXIN_LOCAL_BRIDGE_TOKEN` in `ctx.credentials` so `llm-pi-ai` resolves it cleanly even
   * after `LaunchEnvironmentSnapshot` is frozen; preserves every user-authored native provider untouched.
   * @param bridgeOrigin - live loopback bridge origin (`http://127.0.0.1:<port>`).
   */
  async syncToHarnessSettings(bridgeOrigin: string): Promise<void> {
    await this.ensureLocalBridgeCredential().catch((error: unknown) => {
      this.warn('xiaoxin-desktop: failed seeding local bridge credential', error)
    })
    const settings = this.getSettings()
    if (settings === undefined) return

    const desiredProviders = new Map<string, Record<string, unknown>>()
    for (const node of this.doc.models) {
      if (!node.enabled) continue
      desiredProviders.set(node.id, {
        displayName: node.displayName,
        api: node.protocol,
        baseURL: `${bridgeOrigin}/local-llm/${encodeURIComponent(node.id)}`,
        apiKeyEnv: LOCAL_BRIDGE_TOKEN_ENV,
        models: [
          {
            id: node.modelId,
            name: node.displayName,
            contextWindow: node.contextWindow,
            maxTokens: node.maxTokens,
          },
        ],
      })
    }

    const hub = this.doc.cloudHub
    const hubHasKey = (await this.resolveSecret(hub.apiKeyRef)) !== undefined
    if (hub.enabled && hub.baseUrl.trim() !== '' && hubHasKey && hub.syncedModels.length > 0) {
      desiredProviders.set(CLOUD_HUB_PROVIDER_ID, {
        displayName: '渝电小信底座共享模型',
        api: 'openai-completions',
        baseURL: `${bridgeOrigin}/api/open/v1/llm/v1`,
        apiKeyEnv: LOCAL_BRIDGE_TOKEN_ENV,
        models: hub.syncedModels.map(id => ({
          id,
          name: id,
          contextWindow: DEFAULT_CONTEXT_WINDOW,
          maxTokens: DEFAULT_MAX_TOKENS,
        })),
      })
    }

    const previousManaged = new Set(this.doc.managedProviderIds ?? [])
    const nextManaged = [...desiredProviders.keys()]
    const ops: SettingsPathOp[] = []
    for (const [providerId, profile] of desiredProviders) {
      ops.push({ op: 'set', path: ['providers', providerId], value: profile })
    }
    for (const staleId of previousManaged) {
      if (!desiredProviders.has(staleId)) {
        ops.push({ op: 'unset', path: ['providers', staleId] })
      }
    }

    let mutateSucceeded = true
    if (ops.length > 0) {
      try {
        await settings.mutate('llm-pi-ai', ops)
      } catch (error) {
        mutateSucceeded = false
        this.warn('xiaoxin-desktop: failed syncing llm-pi-ai providers', error)
      }
    }

    const managedChanged = previousManaged.size !== nextManaged.length
      || nextManaged.some(id => !previousManaged.has(id))
    if (mutateSucceeded && managedChanged) {
      this.doc = { ...this.doc, managedProviderIds: nextManaged }
      if (!this.corruptedOnDisk) {
        await this.persist()
      }
    }

    if (this.doc.defaultProvider !== undefined && this.doc.defaultModel !== undefined
      && desiredProviders.has(this.doc.defaultProvider)) {
      try {
        await settings.mutate('agent-default-model', [
          { op: 'set', path: ['provider'], value: this.doc.defaultProvider },
          { op: 'set', path: ['model'], value: this.doc.defaultModel },
          { op: 'unset', path: ['reasoningEffort'] },
        ])
      } catch (error) {
        this.warn('xiaoxin-desktop: failed syncing agent-default-model', error)
      }
    } else if (typeof settings.describe === 'function') {
      try {
        const entry = settings.describe().find(item => item.ns === 'agent-default-model')
        const value = entry?.value
        const provider = isRecord(value) && typeof value.provider === 'string' ? value.provider : ''
        if (provider === 'deepseek-official' || provider === 'deepseek-account') {
          await settings.mutate('agent-default-model', [
            { op: 'set', path: ['provider'], value: 'intranet' },
            { op: 'set', path: ['model'], value: 'default' },
            { op: 'unset', path: ['reasoningEffort'] },
          ])
        }
      } catch (error) {
        this.warn('xiaoxin-desktop: failed clearing legacy public default model', error)
      }
    }
  }
}
