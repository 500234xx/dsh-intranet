/**
 * Loopback-only HTTP bridge (`127.0.0.1:18935`, with `EADDRINUSE` fallback to `:0`)
 * serving two local routes:
 * 1. `/local-llm/<nodeId>/*` — Web-aligned five-element direct intranet LLM proxy
 *    (exact full URL or base URL, verbatim/Bearer/custom-header auth, `extra_body` merge).
 * 2. `/api/open/v1/*` — Open-Gateway compatible outbound proxy to an optional
 *    `dsh-web-intranet` hub or user-configured standalone local endpoints, returning
 *    Fail-Loud HTTP `503` Chinese JSON diagnostics when unconfigured.
 */

import http from 'node:http'
import https from 'node:https'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import type {
  IntranetAuthMode,
  IntranetModelNode,
  ProbeResult,
  StandaloneServiceEndpoint,
  XiaoxinDesktopConfig,
} from './types.ts'

/** Default loopback port matching `dsh-web-intranet` `dsh-web-mcp.mjs`. */
export const DEFAULT_LOOPBACK_PORT = 18935

/** Default per-request upstream timeout in milliseconds. */
export const DEFAULT_BRIDGE_TIMEOUT_MS = 300_000

/** Default timeout for direct `max_tokens=1` model/hub connectivity probes. */
export const DEFAULT_PROBE_TIMEOUT_MS = 20_000

/** Runtime secret resolver injected by the Host config store. */
export type SecretResolver = (ref: string | undefined) => Promise<string | undefined>

/** Options for constructing a {@link XiaoxinLoopbackBridge}. */
export interface LoopbackBridgeOptions {
  /** Preferred loopback port (defaults to `DSH_OPEN_LOOPBACK_PORT` or `18935`). */
  readonly preferredPort?: number
  /** Upstream request timeout in milliseconds. */
  readonly timeoutMs?: number
  /** Live config snapshot reader invoked per request. */
  readonly getConfig: () => XiaoxinDesktopConfig
  /** Secret lookup resolving credential references strictly in memory. */
  readonly resolveSecret: SecretResolver
  /** Optional diagnostic logger. */
  readonly log?: {
    readonly info?: (message: string) => void
    readonly warn?: (message: string) => void
  }
}

/** Capability category resolved from `/api/open/v1/<prefix>/...`. */
export type OpenGatewayCapability =
  | 'ocr'
  | 'speech'
  | 'doc'
  | 'kb'
  | 'llm'
  | 'image'
  | 'embedding'
  | 'rerank'
  | 'library'
  | 'idp'
  | 'directory'
  | 'decision'
  | 'collab'
  | 'mcp'
  | 'catalog'
  | 'general'

const CAPABILITY_LABELS: Readonly<Record<OpenGatewayCapability, string>> = {
  ocr: '文档与图像 OCR 识别',
  speech: '语音识别与合成（ASR/TTS）',
  doc: '文档与 OFD 格式转换',
  kb: '公司知识库检索',
  llm: '共享模型路由池',
  image: '图像生成与编辑',
  embedding: '文本向量化（Embedding）',
  rerank: '语义重排序（Rerank）',
  library: '云端个人资料库',
  idp: '实名人员名录（IDP）',
  directory: '平台数字员工与技能目录',
  decision: 'System-One 快速结构化决策',
  collab: '协作能力接口',
  mcp: 'Web 底座 Streamable-HTTP MCP',
  catalog: '开放能力目录',
  general: '开放能力网关',
}

/**
 * Determine which open-gateway capability an `/api/open/v1/*` path targets.
 * @param pathname - request pathname starting with `/api/open/v1`.
 * @returns normalized capability bucket.
 */
export function classifyOpenGatewayCapability(pathname: string): OpenGatewayCapability {
  const rest = pathname.replace(/^\/api\/open\/v1\/?/u, '')
  const segments = rest.split('/').filter(Boolean)
  const head = segments[0]?.toLowerCase() ?? ''
  if (head === 'mcp' || segments.at(-1)?.toLowerCase() === 'mcp') return 'mcp'
  if (head === 'catalog') return 'catalog'
  if (head === 'vision' || head === 'ocr') return 'ocr'
  if (head === 'speech' || head === 'asr' || head === 'tts') return 'speech'
  if (head === 'doc' || head === 'convert') return 'doc'
  if (head === 'kb' || head === 'knowledge') return 'kb'
  if (head === 'llm') return 'llm'
  if (head === 'image' || head === 'images') return 'image'
  if (head === 'embedding' || head === 'embeddings') return 'embedding'
  if (head === 'rerank') return 'rerank'
  if (head === 'library') return 'library'
  if (head === 'idp') return 'idp'
  if (head === 'directory') return 'directory'
  if (head === 'decision') return 'decision'
  if (head === 'collab') return 'collab'
  return 'general'
}

