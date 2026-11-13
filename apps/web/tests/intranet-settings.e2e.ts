/** Edit the intranet route through the assembled Models page and real settings transport. */
import { chromium } from 'playwright'
import { expect, it } from 'vitest'
import { launchWebScaffold, watchConsole } from './scaffold.ts'
import { openSettings, ZH_BROWSER_LOCALE } from './support.ts'

it('replaces complete Authorization values and keeps them on reopen', async () => {
  const scaffold = await launchWebScaffold({})
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
  try {
    await scaffold.ctx.settings.mutate('llm-pi-ai', [{
      op: 'set', path: ['providers', 'intranet'], value: {
        api: 'openai-completions', baseURL: 'http://127.0.0.1:9/llm',
        headers: { Authorization: 'Bearer fixture', 'X-Gateway': 'keep' },
        models: [{ id: 'qwen38-27b', contextWindow: 200000, maxTokens: 100000 }],
      },
    }])
    const executablePath = process.env.DSH_PLAYWRIGHT_EXECUTABLE_PATH
    browser = await chromium.launch(executablePath === undefined ? {} : { executablePath })
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: ZH_BROWSER_LOCALE })
    const tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl)
    await openSettings(page, 'zh')
    const dialog = page.getByRole('dialog', { name: '设置' })
    await dialog.getByRole('button', { name: '模型', exact: true }).click()
    for (const authorization of ['Bearer replacement', 'replacement']) {
      await dialog.getByRole('button', { name: '编辑 intranet', exact: true }).click()
      const input = dialog.getByLabel('API 密钥', { exact: true })
      expect(await input.inputValue()).toBe('')
      await input.fill(authorization)
      await dialog.getByRole('button', { name: '保存', exact: true }).click()
      await expect.poll(() => scaffold.ctx.settings.describe().find(row => row.ns === 'llm-pi-ai')?.value)
        .toMatchObject({ providers: { intranet: { headers: { Authorization: authorization, 'X-Gateway': 'keep' } } } })
    }
    const settings = scaffold.ctx.settings.describe().find(row => row.ns === 'llm-pi-ai')?.value
    expect(settings).not.toHaveProperty('providers.intranet.apiKeyEnv')
    await dialog.getByRole('button', { name: '编辑 intranet', exact: true }).click()
    expect(await dialog.getByLabel('API 密钥', { exact: true }).inputValue()).toBe('')
    await dialog.getByText('填写完整 Authorization 值；需要 Bearer 时自行带上。留空保留已保存的值。').waitFor()
    for (const viewport of [{ width: 1440, height: 1000 }, { width: 420, height: 900 }]) {
      await page.setViewportSize(viewport)
      expect(await dialog.getByRole('button', { name: '保存', exact: true }).isEnabled()).toBe(true)
      const horizontalOverflow = await dialog.evaluate(element => element.scrollWidth > element.clientWidth)
      expect(horizontalOverflow).toBe(false)
    }
    expect(tripwire.pageErrors).toEqual([])
    expect(tripwire.warnings).toEqual([])
  } finally {
    await browser?.close()
    await scaffold.close()
  }
})
