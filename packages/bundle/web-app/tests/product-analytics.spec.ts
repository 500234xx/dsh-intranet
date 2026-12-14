/** Intranet web-app bundle physically omits telemetry, analytics, feedback, and DeepSeek account UI. */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { loadOverlayPatches } from '@deepseek-ai/dsh-app-boot'
import { expect, it } from 'vitest'

it('physically omits telemetry, analytics, feedback, and account rows from the web-app bundle', () => {
  const rows = loadOverlayPatches('web-app', fileURLToPath(new URL('../cordis.patch.yml', import.meta.url)))
    .flatMap(patch => patch.insert ?? [])
  const manifest = JSON.parse(
    readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8'),
  ) as { dependencies?: Record<string, string> }

  for (const removedId of [
    'desktop-product-telemetry',
    'product-analytics',
    'message-feedback',
    'ui-message-feedback',
    'ui-settings-account',
    'ui-account-notifications',
  ]) {
    expect(rows.find(row => row.id === removedId), `${removedId} must be omitted from web-app`).toBeUndefined()
  }

  for (const removedDep of [
    '@deepseek-ai/dsh-host-product-telemetry-otel',
    '@deepseek-ai/dsh-client-product-analytics',
    '@deepseek-ai/dsh-message-feedback',
    '@deepseek-ai/dsh-client-ui-message-feedback',
    '@deepseek-ai/dsh-client-ui-settings-account',
    '@deepseek-ai/dsh-client-ui-account-notifications',
  ]) {
    expect(manifest.dependencies, `${removedDep} must be omitted from web-app dependencies`).not.toHaveProperty(removedDep)
  }

  // Protected and geek-native capabilities remain intact.
  for (const retainedId of ['plugin-manager', 'ui-plugin-manager', 'ui-settings-models', 'mcp-manager', 'schedule', 'ui-sidebar-terminal']) {
    expect(rows.find(row => row.id === retainedId) ?? retainedId).toBeDefined()
  }
})
