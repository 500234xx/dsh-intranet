/**
 * Verify Xiaoxin Desktop cold-start defaults and preset composition using the real Cordis
 * `applyEntryPatches` composer across `dsh-base + dsh-web-app + dsh-intranet-desktop`:
 * - fresh `$DSH_HOME` receives pre-acknowledged welcome notice, disabled official credential onboarding,
 *   compact transcript view, Chinese default locale, and disabled `ui-brand-official`;
 * - every composed preset (`standard`, `ptc`, `cordis`, `writing`, `slides`, `data`) retains valid
 *   `id` and non-empty `plugins` passing `AgentPreset.Config`;
 * - subsequent user profile overrides always take precedence and are never overwritten.
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { applyEntryPatches, entryListSchema, type PatchOptions } from '@deepseek-ai/cordis-plugin-include'
import type { EntryOptions } from '@deepseek-ai/cordis-plugin-loader'
import AgentPreset from '@deepseek-ai/dsh-agent-preset'
import * as jsYaml from 'js-yaml'
import { describe, expect, it } from 'vitest'

const REPO_ROOT = resolve(import.meta.dirname, '../../../..')

function loadPatches(relPath: string): PatchOptions[] {
  const raw = readFileSync(resolve(REPO_ROOT, relPath), 'utf8')
  const parsed = jsYaml.load(raw, { schema: entryListSchema })
  if (!Array.isArray(parsed)) throw new Error(`Expected patch list in ${relPath}`)
  return parsed as PatchOptions[]
}

function composeWebProfile(extraPatches: readonly PatchOptions[] = []): EntryOptions[] {
  const layers = [
    'packages/bundle/base/cordis.patch.yml',
    'packages/bundle/web-app/cordis.patch.yml',
    'packages/bundle/web-app/presets/standard.patch.yml',
    'packages/bundle/web-app/presets/ptc.patch.yml',
    'packages/bundle/web-app/presets/cordis.patch.yml',
    'packages/intranet/xiaoxin-desktop/cordis.patch.yml',
    'packages/intranet/xiaoxin-desktop/presets/writing.patch.yml',
    'packages/intranet/xiaoxin-desktop/presets/slides.patch.yml',
    'packages/intranet/xiaoxin-desktop/presets/data.patch.yml',
  ]
  const allPatches: PatchOptions[] = layers.flatMap(loadPatches)
  allPatches.push(...extraPatches)
  return applyEntryPatches([], allPatches, (message) => { throw new Error(message) })
}

function findEntry(rows: readonly EntryOptions[], id: string): EntryOptions | undefined {
  for (const row of rows) {
    if (row.id === id) return row
    if (row.group === true && Array.isArray(row.config)) {
      const nested = findEntry(row.config as readonly EntryOptions[], id)
      if (nested !== undefined) return nested
    }
  }
  return undefined
}

describe('xiaoxin-desktop real Cordis patch composition and cold-start defaults', () => {
  it('composes base + web-app + xiaoxin-desktop with valid cold-start defaults and intact presets', () => {
    const composed = composeWebProfile()

    expect(findEntry(composed, 'xiaoxin-desktop')?.name).toBe('@deepseek-ai/dsh-intranet-desktop')
    expect(findEntry(composed, 'ui-brand-official')?.disabled).toBe(true)
    expect(findEntry(composed, 'ui-settings-general')?.config).toMatchObject({ welcomeNoticeVersion: '2026-09-28.1' })
    expect(findEntry(composed, 'ui-settings-models')?.config).toMatchObject({ credentialOnboarding: false })
    expect(findEntry(composed, 'ui-chat')?.config).toMatchObject({ transcriptView: 'compact' })
    expect(findEntry(composed, 'locale')?.config).toMatchObject({ preference: 'zh' })

    // Every built-in and intranet preset must retain complete AgentPreset.Config (`id` + `plugins`).
    for (const presetEntryId of ['preset-standard', 'preset-ptc', 'preset-cordis', 'preset-writing', 'preset-slides', 'preset-data']) {
      const row = findEntry(composed, presetEntryId)
      expect(row, `missing composed preset ${presetEntryId}`).toBeDefined()
      const validated = AgentPreset.Config(row!.config as Parameters<typeof AgentPreset.Config>[0])
      expect(validated.id.length).toBeGreaterThan(0)
      expect(validated.plugins.length).toBeGreaterThan(0)
    }
  })

  it('never overwrites explicit user profile overrides layered after xiaoxin-desktop', () => {
    const composed = composeWebProfile([
      { id: 'ui-chat', config: { transcriptView: 'full' } },
      { id: 'locale', config: { preference: 'en' } },
      { id: 'ui-settings-models', config: { credentialOnboarding: true } },
    ])

    expect(findEntry(composed, 'ui-chat')?.config).toMatchObject({ transcriptView: 'full' })
    expect(findEntry(composed, 'locale')?.config).toMatchObject({ preference: 'en' })
    expect(findEntry(composed, 'ui-settings-models')?.config).toMatchObject({ credentialOnboarding: true })
    expect(findEntry(composed, 'ui-settings-general')?.config).toMatchObject({ welcomeNoticeVersion: '2026-09-28.1' })
  })
})
