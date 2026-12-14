/** Native intranet welcome backend tests using authenticated Host HTTP and RPC APIs. */

import { describe, expect, it, vi } from 'vitest'
import { connectDesktopWelcome } from '../src/welcome-backend.ts'

function createMockHost(options: {
  preference?: string
  hasConfiguredRoute?: boolean
  themePreference?: string
} = {}) {
  const keys = new Map<string, string>()
  const namespaces: Array<{ ns: string; value: Record<string, unknown> }> = [
    { ns: 'llm-pi-ai', value: { profiles: { example: { apiKeyEnv: 'EXAMPLE_API_KEY' }, managed: { apiKeyEnv: 'XIAOXIN_LOCAL_BRIDGE_TOKEN' } } } },
    { ns: 'locale', value: options.preference === undefined ? {} : { preference: options.preference } },
  ]
  if (options.themePreference !== undefined) {
    namespaces.push({ ns: 'ui-theme', value: { preference: options.themePreference } })
  }
  let configuredRoute = options.hasConfiguredRoute ?? false

  const send = vi.fn<NonNullable<Parameters<typeof connectDesktopWelcome>[2]>>(async (input, init) => {
    const pathname = new URL(input).pathname
    if (pathname === '/api/xiaoxin-desktop/config') {
      return Response.json({ hasConfiguredRoute: configuredRoute })
    }
    if (pathname === '/api/xiaoxin-desktop/models/upsert') {
      const body = JSON.parse(init!.body as string) as Record<string, unknown>
      if (body.endpointUrl === 'http://reject.local') {
        return Response.json({ ok: false, error: '无效模型配置' }, { status: 400 })
      }
      configuredRoute = true
      return Response.json({ ok: true })
    }
    if (pathname === '/api/xiaoxin-desktop/llm/probe') {
      return Response.json({ ok: true, status: 200, latencyMs: 18, message: '连接成功（HTTP 200，18ms）' })
    }
    if (pathname === '/api/xiaoxin-desktop/hub/save') {
      configuredRoute = true
      return Response.json({ ok: true })
    }
    if (pathname === '/api/xiaoxin-desktop/hub/probe') {
      return Response.json({
        ok: true,
        status: 200,
        latencyMs: 22,
        message: '已连接渝电小信底座，同步到 2 个共享模型档位',
        models: ['dsh-fast', 'dsh-default'],
      })
    }

    const { rpcId, method, payload } = JSON.parse(init!.body as string) as {
      rpcId: string
      method: string
      payload: { args: { refs?: string[] } }
    }
    let value: unknown
    if (method === 'settings/describe') {
      value = { namespaces }
    } else if (method === 'llm/listConfigurableProviders') {
      value = [
        { settingsNs: 'llm-pi-ai', settingsPath: ['profiles', 'example'] },
        { settingsNs: 'llm-pi-ai', settingsPath: ['profiles', 'managed'] },
      ]
    } else if (method === 'credentials/describe') {
      value = Object.fromEntries((payload.args.refs ?? []).map(ref => [ref, { configured: keys.has(ref), writable: true }]))
    }
    return Response.json({ type: 'server-response', rpcId, result: { ok: true, value } })
  })

  return {
    send,
    keys,
    namespaces,
    setConfiguredRoute: (value: boolean) => { configuredRoute = value },
  }
}

const url = 'http://127.0.0.1:19387/'
const cookie = 'dsh-auth-fixture=signed'

