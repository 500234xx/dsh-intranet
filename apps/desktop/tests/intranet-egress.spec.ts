/** Static air-gap egress and native capability retention assertions for the intranet desktop edition. */

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { OPTIONAL_BUNDLES, RETIRED_BUNDLES } from '@deepseek-ai/dsh-official-bundles'

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..')

function readRepoFile(relativePath: string): string {
  return readFileSync(join(REPO_ROOT, relativePath), 'utf8')
}

function collectFiles(directory: string, extensions: readonly string[]): string[] {
  const results: string[] = []
  for (const entry of readdirSync(directory)) {
    const full = join(directory, entry)
    const stat = statSync(full)
    if (stat.isDirectory()) {
      results.push(...collectFiles(full, extensions))
    } else if (extensions.some(ext => entry.endsWith(ext))) {
      results.push(full)
    }
  }
  return results
}

const FORBIDDEN_PUBLIC_MODULES = [
  'llm-deepseek',
  'llm-deepseek-account',
  'deepseek-llm-api-extensions',
  'deepseek-account',
  'ui-settings-account',
  'ui-account-notifications',
  'session-log-deepseek',
  'plugin-package-inventory-deepseek',
  'session-telemetry-otel',
  'desktop-product-telemetry',
  'product-analytics',
  'message-feedback',
  'ui-message-feedback',
  'web-search-deepseek',
  'web-deepseek-api',
  'ui-settings-web-search',
] as const

const FORBIDDEN_EGRESS_PATTERNS = [
  /deepseeksvc\.com/iu,
  /download\.deepseek\.com/iu,
  /download-test\.deepseek\.com/iu,
  /dsh-otel-collector/iu,
  /electron-updater/iu,
  /platform-view/iu,
  /mandatory-update/iu,
  /operation-report-worker/iu,
] as const

