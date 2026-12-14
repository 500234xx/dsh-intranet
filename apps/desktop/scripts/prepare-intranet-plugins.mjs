/**
 * Stage curated sanitized offline plugins into a build-time directory for Xiaoxin Desktop.
 *
 * Scans every staged plugin directory or `.tgz` payload for forbidden public egress/update/telemetry
 * signatures and writes an explicit `intranet-plugins-manifest.json` listing staged, missing, and
 * explicitly disabled optional packages (never silently pretending a missing package was installed).
 */

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, extname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { gunzipSync } from 'node:zlib'

/** Curated general offline plugins staged when present in the local offline source directory. */
export const CURATED_INTRANET_PLUGINS = Object.freeze([
  'dsh-md-plus',
  'dsh-genui',
  'dsh-ask-selection',
  'dsh-message-rewind',
  'share-image',
  'meow-memory',
  'gongwen-skill',
  'dsh-doc-merge',
  'dsh-kill-ai-slop',
  'dsh-ppt',
  'dsh-mindmap',
  'dsh-xmind-excel',
])

/** Optional office workbench plugin replacing upstream `office-kit` by default (ADR 0001). */
export const UNIVER_OFFICE_PLUGIN_ID = 'dsh-univer-office'

/** Upstream office plugin replaced when `dsh-univer-office` is enabled. */
export const REPLACED_UPSTREAM_OFFICE_PLUGIN = 'office-kit'

/** Public egress, auto-update, or telemetry markers forbidden inside sanitized intranet plugins. */
export const FORBIDDEN_PLUGIN_SIGNATURES = [
  { name: 'deepseeksvc.com', pattern: /deepseeksvc\.com/iu },
  { name: 'download.deepseek.com', pattern: /download\.deepseek\.com/iu },
  { name: 'api.deepseek.com', pattern: /api\.deepseek\.com/iu },
  { name: 'electron-updater', pattern: /electron-updater/iu },
  { name: 'sentry.io', pattern: /sentry\.io/iu },
  { name: 'cdn.jsdelivr.net', pattern: /cdn\.jsdelivr\.net/iu },
  { name: 'unpkg.com', pattern: /unpkg\.com/iu },
]

const TEXT_EXTENSIONS = new Set([
  '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.json', '.yml', '.yaml', '.css', '.html', '.md',
])

function scanTextForForbiddenSignatures(text, fileLabel, violations) {
  for (const rule of FORBIDDEN_PLUGIN_SIGNATURES) {
    if (rule.pattern.test(text)) {
      violations.push({ file: fileLabel, signature: rule.name })
    }
  }
}

/**
 * Scan a `.tgz` (gzip-compressed tar) plugin archive for forbidden public-egress/telemetry signatures.
 * Falls back to raw UTF-8 scan if the fixture is not a valid gzip/tar stream so no payload skips audit.
 * @param {string} tarballPath - Path to the staged `.tgz` file.
 * @returns {Array<{ file: string, signature: string }>} Detected violations (empty when clean).
 */
export function scanPluginTarballForEgress(tarballPath) {
  const violations = []
  const raw = readFileSync(tarballPath)
  let tarBuffer
  try {
    tarBuffer = gunzipSync(raw, { maxOutputLength: 256 * 1024 * 1024 })
  } catch {
    scanTextForForbiddenSignatures(raw.toString('utf8'), basename(tarballPath), violations)
    return violations
  }

  let offset = 0
  let parsedEntry = false
  while (offset + 512 <= tarBuffer.length) {
    const header = tarBuffer.subarray(offset, offset + 512)
    if (header.every(byte => byte === 0)) break
    const nameRaw = header.subarray(0, 100).toString('utf8').replace(/\0.*$/u, '')
    const prefixRaw = header.subarray(345, 500).toString('utf8').replace(/\0.*$/u, '')
    const sizeOctal = header.subarray(124, 136).toString('utf8').replace(/\0.*$/u, '').trim()
    const size = Number.parseInt(sizeOctal || '0', 8)
    const typeFlag = header[156]
    if (!Number.isSafeInteger(size) || size < 0 || offset + 512 + size > tarBuffer.length) {
      break
    }
    parsedEntry = true
    const entryName = prefixRaw ? `${prefixRaw}/${nameRaw}` : nameRaw
    const dataStart = offset + 512
    const isRegularFile = typeFlag === 0 || typeFlag === 48 // '\0' or '0'
    if (isRegularFile && TEXT_EXTENSIONS.has(extname(entryName).toLowerCase())) {
      const text = tarBuffer.subarray(dataStart, dataStart + size).toString('utf8')
      scanTextForForbiddenSignatures(text, entryName, violations)
    }
    const blocks = Math.ceil(size / 512)
    offset = dataStart + blocks * 512
  }
  if (!parsedEntry) {
    scanTextForForbiddenSignatures(tarBuffer.toString('utf8'), basename(tarballPath), violations)
  }
  return violations
}

/**
 * Scan a directory recursively for forbidden public-egress or telemetry signatures.
 * @param {string} directory - Staged plugin directory to audit.
 * @returns {Array<{ file: string, signature: string }>} Detected violations (empty when clean).
 */
