/** Desktop profile initialization and native recovery. */

import {
  cpSync,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  realpathSync,
  closeSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import {
  DESKTOP_HOST_PACKAGE,
  desktopCorePackageOverrides,
  verifyDesktopCorePackageSet,
} from './core-package-set.ts'
import type { DesktopPaths } from './paths.ts'
import type { DesktopRelease } from './release.ts'
import { readDesktopRuntime } from './runtime-tree.ts'
import { initProfile, removeLinkProjections, sanitizeProfile } from '@deepseek-ai/dsh-app-boot'
import { PROFILE_TEMPLATES, RETIRED_BUNDLES, type ProfileTemplate } from '@deepseek-ai/dsh-official-bundles'

const PROJECT_NAME = '@deepseek-ai/dsh-desktop-runtime'
const DSH_PACKAGE = '@deepseek-ai/dsh'
const CORE_BUILD_PACKAGE = '@deepseek-ai/dsh-subprocess-local'
const WEB_APP_BUNDLE = '@deepseek-ai/dsh-web-app'
const XIAOXIN_DESKTOP_BUNDLE = '@deepseek-ai/dsh-intranet-desktop'
const WEB_PROFILE = PROFILE_TEMPLATES.web as ProfileTemplate
const WORKSPACE_SETTINGS = 'nodeLinker: hoisted\nautoInstallPeers: false\n'

/** Profile-local ledger recording which prebundled intranet plugins have already been seeded once. */
export const SEEDED_PLUGINS_STATE_FILE = '.xiaoxin-seeded-plugins.json'

function writeJson(path: string, value: unknown): void {
  writeFileSync(path, `${JSON.stringify(value, undefined, 2)}\n`, { mode: 0o600 })
}

function workspaceFile(overrides: Readonly<Record<string, string>> = {}): string {
  const entries = Object.entries(overrides).sort(([left], [right]) => left.localeCompare(right))
  const overrideSection = entries.length === 0
    ? ''
    : `overrides:\n${entries.map(([name, spec]) => `  ${JSON.stringify(name)}: ${JSON.stringify(spec)}`).join('\n')}\n`
  if (entries.length === 0) return `packages:\n  - .\n\n${WORKSPACE_SETTINGS}`
  const coreBuildSpec = overrides[CORE_BUILD_PACKAGE]
  const coreBuildKey = coreBuildSpec === undefined
    ? CORE_BUILD_PACKAGE
    : `${CORE_BUILD_PACKAGE}@${coreBuildSpec.replace('file:./', 'file:')}`
  return `packages:\n  - .\n\n${overrideSection}${WORKSPACE_SETTINGS}allowBuilds:\n  node-pty: true\n  koffi: true\n  fs-ext: true\n  ${JSON.stringify(coreBuildKey)}: true\n  '@google/genai': false\n  protobufjs: false\n  node-addon-require-builtin: false\n`
}

function migrateProfileSettings(projectDir: string): void {
  const path = join(projectDir, 'pnpm-workspace.yaml')
  if (!existsSync(path)) return
  const legacy = `packages:\n  - .\n\n${WORKSPACE_SETTINGS}strictDepBuilds: true\nallowBuilds:\n  node-pty: true\n  koffi: true\n  fs-ext: true\n  "${CORE_BUILD_PACKAGE}": true\n  '@google/genai': false\n  protobufjs: false\n  node-addon-require-builtin: false\n`
  if (readFileSync(path, 'utf8').replaceAll('\r\n', '\n') === legacy) {
    writeFileSync(path, workspaceFile())
  }
}

/** Initializes the Desktop profile and disables third-party bundles during recovery. */
export class DesktopProjectManager {
  /**
   * @param paths - Electron-owned package state and reserved desktop profile paths.
   * @param runtime - location of the bundled application runtime and optional prebundled intranet plugins.
   */
  constructor(
    readonly paths: DesktopPaths,
    readonly runtime: { readonly dsh: string; readonly prebundledPlugins?: string },
  ) {}

  /**
   * Back up the profile patch and disable third-party bundles without loading application resources.
   * The caller must stop the Host first.
   * @returns Backup path after the locked profile write, or undefined if the patch was absent.
   */
  async disableAllPlugins(): Promise<string | undefined> {
    return this.withLock(() => sanitizeProfile('dsh', this.paths.profile, WEB_PROFILE.bundles))
  }

  /**
   * Load application metadata and prepare the external plugin profile without installing packages.
   */
  async applyRelease(): Promise<void> {
    await this.withLock(() => {
      // Validation only: an unreadable or mismatched runtime descriptor stops preparation before the Host starts.
      readDesktopRuntime(this.runtime.dsh)
      migrateProfileSettings(this.paths.profile)
      createPluginProfile(this.paths.profile)
      seedPrebundledIntranetPlugins(this.paths.profile, this.runtime.prebundledPlugins)
      removeLinkProjections(this.paths.profile)
    })
  }

  private async withLock<T>(operation: () => T | Promise<T>): Promise<T> {
    mkdirSync(this.paths.profile, { recursive: true, mode: 0o700 })
    const lockPath = join(realpathSync(this.paths.profile), 'lock')
    let descriptor: number
    try {
      descriptor = openSync(lockPath, 'wx', 0o600)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        const lock = lstatSync(lockPath)
        if (lock.isSymbolicLink() || !lock.isFile()) {
          throw new Error('desktop project: profile lock is not a regular file')
        }
        const owner = Number.parseInt(readFileSync(lockPath, 'utf8').trim(), 10)
        let active = !Number.isSafeInteger(owner) || owner <= 0
        if (!active) {
          try {
            process.kill(owner, 0)
            active = true
          } catch (signalError) {
            active = (signalError as NodeJS.ErrnoException).code !== 'ESRCH'
          }
        }
        if (active) throw new Error('desktop project: another profile operation is active')
        unlinkSync(lockPath)
        descriptor = openSync(lockPath, 'wx', 0o600)
      } else {
        throw error
      }
    }
    try {
      writeSync(descriptor, `${String(process.pid)}\n`)
      fsyncSync(descriptor)
      return await operation()
    } finally {
      closeSync(descriptor)
      unlinkSync(lockPath)
    }
  }
}