describe('intranet desktop air-gap pruning and capability retention', () => {
  it('physically removes all public DeepSeek, telemetry, feedback, and public search modules from default bundles', () => {
    const bundleFiles = [
      'packages/bundle/base/cordis.patch.yml',
      'packages/bundle/base/package.json',
      'packages/bundle/web-app/cordis.patch.yml',
      'packages/bundle/web-app/package.json',
      'packages/bundle/headless/cordis.patch.yml',
      'packages/bundle/sdk-minimal/cordis.patch.yml',
      'packages/bundle/sdk-minimal/package.json',
    ]
    for (const file of bundleFiles) {
      const content = readRepoFile(file)
      for (const moduleName of FORBIDDEN_PUBLIC_MODULES) {
        expect(content, `${file} must not reference ${moduleName}`).not.toContain(moduleName)
      }
    }
    for (const presetFile of [
      'packages/bundle/base/cordis.patch.yml',
      'packages/bundle/web-app/presets/standard.patch.yml',
      'packages/bundle/web-app/presets/ptc.patch.yml',
      'packages/bundle/web-app/presets/cordis.patch.yml',
    ]) {
      expect(readRepoFile(presetFile), `${presetFile} must set search: false on tool-web`).toContain('search: false')
    }
  })

  it('narrows web capability to http fetch only while keeping native desktop geek features intact', () => {
    const basePatch = readRepoFile('packages/bundle/base/cordis.patch.yml')
    expect(basePatch).toContain('fetchProvider: http')
    expect(basePatch).not.toContain('searchProvider:')
    expect(basePatch).toContain('llm-pi-ai')
    expect(basePatch).toContain('mcp-resources')
    expect(basePatch).toContain('ptc-runtime')
    expect(basePatch).toContain('plugin-manager')

    const webPatch = readRepoFile('packages/bundle/web-app/cordis.patch.yml')
    expect(webPatch).toContain('mcp-manager')
    expect(webPatch).toContain('ui-settings-models')
    expect(webPatch).toContain('ui-plugin-manager')
    expect(webPatch).toContain('ui-sidebar-browser')
    expect(webPatch).toContain('ui-sidebar-terminal')
    expect(webPatch).toContain('schedule')
  })

  it('retires public-only optional bundles and retains all native desktop optional bundles', () => {
    const retiredPublic = [
      '@deepseek-ai/dsh-personalized-recommendations',
      '@deepseek-ai/dsh-experimental-liveshare',
      '@deepseek-ai/dsh-experimental-plugin-market-bundle',
      '@deepseek-ai/dsh-experimental-forge-bundle',
    ]
    const cliManifest = readRepoFile('apps/cli/package.json')
    for (const name of retiredPublic) {
      expect(OPTIONAL_BUNDLES).not.toContain(name)
      expect(RETIRED_BUNDLES.has(name)).toBe(true)
      expect(cliManifest).not.toContain(name)
    }

    const requiredNativeOptional = [
      '@deepseek-ai/dsh-cua-bundle',
      '@deepseek-ai/dsh-experimental-session-search',
      '@deepseek-ai/dsh-experimental-session-titles-bundle',
      '@deepseek-ai/dsh-experimental-voice-input-bundle',
      '@deepseek-ai/dsh-experimental-terminal-bundle',
      '@deepseek-ai/dsh-experimental-tool-worktree',
    ]
    for (const name of requiredNativeOptional) {
      expect(OPTIONAL_BUNDLES).toContain(name)
    }
  })

  it('contains zero updater, mandatory policy, crash/operation report worker, or public DeepSeek endpoints in desktop runtime sources', () => {
    const files = [
      join(REPO_ROOT, 'apps/desktop/package.json'),
      join(REPO_ROOT, 'apps/desktop/tsdown.config.ts'),
      join(REPO_ROOT, 'apps/desktop-host/package.json'),
      ...collectFiles(join(REPO_ROOT, 'apps/desktop/src'), ['.ts', '.tsx']),
      ...collectFiles(join(REPO_ROOT, 'apps/desktop-host/src'), ['.ts']),
    ]
    for (const file of files) {
      const content = readFileSync(file, 'utf8')
      for (const pattern of FORBIDDEN_EGRESS_PATTERNS) {
        expect(content, `${file} must not match ${String(pattern)}`).not.toMatch(pattern)
      }
    }
  })

  it('produces an unsigned Windows electron-builder config with zero public update feed or mandatory update policy', async () => {
    const { localWindowsPackageEnvironment, validateDesktopPackageEnvironment } = await import('../scripts/desktop-package-environment.mjs')
    const { createElectronBuilderConfig } = await import('../scripts/electron-builder-config.mjs')

    const env = localWindowsPackageEnvironment({
      PATH: process.env.PATH,
      DSH_DESKTOP_AUTO_UPDATE_ENV: 'production',
      DSH_DESKTOP_MANDATORY_UPDATE_PROD_ORIGIN: 'https://policy.deepseeksvc.com',
      DOWNLOAD_PROD_ORIGIN: 'https://download.deepseek.com',
    })
    expect(() => { validateDesktopPackageEnvironment(env, { platform: 'win32', arch: 'x64' }, { unsigned: true }) }).not.toThrow()

    const config = createElectronBuilderConfig({
      ...env,
      DSH_DESKTOP_TARGET_PLATFORM: 'win32',
      DSH_DESKTOP_TARGET_ARCH: 'x64',
    }, 'win32', 'x64')
    const configWithProduct = config as typeof config & { readonly productName?: string }

    expect(config.appId).toBe('cn.sgcc.cq.xiaoxin.desktop')
    expect(configWithProduct.productName).toBe('渝电小信')
    expect(config.artifactName).toContain('xiaoxin-desktop-')
    expect(config.publish).toBeNull()
    const extra = config.extraMetadata as Record<string, unknown> | undefined
    expect(extra?.dshMandatoryUpdatePolicy).toBeUndefined()
    expect(extra?.dshDesktopUpdateChannel).toBeUndefined()
    const serialized = JSON.stringify(config)
    expect(serialized).not.toMatch(/deepseeksvc\.com|download\.deepseek\.com|download-test\.deepseek\.com/iu)
  })
})
