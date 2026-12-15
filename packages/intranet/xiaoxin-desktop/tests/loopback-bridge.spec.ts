/**
 * TDD integration tests for the Xiaoxin Desktop loopback bridge (`127.0.0.1:18935` + `:0` fallback):
 * - Five-element direct intranet LLM routing (verbatim `Authorization`, `Bearer`, custom header,
 *   exact full URL without appending `/chat/completions`, standard base URL, `extraBody` merge,
 *   Anthropic Messages, `max_tokens=1` direct probe without `/models`).
 * - `/api/open/v1/*` unidirectional outbound forwarding to optional `dsh-web-intranet` hub (with SSE),
 *   standalone service override precedence, and Fail-Loud HTTP `503` Chinese JSON when unconfigured.
 */

import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import {
  XiaoxinLoopbackBridge,
  buildOutboundAuthHeader,
  classifyOpenGatewayCapability,
  probeCloudHub,
  probeModelNode,
  resolveModelTargetUrl,
} from '../src/loopback-bridge.ts'
import type { XiaoxinDesktopConfig } from '../src/types.ts'

interface CapturedRequest {
  readonly method: string
  readonly url: string
  readonly headers: http.IncomingHttpHeaders
  readonly body: string
}

async function startMockServer(
  handler: (req: CapturedRequest, res: http.ServerResponse) => void,
): Promise<{ readonly url: string; readonly requests: CapturedRequest[]; close(): Promise<void> }> {
  const requests: CapturedRequest[] = []
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => { chunks.push(chunk) })
    req.on('end', () => {
      const captured: CapturedRequest = {
        method: req.method ?? 'GET',
        url: req.url ?? '/',
        headers: req.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      }
      requests.push(captured)
      handler(captured, res)
    })
  })
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', () => { resolve() }) })
  const { port } = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${String(port)}`,
    requests,
    close: () => new Promise<void>((resolve) => { server.close(() => { resolve() }); server.closeAllConnections?.() }),
  }
}

const cleanups: Array<() => Promise<void>> = []

afterEach(async () => {
  while (cleanups.length > 0) {
    await cleanups.pop()?.()
  }
})

describe('loopback bridge helpers', () => {
  it('constructs exact outbound auth headers without altering verbatim keys', () => {
    expect(buildOutboundAuthHeader('none', 'secret')).toBeUndefined()
    expect(buildOutboundAuthHeader('verbatim', 'raw-token-no-prefix')).toEqual(['authorization', 'raw-token-no-prefix'])
    expect(buildOutboundAuthHeader('verbatim', 'Bearer already-prefixed')).toEqual(['authorization', 'Bearer already-prefixed'])
    expect(buildOutboundAuthHeader('bearer', 'sk-123')).toEqual(['authorization', 'Bearer sk-123'])
    expect(buildOutboundAuthHeader('bearer', 'Bearer sk-123')).toEqual(['authorization', 'Bearer sk-123'])
    expect(buildOutboundAuthHeader('custom-header', 'tsak-val', 'TSAK-Authorization')).toEqual(['TSAK-Authorization', 'tsak-val'])
  })

  it('resolves exact full URLs verbatim and base URLs with protocol suffix', () => {
    const exact = resolveModelTargetUrl(
      { endpointUrl: 'http://127.0.0.1:19000/custom/infer', urlMode: 'exact', protocol: 'openai-completions' },
      '/chat/completions',
    )
    expect(exact.href).toBe('http://127.0.0.1:19000/custom/infer')

    const base = resolveModelTargetUrl(
      { endpointUrl: 'http://127.0.0.1:19000/lmp-cloud-ias-server/api/llm/', urlMode: 'base', protocol: 'openai-completions' },
      '/chat/completions',
    )
    expect(base.href).toBe('http://127.0.0.1:19000/lmp-cloud-ias-server/api/llm/chat/completions')

    const anthropicDedup = resolveModelTargetUrl(
      { endpointUrl: 'http://127.0.0.1:19000/v1', urlMode: 'base', protocol: 'anthropic-messages' },
      '/v1/messages',
    )
    expect(anthropicDedup.href).toBe('http://127.0.0.1:19000/v1/messages')
  })

  it('classifies Open-Gateway paths into capability buckets', () => {
    expect(classifyOpenGatewayCapability('/api/open/v1/vision/ocr')).toBe('ocr')
    expect(classifyOpenGatewayCapability('/api/open/v1/speech/v1/audio/transcriptions')).toBe('speech')
    expect(classifyOpenGatewayCapability('/api/open/v1/doc/convert')).toBe('doc')
    expect(classifyOpenGatewayCapability('/api/open/v1/kb/search')).toBe('kb')
    expect(classifyOpenGatewayCapability('/api/open/v1/llm/v1/chat/completions')).toBe('llm')
  })
})

describe('XiaoxinLoopbackBridge integration', () => {
  it('proxies verbatim Authorization, custom header, exact URL, and extraBody merge accurately', async () => {
    const upstream = await startMockServer((req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({
        ok: true,
        receivedUrl: req.url,
        auth: req.headers.authorization ?? null,
        tsak: req.headers['tsak-authorization'] ?? null,
        body: JSON.parse(req.body) as Record<string, unknown>,
      }))
    })
    cleanups.push(() => upstream.close())

    const secrets: Record<string, string> = {
      RAW_KEY: 'raw-intranet-token',
      TSAK_KEY: 'tsak-secret-42',
    }
    const config: XiaoxinDesktopConfig = {
      schemaVersion: 1,
      models: [
        {
          id: 'intranet-raw',
          displayName: '内网裸Token网关',
          modelId: 'qwen38-27b',
          protocol: 'openai-completions',
          urlMode: 'base',
          endpointUrl: `${upstream.url}/lmp-cloud-ias-server/api/llm`,
          authMode: 'verbatim',
          apiKeyRef: 'RAW_KEY',
          extraBody: { enable_thinking: false },
          contextWindow: 200_000,
          maxTokens: 100_000,
          enabled: true,
        },
        {
          id: 'exact-tsak',
          displayName: '精确路径自定义头网关',
          modelId: 'glm-intranet',
          protocol: 'openai-completions',
          urlMode: 'exact',
          endpointUrl: `${upstream.url}/exact/v2/infer`,
          authMode: 'custom-header',
          authHeaderName: 'TSAK-Authorization',
          apiKeyRef: 'TSAK_KEY',
          contextWindow: 200_000,
          maxTokens: 100_000,
          enabled: true,
        },
      ],
      cloudHub: { enabled: false, baseUrl: '', apiKeyRef: 'HUB_KEY', syncedModels: [] },
      services: {},
    }

    const bridge = new XiaoxinLoopbackBridge({
      preferredPort: 0,
      getConfig: () => config,
      resolveSecret: async ref => (ref === undefined ? undefined : secrets[ref]),
    })
    await bridge.start()
    cleanups.push(() => bridge.stop())

    const r1 = await fetch(`${bridge.localModelBaseUrl('intranet-raw')}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer dummy-local-token-must-be-stripped',
      },
      body: JSON.stringify({ model: 'ignored', messages: [{ role: 'user', content: 'ping' }] }),
    })
    expect(r1.status).toBe(200)
    const j1 = await r1.json() as { receivedUrl: string; auth: string; body: Record<string, unknown> }
    expect(j1.receivedUrl).toBe('/lmp-cloud-ias-server/api/llm/chat/completions')
    expect(j1.auth).toBe('raw-intranet-token')
    expect(j1.body.model).toBe('qwen38-27b')
    expect(j1.body.enable_thinking).toBe(false)

    const r2 = await fetch(`${bridge.localModelBaseUrl('exact-tsak')}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer stripped' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }),
    })
    expect(r2.status).toBe(200)
    const j2 = await r2.json() as { receivedUrl: string; auth: string | null; tsak: string | null }
    expect(j2.receivedUrl).toBe('/exact/v2/infer')
    expect(j2.auth).toBeNull()
    expect(j2.tsak).toBe('tsak-secret-42')
  })

  it('probes model nodes directly with max_tokens=1 without calling /models', async () => {
    const upstream = await startMockServer((req, res) => {
      if (req.url.endsWith('/models')) {
        res.writeHead(404)
        res.end('no /models endpoint')
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ id: 'cmpl-1', choices: [{ message: { content: 'ok' } }] }))
    })
    cleanups.push(() => upstream.close())

    const probe = await probeModelNode(
      {
        modelId: 'qwen38-27b',
        protocol: 'openai-completions',
        urlMode: 'base',
        endpointUrl: `${upstream.url}/api/llm`,
        authMode: 'verbatim',
      },
      'raw-key',
    )
    expect(probe.ok).toBe(true)
    expect(probe.status).toBe(200)
    expect(upstream.requests).toHaveLength(1)
    expect(upstream.requests[0]!.url).toBe('/api/llm/chat/completions')
    expect(upstream.requests[0]!.headers.authorization).toBe('raw-key')
    expect(JSON.parse(upstream.requests[0]!.body)).toMatchObject({ model: 'qwen38-27b', max_tokens: 1, stream: false })
  })

  it('falls back to a dynamic loopback port when the preferred port hits EADDRINUSE', async () => {
    const blocker = http.createServer((_req, res) => { res.end('busy') })
    await new Promise<void>((resolve) => { blocker.listen(0, '127.0.0.1', () => { resolve() }) })
    cleanups.push(() => new Promise<void>((resolve) => { blocker.close(() => { resolve() }) }))
    const busyPort = (blocker.address() as AddressInfo).port

    const warnings: string[] = []
    const bridge = new XiaoxinLoopbackBridge({
      preferredPort: busyPort,
      getConfig: () => ({
        schemaVersion: 1,
        models: [],
        cloudHub: { enabled: false, baseUrl: '', apiKeyRef: 'HUB', syncedModels: [] },
        services: {},
      }),
      resolveSecret: async () => undefined,
      log: { warn: (msg) => { warnings.push(msg) } },
    })
    const bound = await bridge.start()
    cleanups.push(() => bridge.stop())
    expect(bound).not.toBe(busyPort)
    expect(bound).toBeGreaterThan(0)
    expect(warnings.some(msg => msg.includes(String(busyPort)))).toBe(true)

    const health = await fetch(`${bridge.origin}/healthz`)
    expect(health.status).toBe(200)
    expect(await health.json()).toMatchObject({ ok: true, port: bound })
  })

  it('forwards /api/open/v1/* to standalone override or Web hub (including SSE) and fails loud with 503 when unconfigured', async () => {
    const hubServer = await startMockServer((req, res) => {
      if (req.url === '/api/open/v1/llm/v1/models') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ data: [{ id: 'dsh-default' }, { id: 'dsh-fast' }] }))
        return
      }
      if (req.url === '/api/open/v1/llm/v1/chat/completions') {
        res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8' })
        res.write('data: {"delta":"hello"}\n\n')
        res.end('data: [DONE]\n\n')
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ from: 'hub', url: req.url, auth: req.headers.authorization }))
    })
    cleanups.push(() => hubServer.close())

    const ocrServer = await startMockServer((req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ from: 'standalone-ocr', url: req.url, auth: req.headers.authorization }))
    })
    cleanups.push(() => ocrServer.close())

    let config: XiaoxinDesktopConfig = {
      schemaVersion: 1,
      models: [],
      cloudHub: { enabled: false, baseUrl: '', apiKeyRef: 'HUB_KEY', syncedModels: [] },
      services: {},
    }
    const secrets: Record<string, string> = {
      HUB_KEY: 'ak-test-12345',
      OCR_KEY: 'ocr-raw-token',
    }
    const bridge = new XiaoxinLoopbackBridge({
      preferredPort: 0,
      getConfig: () => config,
      resolveSecret: async ref => (ref === undefined ? undefined : secrets[ref]),
    })
    await bridge.start()
    cleanups.push(() => bridge.stop())

    // 1. Offline unconfigured -> Fail-Loud HTTP 503 with Chinese diagnostic
    const offline = await fetch(`${bridge.openApiBaseUrl}/vision/ocr`, { method: 'POST', body: '{}' })
    expect(offline.status).toBe(503)
    const offlineJson = await offline.json() as { error: { code: string; message: string } }
    expect(offlineJson.error.code).toBe('service_unconfigured')
    expect(offlineJson.error.message).toContain('文档与图像 OCR 识别')

    // 2. Probe Web hub outbound -> discovers logical model tiers
    const hubProbe = await probeCloudHub(hubServer.url, 'ak-test-12345')
    expect(hubProbe.ok).toBe(true)
    expect(hubProbe.models).toEqual(['dsh-default', 'dsh-fast'])

    // 3. Connect Web hub + configure standalone OCR override
    config = {
      schemaVersion: 1,
      models: [],
      cloudHub: { enabled: true, baseUrl: hubServer.url, apiKeyRef: 'HUB_KEY', syncedModels: ['dsh-default', 'dsh-fast'] },
      services: {
        ocr: { enabled: true, baseUrl: `${ocrServer.url}/local-ocr`, authMode: 'verbatim', apiKeyRef: 'OCR_KEY' },
      },
    }

    // OCR hits standalone service ahead of Web hub
    const ocrRes = await fetch(`${bridge.openApiBaseUrl}/vision/ocr`, { method: 'POST', body: '{}' })
    expect(ocrRes.status).toBe(200)
    expect(await ocrRes.json()).toEqual({ from: 'standalone-ocr', url: '/local-ocr/ocr', auth: 'ocr-raw-token' })

    // KB hits Web hub with Bearer ak-* token
    const kbRes = await fetch(`${bridge.openApiBaseUrl}/kb/spaces`)
    expect(kbRes.status).toBe(200)
    expect(await kbRes.json()).toEqual({ from: 'hub', url: '/api/open/v1/kb/spaces', auth: 'Bearer ak-test-12345' })

    // SSE stream passes through cleanly
    const sseRes = await fetch(`${bridge.openApiBaseUrl}/llm/v1/chat/completions`, { method: 'POST', body: '{}' })
    expect(sseRes.status).toBe(200)
    expect(sseRes.headers.get('content-type')).toContain('text/event-stream')
    expect(await sseRes.text()).toContain('data: {"delta":"hello"}')
  })

  it('negotiates /services/platform/api/open/v1 prefix automatically and forwards MCP/catalog/directory paths', async () => {
    const webHubServer = await startMockServer((req, res) => {
      if (req.url === '/services/platform/api/open/v1/llm/v1/models') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ data: [{ id: 'dsh-fast' }, { id: 'dsh-thinking' }] }))
        return
      }
      if (req.url === '/services/platform/api/open/v1/doc/mcp') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ mcp: 'ok', auth: req.headers.authorization }))
        return
      }
      res.writeHead(404)
      res.end('not found')
    })
    cleanups.push(() => webHubServer.close())

    const probed = await probeCloudHub(webHubServer.url, 'ak-web-prefix')
    expect(probed.ok).toBe(true)
    expect(probed.openApiPrefix).toBe('/services/platform')
    expect(probed.models).toEqual(['dsh-fast', 'dsh-thinking'])

    expect(classifyOpenGatewayCapability('/api/open/v1/doc/mcp')).toBe('mcp')
    expect(classifyOpenGatewayCapability('/api/open/v1/catalog')).toBe('catalog')
    expect(classifyOpenGatewayCapability('/api/open/v1/decision/classify')).toBe('decision')
    expect(classifyOpenGatewayCapability('/api/open/v1/directory/presets')).toBe('directory')
    expect(classifyOpenGatewayCapability('/api/open/v1/idp/directory')).toBe('idp')
    expect(classifyOpenGatewayCapability('/api/open/v1/library/items')).toBe('library')

    const bridge = new XiaoxinLoopbackBridge({
      preferredPort: 0,
      getConfig: () => ({
        schemaVersion: 1,
        models: [],
        cloudHub: {
          enabled: true,
          baseUrl: webHubServer.url,
          ...(probed.openApiPrefix === undefined ? {} : { openApiPrefix: probed.openApiPrefix }),
          apiKeyRef: 'HUB_KEY',
          syncedModels: ['dsh-fast'],
        },
        services: {},
      }),
      resolveSecret: async () => 'ak-web-prefix',
    })
    await bridge.start()
    cleanups.push(() => bridge.stop())

    const mcpRes = await fetch(`${bridge.openApiBaseUrl}/doc/mcp`, { method: 'POST', body: '{}' })
    expect(mcpRes.status).toBe(200)
    expect(await mcpRes.json()).toEqual({ mcp: 'ok', auth: 'Bearer ak-web-prefix' })
  })
})
