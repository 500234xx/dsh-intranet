/**
 * Unit tests for XiaoxinConfigStore: atomic persistence, mode-0600 local secret storage,
 * zero plaintext secret leakage in snapshots, and non-destructive sync into `llm-pi-ai`
 * (preserving user-authored native providers).
 */

import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SettingsPathOp } from '@deepseek-ai/dsh-settings'
import { CLOUD_HUB_PROVIDER_ID, XiaoxinConfigStore } from '../src/config-store.ts'

const tempDirs: string[] = []

function makeTempHome(): string {
  const dir = mkdtempSync(join(tmpdir(), 'xiaoxin-config-store-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe('XiaoxinConfigStore', () => {
  it('persists five-element models atomically without exposing secrets in config or snapshots', async () => {
    const home = makeTempHome()
    const store = new XiaoxinConfigStore({ dshHome: home })

    const saved = await store.upsertModel({
      displayName: '单位主模型',
      modelId: 'qwen38-27b',
      protocol: 'openai-completions',
      urlMode: 'base',
      endpointUrl: 'http://127.0.0.1:19000/lmp-cloud-ias-server/api/llm',
      authMode: 'verbatim',
      apiKey: 'top-secret-raw-token',
      extraBody: { enable_thinking: false },
      setAsDefault: true,
    }, 'http://127.0.0.1:18935')

    expect(saved.id).toBe('intranet')
    const diskConfig = readFileSync(store.configPath, 'utf8')
    expect(diskConfig).not.toContain('top-secret-raw-token')
    expect(await store.resolveSecret(saved.apiKeyRef)).toBe('top-secret-raw-token')
    if (process.platform !== 'win32') {
      expect(statSync(store.secretsPath).mode & 0o777).toBe(0o600)
    }

    const snap = await store.snapshot('http://127.0.0.1:18935')
    expect(snap.hasConfiguredRoute).toBe(true)
    expect(JSON.stringify(snap)).not.toContain('top-secret-raw-token')
    expect(snap.config.models[0]?.hasApiKey).toBe(true)

    // Reload from disk verifies durability
    const reloaded = new XiaoxinConfigStore({ dshHome: home })
    expect(reloaded.getConfig().models).toHaveLength(1)
    expect(reloaded.getConfig().defaultProvider).toBe('intranet')
    expect(reloaded.getConfig().defaultModel).toBe('qwen38-27b')
    expect(await reloaded.resolveSecret(reloaded.getConfig().models[0]?.apiKeyRef)).toBe('top-secret-raw-token')
  })

  it('syncs managed providers into llm-pi-ai via path ops without overwriting native user providers', async () => {
    const home = makeTempHome()
    const mutateOps: Array<{ ns: string; ops: readonly SettingsPathOp[] }> = []
    const updates: Array<{ ns: string; patch: object }> = []
    const store = new XiaoxinConfigStore({
      dshHome: home,
      services: {
        settings: {
          mutate: vi.fn(async (ns: string, ops: readonly SettingsPathOp[]) => { mutateOps.push({ ns, ops }) }),
          update: vi.fn(async (ns: string, patch: object) => { updates.push({ ns, patch }) }),
        },
      },
    })
    await store.upsertModel({
      displayName: '内网模型 A',
      modelId: 'qwen38-27b',
      protocol: 'openai-completions',
      urlMode: 'base',
      endpointUrl: 'http://127.0.0.1:19000/api/llm',
      authMode: 'verbatim',
      apiKey: 'secret-a',
      setAsDefault: true,
    }, 'http://127.0.0.1:18935')

    expect(mutateOps.at(-1)).toMatchObject({
      ns: 'llm-pi-ai',
      ops: [
        {
          op: 'set',
          path: ['providers', 'intranet'],
          value: {
            baseURL: 'http://127.0.0.1:18935/local-llm/intranet',
            api: 'openai-completions',
          },
        },
      ],
    })
    expect(updates.at(-1)).toEqual({
      ns: 'agent-default-model',
      patch: { provider: 'intranet', model: 'qwen38-27b' },
    })

    // Connect Web hub -> adds xiaoxin-cloud alongside intranet
    await store.updateCloudHub({
      enabled: true,
      baseUrl: 'http://127.0.0.1:8000',
      apiKey: 'ak-hub-token',
      syncedModels: ['dsh-default', 'dsh-fast'],
    }, 'http://127.0.0.1:18935')

    expect(mutateOps.at(-1)?.ops.map(op => op.path)).toEqual([
      ['providers', 'intranet'],
      ['providers', CLOUD_HUB_PROVIDER_ID],
    ])

    // Deleting intranet unsets only ['providers', 'intranet'], never touching native providers
    await store.deleteModel('intranet', 'http://127.0.0.1:18935')
    expect(mutateOps.at(-1)?.ops).toContainEqual({ op: 'unset', path: ['providers', 'intranet'] })
    expect(store.getConfig().defaultProvider).toBe(CLOUD_HUB_PROVIDER_ID)
    expect(store.getConfig().defaultModel).toBe('dsh-default')
  })
})
