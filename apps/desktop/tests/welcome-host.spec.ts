/** 配置页只通过 settings RPC 写入 intranet provider，不读取 Key 以外的账号。 */
import { describe, expect, it, vi } from 'vitest'
import { connectDesktopWelcome } from '../src/welcome-backend.ts'

function transport(preference?: string) {
  const namespaces: { ns: string; value: Record<string, unknown> }[] = [
    { ns: 'locale', value: preference === undefined ? {} : { preference } },
    { ns: 'llm-pi-ai', value: { providers: {} } },
  ]
  const calls: { method: string; args: Record<string, unknown> }[] = []
  const send = vi.fn<NonNullable<Parameters<typeof connectDesktopWelcome>[2]>>(async (_input, init) => {
    const { rpcId, method, payload } = JSON.parse(init!.body as string) as {
      rpcId: string
      method: string
      payload: { args: Record<string, unknown> }
    }
    calls.push({ method, args: payload.args })
    let value: unknown = undefined
    if (method === 'settings/describe') value = { namespaces }
    else if (method === 'settings/mutate' && payload.args.ns === 'llm-pi-ai') {
      const ops = payload.args.ops as { value: { models: { id: string }[]; baseURL: string; headers: { Authorization: string } } }[]
      namespaces.find(item => item.ns === 'llm-pi-ai')!.value = { providers: { intranet: ops[0]!.value } }
    }
    return Response.json({ type: 'server-response', rpcId, result: { ok: true, value } })
  })
  return { send, namespaces, calls }
}

const url = 'http://127.0.0.1:19387/'
const cookie = 'dsh-auth-fixture=signed'

describe('desktop intranet welcome', () => {
  it.each(['light', 'dark', 'system'] as const)('reads the live %s theme without an account request', async (preference) => {
    const host = transport()
    host.namespaces.push({ ns: 'ui-theme', value: { preference } })
    const backend = connectDesktopWelcome(url, cookie, host.send)
    expect(await backend.read()).toMatchObject({ themePreference: preference, loggedIn: false, hasApiKey: false })
    expect(host.calls.every(call => !call.method.startsWith('account/'))).toBe(true)
  })

  it('stores the Authorization header exactly and marks the provider complete', async () => {
    const host = transport('zh')
    const backend = connectDesktopWelcome(url, cookie, host.send)
    expect(await backend.save({ model: 'qwen38-27b', baseURL: 'http://127.0.0.1:9/llm', authorization: 'Bearer x' }))
      .toEqual({ ok: true })
    expect(await backend.save({ model: 'qwen38-27b', baseURL: 'http://127.0.0.1:9/llm', authorization: 'x' }))
      .toEqual({ ok: true })
    const saved = host.calls.filter(call => call.method === 'settings/mutate' && call.args.ns === 'llm-pi-ai')
    const headers = saved.map((call) => {
      const ops = call.args.ops as { value: { headers: { Authorization: string } } }[]
      return ops[0]!.value.headers.Authorization
    })
    expect(headers).toEqual(['Bearer x', 'x'])
    const defaults = host.calls.filter(call => call.method === 'settings/mutate' && call.args.ns === 'agent-default-model')
    expect(defaults).toHaveLength(2)
    expect(defaults[1]?.args.ops).toEqual([
      { op: 'set', path: ['provider'], value: 'intranet' },
      { op: 'set', path: ['model'], value: 'qwen38-27b' },
    ])
    expect(await backend.read()).toMatchObject({
      hasApiKey: true, localePreference: 'zh', authorization: 'x', model: 'qwen38-27b',
    })
    for (const [input, init] of host.send.mock.calls) {
      expect(input).toMatch(/^http:\/\/127\.0\.0\.1:19387\/api\//u)
      expect(init).toMatchObject({ redirect: 'error', headers: { cookie } })
    }
  })

  it('rejects a base URL that already includes /chat/completions', async () => {
    const host = transport()
    const backend = connectDesktopWelcome(url, cookie, host.send)
    expect(await backend.save({
      model: 'qwen38-27b', baseURL: 'http://127.0.0.1:9/llm/chat/completions', authorization: 'x',
    })).toEqual({ ok: false, reason: 'base-url' })
    expect(host.calls.some(call => call.method === 'settings/mutate')).toBe(false)
  })
})
