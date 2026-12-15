// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Welcome } from '../src/client/WelcomePage.tsx'
import { resolveDesktopLocale } from '../src/locale.ts'
import { resolveIntranetWelcomeMessages } from '../src/welcome-locale.ts'
import type { WelcomeActionResult, WelcomeApi, WelcomeProbeResult } from '../src/welcome-api.ts'

const html = readFileSync(join(import.meta.dirname, '../renderer/welcome.html'), 'utf8')
afterEach(cleanup)

function mount(language = 'zh-CN') {
  cleanup()
  const desktopLocale = resolveDesktopLocale(language)
  const saveDirectModel = vi.fn<WelcomeApi['saveDirectModel']>().mockResolvedValue({ ok: true })
  const probeDirectModel = vi.fn<WelcomeApi['probeDirectModel']>().mockResolvedValue({
    ok: true,
    status: 200,
    latencyMs: 14,
    message: 'OK (14ms)',
  })
  const connectHub = vi.fn<WelcomeApi['connectHub']>().mockResolvedValue({ ok: true })
  const probeHub = vi.fn<WelcomeApi['probeHub']>().mockResolvedValue({
    ok: true,
    status: 200,
    latencyMs: 18,
    message: 'Connected',
    models: ['dsh-fast', 'dsh-default'],
  })
  const skip = vi.fn<WelcomeApi['skip']>().mockResolvedValue(undefined)
  const api: WelcomeApi = {
    ...desktopLocale,
    intranet: resolveIntranetWelcomeMessages(desktopLocale.id),
    saveDirectModel,
    probeDirectModel,
    connectHub,
    probeHub,
    skip,
  }
  const view = render(<Welcome api={api} />)
  return { api, spies: { saveDirectModel, probeDirectModel, connectHub, probeHub, skip }, view, document }
}

describe('desktop intranet welcome presentation', () => {
  it('defaults to direct intranet model tab with zero prefilled modelId, URL, or key', () => {
    const { api } = mount('zh-CN')
    expect(document.documentElement.lang).toBe('zh-CN')
    expect(document.title).toBe(api.intranet.windowTitle)
    const modelInput = document.querySelector<HTMLInputElement>('#direct-model-id')!
    const urlInput = document.querySelector<HTMLInputElement>('#direct-endpoint-url')!
    const keyInput = document.querySelector<HTMLInputElement>('#direct-api-key')!
    expect(modelInput.value).toBe('')
    expect(urlInput.value).toBe('')
    expect(keyInput.value).toBe('')

    fireEvent.submit(document.querySelector('#direct-form')!)
    expect(document.querySelector('#welcome-error')?.textContent).toBe(api.intranet.errModelRequired)
  })

  it('expands five-element advanced drawer, probes, and submits direct model config', async () => {
    const { spies } = mount('zh-CN')
    fireEvent.change(document.querySelector('#direct-model-id')!, {
      target: { value: 'intranet-llm-32b' },
    })
    fireEvent.change(document.querySelector('#direct-endpoint-url')!, {
      target: { value: 'http://intranet-llm.local/api/llm' },
    })
    fireEvent.change(document.querySelector('#direct-api-key')!, {
      target: { value: 'raw-secret-token' },
    })
    fireEvent.click(document.querySelector('#toggle-advanced')!)
    fireEvent.change(document.querySelector('#direct-url-mode')!, { target: { value: 'exact' } })
    fireEvent.change(document.querySelector('#direct-auth-mode')!, { target: { value: 'custom-header' } })
    fireEvent.change(document.querySelector('#direct-auth-header')!, { target: { value: 'TSAK-Authorization' } })
    fireEvent.change(document.querySelector('#direct-extra-body')!, { target: { value: '{"enable_thinking":false}' } })

    fireEvent.click(document.querySelector('#probe-direct')!)
    await vi.waitFor(() => {
      expect(document.querySelector('#welcome-probe')?.textContent).toContain('OK (14ms)')
    })
    expect(spies.probeDirectModel).toHaveBeenCalledWith({
      displayName: 'intranet-llm-32b',
      modelId: 'intranet-llm-32b',
      protocol: 'openai-completions',
      urlMode: 'exact',
      endpointUrl: 'http://intranet-llm.local/api/llm',
      authMode: 'custom-header',
      authHeaderName: 'TSAK-Authorization',
      apiKey: 'raw-secret-token',
      extraBody: { enable_thinking: false },
    })

    fireEvent.submit(document.querySelector('#direct-form')!)
    await vi.waitFor(() => {
      expect(spies.saveDirectModel).toHaveBeenCalledOnce()
      expect(document.querySelector<HTMLInputElement>('#direct-api-key')!.value).toBe('')
    })
  })

  it('switches to optional Xiaoxin Web hub tab, probes discovered model tiers, and connects', async () => {
    const { spies } = mount('zh-CN')
    fireEvent.click(document.querySelector('#tab-hub')!)
    const hubUrl = document.querySelector<HTMLInputElement>('#hub-base-url')!
    const hubKey = document.querySelector<HTMLInputElement>('#hub-api-key')!
    expect(hubUrl.value).toBe('')
    expect(hubKey.value).toBe('')

    fireEvent.change(hubUrl, { target: { value: 'http://hub.local:8000' } })
    fireEvent.change(hubKey, { target: { value: 'ak-user-token' } })
    fireEvent.click(document.querySelector('#probe-hub')!)
    await vi.waitFor(() => {
      expect(document.querySelector('#welcome-probe')?.textContent).toContain('dsh-fast, dsh-default')
    })

    fireEvent.submit(document.querySelector('#hub-form')!)
    await vi.waitFor(() => {
      expect(spies.connectHub).toHaveBeenCalledWith({
        baseUrl: 'http://hub.local:8000',
        apiKey: 'ak-user-token',
      })
    })
  })

  it('validates invalid JSON extraBody and supports skipping directly to the workspace', async () => {
    const { api, spies } = mount('en')
    const saveResult: WelcomeActionResult = { ok: false, error: 'Failed' }
    spies.saveDirectModel.mockResolvedValueOnce(saveResult)
    const probeResult: WelcomeProbeResult = { ok: false, latencyMs: 5, message: 'Unreachable' }
    spies.probeDirectModel.mockResolvedValueOnce(probeResult)

    fireEvent.change(document.querySelector('#direct-model-id')!, {
      target: { value: 'intranet-llm-32b' },
    })
    fireEvent.change(document.querySelector('#direct-endpoint-url')!, {
      target: { value: 'http://intranet-llm.local/v1' },
    })
    fireEvent.click(document.querySelector('#toggle-advanced')!)
    fireEvent.change(document.querySelector('#direct-extra-body')!, { target: { value: '[1,2,3]' } })
    fireEvent.submit(document.querySelector('#direct-form')!)
    expect(spies.saveDirectModel).not.toHaveBeenCalled()
    expect(document.querySelector('#welcome-error')?.textContent).toBe(api.intranet.errExtraBodyInvalid)

    fireEvent.click(document.querySelector('#skip-welcome')!)
    await vi.waitFor(() => { expect(spies.skip).toHaveBeenCalledOnce() })
  })

  it('keeps welcome.html free of visible copy and retains strict CSP', () => {
    expect([...html.matchAll(/>([^<]*\p{L}[^<]*)</gu)]).toEqual([])
    expect(html).toContain("default-src 'none'")
    expect(html).toContain("form-action 'none'")
  })
})
