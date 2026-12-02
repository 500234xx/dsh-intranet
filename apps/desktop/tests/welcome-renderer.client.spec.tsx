// @vitest-environment jsdom
/** 配置页只有模型名、API 地址和 Key，没有登录或官方 Key 入口。 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { Welcome } from '../src/client/WelcomePage.tsx'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { resolveDesktopLocale } from '../src/locale.ts'
import type { WelcomeApi, WelcomeSaveResult } from '../src/welcome-api.ts'

const html = readFileSync(join(import.meta.dirname, '../renderer/welcome.html'), 'utf8')
afterEach(cleanup)

function mount(language = 'zh-CN') {
  cleanup()
  const api: WelcomeApi = {
    ...resolveDesktopLocale(language),
    readSetup: vi.fn(async () => ({ model: '', baseURL: '', authorization: '' })),
    saveSetup: vi.fn<(input: { model: string; baseURL: string; authorization: string }) => Promise<WelcomeSaveResult>>()
      .mockResolvedValue({ ok: true }),
  }
  render(<Welcome api={api} />)
  const field = (id: string) => document.getElementById(id) as HTMLInputElement
  return { api, field }
}

describe('intranet setup page', () => {
  it('shows exactly the model, API URL, and key fields', async () => {
    const view = mount('zh-CN')
    expect(document.querySelectorAll('input')).toHaveLength(3)
    expect(view.field('intranet-model').value).toBe('qwen38-27b')
    expect(view.field('intranet-base-url').value).toBe('')
    expect(view.field('intranet-key').value).toBe('')
    expect(document.body.textContent).not.toContain('Sign in')
    expect(document.body.textContent).not.toContain('登录')
    expect(document.body.textContent).toContain('模型名')
    expect(document.body.textContent).toContain('API 地址')
  })

  it('keeps a saved model name instead of the default', async () => {
    cleanup()
    const api: WelcomeApi = {
      ...resolveDesktopLocale('zh-CN'),
      readSetup: vi.fn(async () => ({ model: 'custom-model', baseURL: '', authorization: '' })),
      saveSetup: vi.fn<(input: { model: string; baseURL: string; authorization: string }) => Promise<WelcomeSaveResult>>()
        .mockResolvedValue({ ok: true }),
    }
    render(<Welcome api={api} />)
    await vi.waitFor(() => {
      expect((document.getElementById('intranet-model') as HTMLInputElement).value).toBe('custom-model')
    })
  })

  it('sends the Authorization value exactly, including a value without Bearer', async () => {
    const view = mount('en')
    fireEvent.change(view.field('intranet-base-url'), { target: { value: 'http://127.0.0.1:9/llm' } })
    fireEvent.change(view.field('intranet-key'), { target: { value: 'raw-key' } })
    fireEvent.submit(document.querySelector('form')!)
    await vi.waitFor(() => { expect(view.api.saveSetup).toHaveBeenCalledOnce() })
    expect(view.api.saveSetup).toHaveBeenCalledWith({
      model: 'qwen38-27b', baseURL: 'http://127.0.0.1:9/llm', authorization: 'raw-key',
    })
  })

  it('keeps the welcome document free of product copy', () => {
    expect([...html.matchAll(/>([^<]*\p{L}[^<]*)</gu)]).toEqual([])
    expect(html).toContain("default-src 'none'")
  })
})
