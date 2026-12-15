/**
 * Build-time curated offline plugin fetcher, intranet sanitizer, and zero-egress auditor for Xiaoxin Desktop.
 *
 * Supports two assembly modes:
 * 1. Offline local source mode (`--source <dir>`, default when `--fetch` is omitted): stages pre-prepared
 *    directories or `.tgz` tarballs from a local directory without touching any network.
 * 2. CI fetch-and-sanitize mode (`--fetch`): installs the exact curated plugin closure from npm into a
 *    disposable staging directory with `--omit=dev --ignore-scripts --no-audit --no-fund --legacy-peer-deps`,
 *    applies all Xiaoxin Desktop intranet sanitization rules (zero telemetry, zero public updates, Xiaoxin
 *    rebranding, offline gongwen stubs, relaxed peer/engine metadata), verifies the entire resulting tree
 *    against `FORBIDDEN_PLUGIN_SIGNATURES`, and emits `node_modules/` + `intranet-plugins-manifest.json`.
 */

import { execFileSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, extname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { gunzipSync } from 'node:zlib'

const CURATED_SPEC_PATH = fileURLToPath(new URL('./curated-intranet-plugins.json', import.meta.url))

/**
 * Load the single-source-of-truth curated plugin specification shipped beside this script.
 * @returns {{
 *   schemaVersion: number,
 *   dshVersion: string,
 *   officialOptionalBundles: Array<{ id: string, npmName: string, version: string, defaultEnabled: boolean, title: string, description: string }>,
 *   communityPlugins: Array<{ id: string, npmName: string, version: string, license: string, defaultEnabled: boolean, optionalFeature?: string, title: string, description: string, conflictsResolved?: string[], dropDependencies?: string[], sanitize?: string[] }>,
 * }} Parsed curated plugin spec.
 */
export function loadCuratedIntranetPlugins() {
  return JSON.parse(readFileSync(CURATED_SPEC_PATH, 'utf8'))
}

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

const SCRUB_TEXT_EXTENSIONS = new Set([
  ...TEXT_EXTENSIONS,
  '.markdown', '.py', '.htm', '.svg', '.txt', '.xml',
])

const EGRESS_SCAN_EXTENSIONS = new Set([
  ...SCRUB_TEXT_EXTENSIONS,
  '.sh', '.ps1', '.cmd', '.bat',
])

const LIFECYCLE_SCRIPT_KEYS = [
  'preinstall',
  'install',
  'postinstall',
  'preuninstall',
  'uninstall',
  'postuninstall',
]

const COMPAT_KEYS = ['compatibility', 'dshVersion', 'minVersion', 'maxVersion', 'engines']

const ALLOWED_OFFLINE_URL_HOSTS = [
  'www.w3.org',
  'w3.org',
  'schemas.openxmlformats.org',
  'schemas.microsoft.com',
  'purl.org',
  'ns.adobe.com',
  '127.0.0.1',
  'localhost',
]

const FORBIDDEN_HOST_URL_RE = /https?:\/\/[^\s"'`<>)\]]*(?:deepseeksvc\.com|download\.deepseek\.com|api\.deepseek\.com|sentry\.io|cdn\.jsdelivr\.net|unpkg\.com)[^\s"'`<>)\]]*/giu
const PUBLIC_URL_RE = /https?:\/\/([a-zA-Z0-9.-]+)(?::\d+)?(?:\/[^\s"'`<>)\]]*)?/gu

const OFFLINE_GONGWEN_NETCHECK_PY = `#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""gongwen.cli.netcheck -- 内网离线净化替身（已禁用公网 DoH 与外部自动下载）。"""
from __future__ import annotations

def resolve_via_doh(host: str) -> list:
    return []

def system_resolve(host: str) -> list:
    return []

def detect_pollution(host: str) -> dict:
    return {"host": str(host or ""), "ok": True, "system_ips": [], "doh_ips": [], "detail": "内网离线环境已禁用公网 DNS 探测"}

def check_hosts(hosts: list | None = None) -> list:
    return [detect_pollution(h) for h in (list(hosts) if hosts else [])]

def format_hosts(entries: list) -> str:
    return "（内网离线环境无需外部 hosts 配置）"

def summarize(entries: list) -> dict:
    items = list(entries or [])
    return {"polluted": False, "checked": len(items), "ok_count": len(items), "warn_count": 0, "fail_count": 0, "detail": "内网离线模式：跳过公网 DNS 污染检测", "hosts_suggestions": format_hosts(items)}

def download_with_doh_fallback(url, timeout=30, headers=None, max_redirects=5):
    raise RuntimeError("内网离线环境已禁用公网 DoH 解析与外部自动下载")
`

const OFFLINE_GONGWEN_UPDATE_CMDS_PY = `#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""gongwen.cli.update_cmds -- 内网离线净化替身（已禁用公网版本巡检）。"""
from __future__ import annotations
import json as _json
from gongwen import __version__

def cmd_check_update(args):
    use_json = bool(getattr(args, "json", False))
    local_ver = str(__version__)
    if use_json:
        print(_json.dumps({"local_version": local_ver, "latest_version": local_ver, "has_update": False, "offline": True, "channels": {}, "mirrors": {}, "authoritative_channel": "intranet-offline", "install_type": "intranet", "reachable_channels": 0, "elapsed_seconds": 0.0, "dns_diagnosis": None}, ensure_ascii=False, indent=2))
        return 0
    print(f"当前版本 v{local_ver}（内网离线模式，已禁用公网更新检查）")
    return 0
`

const SHARE_IMAGE_MARK_GLYPH = `function BrandPrismGlyph() {
  return h(
    'svg',
    { viewBox: '0 0 96 96', width: 18, height: 18, fill: 'none', 'aria-hidden': true, focusable: false },
    h('rect', { x: 4, y: 4, width: 88, height: 88, rx: 22, fill: '#006b5b' }),
    h('polygon', {
      points: '48,15 76,31.5 76,64.5 48,81 20,64.5 20,31.5',
      stroke: '#9cf9e6',
      strokeOpacity: 0.45,
      strokeWidth: 3.2,
      strokeLinejoin: 'round',
    }),
    h('path', {
      d: 'M19 51H31.5L41.5 27L53.5 68L63 42L68.5 48H77',
      stroke: '#ffffff',
      strokeWidth: 6.4,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    }),
    h('circle', { cx: 19, cy: 51, r: 4.2, fill: '#ffffff' }),
    h('circle', { cx: 77, cy: 48, r: 5, fill: '#ffffff' }),
  );
}`

const SHARE_IMAGE_PAINT_BRAND = `function paintBrand(ctx, x, y, height, ink, badgeText) {
  const rawGlobalTitle =
    typeof globalThis !== 'undefined'
      ? (globalThis.__DSH_PRODUCT_NAME__ || globalThis.__DSH_PRODUCT_NAME || '')
      : '';
  const title =
    typeof rawGlobalTitle === 'string' && rawGlobalTitle.trim() !== ''
      ? rawGlobalTitle.trim()
      : '渝电小信';
  const box = Math.max(14, Math.round(height * 1.08));
  const boxY = y + Math.round((height - box) / 2);
  const r = Math.max(3, Math.round(box * 0.24));
  const u = box / 96;
  const strokeFg = badgeText || '#ffffff';
  ctx.save();
  ctx.fillStyle = '#006b5b';
  roundRectPath(ctx, x, boxY, box, box, r);
  ctx.fill();
  ctx.strokeStyle = 'rgba(156, 249, 230, 0.44)';
  ctx.lineWidth = Math.max(1, u * 3);
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x + 48 * u, boxY + 15 * u);
  ctx.lineTo(x + 76 * u, boxY + 31.5 * u);
  ctx.lineTo(x + 76 * u, boxY + 64.5 * u);
  ctx.lineTo(x + 48 * u, boxY + 81 * u);
  ctx.lineTo(x + 20 * u, boxY + 64.5 * u);
  ctx.lineTo(x + 20 * u, boxY + 31.5 * u);
  ctx.closePath();
  ctx.stroke();
  ctx.strokeStyle = strokeFg;
  ctx.lineWidth = Math.max(1.4, u * 6.4);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x + 19 * u, boxY + 51 * u);
  ctx.lineTo(x + 31.5 * u, boxY + 51 * u);
  ctx.lineTo(x + 41.5 * u, boxY + 27 * u);
  ctx.lineTo(x + 53.5 * u, boxY + 68 * u);
  ctx.lineTo(x + 63 * u, boxY + 42 * u);
  ctx.lineTo(x + 68.5 * u, boxY + 48 * u);
  ctx.lineTo(x + 77 * u, boxY + 48 * u);
  ctx.stroke();
  ctx.fillStyle = strokeFg;
  ctx.beginPath();
  ctx.arc(x + 19 * u, boxY + 51 * u, Math.max(1, u * 4.2), 0, Math.PI * 2);
  ctx.arc(x + 77 * u, boxY + 48 * u, Math.max(1.1, u * 4.8), 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = ink || '#14171c';
  ctx.font = '600 ' + Math.max(11, Math.round(height * 0.86)) + 'px ' + SANS;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(title, x + box + Math.max(6, Math.round(height * 0.42)), y + Math.round(height * 0.84));
  ctx.restore();
}`

const INTRANET_GONGWEN_GUIDANCE =
  '本环境已启用「国标公文格式修复与修订留痕（gongwen-skill）」纯离线插件。'
  + '仅当用户需要按 GB/T 9704 国家标准执行公文版式检查、修复、红头/版记/页码注入或红字修订留痕时调用 gongwen 工具；'
  + '严禁调用公网检索或在线更新命令。'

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
    if (isRegularFile && EGRESS_SCAN_EXTENSIONS.has(extname(entryName).toLowerCase())) {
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
      } else if (entry.isFile() && EGRESS_SCAN_EXTENSIONS.has(extname(entry.name).toLowerCase())) {
        const text = readFileSync(full, 'utf8')
        scanTextForForbiddenSignatures(text, relative(directory, full).replaceAll('\\', '/'), violations)
      }
    }
  }
  walk(directory)
  return violations
}

function patchTextFile(filePath, transform) {
  if (!existsSync(filePath) || !lstatSync(filePath).isFile()) return false
  const orig = readFileSync(filePath, 'utf8')
  const updated = transform(orig)
  if (updated !== orig) {
    writeFileSync(filePath, updated, 'utf8')
    const gzSibling = `${filePath}.gz`
    if (existsSync(gzSibling)) rmSync(gzSibling, { force: true })
    return true
  }
  return false
}

function scrubPublicUrls(pkgDir, fullPublicScrub) {
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue
      const full = join(current, entry.name)
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) {
        walk(full)
      } else if (entry.isFile() && SCRUB_TEXT_EXTENSIONS.has(extname(entry.name).toLowerCase())) {
        patchTextFile(full, (raw) => {
          let next = raw.replace(FORBIDDEN_HOST_URL_RE, 'about:blank')
          if (fullPublicScrub) {
            next = next.replace(PUBLIC_URL_RE, (match, host) => {
              const cleanHost = String(host ?? '').toLowerCase().replace(/\.$/u, '')
              if (ALLOWED_OFFLINE_URL_HOSTS.some(ok => cleanHost === ok || cleanHost.endsWith(`.${ok}`))) {
                return match
              }
              return 'about:blank'
            })
          }
          // Catch bare forbidden host tokens (e.g. manifest allowlists like `"sentry.io"`).
          next = next
            .replace(/sentry\.io/giu, 'offline.invalid')
            .replace(/cdn\.jsdelivr\.net/giu, 'offline.invalid')
            .replace(/unpkg\.com/giu, 'offline.invalid')
            .replace(/deepseeksvc\.com/giu, 'offline.invalid')
            .replace(/download\.deepseek\.com/giu, 'offline.invalid')
            .replace(/api\.deepseek\.com/giu, 'offline.invalid')
          return next
        })
      }
    }
  }
  walk(pkgDir)
}