export function scanPluginDirectoryForEgress(directory) {
  const violations = []
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (entry.name === '.git') continue
      const full = join(current, entry.name)
      if (entry.isDirectory()) {
        walk(full)
      } else if (entry.isFile() && TEXT_EXTENSIONS.has(extname(entry.name).toLowerCase())) {
        const text = readFileSync(full, 'utf8')
        scanTextForForbiddenSignatures(text, relative(directory, full).replaceAll('\\', '/'), violations)
      }
    }
  }
  walk(directory)
  return violations
}

function locatePluginArtifact(sourceDir, pluginId) {
  const directDir = join(sourceDir, pluginId)
  if (existsSync(directDir) && statSync(directDir).isDirectory()) {
    return { kind: 'directory', sourcePath: directDir, artifactName: pluginId }
  }
  if (!existsSync(sourceDir)) return null
  const entries = readdirSync(sourceDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.tgz')) continue
    if (entry.name === `${pluginId}.tgz` || entry.name.startsWith(`${pluginId}-`)) {
      return { kind: 'tarball', sourcePath: join(sourceDir, entry.name), artifactName: entry.name }
    }
  }
  return null
}

/**
 * Stage curated sanitized offline plugins from `sourceDir` into `outputDir` and emit an explicit manifest.
 * @param {{
 *   sourceDir?: string,
 *   outputDir: string,
 *   enableUniverOffice?: boolean,
 *   requireAll?: boolean,
 * }} options - Assembly options.
 * @returns {object} Written manifest object.
 */
export function prepareIntranetPlugins(options) {
  const outputDir = resolve(options.outputDir)
  const sourceDir = options.sourceDir ? resolve(options.sourceDir) : undefined
  const enableUniverOffice = options.enableUniverOffice !== false
  const requireAll = options.requireAll === true

  rmSync(outputDir, { recursive: true, force: true })
  mkdirSync(outputDir, { recursive: true })

  const requestedIds = [
    ...CURATED_INTRANET_PLUGINS,
    ...(enableUniverOffice ? [UNIVER_OFFICE_PLUGIN_ID] : []),
  ]

  const staged = []
  const missing = []
  const disabledOptional = enableUniverOffice ? [] : [UNIVER_OFFICE_PLUGIN_ID]
  const violations = []

  for (const pluginId of requestedIds) {
    const found = sourceDir !== undefined && existsSync(sourceDir)
      ? locatePluginArtifact(sourceDir, pluginId)
      : null
    if (found === null) {
      missing.push(pluginId)
      continue
    }
    const targetPath = join(outputDir, found.artifactName)
    cpSync(found.sourcePath, targetPath, { recursive: true })
    const hits = found.kind === 'directory'
      ? scanPluginDirectoryForEgress(targetPath)
      : scanPluginTarballForEgress(targetPath)
    for (const hit of hits) {
      violations.push({ pluginId, file: hit.file, signature: hit.signature })
    }
    staged.push({
      id: pluginId,
      kind: found.kind,
      artifact: found.artifactName,
    })
  }

  if (violations.length > 0) {
    rmSync(outputDir, { recursive: true, force: true })
    const detail = violations.map(v => `${v.pluginId}:${v.file} (${v.signature})`).join(', ')
    throw new Error(`prepare-intranet-plugins: forbidden public egress/telemetry signatures detected: ${detail}`)
  }

  if (requireAll && missing.length > 0) {
    rmSync(outputDir, { recursive: true, force: true })
    throw new Error(`prepare-intranet-plugins: missing required offline plugin packages: ${missing.join(', ')}`)
  }

  const manifest = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    sourceDir: sourceDir ?? null,
    univerOfficeEnabled: enableUniverOffice,
    replacesUpstreamPlugins: enableUniverOffice && staged.some(item => item.id === UNIVER_OFFICE_PLUGIN_ID)
      ? [REPLACED_UPSTREAM_OFFICE_PLUGIN]
      : [],
    staged,
    missing,
    disabledOptional,
  }

  writeFileSync(join(outputDir, 'intranet-plugins-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
  return manifest
}

function main() {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    allowPositionals: false,
    options: {
      source: { type: 'string' },
      out: { type: 'string' },
      'disable-univer-office': { type: 'boolean', default: false },
      'require-all': { type: 'boolean', default: false },
    },
  })
  const sourceDir = values.source ?? process.env.DSH_INTRANET_PLUGINS_SOURCE_DIR
  const outputDir = values.out ?? resolve(fileURLToPath(new URL('../.desktop-build/intranet-plugins', import.meta.url)))
  const envDisable = process.env.DSH_INTRANET_ENABLE_UNIVER_OFFICE === '0'
  const enableUniverOffice = !values['disable-univer-office'] && !envDisable

  const manifest = prepareIntranetPlugins({
    ...(sourceDir ? { sourceDir } : {}),
    outputDir,
    enableUniverOffice,
    requireAll: values['require-all'],
  })

  console.log(
    `prepare-intranet-plugins: staged ${String(manifest.staged.length)} plugin(s), `
    + `missing ${String(manifest.missing.length)}, `
    + `disabledOptional ${String(manifest.disabledOptional.length)} -> ${basename(outputDir)}`,
  )
  if (manifest.missing.length > 0) {
    console.warn(`prepare-intranet-plugins: optional offline plugins not found in source dir: ${manifest.missing.join(', ')}`)
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
}