describe('desktop intranet welcome backend', () => {
  it.each(['light', 'dark', 'system'] as const)('reads the live %s theme in the existing settings request', async (preference) => {
    const host = createMockHost({ themePreference: preference })
    const backend = connectDesktopWelcome(url, cookie, host.send)
    expect(await backend.read()).toMatchObject({ themePreference: preference })
    expect(host.send.mock.calls.filter(([input]) => input.endsWith('/api/settings/describe'))).toHaveLength(1)
  })

  it('falls back to system theme when optional ui-theme preference is invalid', async () => {
    const host = createMockHost({ themePreference: 'invalid' })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      expect(await connectDesktopWelcome(url, cookie, host.send).read()).toMatchObject({ themePreference: 'system' })
      expect(warn).toHaveBeenCalledOnce()
    } finally {
      warn.mockRestore()
    }
  })

  it('checks Xiaoxin configured route and ignores internal bridge token placeholder when checking native keys', async () => {
    const host = createMockHost({ preference: 'zh', hasConfiguredRoute: false })
    host.keys.set('XIAOXIN_LOCAL_BRIDGE_TOKEN', 'xiaoxin-local-bridge')
    const backend = connectDesktopWelcome(url, cookie, host.send)

    expect(await backend.read()).toEqual({
      hasConfiguredRoute: false,
      hasApiKey: false,
      localePreference: 'zh',
      themePreference: 'system',
    })

    host.keys.set('EXAMPLE_API_KEY', 'sk-native')
    expect(await backend.read()).toMatchObject({ hasConfiguredRoute: false, hasApiKey: true })

    host.keys.delete('EXAMPLE_API_KEY')
    host.setConfiguredRoute(true)
    expect(await backend.read()).toMatchObject({ hasConfiguredRoute: true, hasApiKey: false })

    for (const [input, init] of host.send.mock.calls) {
      expect(input).toMatch(/^http:\/\/127\.0\.0\.1:19387\/api\//u)
      expect(init).toMatchObject({ redirect: 'error', headers: { cookie } })
    }
  })

  it('saves and probes five-element direct models and optional Xiaoxin Web hub outbound', async () => {
    const host = createMockHost()
    const backend = connectDesktopWelcome(url, cookie, host.send)

    const probeModel = await backend.probeDirectModel({
      modelId: 'qwen38-27b',
      protocol: 'openai-completions',
      urlMode: 'exact',
      endpointUrl: 'http://intranet-llm.local/api/llm',
      authMode: 'verbatim',
      apiKey: 'raw-token',
    })
    expect(probeModel).toMatchObject({ ok: true, status: 200 })

    expect(await backend.saveDirectModel({
      modelId: 'qwen38-27b',
      protocol: 'openai-completions',
      urlMode: 'exact',
      endpointUrl: 'http://reject.local',
      authMode: 'verbatim',
    })).toEqual({ ok: false, error: '无效模型配置' })

    expect(await backend.saveDirectModel({
      modelId: 'qwen38-27b',
      protocol: 'openai-completions',
      urlMode: 'exact',
      endpointUrl: 'http://intranet-llm.local/api/llm',
      authMode: 'verbatim',
      apiKey: 'raw-token',
    })).toEqual({ ok: true })
    expect((await backend.read()).hasConfiguredRoute).toBe(true)

    const probeHub = await backend.probeHub({ baseUrl: 'http://hub.local:8000', apiKey: 'ak-demo' })
    expect(probeHub).toMatchObject({ ok: true, models: ['dsh-fast', 'dsh-default'] })
    expect(await backend.connectHub({ baseUrl: 'http://hub.local:8000', apiKey: 'ak-demo' })).toEqual({ ok: true })
  })

  it('reads language preference without querying provider or xiaoxin route endpoints', async () => {
    const host = createMockHost({ preference: 'zh' })
    const backend = connectDesktopWelcome(url, cookie, host.send)
    expect(await backend.readLocalePreference()).toBe('zh')
    expect(host.send).toHaveBeenCalledOnce()
    expect(host.send.mock.calls[0]![0]).toContain('/api/settings/describe')
  })

  it('rejects unmatched RPC envelopes cleanly', async () => {
    const host = createMockHost()
    const backend = connectDesktopWelcome(url, cookie, host.send)
    host.send.mockResolvedValueOnce(Response.json({ type: 'server-response', rpcId: 'other', result: { ok: true } }))
    await expect(backend.read()).rejects.toThrow('Web RPC failed')
  })
})