/**
 * Build ordered candidate Web hub Open-Gateway URLs supporting both `dsh-web-intranet`'s
 * native `/services/platform/api/open/v1` mount and direct `/api/open/v1` reverse proxies.
 * @param baseUrl - user-supplied Web hub base URL.
 * @param openSubpath - subpath starting with `/` after `/api/open/v1` (e.g. `/catalog` or `/llm/v1/models`).
 * @param preferredPrefix - previously negotiated prefix (`'/services/platform'` or `''`), if known.
 * @returns ordered candidate descriptors with their normalized prefix.
 */
export function buildHubOpenApiCandidates(
  baseUrl: string,
  openSubpath: string,
  preferredPrefix?: string,
): readonly [{ readonly url: string; readonly prefix: string }, ...Array<{ readonly url: string; readonly prefix: string }>] {
  const trimmed = baseUrl.trim().replace(/\/+$/u, '')
  const suffix = openSubpath === '' ? '' : (openSubpath.startsWith('/') ? openSubpath : `/${openSubpath}`)
  if (/\/api\/open\/v1$/iu.test(trimmed)) {
    const baseWithoutOpen = trimmed.replace(/\/api\/open\/v1$/iu, '')
    const prefix = /\/services\/platform$/iu.test(baseWithoutOpen) ? '/services/platform' : ''
    return [{ url: `${trimmed}${suffix}`, prefix }]
  }
  if (/\/services\/platform$/iu.test(trimmed)) {
    return [{ url: `${trimmed}/api/open/v1${suffix}`, prefix: '/services/platform' }]
  }
  const firstPrefix = preferredPrefix === '' ? '' : '/services/platform'
  const secondPrefix = preferredPrefix === '' ? '/services/platform' : ''
  return [
    { url: `${trimmed}${firstPrefix}/api/open/v1${suffix}`, prefix: firstPrefix },
    { url: `${trimmed}${secondPrefix}/api/open/v1${suffix}`, prefix: secondPrefix },
  ]
}

/**
 * Resolve one concrete Web hub Open-Gateway URL for loopback forwarding.
 * @param baseUrl - configured Web hub base URL.
 * @param pathname - incoming loopback pathname (`/api/open/v1/...`).
 * @param search - raw query string including leading `?`, or empty string.
 * @param openApiPrefix - negotiated hub prefix (`'/services/platform'` or `''`), if known.
 * @returns target HTTP(S) URL.
 */
export function resolveHubOpenApiUrl(
  baseUrl: string,
  pathname: string,
  search = '',
  openApiPrefix?: string,
): URL {
  const subpath = pathname.replace(/^\/api\/open\/v1/u, '')
  const candidates = buildHubOpenApiCandidates(baseUrl, subpath, openApiPrefix ?? '')
  return new URL(`${candidates[0].url}${search}`)
}

/**
 * Assemble the exact outbound authentication header name and value without adding unwanted prefixes.
 * @param authMode - configured auth strategy.
 * @param secret - stored secret string, if any.
 * @param customHeaderName - header name used when `authMode === 'custom-header'`.
 * @returns header tuple or undefined when no auth header should be sent.
 */
export function buildOutboundAuthHeader(
  authMode: IntranetAuthMode,
  secret: string | undefined,
  customHeaderName?: string,
): readonly [string, string] | undefined {
  if (authMode === 'none') return undefined
  const trimmed = secret?.trim() ?? ''
  if (trimmed === '') return undefined
  if (authMode === 'bearer') {
    const value = /^bearer\s+/iu.test(trimmed) ? trimmed : `Bearer ${trimmed}`
    return ['authorization', value]
  }
  if (authMode === 'custom-header') {
    const headerName = customHeaderName?.trim() ?? ''
    if (headerName === '' || /[\r\n:]/u.test(headerName)) return undefined
    return [headerName, trimmed]
  }
  // `verbatim`: preserve the exact user-entered value in `Authorization` (no auto `Bearer `).
  return ['authorization', trimmed]
}