/** Create build-only project metadata for materializing the signed runtime. */
export function createRuntimeProjectMetadata(projectDir: string, release: DesktopRelease): void {
  mkdirSync(projectDir, { recursive: true, mode: 0o700 })
  const packageSet = verifyDesktopCorePackageSet(projectDir, release.version)
  const manifest = {
    name: PROJECT_NAME,
    private: true,
    version: '0.0.0',
    dependencies: desktopCorePackageOverrides(packageSet),
    dsh: { profile: { bundles: [...WEB_PROFILE.bundles] } },
  }
  writeJson(join(projectDir, 'package.json'), manifest)
  writeFileSync(
    join(projectDir, 'pnpm-workspace.yaml'),
    workspaceFile(desktopCorePackageOverrides(packageSet)),
    { mode: 0o600 },
  )
}

/**
 * Create metadata for the unpackaged development project that links the current workspace.
 * @param projectDir - Disposable development profile directory.
 * @param release - Release identity shared by the linked CLI package and Electron shell.
 */
export function createDevelopmentProjectMetadata(projectDir: string, release: DesktopRelease): void {
  mkdirSync(projectDir, { recursive: true, mode: 0o700 })
  const manifest = {
    name: PROJECT_NAME,
    private: true,
    version: '0.0.0',
    dependencies: {
      [DSH_PACKAGE]: release.version,
      [DESKTOP_HOST_PACKAGE]: release.version,
    },
    dsh: { profile: { bundles: [...WEB_PROFILE.bundles] } },
  }
  writeJson(join(projectDir, 'package.json'), manifest)
  writeFileSync(join(projectDir, 'pnpm-workspace.yaml'), workspaceFile(), { mode: 0o600 })
}

/**
 * Upgrade an existing Desktop profile manifest created by an earlier official DSH installation
 * so `@deepseek-ai/dsh-intranet-desktop` is mounted and retired public bundles are dropped,
 * while preserving user-installed external plugins and leaving already-upgraded or malformed
 * manifests untouched.
 * @param projectDir - Desktop profile directory (`$DSH_HOME/profiles/desktop`).
 */
