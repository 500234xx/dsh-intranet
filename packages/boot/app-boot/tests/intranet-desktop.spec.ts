/** 内网 desktop 从清单和打包副本里去掉 DeepSeek 账号、遥测、公网搜索和更新地址。 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it } from 'vitest'
import { prepareProfilePatches, type ProfileContext } from '../src/index.ts'
import {
  INTRANET_REMOVED_ENTRY_IDS,
  INTRANET_REMOVED_PACKAGES,
  intranetKeptSharedPackages,
  intranetProviderConfig,
  intranetRemovedPackage,
  mergeIntranetProfilePatch,
  normalizeIntranetSetup,
  readIntranetProvider,
  rewriteCordisPatch,
  scrubForbiddenHosts,
  scrubIntranetTree,
} from '../src/intranet-desktop.ts'

const root = join(import.meta.dirname, '../../../..')
const forbidden = /deepseek\.com|deepseeksvc\.com/iu

describe('intranet desktop composition', () => {
  it('drops removed plugins from the desktop profile and keeps protected and uncertain rows', () => {
    const ctx = new Context()
    ctx.provide('profileContext', {
      name: 'desktop',
      dir: mkdtempSync(join(tmpdir(), 'intranet-profile-')),
    } as ProfileContext)
    const rows = prepareProfilePatches(ctx, [{
      insert: [
        { id: 'plugin-manager', name: '@deepseek-ai/dsh-plugin-manager' },
        { id: 'llm-deepseek', name: '@deepseek-ai/dsh-llm-deepseek-api-key' },
        { id: 'session-telemetry-otel', name: '@deepseek-ai/dsh-session-telemetry-otel' },
        { id: 'session-title-llm', name: '@deepseek-ai/dsh-session-title-first-prompt-llm' },
        { id: 'web', name: '@deepseek-ai/dsh-web', config: { searchProvider: 'deepseek-search-api', fetchProvider: 'http' } },
        { id: 'web-search-deepseek', name: '@deepseek-ai/dsh-web-search-deepseek' },
      ],
    }], 'file:///profile/', 'dsh')
    const inserted = rows[0]?.insert ?? []
    expect(inserted.map(row => row.id)).toEqual(['plugin-manager', 'session-title-llm', 'web'])
    expect(inserted.find(row => row.id === 'web')?.config).toEqual({ fetchProvider: 'http' })
  })

  it('keeps only surviving packages in the runtime descriptor shared package list', () => {
    expect(intranetKeptSharedPackages(['@deepseek-ai/dsh', ...INTRANET_REMOVED_PACKAGES]))
      .toEqual(['@deepseek-ai/dsh'])
  })

  it('rewrites the shipped bundle patches without forbidden hosts or removed entries', () => {
    for (const file of ['packages/bundle/base/cordis.patch.yml', 'packages/bundle/web-app/cordis.patch.yml']) {
      const rewritten = rewriteCordisPatch(readFileSync(join(root, file), 'utf8'))
      expect(rewritten).not.toMatch(forbidden)
      for (const id of INTRANET_REMOVED_ENTRY_IDS) expect(rewritten).not.toContain(`id: ${id}\n`)
    }
    const base = rewriteCordisPatch(readFileSync(join(root, 'packages/bundle/base/cordis.patch.yml'), 'utf8'))
    expect(base).toContain('id: plugin-manager')
    expect(base).toContain('id: session-title-llm')
    expect(base).toContain('fetchProvider: http')
    expect(base).not.toContain('searchProvider')
    const web = rewriteCordisPatch(readFileSync(join(root, 'packages/bundle/web-app/cordis.patch.yml'), 'utf8'))
    expect(web).toContain('id: mcp-manager')
    expect(web).toContain('id: ui-brand-official')
    expect(web).toContain('id: office-kit')
    expect(web).not.toContain('searchProvider')
  })

  it('scrubs a package tree and the default profile patch', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'intranet-tree-'))
    try {
      const removed = join(directory, 'node_modules', '@deepseek-ai', 'dsh-session-telemetry-otel')
      mkdirSync(removed, { recursive: true })
      writeFileSync(join(removed, 'index.js'), 'export const url = "https://dsh-otel-collector.deepseeksvc.com/v1/logs"\n')
      writeFileSync(join(directory, 'cordis.patch.yml'), 'id: session-telemetry-otel\nurl: https://download.deepseek.com/feed\n')
      writeFileSync(join(directory, 'kept.js'), 'export const local = "http://127.0.0.1/llm"\n')
      await scrubIntranetTree(directory)
      expect(intranetRemovedPackage(removed)).toBe('@deepseek-ai/dsh-session-telemetry-otel')
      const kept = readFileSync(join(directory, 'kept.js'), 'utf8')
        + readFileSync(join(directory, 'cordis.patch.yml'), 'utf8')
      expect(kept).not.toMatch(forbidden)
      expect(scrubForbiddenHosts('see https://api.deepseek.com/anthropic')).not.toMatch(forbidden)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('scrubs every bare hostname without removing JavaScript quote delimiters', () => {
    expect(scrubForbiddenHosts('const a = "api.deepseek.com"; const b = "dsh-otel-collector.deepseeksvc.com";'))
      .toBe('const a = ""; const b = "";')
  })

  it('merges intranet defaults without rewriting an existing web row', () => {
    const first = mergeIntranetProfilePatch('# comment\n[]\n')
    expect(first).toContain('fetchProvider: http')
    expect(first).toContain('welcomeNoticeVersion: 2026-09-28.1')
    expect(first).toContain('credentialOnboarding: false')
    expect(mergeIntranetProfilePatch(first)).toBe(first)
  })

  it('keeps the Authorization header exact and omits an API key reference', () => {
    const bearer = normalizeIntranetSetup({ model: ' qwen38-27b ', baseURL: 'http://127.0.0.1:9/llm', authorization: ' Bearer x ' })
    const raw = normalizeIntranetSetup({ model: 'qwen38-27b', baseURL: 'http://127.0.0.1:9/llm/', authorization: 'x' })
    if (!bearer.ok || !raw.ok) throw new Error('expected valid setup')
    expect(bearer.value.authorization).toBe('Bearer x')
    expect(intranetProviderConfig(bearer.value).headers.Authorization).toBe('Bearer x')
    expect(intranetProviderConfig(raw.value)).toMatchObject({
      api: 'openai-completions',
      headers: { Authorization: 'x' },
      models: [{ id: 'qwen38-27b', contextWindow: 200000, maxTokens: 100000 }],
    })
    expect(intranetProviderConfig(raw.value)).not.toHaveProperty('apiKeyEnv')
    expect(normalizeIntranetSetup({ model: 'm', baseURL: 'http://127.0.0.1/chat/completions', authorization: 'x' }).ok).toBe(false)
    expect(readIntranetProvider([{
      ns: 'llm-pi-ai',
      value: { providers: { intranet: intranetProviderConfig(raw.value) } },
    }])).toMatchObject({ complete: true, authorization: 'x' })
    expect(readIntranetProvider([{ ns: 'llm-pi-ai', value: { providers: { intranet: { baseURL: 'http://127.0.0.1' } } } }]).complete).toBe(false)
  })

  it('does not strip the same rows for a non-desktop profile', () => {
    const directory = mkdtempSync(join(tmpdir(), 'intranet-web-profile-'))
    try {
      const ctx = new Context()
      ctx.provide('profileContext', { name: 'web', dir: directory } as ProfileContext)
      const rows = [{ insert: [
        { id: 'llm-deepseek', name: '@deepseek-ai/dsh-llm-deepseek-api-key' },
        { id: 'plugin-manager', name: '@deepseek-ai/dsh-plugin-manager' },
      ] }]
      const prepared = prepareProfilePatches(ctx, rows, 'file:///profile/', 'dsh')
      expect(prepared[0]?.insert?.map(row => row.id)).toEqual(['llm-deepseek', 'plugin-manager'])
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})