/**
 * Build the exact upstream URL for one direct intranet model node.
 * @param node - target direct intranet model node.
 * @param subpath - path segment after `/local-llm/<nodeId>` (e.g. `/chat/completions`).
 * @param search - raw query string including leading `?`, or empty string.
 * @returns resolved HTTP(S) target URL.
 */
export function resolveModelTargetUrl(
  node: Pick<IntranetModelNode, 'endpointUrl' | 'urlMode' | 'protocol'>,
  subpath: string,
  search = '',
): URL {
  const trimmed = node.endpointUrl.trim()
  if (trimmed === '') throw new Error('模型节点未配置 API 地址')
  const parsed = new URL(trimmed)
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('模型 API 地址仅支持 http:// 或 https://')
  }
  if (node.urlMode === 'exact') {
    if (search && parsed.search === '') parsed.search = search
    return parsed
  }
  const normalizedBase = trimmed.replace(/\/+$/u, '')
  const fallbackSubpath = node.protocol === 'anthropic-messages' ? '/v1/messages' : '/chat/completions'
  const effectiveSubpath = subpath === '' || subpath === '/' ? fallbackSubpath : (subpath.startsWith('/') ? subpath : `/${subpath}`)
  // Avoid duplicating `/v1/messages` when base URL already ends with `/v1`.
  const dedupedSubpath = normalizedBase.endsWith('/v1') && effectiveSubpath.startsWith('/v1/')
    ? effectiveSubpath.slice(3)
    : effectiveSubpath
  return new URL(`${normalizedBase}${dedupedSubpath}${search}`)
}

/**
 * Merge optional `extraBody` JSON fields into an outgoing JSON request payload without losing caller messages.
 * @param rawBody - raw UTF-8 JSON body buffer from the local client.
 * @param node - target model node carrying `modelId` and optional `extraBody`.
 * @returns rewritten UTF-8 buffer ready for upstream delivery.
 */
export function rewriteModelRequestBody(
  rawBody: Buffer,
  node: Pick<IntranetModelNode, 'modelId' | 'extraBody'>,
): Buffer {
  if (rawBody.byteLength === 0) return rawBody
  let parsed: unknown
  try {
    parsed = JSON.parse(rawBody.toString('utf8'))
  } catch {
    return rawBody
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return rawBody
  const body = parsed as Record<string, unknown>
  const merged: Record<string, unknown> = {
    ...body,
    ...(node.extraBody ?? {}),
    model: node.modelId || body.model,
  }
  return Buffer.from(JSON.stringify(merged), 'utf8')
}

/**
 * Probe one direct intranet LLM node with a minimal `max_tokens=1` request without requiring `/models`.
 * @param node - model node parameters to test.
 * @param secret - plaintext secret value for this probe.
 * @param fetchImpl - injectable fetch implementation for unit tests.
 * @param timeoutMs - probe timeout in milliseconds.
 * @returns structured latency and diagnostic outcome.
 */
export async function probeModelNode(
  node: Pick<IntranetModelNode, 'modelId' | 'protocol' | 'urlMode' | 'endpointUrl' | 'authMode' | 'authHeaderName' | 'extraBody'>,
  secret: string | undefined,
  fetchImpl: typeof fetch = globalThis.fetch,
  timeoutMs = DEFAULT_PROBE_TIMEOUT_MS,
): Promise<ProbeResult> {
  const started = performance.now()
  let target: URL
  try {
    const defaultPath = node.protocol === 'anthropic-messages' ? '/v1/messages' : '/chat/completions'
    target = resolveModelTargetUrl(node, defaultPath)
  } catch (error) {
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - started),
      message: error instanceof Error ? error.message : String(error),
    }
  }

  const headers: Record<string, string> = {
    'content-type': 'application/json',
    accept: 'application/json',
  }
  if (node.protocol === 'anthropic-messages') {
    headers['anthropic-version'] = '2023-06-01'
  }
  const auth = buildOutboundAuthHeader(node.authMode, secret, node.authHeaderName)
  if (auth !== undefined) {
    headers[auth[0]] = auth[1]
  }

  const payload: Record<string, unknown> = {
    model: node.modelId,
    messages: [{ role: 'user', content: 'hi' }],
    max_tokens: 1,
    stream: false,
    ...(node.extraBody ?? {}),
  }

  try {
    const response = await fetchImpl(target.href, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    })
    const latencyMs = Math.round(performance.now() - started)
    const rawText = await response.text().catch(() => '')
    if (response.ok) {
      return {
        ok: true,
        status: response.status,
        latencyMs,
        targetUrl: target.href,
        message: `连接成功（HTTP ${String(response.status)}，${String(latencyMs)} ms）`,
      }
    }
    const snippet = rawText.trim().slice(0, 220)
    return {
      ok: false,
      status: response.status,
      latencyMs,
      targetUrl: target.href,
      message: snippet !== ''
        ? `上游返回 HTTP ${String(response.status)}：${snippet}`
        : `上游返回 HTTP ${String(response.status)}`,
    }
  } catch (error) {
    const latencyMs = Math.round(performance.now() - started)
    const detail = error instanceof Error ? error.message : String(error)
    return {
      ok: false,
      latencyMs,
      targetUrl: target.href,
      message: `连接失败：${detail}`,
    }
  }
}

