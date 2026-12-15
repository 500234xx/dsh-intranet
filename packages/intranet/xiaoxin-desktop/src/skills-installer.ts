/**
 * Idempotent first-run installer for bundled pure-offline general skills (`SKILL.md` + scripts).
 * Copies missing skill directories into `$DSH_HOME/skills/` without ever overwriting existing user edits.
 */

import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The nine pure-offline general skills shipped with Xiaoxin Desktop. */
export const BUNDLED_GENERAL_SKILL_IDS = [
  'skill-excel-reconcile',
  'skill-pdf-toolkit',
  'skill-sgcc-writing',
  'skill-sgcc-word',
  'skill-sgcc-pptx',
  'skill-audio-minutes',
  'skill-chart-report',
  'skill-multimodal-studio',
  'skill-dsh-intranet-spec',
] as const

/** Result of one idempotent bundled-skill synchronization pass. */
export interface BundledSkillInstallResult {
  readonly skillsDir: string
  readonly installed: readonly string[]
  readonly skipped: readonly string[]
}

/**
 * Resolve the package-shipped `skills/` root whether executing from `src/` or compiled `lib/`.
 * @returns absolute directory path containing the bundled skill folders.
 */
export function resolveBundledSkillsRoot(): string {
  const here = dirname(fileURLToPath(import.meta.url))
  const primary = resolve(here, '../skills')
  const fallback = resolve(here, '../../skills')
  if (existsSync(primary)) return primary
  if (existsSync(fallback)) return fallback
  return primary
}

/**
 * Idempotently copy bundled pure-offline skills into `<dshHome>/skills/`.
 * Any skill directory that already exists on disk is skipped so user edits are never overwritten.
 * @param dshHome - target `$DSH_HOME` directory.
 * @param bundledRoot - optional override for the source `skills/` folder (primarily for tests).
 * @returns lists of newly installed and preserved-existing skill ids.
 */
export function installBundledSkills(
  dshHome: string,
  bundledRoot: string = resolveBundledSkillsRoot(),
): BundledSkillInstallResult {
  const skillsDir = join(dshHome, 'skills')
  mkdirSync(skillsDir, { recursive: true })
  const installed: string[] = []
  const skipped: string[] = []

  if (!existsSync(bundledRoot)) {
    return { skillsDir, installed, skipped }
  }

  const entries = readdirSync(bundledRoot, { withFileTypes: true })
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue
    const sourceDir = join(bundledRoot, entry.name)
    if (!existsSync(join(sourceDir, 'SKILL.md'))) continue
    const targetDir = join(skillsDir, entry.name)
    if (existsSync(targetDir)) {
      skipped.push(entry.name)
      continue
    }
    cpSync(sourceDir, targetDir, { recursive: true, force: false, errorOnExist: false })
    installed.push(entry.name)
  }

  return {
    skillsDir,
    installed: installed.sort(),
    skipped: skipped.sort(),
  }
}