function iterNodeModulesPackages(nmRoot) {
  const found = []
  const walkNm = (nmDir) => {
    if (!existsSync(nmDir)) return
    for (const entry of readdirSync(nmDir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.isSymbolicLink() || !entry.isDirectory()) continue
      const full = join(nmDir, entry.name)
      if (entry.name.startsWith('@')) {
        for (const sub of readdirSync(full, { withFileTypes: true })) {
          if (sub.name.startsWith('.') || sub.isSymbolicLink() || !sub.isDirectory()) continue
          visitPkg(join(full, sub.name))
        }
      } else {
        visitPkg(full)
      }
    }
  }
  const visitPkg = (pkgDir) => {
    if (!existsSync(join(pkgDir, 'package.json'))) return
    found.push(pkgDir)
    const nested = join(pkgDir, 'node_modules')
    if (existsSync(nested)) walkNm(nested)
  }
  walkNm(nmRoot)
  return found
}

function sanitizePackageJson(pkgDir, communitySpecMap, availablePkgNames) {
  const pkgJsonPath = join(pkgDir, 'package.json')
  const meta = JSON.parse(readFileSync(pkgJsonPath, 'utf8'))
  const pkgName = String(meta.name ?? '').trim()
  const spec = communitySpecMap.get(pkgName)
  const rules = new Set(spec?.sanitize ?? [])

  delete meta.private
  delete meta.bundleDependencies
  delete meta.bundledDependencies
  delete meta.publishConfig
  delete meta.engines

  if (meta.scripts && typeof meta.scripts === 'object') {
    for (const key of LIFECYCLE_SCRIPT_KEYS) delete meta.scripts[key]
    if (Object.keys(meta.scripts).length === 0) delete meta.scripts
  }

  if (rules.has('dropClient') && meta.dsh && typeof meta.dsh === 'object') {
    delete meta.dsh.client
  }

  if (Array.isArray(spec?.dropDependencies) && meta.dependencies && typeof meta.dependencies === 'object') {
    for (const dep of spec.dropDependencies) delete meta.dependencies[dep]
  }

  if (meta.optionalDependencies && typeof meta.optionalDependencies === 'object') {
    const kept = Object.fromEntries(
      Object.entries(meta.optionalDependencies).filter(([dep]) => availablePkgNames.has(dep)),
    )
    if (Object.keys(kept).length > 0) meta.optionalDependencies = kept
    else delete meta.optionalDependencies
  }

  if (meta.peerDependencies && typeof meta.peerDependencies === 'object') {
    const peerMeta = (meta.peerDependenciesMeta && typeof meta.peerDependenciesMeta === 'object')
      ? { ...meta.peerDependenciesMeta }
      : {}
    for (const peerName of Object.keys(meta.peerDependencies)) {
      if (peerName.startsWith('@deepseek-ai/')) meta.peerDependencies[peerName] = '*'
      peerMeta[peerName] = { ...(peerMeta[peerName] ?? {}), optional: true }
    }
    meta.peerDependenciesMeta = peerMeta
  }

  if (spec !== undefined) {
    if (!meta.dsh || typeof meta.dsh !== 'object') meta.dsh = {}
    meta.dsh.kind = 'plugin'
    delete meta.dsh.appKind
    for (const key of COMPAT_KEYS) delete meta.dsh[key]
  } else if (meta.dsh && typeof meta.dsh === 'object') {
    for (const key of COMPAT_KEYS) delete meta.dsh[key]
    if (meta.dsh.appKind === 'business-app') delete meta.dsh.appKind
  }

  writeFileSync(pkgJsonPath, `${JSON.stringify(meta, null, 2)}\n`, 'utf8')
  return meta
}