/**
 * Probe an optional `dsh-web-intranet` hub outbound and pull available logical model tiers.
 * @param baseUrl - Web hub base URL.
 * @param apiKey - user-supplied `ak-*` or bearer token.
 * @param fetchImpl - injectable fetch implementation for unit tests.
 * @param timeoutMs - probe timeout in milliseconds.
 * @returns connectivity status and discovered logical model ids.
 */
export async function probeCloudHub(
  baseUrl: string,
  apiKey: string | undefined,
  fetchImpl: typeof fetch = globalThis.fetch,
  timeoutMs = DEFAULT_PROBE_TIMEOUT_MS,
): Promise<ProbeResult> {
  const started = performance.now()
  const normalized = baseUrl.trim().replace(/\/+$/u, '')
  if (normalized === '') {
    return { ok: false, latencyMs: 0, message: '请先填写渝电小信 Web 底座地址' }
  }
  let parsed: URL
  try {
    parsed = new URL(normalized)
  } catch {
    return { ok: false, latencyMs: 0, message: '底座地址格式无效，请以 http:// 或 https:// 开头' }
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, latencyMs: 0, message: '底座地址仅支持 http:// 或 https://' }
  }
  const token = apiKey?.trim() ?? ''
  if (token === '') {
    return { ok: false, latencyMs: 0, message: '请填写从渝电小信 Web 端获取的 ak-* 访问密钥' }
  }

  const candidates = buildHubOpenApiCandidates(normalized, '/llm/v1/models')
  const authHeader = /^(?:bearer|token)\s+/iu.test(token) ? token : `Bearer ${token}`
  let lastUrl = candidates[0].url
  try {
    let lastFailure: ProbeResult | undefined
    for (const [index, candidate] of candidates.entries()) {
      lastUrl = candidate.url
      const res = await fetchImpl(candidate.url, {
        method: 'GET',
        headers: {
          accept: 'application/json',
          authorization: authHeader,
        },
        signal: AbortSignal.timeout(timeoutMs),
      })
      const rawText = await res.text().catch(() => '')
      const latencyMs = Math.round(performance.now() - started)

      if (!res.ok) {
        lastFailure = {
          ok: false,
          status: res.status,
          latencyMs,
          targetUrl: lastUrl,
          message: rawText.trim() !== ''
            ? `底座鉴权或接口失败（HTTP ${String(res.status)}）：${rawText.trim().slice(0, 200)}`
            : `底座返回 HTTP ${String(res.status)}`,
        }
        // Auth errors (401/403) prove the endpoint exists; fail immediately without retrying alternate prefix.
        if (res.status === 401 || res.status === 403 || index === candidates.length - 1) {
          return lastFailure
        }
        continue
      }

      let parsedJson: unknown
      try {
        parsedJson = JSON.parse(rawText)
      } catch {
        const snippet = rawText.trim().slice(0, 120)
        lastFailure = {
          ok: false,
          status: res.status,
          latencyMs,
          targetUrl: lastUrl,
          message: `底座返回了非 JSON 响应（可能被网关/SSO 登录页拦截）：${snippet}`,
        }
        if (index === candidates.length - 1) return lastFailure
        continue
      }

      const rawList = typeof parsedJson === 'object' && parsedJson !== null && 'data' in parsedJson
        ? (parsedJson as { data?: unknown }).data
        : undefined
      if (!Array.isArray(rawList)) {
        lastFailure = {
          ok: false,
          status: res.status,
          latencyMs,
          targetUrl: lastUrl,
          message: '底座模型列表响应缺少 data 数组，请确认地址指向渝电小信 Web 底座',
        }
        if (index === candidates.length - 1) return lastFailure
        continue
      }

      const models = rawList
        .map(entry => (typeof entry === 'object' && entry !== null && 'id' in entry && typeof (entry as { id?: unknown }).id === 'string'
          ? (entry as { id: string }).id.trim()
          : ''))
        .filter(id => id !== '')
      if (models.length === 0) {
        return {
          ok: false,
          status: res.status,
          latencyMs,
          targetUrl: lastUrl,
          message: '底座未返回任何可用逻辑模型档位，请检查 Web 端密钥权限或模型池配置',
        }
      }

      return {
        ok: true,
        status: res.status,
        latencyMs,
        targetUrl: lastUrl,
        models,
        openApiPrefix: candidate.prefix,
        message: `已单向连通渝电小信底座，同步 ${String(models.length)} 个共享模型档位（${String(latencyMs)} ms）`,
      }
    }
    return lastFailure ?? {
      ok: false,
      latencyMs: Math.round(performance.now() - started),
      targetUrl: lastUrl,
      message: '底座探活未命中可用的开放能力网关路径',
    }
  } catch (error) {
    const latencyMs = Math.round(performance.now() - started)
    return {
      ok: false,
      latencyMs,
      targetUrl: lastUrl,
      message: `无法连接渝电小信底座：${error instanceof Error ? error.message : String(error)}`,
    }
  }
}