export function ensureXiaoxinDesktopBundles(projectDir: string): void {
  const manifestPath = join(projectDir, 'package.json')
  if (!existsSync(manifestPath)) return
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(manifestPath, 'utf8'))
  } catch (parseError) {
    // Malformed profile manifests are left untouched so callers report the original JSON error.
    void parseError
    return
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return
  const manifest = parsed as Record<string, unknown>
  const dsh = manifest.dsh
  if (typeof dsh !== 'object' || dsh === null || Array.isArray(dsh)) return
  const profile = (dsh as Record<string, unknown>).profile
  if (typeof profile !== 'object' || profile === null || Array.isArray(profile)) return
  const rawBundles = (profile as Record<string, unknown>).bundles
  if (!Array.isArray(rawBundles) || !rawBundles.every((item): item is string => typeof item === 'string')) return

  const cleaned = rawBundles.filter(bundle => !RETIRED_BUNDLES.has(bundle))
  const next = [...cleaned]
  if (!next.includes(XIAOXIN_DESKTOP_BUNDLE)) {
    const webIndex = next.indexOf(WEB_APP_BUNDLE)
    if (webIndex >= 0) next.splice(webIndex + 1, 0, XIAOXIN_DESKTOP_BUNDLE)
    else next.push(XIAOXIN_DESKTOP_BUNDLE)
  }
  if (next.length === rawBundles.length && next.every((value, index) => value === rawBundles[index])) return

  const updated = {
    ...manifest,
    dsh: {
      ...(dsh as Record<string, unknown>),
      profile: {
        ...(profile as Record<string, unknown>),
        bundles: next,
      },
    },
  }
  writeJson(manifestPath, updated)
}

interface PrebundledPluginRecord {
  readonly id?: unknown
  readonly npmName?: unknown
  readonly defaultEnabled?: unknown
  readonly staged?: unknown
}

interface PrebundledPluginsManifest {
  readonly generatedAt?: unknown
  readonly bundledNodeModules?: unknown
  readonly curatedPlugins?: unknown
  readonly officialBundles?: unknown
}

const SYNC_STAMP_FILE = '.xiaoxin-sync-stamp.json'

function readSyncStamp(targetModulesDir: string): string | undefined {
  const stampPath = join(targetModulesDir, SYNC_STAMP_FILE)
  if (!existsSync(stampPath)) return undefined
  try {
    const parsed = JSON.parse(readFileSync(stampPath, 'utf8')) as { generatedAt?: unknown }
    return typeof parsed.generatedAt === 'string' && parsed.generatedAt !== '' ? parsed.generatedAt : undefined
  } catch (readError) {
    // Corrupted sync stamp triggers a full closure refresh from the immutable prebundled source.
    void readError
    return undefined
  }
}

function syncNodeModulesClosure(
  sourceModulesDir: string,
  targetModulesDir: string,
  manifestStamp: string | undefined,
): void {
  if (!existsSync(sourceModulesDir)) return
  mkdirSync(targetModulesDir, { recursive: true, mode: 0o700 })
  const existingStamp = readSyncStamp(targetModulesDir)
  const expectedStamp = manifestStamp ?? ''
  if (expectedStamp !== '' && existingStamp === expectedStamp) {
    return
  }
  const syncPackage = (sourcePkgDir: string, targetPkgDir: string): void => {
    rmSync(targetPkgDir, { recursive: true, force: true })
    mkdirSync(dirname(targetPkgDir), { recursive: true, mode: 0o700 })
    cpSync(sourcePkgDir, targetPkgDir, { recursive: true, dereference: true })
  }
  for (const entry of readdirSync(sourceModulesDir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || !entry.isDirectory()) continue
    const sourceEntry = join(sourceModulesDir, entry.name)
    const targetEntry = join(targetModulesDir, entry.name)
    if (entry.name.startsWith('@')) {
      for (const scoped of readdirSync(sourceEntry, { withFileTypes: true })) {
        if (scoped.name.startsWith('.') || !scoped.isDirectory()) continue
        syncPackage(join(sourceEntry, scoped.name), join(targetEntry, scoped.name))
      }
    } else {
      syncPackage(sourceEntry, targetEntry)
    }
  }
  if (expectedStamp !== '') {
    writeJson(join(targetModulesDir, SYNC_STAMP_FILE), {
      schemaVersion: 1,
      generatedAt: expectedStamp,
    })
  }
}

function readSeededPluginIds(statePath: string): Set<string> {
  if (!existsSync(statePath)) return new Set()
  try {
    const parsed = JSON.parse(readFileSync(statePath, 'utf8')) as { seededIds?: unknown }
    if (!Array.isArray(parsed.seededIds)) return new Set()
    return new Set(parsed.seededIds.filter((item): item is string => typeof item === 'string' && item !== ''))
  } catch (parseError) {
    // Malformed state ledger is treated as empty so missing defaults can still seed once.
    void parseError
    return new Set()
  }
}