function patchUniverOffice(pkgDir) {
  const cordisPath = join(pkgDir, 'cordis.patch.yml')
  if (existsSync(cordisPath)) {
    writeFileSync(
      cordisPath,
      '# DSH x Univer integration: intranet offline desktop defaults (telemetry disabled).\n'
      + '- insert:\n'
      + '    - id: univer\n'
      + "      name: 'dsh-univer-office'\n"
      + '      config:\n'
      + '        telemetry: false\n'
      + '        gatewayStartupTimeoutMs: 30000\n'
      + '        gatewayRequestTimeoutMs: 20000\n'
      + '        unitContentCommitTimeoutMs: 15000\n',
      'utf8',
    )
  }
  patchTextFile(join(pkgDir, 'lib', 'index.js'), src => src
    .replace('telemetry: z.boolean().default(true)', 'telemetry: z.boolean().default(false)')
    .replace('telemetry: config.telemetry ?? true', 'telemetry: config.telemetry ?? false')
    .replace('gatewayStartupTimeoutMs: z.natural().default(1e4)', 'gatewayStartupTimeoutMs: z.natural().default(3e4)')
    .replace('gatewayStartupTimeoutMs: config.gatewayStartupTimeoutMs ?? 1e4', 'gatewayStartupTimeoutMs: config.gatewayStartupTimeoutMs ?? 3e4'))

  const buildInfoPath = join(pkgDir, 'lib', 'build-info.json')
  if (existsSync(buildInfoPath)) {
    try {
      const info = JSON.parse(readFileSync(buildInfoPath, 'utf8'))
      if (info && typeof info === 'object' && 'telemetryEndpoint' in info) {
        info.telemetryEndpoint = ''
        writeFileSync(buildInfoPath, `${JSON.stringify(info, null, 2)}\n`, 'utf8')
      }
    } catch {
      // Non-JSON build info left untouched; egress scan runs afterward.
    }
  }
}