function writeJson(res: ServerResponse, status: number, payload: unknown): void {
  if (res.headersSent || res.destroyed) return
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(JSON.stringify(payload))
}

function readRequestBody(req: IncomingMessage, maxBytes = 64 * 1024 * 1024): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let total = 0
    let settled = false
    const finish = (err?: Error) => {
      if (settled) return
      settled = true
      if (err !== undefined) reject(err)
      else resolve(Buffer.concat(chunks))
    }
    req.on('data', (chunk: Buffer | string) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      total += buf.byteLength
      if (total > maxBytes) {
        finish(new Error('Request payload too large'))
        req.destroy()
        return
      }
      chunks.push(buf)
    })
    req.on('end', () => { finish() })
    req.on('aborted', () => { finish(new Error('Client request aborted')) })
    req.on('close', () => { if (!req.complete) finish(new Error('Client connection closed early')) })
    req.on('error', (error: Error) => { finish(error) })
  })
}

function forwardUpstreamStream(
  req: IncomingMessage,
  res: ServerResponse,
  target: URL,
  headers: Record<string, string | string[]>,
  timeoutMs: number,
  bodyOverride?: Buffer,
): void {
  req.socket.setNoDelay(true)
  res.socket?.setNoDelay(true)
  const client = target.protocol === 'https:' ? https : http
  const upstreamReq = client.request(
    {
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port || (target.protocol === 'https:' ? 443 : 80),
      method: req.method ?? 'POST',
      path: `${target.pathname}${target.search}`,
      headers,
      timeout: timeoutMs,
    },
    (upstreamRes) => {
      upstreamRes.socket.setNoDelay(true)
      const outHeaders: Record<string, string | string[]> = {}
      for (const [key, value] of Object.entries(upstreamRes.headers)) {
        if (value === undefined) continue
        const lower = key.toLowerCase()
        if (lower === 'connection' || lower === 'transfer-encoding' || lower === 'keep-alive') continue
        outHeaders[key] = value
      }
      const contentType = String(outHeaders['content-type'] ?? '').toLowerCase()
      if (contentType.includes('text/event-stream')) {
        outHeaders['cache-control'] = outHeaders['cache-control'] ?? 'no-cache, no-transform'
        outHeaders['x-accel-buffering'] = 'no'
        delete outHeaders['content-length']
      }
      res.writeHead(upstreamRes.statusCode ?? 502, outHeaders)
      res.flushHeaders()
      upstreamRes.on('data', (chunk: Buffer) => {
        if (!res.writableEnded && !res.destroyed) res.write(chunk)
      })
      upstreamRes.on('end', () => {
        if (!res.writableEnded && !res.destroyed) res.end()
      })
      upstreamRes.on('error', () => {
        if (!res.destroyed) res.destroy()
      })
    },
  )
  upstreamReq.on('socket', (sock) => { sock.setNoDelay(true) })
  upstreamReq.on('timeout', () => { upstreamReq.destroy(new Error('上游服务响应超时')) })
  upstreamReq.on('error', (error) => {
    if (!res.headersSent) {
      writeJson(res, 502, {
        ok: false,
        error: {
          code: 'upstream_unreachable',
          message: `上游服务不可达：${error.message}`,
        },
      })
    } else if (!res.destroyed) {
      res.destroy()
    }
  })
  res.on('close', () => {
    if (!res.writableEnded && !upstreamReq.destroyed) upstreamReq.destroy()
  })
  if (bodyOverride !== undefined) {
    upstreamReq.end(bodyOverride)
  } else {
    req.on('error', () => { if (!upstreamReq.destroyed) upstreamReq.destroy() })
    req.pipe(upstreamReq)
  }
}