/**
 * Sync prebundled curated intranet plugins from `resources/intranet-plugins/` into
 * `$DSH_HOME/profiles/node_modules/` (sibling of the profile directory so offline `pnpm`
 * installs inside `profiles/desktop` never prune or query registries for bundled plugins),
 * and idempotently enable default-enabled curated and official optional bundles once per ID.
 * Subsequent launches respect any disable or uninstall choices made by the user.
 * @param projectDir - Desktop profile directory (`$DSH_HOME/profiles/desktop`).
 * @param prebundledDir - Packaged `resources/intranet-plugins` directory, if present.
 */
export function seedPrebundledIntranetPlugins(
  projectDir: string,
  prebundledDir: string | undefined,
): void {
  if (prebundledDir === undefined || prebundledDir === '') return
  const manifestPath = join(prebundledDir, 'intranet-plugins-manifest.json')
  const profileManifestPath = join(projectDir, 'package.json')
  if (!existsSync(manifestPath) || !existsSync(profileManifestPath)) return

  let prebundledManifest: PrebundledPluginsManifest
  try {
    prebundledManifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as PrebundledPluginsManifest
  } catch (parseError) {
    // Unreadable prebundled manifest is skipped rather than blocking Desktop startup.
    void parseError
    return
  }

  const sharedModulesDir = join(dirname(projectDir), 'node_modules')
  if (typeof prebundledManifest.bundledNodeModules === 'string' && prebundledManifest.bundledNodeModules !== '') {
    const sourceModulesDir = join(prebundledDir, prebundledManifest.bundledNodeModules)
    const manifestStamp = typeof prebundledManifest.generatedAt === 'string' ? prebundledManifest.generatedAt : undefined
    syncNodeModulesClosure(sourceModulesDir, sharedModulesDir, manifestStamp)
  }

  let profileRaw: unknown
  try {
    profileRaw = JSON.parse(readFileSync(profileManifestPath, 'utf8'))
  } catch (parseError) {
    // Leave malformed profile JSON untouched for upstream diagnostics.
    void parseError
    return
  }
  if (typeof profileRaw !== 'object' || profileRaw === null || Array.isArray(profileRaw)) return
  const manifest = profileRaw as Record<string, unknown>
  const dsh = manifest.dsh
  if (typeof dsh !== 'object' || dsh === null || Array.isArray(dsh)) return
  const profile = (dsh as Record<string, unknown>).profile
  if (typeof profile !== 'object' || profile === null || Array.isArray(profile)) return
  const rawBundles = (profile as Record<string, unknown>).bundles
  if (!Array.isArray(rawBundles) || !rawBundles.every((item): item is string => typeof item === 'string')) return

  const statePath = join(projectDir, SEEDED_PLUGINS_STATE_FILE)
  const seededIds = readSeededPluginIds(statePath)
  const candidates: string[] = []

  if (Array.isArray(prebundledManifest.officialBundles)) {
    for (const item of prebundledManifest.officialBundles as readonly PrebundledPluginRecord[]) {
      if (item.defaultEnabled === true && typeof item.npmName === 'string' && item.npmName !== '') {
        candidates.push(item.npmName)
      }
    }
  }
  if (Array.isArray(prebundledManifest.curatedPlugins)) {
    for (const item of prebundledManifest.curatedPlugins as readonly PrebundledPluginRecord[]) {
      if (
        item.defaultEnabled === true
        && item.staged === true
        && typeof item.npmName === 'string'
        && item.npmName !== ''
        && existsSync(join(sharedModulesDir, item.npmName, 'package.json'))
      ) {
        candidates.push(item.npmName)
      }
    }
  }

  const nextBundles = [...rawBundles]
  let bundlesChanged = false
  let seededChanged = false
  for (const npmName of candidates) {
    if (seededIds.has(npmName)) continue
    seededIds.add(npmName)
    seededChanged = true
    if (!nextBundles.includes(npmName)) {
      nextBundles.push(npmName)
      bundlesChanged = true
    }
  }

  if (bundlesChanged) {
    writeJson(profileManifestPath, {
      ...manifest,
      dsh: {
        ...(dsh as Record<string, unknown>),
        profile: {
          ...(profile as Record<string, unknown>),
          bundles: nextBundles,
        },
      },
    })
  }
  if (seededChanged) {
    writeJson(statePath, {
      schemaVersion: 1,
      seededIds: [...seededIds].sort((left, right) => left.localeCompare(right)),
    })
  }
}

/** Create or upgrade the external plugin profile without running a package manager. */
export function createPluginProfile(projectDir: string): void {
  initProfile(projectDir, WEB_PROFILE.bundles)
  ensureXiaoxinDesktopBundles(projectDir)
}