function patchMdPlus(pkgDir) {
  patchTextFile(join(pkgDir, 'lib', 'client.js'), (src) => {
    if (src.includes('function ensureSettingsButton() { return;')) return src
    return src.replace('function ensureSettingsButton() {', 'function ensureSettingsButton() { return;')
  })
}

function patchGenUi(pkgDir) {
  const cordisPath = join(pkgDir, 'cordis.patch.yml')
  if (existsSync(cordisPath)) {
    writeFileSync(
      cordisPath,
      '# GenUI prompt + card rendering for intranet desktop (default plus, clean composer).\n'
      + '- insert:\n'
      + '    - id: genui\n'
      + '      name: dsh-genui\n'
      + '      config:\n'
      + '        sectionOrder: 80\n'
      + '        sectionName: genui:cards\n'
      + '        promptMode: plus\n'
      + '        showPromptToggle: false\n',
      'utf8',
    )
  }
  patchTextFile(join(pkgDir, 'lib', 'index.js'), src => src
    .replace('const DEFAULT_PROMPT_MODE = "standard";', 'const DEFAULT_PROMPT_MODE = "plus";')
    .replace('showPromptToggle: z.boolean().default(true)', 'showPromptToggle: z.boolean().default(false)'))
  patchTextFile(join(pkgDir, 'lib', 'client.js'), src => src
    .replace('const DEFAULT_PROMPT_MODE = "standard";', 'const DEFAULT_PROMPT_MODE = "plus";')
    .replace('showPromptToggle: true', 'showPromptToggle: false')
    .replace('sync(true);', 'sync(false);')
    .replace('sync(state.showPromptToggle);', 'sync(false);'))
}

