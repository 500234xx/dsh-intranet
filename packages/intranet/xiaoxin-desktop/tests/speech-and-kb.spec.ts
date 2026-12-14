/** Integration tests for intranet speech-to-text provider and KB tools wired to the loopback bridge. */

import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type RequestListener, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { XiaoxinConfigStore } from '../src/config-store.ts'
import { createXiaoxinKbTools } from '../src/kb-tools.ts'
import { XiaoxinLoopbackBridge } from '../src/loopback-bridge.ts'
import { createIntranetSpeechProvider } from '../src/speech-provider.ts'

const cleanups: Array<() => Promise<void> | void> = []
afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()!()
})

async function startMockServer(handler: RequestListener): Promise<{ server: Server; baseUrl: string }> {
  const server = createServer(handler)
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', () => { resolve() }) })
  const addr = server.address()
  if (addr === null || typeof addr === 'string') throw new Error('expected TCP address')
  cleanups.push(() => new Promise<void>((resolve) => { server.close(() => { resolve() }) }))
  return { server, baseUrl: `http://127.0.0.1:${String(addr.port)}` }
}

describe('intranet speech provider and KB tools via 127.0.0.1 loopback bridge', () => {
  it('surfaces Fail-Loud 503 guidance when unconfigured and succeeds once standalone ASR/KB endpoints are configured', async () => {
    const dshHome = mkdtempSync(join(tmpdir(), 'xiaoxin-speech-kb-'))
    cleanups.push(() => { rmSync(dshHome, { recursive: true, force: true }) })
    const store = new XiaoxinConfigStore({ dshHome })
    const bridge = new XiaoxinLoopbackBridge({
      preferredPort: 0,
      getConfig: () => store.getConfig(),
      resolveSecret: ref => store.resolveSecret(ref),
    })
    await bridge.start()
    cleanups.push(() => bridge.stop())

    const speech = createIntranetSpeechProvider(() => bridge.openApiBaseUrl)
    const [kbSpaces, kbSearch] = createXiaoxinKbTools(() => bridge.openApiBaseUrl)
    if (kbSpaces === undefined || kbSearch === undefined) throw new Error('expected kbSpaces and kbSearch tools')
    const ac = new AbortController()
    const fakeExec = {
      callId: 'c1',
      signal: ac.signal,
      defer: () => {},
    } as never as Parameters<typeof kbSpaces.execute>[1]

    // Unconfigured -> Fail-Loud 503 for both speech and KB
    await expect(speech.transcribe({ audio: new Uint8Array(100), language: 'zh' }, ac.signal))
      .rejects.toThrow('HTTP 503')
    const unconfiguredSpaces = await kbSpaces.execute({}, fakeExec) as { ok: boolean; status: number }
    expect(unconfiguredSpaces.ok).toBe(false)
    expect(unconfiguredSpaces.status).toBe(503)

    // Configure standalone mock ASR & KB servers
    const mockGateway = await startMockServer((req, res) => {
      if (req.url?.includes('/audio/transcriptions')) {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ text: '渝电小信语音测试通过' }))
        return
      }
      if (req.url?.includes('/spaces')) {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ spaces: [{ id: 'kb-grid', name: '电网规章制度库' }] }))
        return
      }
      if (req.url?.includes('/search')) {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ hits: [{ title: '迎峰度夏方案', score: 0.95 }] }))
        return
      }
      res.writeHead(404)
      res.end()
    })

    await store.updateServices({
      speech: { enabled: true, baseUrl: mockGateway.baseUrl, authMode: 'none' },
      kb: { enabled: true, baseUrl: mockGateway.baseUrl, authMode: 'none' },
    })

    const transcript = await speech.transcribe({ audio: new Uint8Array(6444), language: 'zh' }, ac.signal)
    expect(transcript.text).toBe('渝电小信语音测试通过')
    expect(transcript.audioSeconds).toBeGreaterThan(0)

    const spacesRes = await kbSpaces.execute({}, fakeExec) as { ok: boolean; status: number; data: { spaces: unknown[] } }
    expect(spacesRes.ok).toBe(true)
    expect(spacesRes.data.spaces).toHaveLength(1)

    const searchRes = await kbSearch.execute({ query: '迎峰度夏', top_k: 5 }, fakeExec) as { ok: boolean; status: number; data: { hits: unknown[] } }
    expect(searchRes.ok).toBe(true)
    expect(searchRes.data.hits).toHaveLength(1)
  })
})
