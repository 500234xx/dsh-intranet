/**
 * Idempotent first-run installer for bundled pure-offline general skills (`SKILL.md` + scripts).
 * Copies missing skill directories into `$DSH_HOME/skills/` without ever overwriting existing user edits.
 */

import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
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

/** Result of installing the bundled zero-dependency `dsh-open` CLI wrappers under `$DSH_HOME/bin/`. */
export interface BundledCliInstallResult {
  readonly binDir: string
  readonly scriptPath: string
  readonly installed: boolean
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
 * Resolve the package-shipped `bin/` root containing `dsh-open.py` whether running from `src/` or `lib/`.
 * @returns absolute directory path containing bundled CLI scripts.
 */
export function resolveBundledBinRoot(): string {
  const here = dirname(fileURLToPath(import.meta.url))
  const primary = resolve(here, '../bin')
  const fallback = resolve(here, '../../bin')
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

const POSIX_DSH_OPEN_SHIM = `#!/usr/bin/env sh
set -eu
DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
exec python3 "$DIR/dsh-open.py" "$@"
`

const WINDOWS_DSH_OPEN_CMD = `@echo off
setlocal
set PYTHONUTF8=1
where py >nul 2>nul
if %errorlevel%==0 (
  py -3 "%~dp0dsh-open.py" %*
  exit /b %errorlevel%
)
python "%~dp0dsh-open.py" %*
exit /b %errorlevel%
`

/**
 * Install or refresh the managed pure-stdlib `dsh-open.py` CLI and POSIX/Windows shims
 * under `<dshHome>/bin/` so skills and agent shells can invoke `dsh-open` out of the box.
 * @param dshHome - target `$DSH_HOME` directory.
 * @param bundledBinRoot - optional override for the source `bin/` folder (primarily for tests).
 * @returns destination directory, script path, and whether the files were written.
 */
export function installBundledCli(
  dshHome: string,
  bundledBinRoot: string = resolveBundledBinRoot(),
): BundledCliInstallResult {
  const binDir = join(dshHome, 'bin')
  const sourceScript = join(bundledBinRoot, 'dsh-open.py')
  const scriptPath = join(binDir, 'dsh-open.py')
  if (!existsSync(sourceScript)) {
    return { binDir, scriptPath, installed: false }
  }
  mkdirSync(binDir, { recursive: true })
  const sourceBytes = readFileSync(sourceScript, 'utf8')
  const writeIfChanged = (target: string, content: string, executable = false): void => {
    if (!existsSync(target) || readFileSync(target, 'utf8') !== content) {
      writeFileSync(target, content, 'utf8')
    }
    if (executable && process.platform !== 'win32') {
      chmodSync(target, 0o755)
    }
  }
  writeIfChanged(scriptPath, sourceBytes, true)
  writeIfChanged(join(binDir, 'dsh-open'), POSIX_DSH_OPEN_SHIM, true)
  writeIfChanged(join(binDir, 'dsh-open.cmd'), WINDOWS_DSH_OPEN_CMD, false)
  return { binDir, scriptPath, installed: true }
}