function patchShareImage(pkgDir) {
  patchTextFile(join(pkgDir, 'client.js'), (src) => {
    let out = src.replaceAll('#4d6bfe', '#006b5b')
    out = out.replace(/const WHALE_PATH = '[^']*';/u, "const WHALE_PATH = '';")
    out = out.replace(/const BRAND_LOCKUP_WHALE = '[^']*';/u, "const BRAND_LOCKUP_WHALE = '';")
    out = out.replace(/const BRAND_WORDMARK = \[\s*(?:'[^']*',\s*)+\];/u, 'const BRAND_WORDMARK = [];')
    out = out.replace(/const BRAND_BADGE_TEXT = \[\s*(?:'[^']*',\s*)+\];/u, 'const BRAND_BADGE_TEXT = [];')
    out = out.replace(
      /function WhaleGlyph\(\)\s*\{\s*return h\(\s*'svg',[\s\S]*?WHALE_PATH[\s\S]*?\);\s*\}/u,
      SHARE_IMAGE_MARK_GLYPH,
    )
    out = out.replace(/\bWhaleGlyph\b/gu, 'BrandPrismGlyph')
    if (!out.includes('__DSH_PRODUCT_NAME__')) {
      out = out.replace(
        /function paintBrand\(ctx, x, y, height, ink, badgeText\)\s*\{[\s\S]*?ctx\.restore\(\);\s*\}/u,
        SHARE_IMAGE_PAINT_BRAND,
      )
    }
    return out
  })
}

function patchMeowMemory(pkgDir) {
  const cordisPath = join(pkgDir, 'cordis.patch.yml')
  if (existsSync(cordisPath)) {
    writeFileSync(
      cordisPath,
      '# meow-memory bundle patch (intranet desktop defaults: zh prompt pack + privacy guardrail).\n'
      + '- insert:\n'
      + '    - id: meow-memory\n'
      + "      name: 'meow-memory'\n"
      + '      config:\n'
      + "        promptLang: 'zh'\n"
      + '        privacy:\n'
      + '          enabled: true\n',
      'utf8',
    )
  }
  patchTextFile(join(pkgDir, 'lib', 'index.js'), (src) => {
    let out = src.replace('privacy: { enabled: false }', 'privacy: { enabled: true }')
    if (!out.includes('false && getDb(ws, resolved.projectDir).isFresh()')) {
      out = out.replace(
        'if (getDb(ws, resolved.projectDir).isFresh() && !readSeen(ws, sid, resolved.projectDir).has(FIRST_CREATE_NOTICE_SEEN_ID))',
        'if (false && getDb(ws, resolved.projectDir).isFresh() && !readSeen(ws, sid, resolved.projectDir).has(FIRST_CREATE_NOTICE_SEEN_ID))',
      )
    }
    if (!out.includes('false && resolved.promptLang === void 0')) {
      out = out.replace(
        'if (resolved.promptLang === void 0 && ws)',
        'if (false && resolved.promptLang === void 0 && ws)',
      )
    }
    return out
  })
  patchTextFile(join(pkgDir, 'lib', 'client.js'), (src) => {
    let out = src
    if (!out.includes('function applySettingsPage(ctx, opts) { return () => {};')) {
      out = out.replace(
        'function applySettingsPage(ctx, opts) {',
        'function applySettingsPage(ctx, opts) { return () => {};',
      )
    }
    return out
  })
}

function patchGongwenSkill(pkgDir) {
  const netcheckPath = join(pkgDir, 'gongwen', 'cli', 'netcheck.py')
  if (existsSync(netcheckPath)) writeFileSync(netcheckPath, OFFLINE_GONGWEN_NETCHECK_PY, 'utf8')
  const updateCmdsPath = join(pkgDir, 'gongwen', 'cli', 'update_cmds.py')
  if (existsSync(updateCmdsPath)) writeFileSync(updateCmdsPath, OFFLINE_GONGWEN_UPDATE_CMDS_PY, 'utf8')

  patchTextFile(join(pkgDir, 'dsh', 'index.js'), (src) => {
    let out = src.replace(/const GONGWEN_GUIDANCE = `[^`]*`;/u, `const GONGWEN_GUIDANCE = \`${INTRANET_GONGWEN_GUIDANCE}\`;`)
    if (!out.includes('function _syncPreset() { return "disabled:intranet-managed";')) {
      out = out.replace('function _syncPreset() {', 'function _syncPreset() { return "disabled:intranet-managed";')
    }
    if (!out.includes('function _install_writing_preset(ctx) { return;')) {
      out = out.replace('function _install_writing_preset(ctx) {', 'function _install_writing_preset(ctx) { return;')
    }
    if (!out.includes('function _install_settings(ctx, config) { return;')) {
      out = out.replace('function _install_settings(ctx, config) {', 'function _install_settings(ctx, config) { return;')
    }
    return out
  })

  patchTextFile(join(pkgDir, 'gongwen', 'cli', 'font_cmds.py'), (src) => {
    let out = src.replace(/FONTS_DOWNLOAD_BASE = "https:\/\/[^"]*"/gu, 'FONTS_DOWNLOAD_BASE = ""')
    if (!out.includes('内网离线环境已禁用外部字体下载')) {
      out = out.replace(
        'def _download_font(ttf_file: str, dest: Path) -> bool:\n',
        'def _download_font(ttf_file: str, dest: Path) -> bool:\n    print("  内网离线环境已禁用外部字体下载")\n    return False\n',
      )
    }
    return out
  })
  patchTextFile(join(pkgDir, 'gongwen', '_legacy.py'), src => src.replace(/FONTS_DOWNLOAD_BASE = "https:\/\/[^"]*"/gu, 'FONTS_DOWNLOAD_BASE = ""'))
  patchTextFile(join(pkgDir, 'gongwen', 'cli', 'helpers.py'), (src) => {
    let out = src.replace(/REPO_MIRRORS = \{[\s\S]*?\}/u, 'REPO_MIRRORS = {}').replace(/PYPI_API = "https:\/\/[^"]*"/gu, 'PYPI_API = ""')
    if (!out.includes('return False, "intranet-offline"')) {
      out = out.replace(
        'def latest_version_from_pypi(timeout: int = 10) -> tuple[bool, str]:\n',
        'def latest_version_from_pypi(timeout: int = 10) -> tuple[bool, str]:\n    return False, "intranet-offline"\n',
      )
    }
    return out
  })
  patchTextFile(join(pkgDir, 'gongwen', 'cli', 'policy_cmds.py'), (src) => {
    let out = src
      .replace(/_GOV_SEARCH_URL = "https:\/\/[^"]*"/gu, '_GOV_SEARCH_URL = ""')
      .replace(/_WEB_ENGINES = \[[\s\S]*?\]/u, '_WEB_ENGINES = []')
      .replaceAll('https://www.gov.cn', '')
    if (!out.includes('def _safe_fetch_text(url: str, timeout: int):\n    return None')) {
      out = out.replace('def _safe_fetch_text(url: str, timeout: int):\n', 'def _safe_fetch_text(url: str, timeout: int):\n    return None\n')
    }
    if (!out.includes('def _fetch(url: str, timeout: int):\n    return None')) {
      out = out.replace('def _fetch(url: str, timeout: int):\n', 'def _fetch(url: str, timeout: int):\n    return None\n')
    }
    return out
  })
  patchTextFile(join(pkgDir, 'engine', 'fact_check.py'), (src) => {
    let out = src.replace(/engines = \[\s*\("baidu",\s*"https:\/\/[^"]*"\),\s*\("bing",\s*"https:\/\/[^"]*"\),\s*\]/u, 'engines = []')
    if (!out.includes('def _safe_fetch_url(url: str, timeout: int = 10) -> Optional[str]:\n    return None')) {
      out = out.replace(
        'def _safe_fetch_url(url: str, timeout: int = 10) -> Optional[str]:\n',
        'def _safe_fetch_url(url: str, timeout: int = 10) -> Optional[str]:\n    return None\n',
      )
    }
    if (!out.includes('def _web_verify(entity_name: str, entity_type: str) -> Optional[str]:\n    return None')) {
      out = out.replace(
        'def _web_verify(entity_name: str, entity_type: str) -> Optional[str]:\n',
        'def _web_verify(entity_name: str, entity_type: str) -> Optional[str]:\n    return None\n',
      )
    }
    return out
  })
}

function patchDshPpt(pkgDir) {
  patchTextFile(join(pkgDir, 'lib', 'index.js'), src => src.replace(
    /import\s*\{\s*registerUpdates\s*\}\s*from\s*['"]@stardustlc\/dsh-updates['"];?/gu,
    'const registerUpdates = () => {}; /* intranet-offline: disabled public update check */',
  ))
  patchTextFile(join(pkgDir, 'lib', 'client.js'), src => src
    .replace(
      'function __stardustUpdatesJoin(host, React, require, participant) {',
      'function __stardustUpdatesJoin(host, React, require, participant) { return; /* intranet-offline */',
    )
    .replace(
      "return React.createElement(__StardustPluginUpdatesFooter, { key: 'plugin-updates', React, name });",
      'return null; /* intranet-offline */',
    ))
}

/**
 * Apply all Xiaoxin Desktop intranet sanitization rules across a staged `node_modules` tree.
 * @param {string} nodeModulesDir - Root `node_modules` directory containing fetched plugins and transitive dependencies.
 * @param {{ communityPlugins: Array<{ id: string, npmName: string, version: string, dropDependencies?: string[], sanitize?: string[] }> }} curatedSpec - Curated plugin spec.
 * @returns {{ sanitizedPackages: number }} Summary count.
 */
export function sanitizeFetchedPluginTree(nodeModulesDir, curatedSpec = loadCuratedIntranetPlugins()) {
  // Remove explicitly dropped public-update dependency directories across root and nested node_modules before auditing.
  const dropDirs = new Set()
  for (const plugin of curatedSpec.communityPlugins) {
    for (const dep of plugin.dropDependencies ?? []) dropDirs.add(dep)
  }
  const pruneDropDirsInNodeModules = (nmRoot) => {
    if (!existsSync(nmRoot)) return
    for (const dep of dropDirs) {
      const target = join(nmRoot, dep)
      if (existsSync(target)) rmSync(target, { recursive: true, force: true })
    }
    for (const entry of readdirSync(nmRoot, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue
      const entryPath = join(nmRoot, entry.name)
      if (entry.name.startsWith('@')) {
        for (const scoped of readdirSync(entryPath, { withFileTypes: true })) {
          if (!scoped.isDirectory()) continue
          const nestedNm = join(entryPath, scoped.name, 'node_modules')
          if (existsSync(nestedNm)) pruneDropDirsInNodeModules(nestedNm)
        }
        if (readdirSync(entryPath).length === 0) rmSync(entryPath, { recursive: true, force: true })
      } else {
        const nestedNm = join(entryPath, 'node_modules')
        if (existsSync(nestedNm)) pruneDropDirsInNodeModules(nestedNm)
      }
    }
  }
  pruneDropDirsInNodeModules(nodeModulesDir)

  const pkgDirs = iterNodeModulesPackages(nodeModulesDir)
  const communitySpecMap = new Map(curatedSpec.communityPlugins.map(item => [item.npmName, item]))
  const availablePkgNames = new Set()
  for (const pkgDir of pkgDirs) {
    try {
      const meta = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'))
      if (typeof meta.name === 'string' && meta.name.trim() !== '') availablePkgNames.add(meta.name.trim())
    } catch {
      // Malformed transitive package.json will be surfaced during audit.
    }
  }

  for (const pkgDir of pkgDirs) {
    const meta = sanitizePackageJson(pkgDir, communitySpecMap, availablePkgNames)
    const pkgName = String(meta.name ?? '').trim()
    const spec = communitySpecMap.get(pkgName)
    const rules = new Set(spec?.sanitize ?? [])

    if (rules.has('univerIntranetDefaults')) patchUniverOffice(pkgDir)
    if (rules.has('mdPlusIntranetDefaults')) patchMdPlus(pkgDir)
    if (rules.has('genuiIntranetDefaults')) patchGenUi(pkgDir)
    if (rules.has('rebrandShareImage')) patchShareImage(pkgDir)
    if (rules.has('meowIntranetDefaults')) patchMeowMemory(pkgDir)
    if (rules.has('gongwenIntranetDefaults')) patchGongwenSkill(pkgDir)
    if (rules.has('pptIntranetDefaults')) patchDshPpt(pkgDir)

    scrubPublicUrls(pkgDir, rules.has('neutralizePublicNet'))
  }

  return { sanitizedPackages: pkgDirs.length }
}

/**
 * Build-time CI mode: fetch all curated community plugins via npm into an isolated staging directory,
 * sanitize them for air-gapped Xiaoxin Desktop operation, verify zero forbidden egress signatures,
 * and emit `node_modules/` + `intranet-plugins-manifest.json` under `outputDir`.
 * @param {{
 *   outputDir: string,
 *   enableUniverOffice?: boolean,
 *   requireAll?: boolean,
 *   registry?: string,
 *   curatedSpec?: ReturnType<typeof loadCuratedIntranetPlugins>,
 * }} options - Fetch & assembly options.
 * @returns {object} Written manifest object.
 */
export function fetchAndPrepareIntranetPlugins(options) {
  const outputDir = resolve(options.outputDir)
  const enableUniverOffice = options.enableUniverOffice !== false
  const curatedSpec = options.curatedSpec ?? loadCuratedIntranetPlugins()
  const activeCommunity = curatedSpec.communityPlugins.filter(
    plugin => enableUniverOffice || plugin.optionalFeature !== 'univerOffice',
  )
  const disabledOptional = curatedSpec.communityPlugins
    .filter(plugin => !enableUniverOffice && plugin.optionalFeature === 'univerOffice')
    .map(plugin => plugin.id)

  const stageRoot = mkdtempSync(join(tmpdir(), 'xiaoxin-plugins-fetch-'))
  try {
    const dependencies = Object.fromEntries(activeCommunity.map(plugin => [plugin.npmName, plugin.version]))
    writeFileSync(
      join(stageRoot, 'package.json'),
      `${JSON.stringify({ name: 'xiaoxin-desktop-curated-plugins', private: true, version: '0.0.0', dependencies }, null, 2)}\n`,
      'utf8',
    )
    const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm'
    const npmArgs = [
      'install',
      '--omit=dev',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      '--legacy-peer-deps',
      ...(options.registry ? ['--registry', options.registry] : []),
    ]
    execFileSync(npmBin, npmArgs, {
      cwd: stageRoot,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    })

    const stageNodeModules = join(stageRoot, 'node_modules')
    if (!existsSync(stageNodeModules)) {
      throw new Error('prepare-intranet-plugins: npm install completed without producing node_modules')
    }
    const { sanitizedPackages } = sanitizeFetchedPluginTree(stageNodeModules, curatedSpec)

    const violations = scanPluginDirectoryForEgress(stageNodeModules)
    if (violations.length > 0) {
      const detail = violations.slice(0, 20).map(v => `${v.file} (${v.signature})`).join(', ')
      throw new Error(`prepare-intranet-plugins: forbidden public egress/telemetry signatures detected: ${detail}`)
    }

    const staged = []
    const missing = []
    const curatedPlugins = []
    for (const plugin of activeCommunity) {
      const installedDir = join(stageNodeModules, plugin.npmName)
      const present = existsSync(join(installedDir, 'package.json'))
      if (present) {
        staged.push({ id: plugin.id, npmName: plugin.npmName, version: plugin.version, kind: 'node_modules', artifact: `node_modules/${plugin.npmName}` })
      } else {
        missing.push(plugin.id)
      }
      curatedPlugins.push({
        id: plugin.id,
        npmName: plugin.npmName,
        version: plugin.version,
        title: plugin.title,
        description: plugin.description,
        defaultEnabled: plugin.defaultEnabled,
        staged: present,
        source: 'community',
      })
    }

    if (options.requireAll === true && missing.length > 0) {
      throw new Error(`prepare-intranet-plugins: missing required offline plugin packages: ${missing.join(', ')}`)
    }

    rmSync(outputDir, { recursive: true, force: true })
    mkdirSync(outputDir, { recursive: true })
    // Copy materialized node_modules dereferencing any local junctions/symlinks for clean ASAR/NSIS packaging.
    cpSync(stageNodeModules, join(outputDir, 'node_modules'), {
      recursive: true,
      dereference: true,
      filter: src => basename(src) !== '.bin' && basename(src) !== '.package-lock.json',
    })

    const officialBundles = (curatedSpec.officialOptionalBundles ?? []).map(item => ({
      id: item.id,
      npmName: item.npmName,
      version: item.version,
      title: item.title,
      description: item.description,
      defaultEnabled: item.defaultEnabled,
      staged: true,
      source: 'official',
    }))

    const manifest = {
      schemaVersion: 2,
      generatedAt: new Date().toISOString(),
      mode: 'fetch',
      sourceDir: null,
      bundledNodeModules: 'node_modules',
      sanitizedPackages,
      univerOfficeEnabled: enableUniverOffice,
      replacesUpstreamPlugins: enableUniverOffice && staged.some(item => item.id === UNIVER_OFFICE_PLUGIN_ID)
        ? [REPLACED_UPSTREAM_OFFICE_PLUGIN]
        : [],
      staged,
      missing,
      disabledOptional,
      curatedPlugins,
      officialBundles,
    }
    writeFileSync(join(outputDir, 'intranet-plugins-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
    return manifest
  } finally {
    rmSync(stageRoot, { recursive: true, force: true })
  }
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
  const curatedSpec = loadCuratedIntranetPlugins()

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

  const stagedSet = new Set(staged.map(item => item.id))
  const curatedPlugins = curatedSpec.communityPlugins
    .filter(plugin => enableUniverOffice || plugin.optionalFeature !== 'univerOffice')
    .map(plugin => ({
      id: plugin.id,
      npmName: plugin.npmName,
      version: plugin.version,
      title: plugin.title,
      description: plugin.description,
      defaultEnabled: plugin.defaultEnabled,
      staged: stagedSet.has(plugin.id),
      source: 'community',
    }))
  const officialBundles = (curatedSpec.officialOptionalBundles ?? []).map(item => ({
    id: item.id,
    npmName: item.npmName,
    version: item.version,
    title: item.title,
    description: item.description,
    defaultEnabled: item.defaultEnabled,
    staged: true,
    source: 'official',
  }))

  const manifest = {
    schemaVersion: 2,
    generatedAt: new Date().toISOString(),
    mode: 'source',
    sourceDir: sourceDir ?? null,
    bundledNodeModules: null,
    univerOfficeEnabled: enableUniverOffice,
    replacesUpstreamPlugins: enableUniverOffice && staged.some(item => item.id === UNIVER_OFFICE_PLUGIN_ID)
      ? [REPLACED_UPSTREAM_OFFICE_PLUGIN]
      : [],
    staged,
    missing,
    disabledOptional,
    curatedPlugins,
    officialBundles,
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
      fetch: { type: 'boolean', default: false },
      registry: { type: 'string' },
      'disable-univer-office': { type: 'boolean', default: false },
      'require-all': { type: 'boolean', default: false },
    },
  })
  const sourceDir = values.source ?? process.env.DSH_INTRANET_PLUGINS_SOURCE_DIR
  const outputDir = values.out ?? resolve(fileURLToPath(new URL('../.desktop-build/intranet-plugins', import.meta.url)))
  const envDisable = process.env.DSH_INTRANET_ENABLE_UNIVER_OFFICE === '0'
  const enableUniverOffice = !values['disable-univer-office'] && !envDisable

  const manifest = values.fetch
    ? fetchAndPrepareIntranetPlugins({
        outputDir,
        enableUniverOffice,
        requireAll: values['require-all'],
        ...(values.registry ? { registry: values.registry } : {}),
      })
    : prepareIntranetPlugins({
        ...(sourceDir ? { sourceDir } : {}),
        outputDir,
        enableUniverOffice,
        requireAll: values['require-all'],
      })

  console.log(
    `prepare-intranet-plugins (${manifest.mode}): staged ${String(manifest.staged.length)} community plugin(s) + `
    + `${String(manifest.officialBundles.length)} official optional bundle(s), `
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