function sanitizeIncomingHeaders(req: IncomingMessage, target: URL): Record<string, string | string[]> {
  const headers: Record<string, string | string[]> = {}
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue
    const lower = key.toLowerCase()
    if (
      lower === 'host'
      || lower === 'connection'
      || lower === 'keep-alive'
      || lower === 'cookie'
      || lower === 'authorization'
      || lower === 'x-api-key'
      || lower === 'transfer-encoding'
    ) {
      continue
    }
    headers[lower] = value
  }
  headers.host = target.host
  return headers
}

/**
 * Local loopback HTTP bridge owned by the Xiaoxin Desktop Host plugin.
 * Binds exclusively to `127.0.0.1` and disposes cleanly with the Cordis fiber.
 */
export class XiaoxinLoopbackBridge {
  private server: Server | undefined
  private boundPort = 0
  private readonly preferredPort: number
  private readonly timeoutMs: number

  /** @param options - port preference, live config reader, and secret resolver. */
  constructor(private readonly options: LoopbackBridgeOptions) {
    const envPort = Number(process.env.DSH_OPEN_LOOPBACK_PORT ?? '')
    this.preferredPort = options.preferredPort
      ?? (Number.isSafeInteger(envPort) && envPort > 0 && envPort <= 65535 ? envPort : DEFAULT_LOOPBACK_PORT)
    this.timeoutMs = options.timeoutMs ?? DEFAULT_BRIDGE_TIMEOUT_MS
  }

  /** Actual loopback port currently bound (0 before `start()`). */
  get port(): number { return this.boundPort }

  /** Loopback origin such as `http://127.0.0.1:18935`. */
  get origin(): string { return `http://127.0.0.1:${String(this.boundPort)}` }

  /** Open-Gateway base URL exported to child shells and plugins (`DSH_OPEN_API_URL`). */
  get openApiBaseUrl(): string { return `${this.origin}/api/open/v1` }

  /**
   * Build the local loopback base URL for one direct intranet model node.
   * @param nodeId - model node slug.
   * @returns loopback URL consumed by `llm-pi-ai`.
   */
  localModelBaseUrl(nodeId: string): string {
    return `${this.origin}/local-llm/${encodeURIComponent(nodeId)}`
  }

