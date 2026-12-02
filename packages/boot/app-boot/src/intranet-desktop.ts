/**
 * 内网桌面版从运行时清单和安装包里拿掉的插件。
 * 源码包留在仓库里，方便合并上游；desktop profile 在组合完成后丢弃这些行，
 * 打包前再从副本里删掉对应目录并清掉公网地址。
 * @module dsh-app-boot/intranet-desktop
 */

import { readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { dump, load } from 'js-yaml'
import { entryListSchema } from '@deepseek-ai/cordis-plugin-include'

/** 从 desktop 运行时清单删除的入口 id。不确定清单和受保护插件不在这里。 */
export const INTRANET_REMOVED_ENTRY_IDS: ReadonlySet<string> = new Set([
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
])

/** 安装包 node_modules 里要删掉的包。短名不会误伤更长的包名。 */
export const INTRANET_REMOVED_PACKAGES: readonly string[] = [
  '@deepseek-ai/dsh-llm-deepseek',
  '@deepseek-ai/dsh-llm-deepseek-api-key',
  '@deepseek-ai/dsh-llm-deepseek-account',
  '@deepseek-ai/dsh-deepseek-llm-api-extensions',
  '@deepseek-ai/dsh-deepseek-account',
  '@deepseek-ai/dsh-client-ui-settings-account',
  '@deepseek-ai/dsh-client-ui-account-notifications',
  '@deepseek-ai/dsh-session-log-deepseek',
  '@deepseek-ai/dsh-plugin-package-inventory-deepseek',
  '@deepseek-ai/dsh-session-telemetry-otel',
  '@deepseek-ai/dsh-host-product-telemetry-otel',
  '@deepseek-ai/dsh-client-product-analytics',
  '@deepseek-ai/dsh-message-feedback',
  '@deepseek-ai/dsh-client-ui-message-feedback',
  '@deepseek-ai/dsh-web-search-deepseek',
  '@deepseek-ai/dsh-web-deepseek-api',
  'electron-updater',
]

/** 自定义 provider 的 id。 */
export const INTRANET_PROVIDER_ID = 'intranet'

/** 配置页不展示、设置里可以改的上下文长度。 */
export const INTRANET_CONTEXT_WINDOW = 200_000

/** 配置页不展示、设置里可以改的输出上限。 */
export const INTRANET_MAX_TOKENS = 100_000

/** 首次写入 desktop profile 补丁的固定行。 */
export const INTRANET_PROFILE_DEFAULTS: readonly IntranetPatchRow[] = [
  { id: 'web', config: { fetchProvider: 'http' } },
  { id: 'ui-settings-general', config: { welcomeNoticeVersion: '2026-09-28.1' } },
  { id: 'ui-settings-models', config: { credentialOnboarding: false } },
]

/** 扫描默认配置和打包副本时拒绝的公网主机。 */
export const INTRANET_FORBIDDEN_HOST = /(?<![a-z0-9-])(?:[a-z0-9-]+\.)*(?:deepseek\.com|deepseeksvc\.com)(?::\d+)?/iu

const TEXT_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.json', '.yml', '.yaml', '.html', '.css', '.txt', '.md', '.ts'])
const URL_PATTERN = /https?:\/\/(?:[a-z0-9-]+\.)*(?:deepseek\.com|deepseeksvc\.com)(?::\d+)?(?:\/[^\s"'`]*)?/giu

/** 一条 loader 行或补丁行。 */
interface IntranetPatchRow {
  id?: string
  name?: string
  config?: unknown
  insert?: IntranetPatchRow[]
}

/** 配置页提交的三项。Key 是 Authorization 头的完整值。 */
export interface IntranetSetupInput {
  readonly model: string
  readonly baseURL: string
  readonly authorization: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isRow(value: unknown): value is IntranetPatchRow {
  return isRecord(value)
}

function packageMarker(name: string): { directory: string; prefix: string } {
  return { directory: `/node_modules/${name}`, prefix: `/node_modules/${name}/` }
}

/**
 * 路径是否落在要从安装包删除的包目录里。
 * @param path - 绝对或相对路径，分隔符不限。
 * @returns 命中的包名；否则 undefined。
 */
export function intranetRemovedPackage(path: string): string | undefined {
  const normalized = `/${path.replaceAll('\\', '/')}`
  for (const name of INTRANET_REMOVED_PACKAGES) {
    const marker = packageMarker(name)
    if (normalized.endsWith(marker.directory) || normalized.includes(marker.prefix)) return name
  }
  return undefined
}

/**
 * electron-builder `files` 排除模式。
 * @returns 禁用包对应的递归排除模式。
 */
export function intranetPackageExcludeGlobs(): string[] {
  return INTRANET_REMOVED_PACKAGES.map(name => `**/node_modules/${name}/**/*`)
}

/**
 * 运行时 descriptor 的共享包清单里保留下来的包；被删除的包不再由 `desktop-runtime.json` 声明。
 * @param names - 清理前 descriptor 记录的共享包名。
 * @returns 清理后仍应声明、且 `node_modules` 里确实存在的包名。
 */
export function intranetKeptSharedPackages(names: readonly string[]): string[] {
  return names.filter(name => intranetRemovedPackage(`node_modules/${name}`) === undefined)
}

/**
 * 从已组合的入口或补丁列表里删除内网版不用的行。
 * web 行只保留 http 抓取。受保护插件和不确定清单原样留下。
 * @param rows - 补丁数组或组合后的入口数组。
 * @returns 删除后的新数组。
 */
export function stripIntranetRows<T extends IntranetPatchRow>(rows: readonly T[]): T[] {
  const stripped: T[] = []
  for (const row of rows) {
    if (row.id !== undefined && INTRANET_REMOVED_ENTRY_IDS.has(row.id)) continue
    if (row.name !== undefined && INTRANET_REMOVED_PACKAGES.includes(row.name)) continue
    const insert = row.insert === undefined ? undefined : stripIntranetRows(row.insert)
    const config = row.id === 'web' ? { fetchProvider: 'http' } : row.config
    const next: T = { ...row, ...insert === undefined ? {} : { insert }, ...row.id === 'web' ? { config } : {} }
    stripped.push(next)
  }
  return stripped
}

/**
 * 把一份 cordis 补丁改成内网 desktop 会装进安装包的文本。
 * @param text - 补丁 YAML。
 * @returns 去掉禁用插件和公网地址后的 YAML。解析失败时只擦主机名。
 */
export function rewriteCordisPatch(text: string): string {
  let parsed: unknown
  try {
    parsed = load(text, { schema: entryListSchema })
  } catch {
    return scrubForbiddenHosts(text)
  }
  if (!Array.isArray(parsed)) return scrubForbiddenHosts(text)
  const dumped = dump(stripIntranetRows(parsed.filter(isRow)), { schema: entryListSchema, noRefs: true, lineWidth: 120 })
  return scrubForbiddenHosts(dumped)
}

/**
 * 删掉文本里的 DeepSeek 与 otel 收集器地址。
 * @param text - 配置或脚本正文。
 * @returns 替换后的正文。
 */
export function scrubForbiddenHosts(text: string): string {
  return text.replace(URL_PATTERN, '').replace(new RegExp(INTRANET_FORBIDDEN_HOST.source, 'giu'), '')
}

/**
 * 缺哪几行内网默认补丁就补上，已有行不动。
 * @param text - 当前 `cordis.patch.yml`。
 * @returns 需要写回的正文；没有缺行时返回原文。
 */
export function mergeIntranetProfilePatch(text: string): string {
  let parsed: unknown
  try {
    parsed = load(text, { schema: entryListSchema })
  } catch {
    parsed = []
  }
  const rows = Array.isArray(parsed) ? parsed.filter(isRow) : []
  const ids = new Set(rows.map(row => row.id).filter((id): id is string => typeof id === 'string'))
  let changed = false
  for (const row of INTRANET_PROFILE_DEFAULTS) {
    if (row.id !== undefined && !ids.has(row.id)) {
      rows.push({ ...row })
      changed = true
    }
  }
  if (!changed) return text
  return `# 内网桌面版 profile 补丁。模型、地址和 Key 由配置页写入后续条目，不要把 Key 提交进仓库。\n${dump(rows, { noRefs: true })}`
}

/**
 * 校验三项输入。Key 去掉首尾空白后原样保留，中间空格留给 `Bearer `。
 * @param input - 配置页提交的值。
 * @returns 可写入的值，或一份给界面用的失败原因。
 */
export function normalizeIntranetSetup(input: IntranetSetupInput):
  | { ok: true; value: IntranetSetupInput }
  | { ok: false; reason: 'required' | 'base-url' } {
  const model = input.model.trim()
  const baseURL = input.baseURL.trim()
  const authorization = input.authorization.trim()
  if (model === '' || baseURL === '' || authorization === '') return { ok: false, reason: 'required' }
  if (/[\r\n]/u.test(authorization) || /\s/u.test(model)) return { ok: false, reason: 'required' }
  let url: URL
  try {
    url = new URL(baseURL)
  } catch {
    return { ok: false, reason: 'base-url' }
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username !== '' || url.password !== '') {
    return { ok: false, reason: 'base-url' }
  }
  const path = url.pathname.replace(/\/+$/u, '')
  if (path.endsWith('/chat/completions')) return { ok: false, reason: 'base-url' }
  return { ok: true, value: { model, baseURL, authorization } }
}

/**
 * 写入 `llm-pi-ai` 的 intranet provider。不设 apiKeyEnv，避免再加 Bearer 前缀。
 * @param input - 已通过 {@link normalizeIntranetSetup} 的值。
 * @returns provider 配置对象。
 */
export function intranetProviderConfig(input: IntranetSetupInput): {
  displayName: string
  api: 'openai-completions'
  baseURL: string
  headers: { Authorization: string }
  models: [{ id: string; contextWindow: number; maxTokens: number }]
} {
  return {
    displayName: '内网模型',
    api: 'openai-completions',
    baseURL: input.baseURL,
    headers: { Authorization: input.authorization },
    models: [{ id: input.model, contextWindow: INTRANET_CONTEXT_WINDOW, maxTokens: INTRANET_MAX_TOKENS }],
  }
}

/**
 * 从 settings 描述里读出 intranet provider。缺任何一项都不算配好。
 * @param namespaces - Host 返回的 settings 命名空间描述。
 * @returns 模型、地址、Authorization 以及三项是否完整。
 */
export function readIntranetProvider(namespaces: readonly { ns?: unknown; value?: unknown }[]): {
  model: string
  baseURL: string
  authorization: string
  complete: boolean
} {
  const namespace = namespaces.find(item => item.ns === 'llm-pi-ai')
  const value = isRecord(namespace?.value) ? namespace.value : undefined
  const providers = isRecord(value?.providers) ? value.providers : undefined
  const provider = isRecord(providers?.[INTRANET_PROVIDER_ID]) ? providers[INTRANET_PROVIDER_ID] : undefined
  const models = Array.isArray(provider?.models) ? provider.models : []
  const first = isRecord(models[0]) ? models[0] : undefined
  const headers = isRecord(provider?.headers) ? provider.headers : undefined
  const model = typeof first?.id === 'string' ? first.id : ''
  const baseURL = typeof provider?.baseURL === 'string' ? provider.baseURL : ''
  const authorization = typeof headers?.Authorization === 'string'
    ? headers.Authorization
    : typeof headers?.authorization === 'string' ? headers.authorization : ''
  return {
    model,
    baseURL,
    authorization,
    complete: model !== '' && baseURL !== '' && authorization !== '',
  }
}

/**
 * 删掉安装副本里的禁用包，并擦掉剩下文本文件中的公网主机名。
 * @param root - 即将打进安装包的目录。
 */
export async function scrubIntranetTree(root: string): Promise<void> {
  await scrubDirectory(root)
}

async function scrubDirectory(directory: string): Promise<void> {
  let entries: string[]
  try {
    entries = await readdir(directory)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
    throw error
  }
  for (const name of entries) {
    const path = join(directory, name)
    const relative = path
    if (intranetRemovedPackage(relative) !== undefined) {
      await rm(path, { recursive: true, force: true })
      continue
    }
    const info = await stat(path)
    if (info.isDirectory()) {
      await scrubDirectory(path)
      continue
    }
    if (!info.isFile()) continue
    const extension = name.includes('.') ? name.slice(name.lastIndexOf('.')) : ''
    if (!TEXT_EXTENSIONS.has(extension) && name !== 'cordis.patch.yml') continue
    const original = await readFile(path, 'utf8')
    const next = name === 'cordis.patch.yml' || name.endsWith('.patch.yml')
      ? rewriteCordisPatch(original)
      : scrubForbiddenHosts(original)
    if (next !== original) await writeFile(path, next)
  }
}