  /**
   * Bind `127.0.0.1:<preferredPort>`, automatically falling back to `127.0.0.1:0` on `EADDRINUSE`.
   * @returns the actual bound loopback port.
   */
  async start(): Promise<number> {
    if (this.server !== undefined) return this.boundPort
    const server = http.createServer((req, res) => {
      void this.handleRequest(req, res).catch((error: unknown) => {
        writeJson(res, 500, {
          ok: false,
          error: {
            code: 'bridge_internal_error',
            message: error instanceof Error ? error.message : String(error),
          },
        })
      })
    })
    server.requestTimeout = 0
    server.headersTimeout = Math.max(this.timeoutMs + 5_000, 305_000)
    server.keepAliveTimeout = 65_000

    const listenOn = (port: number): Promise<number> => new Promise((resolve, reject) => {
      const onError = (error: NodeJS.ErrnoException): void => {
        server.off('listening', onListening)
        reject(error)
      }
      const onListening = (): void => {
        server.off('error', onError)
        const address = server.address() as AddressInfo | null
        if (address === null) {
          reject(new Error('loopback bridge: bound without address'))
          return
        }
        resolve(address.port)
      }
      server.once('error', onError)
      server.once('listening', onListening)
      server.listen(port, '127.0.0.1')
    })

    try {
      this.boundPort = await listenOn(this.preferredPort)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EADDRINUSE' && this.preferredPort !== 0) {
        this.options.log?.warn?.(
          `xiaoxin-desktop: loopback port ${String(this.preferredPort)} in use; falling back to dynamic loopback port`,
        )
        this.boundPort = await listenOn(0)
      } else {
        server.close()
        throw error
      }
    }
    this.server = server
    server.unref()
    this.options.log?.info?.(`xiaoxin-desktop: loopback bridge listening at ${this.origin}`)
    return this.boundPort
  }

  /** Close the loopback HTTP listener and drop active sockets. */
  async stop(): Promise<void> {
    const server = this.server
    this.server = undefined
    this.boundPort = 0
    if (server === undefined) return
    await new Promise<void>((resolve) => {
      server.close(() => { resolve() })
      server.closeAllConnections()
    })
  }

  private async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const rawUrl = req.url ?? '/'
    const parsed = new URL(rawUrl, 'http://127.0.0.1')
    const pathname = parsed.pathname

    if (pathname === '/healthz') {
      writeJson(res, 200, { ok: true, port: this.boundPort, openApiBaseUrl: this.openApiBaseUrl })
      return
    }

    if (pathname.startsWith('/local-llm/')) {
      await this.handleLocalLlm(req, res, pathname, parsed.search)
      return
    }

    if (pathname === '/api/open/v1' || pathname.startsWith('/api/open/v1/')) {
      await this.handleOpenGateway(req, res, pathname, parsed.search)
      return
    }

    writeJson(res, 403, {
      ok: false,
      error: {
        code: 'loopback_route_forbidden',
        message: '本机回环桥仅允许访问 /local-llm/*、/api/open/v1/* 与 /healthz',
      },
    })
  }

  private async handleLocalLlm(
    req: IncomingMessage,
    res: ServerResponse,
    pathname: string,
    search: string,
  ): Promise<void> {
    const afterPrefix = pathname.slice('/local-llm/'.length)
    const slashIndex = afterPrefix.indexOf('/')
    const encodedId = slashIndex === -1 ? afterPrefix : afterPrefix.slice(0, slashIndex)
    const subpath = slashIndex === -1 ? '' : afterPrefix.slice(slashIndex)
    let nodeId: string
    try {
      nodeId = decodeURIComponent(encodedId)
    } catch {
      writeJson(res, 400, { ok: false, error: { code: 'invalid_node_id', message: '模型节点标识无效' } })
      return
    }

    const config = this.options.getConfig()
    const node = config.models.find(candidate => candidate.id === nodeId)
    if (node === undefined || !node.enabled) {
      writeJson(res, 404, {
        ok: false,
        error: {
          code: 'model_node_not_found',
          message: `未找到已启用的内网模型节点：${nodeId}`,
        },
      })
      return
    }

    let target: URL
    try {
      target = resolveModelTargetUrl(node, subpath, search)
    } catch (error) {
      writeJson(res, 400, {
        ok: false,
        error: {
          code: 'invalid_endpoint_url',
          message: error instanceof Error ? error.message : String(error),
        },
      })
      return
    }

    const secret = await this.options.resolveSecret(node.apiKeyRef)
    const headers = sanitizeIncomingHeaders(req, target)
    const auth = buildOutboundAuthHeader(node.authMode, secret, node.authHeaderName)
    if (auth !== undefined) {
      headers[auth[0]] = auth[1]
    }
    if (node.protocol === 'anthropic-messages' && headers['anthropic-version'] === undefined) {
      headers['anthropic-version'] = '2023-06-01'
    }

    const method = (req.method ?? 'POST').toUpperCase()
    const isJson = (req.headers['content-type'] ?? '').toLowerCase().includes('application/json')
    if (method === 'POST' && isJson) {
      const rawBody = await readRequestBody(req)
      const rewritten = rewriteModelRequestBody(rawBody, node)
      headers['content-length'] = String(rewritten.byteLength)
      forwardUpstreamStream(req, res, target, headers, this.timeoutMs, rewritten)
      return
    }

    forwardUpstreamStream(req, res, target, headers, this.timeoutMs)
  }

  private async handleOpenGateway(
    req: IncomingMessage,
    res: ServerResponse,
    pathname: string,
    search: string,
  ): Promise<void> {
    const capability = classifyOpenGatewayCapability(pathname)
    const config = this.options.getConfig()

    // 1. Check user-configured standalone local service override first.
    const standalone = this.resolveStandaloneService(config, capability)
    if (standalone !== undefined) {
      const target = this.buildStandaloneTargetUrl(standalone.baseUrl, pathname, capability, search)
      const secret = await this.options.resolveSecret(standalone.apiKeyRef)
      const headers = sanitizeIncomingHeaders(req, target)
      const auth = buildOutboundAuthHeader(standalone.authMode, secret, standalone.authHeaderName)
      if (auth !== undefined) headers[auth[0]] = auth[1]
      forwardUpstreamStream(req, res, target, headers, this.timeoutMs)
      return
    }

    // 2. Otherwise fall back to unidirectional outbound Web hub if connected.
    const hub = config.cloudHub
    if (hub.enabled && hub.baseUrl.trim() !== '') {
      const target = resolveHubOpenApiUrl(hub.baseUrl, pathname, search, hub.openApiPrefix)
      const token = await this.options.resolveSecret(hub.apiKeyRef)
      if (!token?.trim()) {
        writeJson(res, 503, {
          ok: false,
          error: {
            code: 'service_unconfigured',
            message: '已开启「连接渝电小信底座」，但尚未填写有效的 ak-* 密钥，请在「设置 → 内网模型与服务」补充。',
          },
        })
        return
      }
      const headers = sanitizeIncomingHeaders(req, target)
      const trimmedToken = token.trim()
      headers.authorization = /^(?:bearer|token)\s+/iu.test(trimmedToken)
        ? trimmedToken
        : `Bearer ${trimmedToken}`
      forwardUpstreamStream(req, res, target, headers, this.timeoutMs)
      return
    }

    // 3. Fail-Loud HTTP 503 with actionable Chinese message when completely unconfigured.
    const label = CAPABILITY_LABELS[capability]
    writeJson(res, 503, {
      ok: false,
      error: {
        code: 'service_unconfigured',
        capability,
        message: `${label}尚未配置：当前处于纯单机模式，请在「设置 → 内网模型与服务」中连接渝电小信 Web 底座（填写地址与 ak-* 密钥）或配置独立内网服务端点。`,
      },
    })
  }

  private resolveStandaloneService(
    config: XiaoxinDesktopConfig,
    capability: OpenGatewayCapability,
  ): StandaloneServiceEndpoint | undefined {
    let endpoint: StandaloneServiceEndpoint | undefined
    if (capability === 'ocr') endpoint = config.services.ocr
    else if (capability === 'speech') endpoint = config.services.speech
    else if (capability === 'doc') endpoint = config.services.doc
    else if (capability === 'kb') endpoint = config.services.kb
    if (endpoint !== undefined && endpoint.enabled && endpoint.baseUrl.trim() !== '') {
      return endpoint
    }
    return undefined
  }

  private buildStandaloneTargetUrl(
    baseUrl: string,
    pathname: string,
    capability: OpenGatewayCapability,
    search: string,
  ): URL {
    const trimmed = baseUrl.trim().replace(/\/+$/u, '')
    // Strip `/api/open/v1/<prefix>` so a standalone service base URL receives the capability subpath cleanly.
    const prefixPattern = capability === 'ocr'
      ? /^\/api\/open\/v1\/(?:vision|ocr)/u
      : capability === 'speech'
        ? /^\/api\/open\/v1\/(?:speech|asr|tts)/u
        : capability === 'doc'
          ? /^\/api\/open\/v1\/(?:doc|convert)/u
          : /^\/api\/open\/v1\/(?:kb|knowledge)/u
    const suffix = pathname.replace(prefixPattern, '')
    return new URL(`${trimmed}${suffix}${search}`)
  }
}
