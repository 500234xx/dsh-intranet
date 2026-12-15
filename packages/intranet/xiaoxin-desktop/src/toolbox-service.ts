/**
 * Dual-source Desktop Toolbox backend:
 * 1. 100% offline local management of prebundled curated Web-parity plugins (`$DSH_HOME/profiles/node_modules/`),
 *    `$DSH_HOME/skills/` (`.md` and validated `.zip` archives), `$DSH_HOME/mcp-servers.json` (synced live to
 *    `ctx.mcpManager`), `$DSH_HOME/custom-presets/*.json`, and local `.tgz` / directory plugin installs routed
 *    through native `ctx.pluginManager.installBundle()`.
 * 2. Optional unidirectional outbound pull from a connected Xiaoxin Web hub (`GET /services/platform/api/open/v1/catalog`
 *    with `/api/open/v1/catalog` fallback, plus `/directory/presets` and `/directory/skills`) and one-click loopback MCP mounting.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join, posix, relative, resolve, sep } from 'node:path'
import { inflateRawSync } from 'node:zlib'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-agent-preset-registry'
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import type {} from '@deepseek-ai/dsh-mcp-manager'
import type {} from '@deepseek-ai/dsh-plugin-manager'
import type { XiaoxinConfigStore } from './config-store.ts'
import { buildHubOpenApiCandidates } from './loopback-bridge.ts'
import { BUNDLED_GENERAL_SKILL_IDS } from './skills-installer.ts'
import type {
  BundledPluginStatus,
  CloudCatalogItem,
  CustomPresetRecord,
  InstalledSkillRecord,
  LocalMcpServerSpec,
  ToolboxSnapshot,
} from './types.ts'

const SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/u
const BUILTIN_SKILL_SET = new Set<string>(BUNDLED_GENERAL_SKILL_IDS)
const MAX_ZIP_ENTRIES = 128
const MAX_ZIP_FILE_BYTES = 2 * 1024 * 1024
const MAX_ZIP_TOTAL_BYTES = 8 * 1024 * 1024

interface ZipEntry {
  readonly path: string
  readonly content: Buffer
}

function validateZipRelativePath(rawName: string): string {
  if (rawName.includes('\0')) throw new Error(`ZIP 包含非法空字节路径：${rawName}`)
  const slashified = rawName.replaceAll('\\', '/')
  if (slashified.startsWith('/') || /^[A-Za-z]:/u.test(slashified)) {
    throw new Error(`ZIP 禁止包含绝对路径或盘符条目：${rawName}`)
  }
  const rawSegments = slashified.split('/')
  if (rawSegments.some(segment => segment === '' || segment === '.' || segment === '..')) {
    throw new Error(`ZIP 包含非法路径穿越条目：${rawName}`)
  }
  const cleanRel = posix.normalize(slashified)
  if (cleanRel === '' || cleanRel === '.' || cleanRel.startsWith('/') || cleanRel.startsWith('..')) {
    throw new Error(`ZIP 包含非法路径穿越条目：${rawName}`)
  }
  return cleanRel
}

/**
 * Extract uncompressed (method 0) and deflate-compressed (method 8) files from a standard ZIP buffer
 * without spawning external unzip binaries, enforcing ZIP bomb limits and rejecting unsafe paths.
 * @param archive - raw `.zip` bytes.
 * @returns validated relative file entries.
 */
export function extractZipEntries(archive: Buffer): readonly ZipEntry[] {
  // Locate End of Central Directory signature (0x06054b50) near tail of buffer.
  const minOffset = Math.max(0, archive.length - 65_557)
  let eocdOffset = -1
  for (let offset = archive.length - 22; offset >= minOffset; offset--) {
    if (archive.readUInt32LE(offset) === 0x06054b50) {
      eocdOffset = offset
      break
    }
  }
  if (eocdOffset < 0) throw new Error('无效的 ZIP 技能压缩包（未找到中央目录）')
  const totalEntries = archive.readUInt16LE(eocdOffset + 10)
  if (totalEntries > MAX_ZIP_ENTRIES) {
    throw new Error(`ZIP 技能包条目数超出上限（最多 ${String(MAX_ZIP_ENTRIES)} 个文件）`)
  }
  const centralDirOffset = archive.readUInt32LE(eocdOffset + 16)
  if (centralDirOffset > archive.length) throw new Error('ZIP 中央目录偏移越界')
  const entries: ZipEntry[] = []
  let totalUncompressedBytes = 0

  let cursor = centralDirOffset
  for (let index = 0; index < totalEntries; index++) {
    if (cursor + 46 > archive.length || archive.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error('ZIP 中央目录结构已损坏')
    }
    const compressionMethod = archive.readUInt16LE(cursor + 10)
    const compressedSize = archive.readUInt32LE(cursor + 20)
    const uncompressedSize = archive.readUInt32LE(cursor + 24)
    const nameLen = archive.readUInt16LE(cursor + 28)
    const extraLen = archive.readUInt16LE(cursor + 30)
    const commentLen = archive.readUInt16LE(cursor + 32)
    const localHeaderOffset = archive.readUInt32LE(cursor + 42)
    if (cursor + 46 + nameLen + extraLen + commentLen > archive.length) {
      throw new Error('ZIP 中央目录条目长度越界')
    }
    const rawName = archive.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8')
    cursor += 46 + nameLen + extraLen + commentLen

    if (rawName.endsWith('/') || rawName.endsWith('\\')) continue
    const cleanRel = validateZipRelativePath(rawName)
    if (uncompressedSize > MAX_ZIP_FILE_BYTES) {
      throw new Error(`ZIP 单文件体积超出上限（${cleanRel}）`)
    }
    if (localHeaderOffset + 30 > archive.length || archive.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error(`ZIP 条目头损坏：${rawName}`)
    }
    const localNameLen = archive.readUInt16LE(localHeaderOffset + 26)
    const localExtraLen = archive.readUInt16LE(localHeaderOffset + 28)
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen
    const dataEnd = dataStart + compressedSize
    if (dataStart > archive.length || dataEnd > archive.length || dataEnd < dataStart) {
      throw new Error(`ZIP 条目数据区越界：${rawName}`)
    }
    const slice = archive.subarray(dataStart, dataEnd)
    let content: Buffer
    if (compressionMethod === 0) {
      if (slice.byteLength > MAX_ZIP_FILE_BYTES) throw new Error(`ZIP 单文件体积超出上限（${cleanRel}）`)
      content = Buffer.from(slice)
    } else if (compressionMethod === 8) {
      try {
        content = inflateRawSync(slice, { maxOutputLength: MAX_ZIP_FILE_BYTES })
      } catch (error) {
        throw new Error(`ZIP 条目解压失败或超出单文件体积上限（${cleanRel}）：${error instanceof Error ? error.message : String(error)}`)
      }
    } else {
      throw new Error(`不支持的 ZIP 压缩算法（${String(compressionMethod)}）`)
    }
    totalUncompressedBytes += content.byteLength
    if (totalUncompressedBytes > MAX_ZIP_TOTAL_BYTES) {
      throw new Error(`ZIP 技能包总解压体积超出上限（最多 ${String(MAX_ZIP_TOTAL_BYTES / (1024 * 1024))} MB）`)
    }
    entries.push({ path: cleanRel, content })
  }
  return entries
}

function parseSkillFrontmatter(markdown: string, fallbackId: string): { name: string; description: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/u.exec(markdown)
  let name = fallbackId
  let description = ''
  if (match?.[1] !== undefined) {
    for (const line of match[1].split(/\r?\n/u)) {
      const nameMatch = /^name:\s*(.+)$/u.exec(line.trim())
      if (nameMatch?.[1] !== undefined) name = nameMatch[1].trim().replace(/^["']|["']$/gu, '')
      const descMatch = /^description:\s*(.+)$/u.exec(line.trim())
      if (descMatch?.[1] !== undefined) description = descMatch[1].trim().replace(/^["']|["']$/gu, '')
    }
  }
  return { name, description }
}

function listFilesRecursive(dir: string, rootDir = dir): string[] {
  const results: string[] = []
  if (!existsSync(dir)) return results
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) results.push(...listFilesRecursive(full, rootDir))
    else if (entry.isFile()) results.push(relative(rootDir, full).replaceAll('\\', '/'))
  }
  return results.sort()
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const DEFAULT_CURATED_PLUGINS_ROSTER: readonly Omit<BundledPluginStatus, 'installed' | 'enabled'>[] = [
  { id: 'session-titles', npmName: '@deepseek-ai/dsh-experimental-session-titles-bundle', version: '0.2.2-rc.2', title: '动态刷新会话标题', description: '随多轮对话主旨演进自动提炼并更新左侧会话标题。', source: 'official', defaultEnabled: true },
  { id: 'session-search', npmName: '@deepseek-ai/dsh-experimental-session-search', version: '0.2.2-rc.2', title: '跨历史会话检索', description: '支持按关键词跨个人全部历史会话全文检索问答记录与结论。', source: 'official', defaultEnabled: true },
  { id: 'dsh-univer-office', npmName: 'dsh-univer-office', version: '0.6.2', title: 'Univer 全功能办公文档在线编辑套件', description: '覆盖 Word/Excel 实时可视化预览即编辑与工作表处理，纯离线运行并关闭公网遥测。', source: 'community', defaultEnabled: true },
  { id: 'dsh-md-plus', npmName: 'dsh-md-plus', version: '0.6.2', title: '对话排版增强与流程图直渲', description: '纯离线直接渲染可缩放、全屏与导出 PNG/SVG 的 Mermaid 流程图与增强表格。', source: 'community', defaultEnabled: true },
  { id: 'dsh-genui', npmName: 'dsh-genui', version: '0.3.4', title: '对话内联交互图表看板', description: '在对话回复中直接渲染可交互的数据统计图表、指标看板与结构化对比卡。', source: 'community', defaultEnabled: true },
  { id: 'dsh-message-rewind', npmName: 'dsh-message-rewind', version: '1.4.1', title: '历史消息编辑与回滚', description: '支持对已发送的历史提问重新编辑并将对话上下文回滚至指定节点。', source: 'community', defaultEnabled: true },
  { id: 'share-image', npmName: '@showin2333/dsh-plugin-share-image', version: '1.1.3', title: '对话勾选导出分享长图', description: '一键拼接导出带「渝电小信」品牌印记的高清 PNG 分享长图。', source: 'community', defaultEnabled: true },
  { id: 'meow-memory', npmName: 'meow-memory', version: '0.33.4', title: '跨会话个人长期记忆', description: '在本机记录常用写作偏好、统计口径与高频专业术语，跨会话延续个人办公习惯。', source: 'community', defaultEnabled: true },
  { id: 'gongwen-skill', npmName: 'gongwen-skill', version: '2.17.0', title: '国标公文格式修复与修订留痕（GB/T 9704）', description: '按 GB/T 9704 国标检查修复 24 类公文版式要素并生成红字修订留痕文档。', source: 'community', defaultEnabled: true },
  { id: 'dsh-ask-selection', npmName: 'dsh-ask-selection', version: '0.2.1', title: '划词右键追问与局部改稿', description: '在对话回复与右侧栏文档预览中选中文字后右键一键追问或局部润色。', source: 'community', defaultEnabled: true },
  { id: 'dsh-doc-merge', npmName: '@deepwhale-cn/dsh-doc-merge', version: '0.1.0', title: '多部门材料一键合稿成册', description: '将多份分稿 Word/Markdown 合并为带自动目录与统一章节标题的 .docx 汇编文档。', source: 'community', defaultEnabled: true },
  { id: 'dsh-ppt', npmName: 'dsh-ppt', version: '1.2.2', title: '演示文稿（PPT）工作台与制作工具集', description: '纯离线提供左侧栏「演示文稿」工作台、13 个 ppt_* 工具与 24 套主题。', source: 'community', defaultEnabled: true },
  { id: 'dsh-kill-ai-slop', npmName: 'dsh-kill-ai-slop', version: '0.8.2', title: '文档去 AI 味与三维逻辑质检', description: '对汇报与公文执行表达、执行、决策三维体检打分与逐条引文核查。', source: 'community', defaultEnabled: true },
  { id: 'dsh-xmind-excel', npmName: 'dsh-xmind-excel', version: '1.0.6', title: '思维导图转 Excel 推进台账', description: '将 .xmind 思维导图纯离线无损转换为大纲表或工作推进台账 .xlsx。', source: 'community', defaultEnabled: false },
  { id: 'dsh-mindmap', npmName: '@jeffreylong/dsh-mindmap', version: '0.2.1', title: '思维导图右侧栏查看与编辑', description: '在右侧栏纯离线直接预览和编辑 .mm/.opml/.km/.vym/.xmind 思维导图。', source: 'community', defaultEnabled: false },
]

const SEEDED_PLUGINS_STATE_FILE = '.xiaoxin-seeded-plugins.json'

/** Options for {@link XiaoxinToolboxService}. */
export interface XiaoxinToolboxServiceOptions {
  readonly dshHome: string
  readonly store: XiaoxinConfigStore
  readonly ctx?: Context
  readonly fetcher?: typeof fetch
  readonly getBridgeOpenApiUrl?: () => string
  readonly prebundledPluginsDir?: string
}

/**
 * Manages offline local toolbox resources and optional unidirectional Web hub catalog pull.
 */
export class XiaoxinToolboxService {
  /** Resolved `$DSH_HOME` directory owned by this service. */
  readonly dshHome: string
  /** Absolute path to the offline skills directory (`$DSH_HOME/skills`). */
  readonly skillsDir: string
  /** Absolute path to the local MCP server config file (`$DSH_HOME/mcp-servers.json`). */
  readonly mcpConfigPath: string
  /** Absolute path to the custom digital employee presets directory (`$DSH_HOME/custom-presets`). */
  readonly customPresetsDir: string
  private readonly store: XiaoxinConfigStore
  private readonly ctx: Context | undefined
  private readonly fetcher: typeof fetch
  private readonly getBridgeOpenApiUrl: (() => string) | undefined
  private readonly prebundledPluginsDir: string | undefined
  private mcpDisposers: Array<() => void> = []
  private presetDisposers: Array<() => Promise<void>> = []
  private presetSyncGeneration = 0

  /** @param options - `$DSH_HOME`, config store, optional Cordis context, and optional overrides. */
  constructor(options: XiaoxinToolboxServiceOptions) {
    this.dshHome = options.dshHome
    this.skillsDir = join(options.dshHome, 'skills')
    this.mcpConfigPath = join(options.dshHome, 'mcp-servers.json')
    this.customPresetsDir = join(options.dshHome, 'custom-presets')
    this.store = options.store
    this.ctx = options.ctx
    this.fetcher = options.fetcher ?? fetch
    this.getBridgeOpenApiUrl = options.getBridgeOpenApiUrl
    this.prebundledPluginsDir = options.prebundledPluginsDir
  }

  /**
   * List all installed skills under `$DSH_HOME/skills/`.
   * @returns sorted list of installed skill records.
   */
  listSkills(): readonly InstalledSkillRecord[] {
    if (!existsSync(this.skillsDir)) return []
    const items: InstalledSkillRecord[] = []
    for (const entry of readdirSync(this.skillsDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue
      const dirPath = join(this.skillsDir, entry.name)
      const skillFile = join(dirPath, 'SKILL.md')
      if (!existsSync(skillFile)) continue
      const markdown = readFileSync(skillFile, 'utf8')
      const meta = parseSkillFrontmatter(markdown, entry.name)
      items.push({
        id: entry.name,
        name: meta.name,
        description: meta.description,
        dirPath,
        builtin: BUILTIN_SKILL_SET.has(entry.name),
        files: listFilesRecursive(dirPath),
      })
    }
    return items.sort((left, right) => left.id.localeCompare(right.id))
  }

  /**
   * Import a local skill either from raw `SKILL.md` markdown or from a base64-encoded `.zip` archive.
   * @param payload - skill id + markdown text or base64 ZIP archive.
   * @returns updated toolbox snapshot.
   */
  async importSkill(payload: {
    readonly id?: string
    readonly content?: string
    readonly zipBase64?: string
  }): Promise<{ readonly ok: true; readonly skillId: string; readonly snapshot: ToolboxSnapshot }> {
    mkdirSync(this.skillsDir, { recursive: true })
    if (typeof payload.zipBase64 === 'string' && payload.zipBase64.trim() !== '') {
      const archive = Buffer.from(payload.zipBase64.trim(), 'base64')
      const entries = extractZipEntries(archive)
      const skillMdEntry = entries.find(entry => entry.path === 'SKILL.md' || entry.path.endsWith('/SKILL.md'))
      if (skillMdEntry === undefined) throw new Error('技能压缩包必须包含 SKILL.md')
      const prefix = skillMdEntry.path === 'SKILL.md' ? '' : skillMdEntry.path.slice(0, -'SKILL.md'.length)
      const inferredId = payload.id?.trim()
        || (prefix !== '' ? prefix.replace(/\/+$/u, '').split('/').at(-1) : '')
        || ''
      const cleanId = inferredId.toLowerCase()
      if (!SLUG_RE.test(cleanId)) throw new Error('请提供合法的技能目录标识（小写字母/数字/短横线）')
      const targetDir = resolve(this.skillsDir, cleanId)
      if (!targetDir.startsWith(`${resolve(this.skillsDir)}${sep}`)) throw new Error('非法技能目录路径')
      for (const entry of entries) {
        if (prefix !== '' && !entry.path.startsWith(prefix)) continue
        const rel = prefix === '' ? entry.path : entry.path.slice(prefix.length)
        if (rel === '') continue
        const dest = resolve(targetDir, rel)
        if (!dest.startsWith(`${targetDir}${sep}`)) throw new Error(`非法技能文件路径：${rel}`)
        await writeFileAtomic(dest, entry.content, { mode: 0o644, dirMode: 0o755 })
      }
      return { ok: true, skillId: cleanId, snapshot: await this.snapshot() }
    }

    const cleanId = (payload.id ?? '').trim().toLowerCase()
    const content = (payload.content ?? '').trim()
    if (!SLUG_RE.test(cleanId)) throw new Error('技能目录标识必须由小写字母、数字或短横线组成')
    if (content === '') throw new Error('SKILL.md 内容不能为空')
    const targetDir = resolve(this.skillsDir, cleanId)
    if (!targetDir.startsWith(`${resolve(this.skillsDir)}${sep}`)) throw new Error('非法技能目录路径')
    await writeFileAtomic(join(targetDir, 'SKILL.md'), `${content}\n`, { mode: 0o644, dirMode: 0o755 })
    return { ok: true, skillId: cleanId, snapshot: await this.snapshot() }
  }

  /**
   * Delete one locally installed skill folder by id.
   * @param id - skill directory slug.
   * @returns updated toolbox snapshot.
   */
  async deleteSkill(id: string): Promise<{ readonly ok: true; readonly snapshot: ToolboxSnapshot }> {
    const cleanId = id.trim()
    if (!SLUG_RE.test(cleanId)) throw new Error('无效的技能标识')
    const targetDir = resolve(this.skillsDir, cleanId)
    if (!targetDir.startsWith(`${resolve(this.skillsDir)}${sep}`)) throw new Error('非法技能目录路径')
    if (!existsSync(targetDir)) throw new Error(`未找到技能目录：${cleanId}`)
    rmSync(targetDir, { recursive: true, force: true })
    return { ok: true, snapshot: await this.snapshot() }
  }

  /**
   * Read structured `mcpServers` JSON map from `$DSH_HOME/mcp-servers.json`.
   * @returns normalized map of configured MCP server specs.
   */
  readMcpServers(): Readonly<Record<string, LocalMcpServerSpec>> {
    if (!existsSync(this.mcpConfigPath)) return {}
    try {
      const parsed: unknown = JSON.parse(readFileSync(this.mcpConfigPath, 'utf8'))
      const rawMap = isRecord(parsed) && isRecord(parsed.mcpServers) ? parsed.mcpServers : parsed
      if (!isRecord(rawMap)) return {}
      const out: Record<string, LocalMcpServerSpec> = {}
      for (const [serverName, rawSpec] of Object.entries(rawMap)) {
        if (!isRecord(rawSpec)) continue
        const transport = rawSpec.transport === 'streamable-http' || rawSpec.transport === 'sse'
          ? rawSpec.transport
          : rawSpec.url !== undefined ? 'streamable-http' : 'stdio'
        const args = Array.isArray(rawSpec.args)
          ? rawSpec.args.filter((item): item is string => typeof item === 'string')
          : undefined
        const env = isRecord(rawSpec.env)
          ? Object.fromEntries(Object.entries(rawSpec.env).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
          : undefined
        const headers = isRecord(rawSpec.headers)
          ? Object.fromEntries(Object.entries(rawSpec.headers).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
          : undefined
        out[serverName] = {
          transport,
          ...(typeof rawSpec.command === 'string' && rawSpec.command.trim() !== '' ? { command: rawSpec.command.trim() } : {}),
          ...(args === undefined ? {} : { args }),
          ...(typeof rawSpec.cwd === 'string' && rawSpec.cwd.trim() !== '' ? { cwd: rawSpec.cwd.trim() } : {}),
          ...(env === undefined ? {} : { env }),
          ...(typeof rawSpec.url === 'string' && rawSpec.url.trim() !== '' ? { url: rawSpec.url.trim() } : {}),
          ...(headers === undefined ? {} : { headers }),
          ...(rawSpec.disabled === true ? { disabled: true } : {}),
        }
      }
      return out
    } catch {
      return {}
    }
  }

  /**
   * Persist structured `mcpServers` map and reconcile live registrations with `ctx.mcpManager`.
   * @param servers - map of server name -> spec.
   * @returns updated toolbox snapshot.
   */
  async saveMcpServers(
    servers: Readonly<Record<string, LocalMcpServerSpec>>,
  ): Promise<{ readonly ok: true; readonly snapshot: ToolboxSnapshot }> {
    const cleaned: Record<string, LocalMcpServerSpec> = {}
    for (const [serverName, spec] of Object.entries(servers)) {
      const cleanName = serverName.trim()
      if (!SLUG_RE.test(cleanName)) throw new Error(`MCP 服务名非法：${serverName}`)
      const rawTransport: string = spec.transport ?? (spec.url ? 'streamable-http' : 'stdio')
      if (rawTransport !== 'stdio' && rawTransport !== 'streamable-http' && rawTransport !== 'sse') {
        throw new Error(`MCP 服务 ${cleanName} 的传输模式不受支持（仅支持 stdio / streamable-http / sse）：${rawTransport}`)
      }
      const transport: LocalMcpServerSpec['transport'] = rawTransport
      if (transport === 'stdio' && (!spec.command || spec.command.trim() === '')) {
        throw new Error(`stdio MCP 服务 ${cleanName} 必须指定 command`)
      }
      if ((transport === 'streamable-http' || transport === 'sse') && (!spec.url || !/^https?:\/\//iu.test(spec.url.trim()))) {
        throw new Error(`HTTP/SSE MCP 服务 ${cleanName} 必须指定合法的 http(s) URL`)
      }
      cleaned[cleanName] = {
        transport,
        ...(spec.command ? { command: spec.command.trim() } : {}),
        ...(spec.args ? { args: [...spec.args] } : {}),
        ...(spec.cwd ? { cwd: spec.cwd.trim() } : {}),
        ...(spec.env ? { env: { ...spec.env } } : {}),
        ...(spec.url ? { url: spec.url.trim() } : {}),
        ...(spec.headers ? { headers: { ...spec.headers } } : {}),
        ...(spec.disabled === true ? { disabled: true } : {}),
      }
    }
    await writeFileAtomic(this.mcpConfigPath, `${JSON.stringify({ mcpServers: cleaned }, null, 2)}\n`, { mode: 0o600, dirMode: 0o700 })
    this.syncMcpManager(cleaned)
    return { ok: true, snapshot: await this.snapshot() }
  }

  /**
   * Reconcile saved local MCP servers with the optional live `ctx.mcpManager` service.
   * Rewrites any saved loopback Open-Gateway URL (`http://127.0.0.1:<port>/api/open/v1/...`)
   * in memory to the currently active loopback bridge port so ephemeral fallbacks survive restarts.
   * @param servers - optional map of server specs (defaults to reading `mcp-servers.json`).
   */
  syncMcpManager(servers: Readonly<Record<string, LocalMcpServerSpec>> = this.readMcpServers()): void {
    this.disposeMcpRegistrations()
    const manager = this.ctx?.get('mcpManager')
    if (manager === undefined) return
    const liveOpenApiBase = this.getBridgeOpenApiUrl?.().replace(/\/+$/u, '')
    for (const [serverName, spec] of Object.entries(servers)) {
      if (spec.disabled === true) continue
      if (spec.transport !== undefined && spec.transport !== 'stdio' && spec.transport !== 'streamable-http') continue
      try {
        const transport = spec.transport ?? (spec.url ? 'streamable-http' : 'stdio')
        let effectiveUrl = spec.url
        if (effectiveUrl !== undefined && liveOpenApiBase !== undefined && liveOpenApiBase !== '') {
          const loopbackMatch = /^http:\/\/127\.0\.0\.1:\d+\/api\/open\/v1(\/.*)?$/iu.exec(effectiveUrl)
          if (loopbackMatch !== null) {
            effectiveUrl = `${liveOpenApiBase}${loopbackMatch[1] ?? ''}`
          }
        }
        const dispose = manager.register(serverName, {
          transport,
          ...(spec.command === undefined ? {} : { command: spec.command }),
          ...(spec.args === undefined ? {} : { args: [...spec.args] }),
          ...(spec.cwd === undefined ? {} : { cwd: spec.cwd }),
          ...(spec.env === undefined ? {} : { env: { ...spec.env } }),
          ...(effectiveUrl === undefined ? {} : { url: effectiveUrl }),
          ...(spec.headers === undefined ? {} : { headers: { ...spec.headers } }),
        })
        this.mcpDisposers.push(dispose)
      } catch (error) {
        this.ctx?.logger.warn(`xiaoxin-desktop: failed to register local MCP server ${serverName}`, error)
      }
    }
  }

  /** Release all MCP registrations owned by this service. */
  disposeMcpRegistrations(): void {
    for (const dispose of this.mcpDisposers.splice(0)) {
      try { dispose() } catch (_error: unknown) {
        // Ignore teardown races while the Host is shutting down.
      }
    }
  }

  /** Register all saved `$DSH_HOME/custom-presets/*.json` into live `ctx.agentPresets`. */
  async syncCustomPresets(): Promise<void> {
    await this.disposeCustomPresetRegistrations()
    const generation = ++this.presetSyncGeneration
    const registry = this.ctx?.get('agentPresets')
    if (registry === undefined) return
    const presets = this.listCustomPresets()
    for (let idx = 0; idx < presets.length; idx++) {
      if (generation !== this.presetSyncGeneration) return
      const preset = presets[idx]
      if (preset === undefined) continue
      const skillHint = preset.skills.length > 0
        ? `\n\n优先启用以下本机技能：${preset.skills.join('、')}。`
        : ''
      const prompt = `${preset.systemPrompt}${skillHint}`.trim()
      try {
        const dispose = await registry.register({
          id: `custom-${preset.id}`,
          name: preset.title,
          ...(preset.description === '' ? {} : { description: preset.description }),
          order: 100 + idx,
          plugins: [
            {
              name: '@deepseek-ai/dsh-persona',
              ...(prompt === '' ? {} : { config: { content: prompt } }),
            },
            { name: '@deepseek-ai/dsh-agent-instructions' },
            { name: '@deepseek-ai/dsh-time-context' },
            { name: '@deepseek-ai/dsh-compaction-basic' },
            { name: '@deepseek-ai/dsh-command-compact' },
            { name: '@deepseek-ai/dsh-skill-filesystem' },
            { name: '@deepseek-ai/dsh-tool-fs' },
            { name: '@deepseek-ai/dsh-tool-fs-search' },
            { name: '@deepseek-ai/dsh-tool-bash' },
            { name: '@deepseek-ai/dsh-tool-office' },
            { name: '@deepseek-ai/dsh-tool-skill' },
            { name: '@deepseek-ai/dsh-tool-todo' },
            { name: '@deepseek-ai/dsh-tool-ask-user' },
            { name: '@deepseek-ai/dsh-tool-present' },
          ],
        })
        if (generation !== this.presetSyncGeneration) {
          await dispose()
          return
        }
        this.presetDisposers.push(dispose)
      } catch (error) {
        this.ctx?.logger.warn(`xiaoxin-desktop: failed to register custom preset ${preset.id}`, error)
      }
    }
  }

  /** Unregister all custom digital employee presets owned by this service. */
  async disposeCustomPresetRegistrations(): Promise<void> {
    this.presetSyncGeneration++
    const pending = this.presetDisposers.splice(0)
    await Promise.allSettled(pending.map(dispose => dispose()))
  }

  /**
   * List user-authored custom digital employee presets under `$DSH_HOME/custom-presets/`.
   * @returns sorted list of saved custom preset records.
   */
  listCustomPresets(): readonly CustomPresetRecord[] {
    if (!existsSync(this.customPresetsDir)) return []
    const records: CustomPresetRecord[] = []
    for (const entry of readdirSync(this.customPresetsDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue
      try {
        const parsed: unknown = JSON.parse(readFileSync(join(this.customPresetsDir, entry.name), 'utf8'))
        if (!isRecord(parsed) || typeof parsed.id !== 'string' || typeof parsed.title !== 'string') continue
        records.push({
          id: parsed.id,
          title: parsed.title,
          description: typeof parsed.description === 'string' ? parsed.description : '',
          systemPrompt: typeof parsed.systemPrompt === 'string' ? parsed.systemPrompt : '',
          skills: Array.isArray(parsed.skills)
            ? parsed.skills.filter((item): item is string => typeof item === 'string')
            : [],
          updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0,
        })
      } catch {
        continue
      }
    }
    return records.sort((left, right) => right.updatedAt - left.updatedAt)
  }

  /**
   * Save or update one user-authored custom digital employee preset and sync `ctx.agentPresets`.
   * @param input - custom preset metadata, prompt, and optional skill list.
   * @returns saved preset record and updated toolbox snapshot.
   */
  async saveCustomPreset(input: {
    readonly id: string
    readonly title: string
    readonly description?: string
    readonly systemPrompt: string
    readonly skills?: readonly string[]
  }): Promise<{ readonly ok: true; readonly preset: CustomPresetRecord; readonly snapshot: ToolboxSnapshot }> {
    const cleanId = input.id.trim().toLowerCase()
    if (!SLUG_RE.test(cleanId)) throw new Error('数字员工标识必须为小写字母、数字或短横线')
    const title = input.title.trim()
    if (title === '') throw new Error('数字员工显示名称不能为空')
    const preset: CustomPresetRecord = {
      id: cleanId,
      title,
      description: (input.description ?? '').trim(),
      systemPrompt: input.systemPrompt.trim(),
      skills: (input.skills ?? []).map(item => item.trim()).filter(Boolean),
      updatedAt: Date.now(),
    }
    await writeFileAtomic(join(this.customPresetsDir, `${cleanId}.json`), `${JSON.stringify(preset, null, 2)}\n`, { mode: 0o644, dirMode: 0o755 })
    await this.syncCustomPresets()
    return { ok: true, preset, snapshot: await this.snapshot() }
  }

  /**
   * Delete one user-authored custom digital employee preset and sync `ctx.agentPresets`.
   * @param id - custom preset identifier slug.
   * @returns updated toolbox snapshot.
   */
  async deleteCustomPreset(id: string): Promise<{ readonly ok: true; readonly snapshot: ToolboxSnapshot }> {
    const cleanId = id.trim().toLowerCase()
    if (!SLUG_RE.test(cleanId)) throw new Error('无效的数字员工标识')
    const filePath = resolve(this.customPresetsDir, `${cleanId}.json`)
    if (!filePath.startsWith(`${resolve(this.customPresetsDir)}${sep}`)) throw new Error('非法预设路径')
    if (!existsSync(filePath)) throw new Error(`未找到自定义数字员工：${cleanId}`)
    rmSync(filePath, { force: true })
    await this.syncCustomPresets()
    return { ok: true, snapshot: await this.snapshot() }
  }

  /**
   * Delegate installation of a local `.tgz` package or directory (such as `dsh-audit-plugin`)
   * to the native `ctx.pluginManager.installBundle()` service.
   * @param specifier - local `.tgz` path, directory path, or package spec.
   * @returns native `pluginManager` change result.
   */
  async installLocalPlugin(specifier: string): Promise<{ readonly ok: true; readonly result: unknown }> {
    const cleanSpec = specifier.trim()
    if (cleanSpec === '') throw new Error('请输入本地 .tgz 插件包或目录路径')
    const pluginManager = this.ctx?.get('pluginManager')
    if (pluginManager === undefined) {
      throw new Error('当前运行时未启用原生插件管理器（pluginManager），请使用完整桌面/Web Profile 后重试。')
    }
    const result = await pluginManager.installBundle(cleanSpec)
    return { ok: true, result }
  }

  private resolveActiveProfileDir(): string {
    const profileCtx = (this.ctx as { get?: (key: string) => unknown } | undefined)?.get?.('profileContext')
    if (isRecord(profileCtx) && typeof profileCtx.dir === 'string' && profileCtx.dir !== '') {
      return profileCtx.dir
    }
    const desktopDir = join(this.dshHome, 'profiles', 'desktop')
    if (existsSync(join(desktopDir, 'package.json'))) return desktopDir
    const webDir = join(this.dshHome, 'profiles', 'web')
    if (existsSync(join(webDir, 'package.json'))) return webDir
    return desktopDir
  }

  private readActiveProfileBundles(profileDir: string): readonly string[] {
    const manifestPath = join(profileDir, 'package.json')
    if (!existsSync(manifestPath)) return []
    try {
      const parsed: unknown = JSON.parse(readFileSync(manifestPath, 'utf8'))
      if (!isRecord(parsed) || !isRecord(parsed.dsh) || !isRecord(parsed.dsh.profile)) return []
      const bundles = parsed.dsh.profile.bundles
      return Array.isArray(bundles) ? bundles.filter((item): item is string => typeof item === 'string') : []
    } catch {
      return []
    }
  }

  private loadBundledManifestEntries(): readonly Omit<BundledPluginStatus, 'installed' | 'enabled'>[] {
    const dir = this.prebundledPluginsDir ?? process.env.DSH_INTRANET_PREBUNDLED_PLUGINS_DIR
    if (dir !== undefined && dir !== '') {
      const manifestPath = join(dir, 'intranet-plugins-manifest.json')
      if (existsSync(manifestPath)) {
        try {
          const parsed: unknown = JSON.parse(readFileSync(manifestPath, 'utf8'))
          if (isRecord(parsed)) {
            const entries: Array<Omit<BundledPluginStatus, 'installed' | 'enabled'>> = []
            const pushGroup = (rawList: unknown, source: 'community' | 'official'): void => {
              if (!Array.isArray(rawList)) return
              for (const raw of rawList) {
                if (!isRecord(raw) || typeof raw.npmName !== 'string' || raw.npmName === '') continue
                entries.push({
                  id: typeof raw.id === 'string' && raw.id !== '' ? raw.id : raw.npmName,
                  npmName: raw.npmName,
                  version: typeof raw.version === 'string' ? raw.version : '0.0.0',
                  title: typeof raw.title === 'string' && raw.title !== '' ? raw.title : raw.npmName,
                  description: typeof raw.description === 'string' ? raw.description : '',
                  source,
                  defaultEnabled: raw.defaultEnabled === true,
                })
              }
            }
            pushGroup(parsed.officialBundles, 'official')
            pushGroup(parsed.curatedPlugins, 'community')
            if (entries.length > 0) return entries
          }
        } catch {
          // Fall back to embedded curated roster when manifest JSON cannot be read.
        }
      }
    }
    return DEFAULT_CURATED_PLUGINS_ROSTER
  }

  /**
   * List all curated Web-parity plugins bundled with Xiaoxin Desktop along with installed/enabled state.
   * @returns list of prebundled plugin statuses.
   */
  listBundledPlugins(): readonly BundledPluginStatus[] {
    const profileDir = this.resolveActiveProfileDir()
    const activeBundles = new Set(this.readActiveProfileBundles(profileDir))
    const sharedModulesDir = join(this.dshHome, 'profiles', 'node_modules')
    const profileModulesDir = join(profileDir, 'node_modules')
    return this.loadBundledManifestEntries().map((entry) => {
      const installed = entry.source === 'official'
        || existsSync(join(sharedModulesDir, entry.npmName, 'package.json'))
        || existsSync(join(profileModulesDir, entry.npmName, 'package.json'))
      return {
        ...entry,
        installed,
        enabled: activeBundles.has(entry.npmName),
      }
    })
  }

  /**
   * Enable or disable one prebundled curated plugin in the active Desktop profile manifest
   * and record the decision in `.xiaoxin-seeded-plugins.json` so subsequent launches preserve it.
   * @param npmName - exact curated bundle package name.
   * @param enabled - desired activation state.
   * @returns updated snapshot with `requiresRestart: true`.
   */
  async toggleBundledPlugin(
    npmName: string,
    enabled: boolean,
  ): Promise<{ readonly ok: true; readonly requiresRestart: true; readonly snapshot: ToolboxSnapshot }> {
    const cleanName = npmName.trim()
    const roster = this.listBundledPlugins()
    const target = roster.find(item => item.npmName === cleanName)
    if (target === undefined) throw new Error(`未找到受管内置精选插件：${cleanName}`)
    if (enabled && !target.installed) {
      throw new Error(`插件「${target.title}」尚未在本地安装，请使用完整桌面安装包或在「离线插件包」页签手动安装。`)
    }
    const profileDir = this.resolveActiveProfileDir()
    const manifestPath = join(profileDir, 'package.json')
    if (!existsSync(manifestPath)) {
      throw new Error('未找到桌面 Profile 配置文件（profiles/desktop/package.json），请重启应用后重试。')
    }
    const raw: unknown = JSON.parse(readFileSync(manifestPath, 'utf8'))
    if (!isRecord(raw) || !isRecord(raw.dsh) || !isRecord(raw.dsh.profile) || !Array.isArray(raw.dsh.profile.bundles)) {
      throw new Error('桌面 Profile 配置结构无效，无法切换插件状态。')
    }
    const currentBundles = raw.dsh.profile.bundles.filter((item): item is string => typeof item === 'string')
    const nextBundles = enabled
      ? (currentBundles.includes(cleanName) ? currentBundles : [...currentBundles, cleanName])
      : currentBundles.filter(item => item !== cleanName)
    const updatedManifest = {
      ...raw,
      dsh: {
        ...raw.dsh,
        profile: {
          ...raw.dsh.profile,
          bundles: nextBundles,
        },
      },
    }
    await writeFileAtomic(manifestPath, `${JSON.stringify(updatedManifest, null, 2)}\n`, { mode: 0o600, dirMode: 0o700 })

    // Record the plugin ID in the seeded ledger so next startup never overrides the user's toggle.
    const statePath = join(profileDir, SEEDED_PLUGINS_STATE_FILE)
    const seededSet = new Set<string>()
    if (existsSync(statePath)) {
      try {
        const parsedState: unknown = JSON.parse(readFileSync(statePath, 'utf8'))
        if (isRecord(parsedState) && Array.isArray(parsedState.seededIds)) {
          for (const item of parsedState.seededIds) {
            if (typeof item === 'string' && item !== '') seededSet.add(item)
          }
        }
      } catch {
        // Ignore corrupt ledger and overwrite cleanly below.
      }
    }
    seededSet.add(cleanName)
    await writeFileAtomic(
      statePath,
      `${JSON.stringify({ schemaVersion: 1, seededIds: [...seededSet].sort((a, b) => a.localeCompare(b)) }, null, 2)}\n`,
      { mode: 0o600, dirMode: 0o700 },
    )
    return { ok: true, requiresRestart: true, snapshot: await this.snapshot() }
  }

  /**
   * Mount one authorized Web hub open service as a local Streamable-HTTP MCP server routed through
   * the `127.0.0.1` loopback bridge (keeping `ak-*` credentials strictly in memory, never on disk).
   * @param serviceId - Web hub open-gateway service id (e.g. `doc`, `idp`, `decision`, or `combo`).
   * @returns server name, loopback URL, and updated toolbox snapshot.
   */
  async mountHubMcpService(
    serviceId: string,
  ): Promise<{ readonly ok: true; readonly serverName: string; readonly url: string; readonly snapshot: ToolboxSnapshot }> {
    const cleanId = serviceId.trim().toLowerCase()
    if (!SLUG_RE.test(cleanId)) throw new Error(`无效的 Web 底座服务标识：${serviceId}`)
    const openApiBase = (this.getBridgeOpenApiUrl?.() ?? 'http://127.0.0.1:18935/api/open/v1').replace(/\/+$/u, '')
    const serverName = `hub-${cleanId}`
    const url = cleanId === 'combo'
      ? `${openApiBase}/mcp`
      : `${openApiBase}/${encodeURIComponent(cleanId)}/mcp`
    const existing = this.readMcpServers()
    const next: Record<string, LocalMcpServerSpec> = {
      ...existing,
      [serverName]: {
        transport: 'streamable-http',
        url,
      },
    }
    const saved = await this.saveMcpServers(next)
    return { ok: true, serverName, url, snapshot: saved.snapshot }
  }

  /**
   * Pull real authorized catalog items outbound from a connected `dsh-web-intranet` hub
   * (`/api/open/v1/catalog`, `/api/open/v1/directory/presets`, `/api/open/v1/directory/skills`),
   * supporting both `/services/platform/api/open/v1` and `/api/open/v1` base paths.
   * Returns a clean `disconnected` state when no Web hub is enabled.
   * @returns complete toolbox snapshot including cloud catalog status.
   */
  async pullHubCatalog(): Promise<ToolboxSnapshot> {
    const hub = this.store.getConfig().cloudHub
    if (!hub.enabled || hub.baseUrl === '') {
      return this.buildSnapshot('disconnected', undefined, [])
    }
    const token = await this.store.resolveSecret(hub.apiKeyRef)
    const headers: Record<string, string> = {
      accept: 'application/json',
      ...(token ? { authorization: /^(?:bearer|token)\s+/iu.test(token) ? token : `Bearer ${token}` } : {}),
    }

    const candidates = buildHubOpenApiCandidates(hub.baseUrl, '/catalog', hub.openApiPrefix)
    let matchedPrefix = candidates[0].prefix
    let catalogStatus = 0
    let catalogJson: unknown
    let parsedCatalogOk = false
    try {
      for (const [index, candidate] of candidates.entries()) {
        const res = await this.fetcher(candidate.url, {
          method: 'GET',
          headers,
          signal: AbortSignal.timeout(10_000),
        })
        catalogStatus = res.status
        matchedPrefix = candidate.prefix
        if (!res.ok) {
          if (res.status === 401 || res.status === 403 || index === candidates.length - 1) {
            return this.buildSnapshot(
              'error',
              `Web 底座能力目录返回 HTTP ${String(res.status)}`,
              [],
            )
          }
          continue
        }
        try {
          const candidateJson: unknown = await res.json()
          const looksLikeCatalog = Array.isArray(candidateJson)
            || (isRecord(candidateJson) && (
              Array.isArray(candidateJson.services)
              || Array.isArray(candidateJson.items)
              || Array.isArray(candidateJson.data)
            ))
          if (looksLikeCatalog || index === candidates.length - 1) {
            catalogJson = candidateJson
            parsedCatalogOk = true
            break
          }
        } catch {
          if (index === candidates.length - 1) {
            return this.buildSnapshot(
              'error',
              `Web 底座能力目录返回非 JSON 响应（HTTP ${String(res.status)}）`,
              [],
            )
          }
        }
      }
      if (!parsedCatalogOk) {
        return this.buildSnapshot(
          'error',
          `Web 底座能力目录返回 HTTP ${String(catalogStatus)}`,
          [],
        )
      }

      await this.store.setCloudHubOpenApiPrefix(matchedPrefix)

      const mountedMcpNames = new Set(Object.keys(this.readMcpServers()))
      const seenIds = new Set<string>()
      const items: CloudCatalogItem[] = []
      const pushUnique = (item: CloudCatalogItem): void => {
        if (seenIds.has(item.id)) return
        seenIds.add(item.id)
        items.push(item)
      }

      // 1. Parse real `dsh-web-intranet` `/api/open/v1/catalog` (`services` array) or generic `items`/`data`.
      if (isRecord(catalogJson) && Array.isArray(catalogJson.services)) {
        for (const entry of catalogJson.services) {
          if (!isRecord(entry) || typeof entry.id !== 'string' || entry.id.trim() === '') continue
          if (entry.authorized === false) continue
          const sid = entry.id.trim()
          const mcpTools = Array.isArray(entry.mcp_tool_names)
            ? entry.mcp_tool_names.filter((tool): tool is string => typeof tool === 'string' && tool !== '')
            : []
          pushUnique({
            id: sid,
            kind: mcpTools.length > 0 ? 'mcp' : 'service',
            title: typeof entry.title === 'string' && entry.title.trim() !== '' ? entry.title.trim() : sid,
            description: typeof entry.description === 'string' ? entry.description : '',
            version: typeof entry.mode === 'string' ? entry.mode : 'open-v1',
            ...(typeof entry.category === 'string' && entry.category !== '' ? { category: entry.category } : {}),
            ...(typeof entry.status === 'string' && entry.status !== '' ? { status: entry.status } : {}),
            ...(mcpTools.length > 0 ? { mcpTools } : {}),
            mcpMounted: mountedMcpNames.has(`hub-${sid.toLowerCase()}`),
          })
        }
      } else {
        const rawList = Array.isArray(catalogJson)
          ? catalogJson
          : isRecord(catalogJson) && Array.isArray(catalogJson.items)
            ? catalogJson.items
            : isRecord(catalogJson) && Array.isArray(catalogJson.data)
              ? catalogJson.data
              : []
        for (const entry of rawList) {
          if (!isRecord(entry) || typeof entry.id !== 'string') continue
          pushUnique({
            id: entry.id,
            kind: entry.kind === 'skill' || entry.kind === 'mcp' || entry.kind === 'preset' || entry.kind === 'app' || entry.kind === 'service'
              ? entry.kind
              : 'plugin',
            title: typeof entry.title === 'string' ? entry.title : entry.id,
            description: typeof entry.description === 'string' ? entry.description : '',
            version: typeof entry.version === 'string' ? entry.version : '1.0.0',
            ...(typeof entry.downloadUrl === 'string' ? { downloadUrl: entry.downloadUrl } : {}),
          })
        }
      }

      // 2. Best-effort pull of authorized Web directory presets and skills using the negotiated prefix.
      const fetchDirectoryKind = async (subpath: '/directory/presets' | '/directory/skills', kind: 'preset' | 'skill'): Promise<void> => {
        const url = buildHubOpenApiCandidates(hub.baseUrl, subpath, matchedPrefix)[0].url
        try {
          const res = await this.fetcher(url, { method: 'GET', headers, signal: AbortSignal.timeout(8_000) })
          if (!res.ok) return
          const payload: unknown = await res.json()
          const list = isRecord(payload) && Array.isArray(payload.items) ? payload.items : []
          for (const raw of list) {
            if (!isRecord(raw)) continue
            const id = typeof raw.item === 'string' && raw.item !== ''
              ? raw.item
              : typeof raw.id === 'string' && raw.id !== ''
                ? raw.id
                : typeof raw.presetId === 'string'
                  ? raw.presetId
                  : ''
            if (id === '') continue
            pushUnique({
              id: `${kind}:${id}`,
              kind,
              title: typeof raw.title === 'string' && raw.title !== '' ? raw.title : id,
              description: typeof raw.description === 'string' ? raw.description : '',
              version: typeof raw.version === 'string' && raw.version !== '' ? raw.version : '1.0.0',
            })
          }
        } catch {
          // Optional directory endpoints degrade gracefully when absent on minimal gateways.
        }
      }
      await Promise.all([
        fetchDirectoryKind('/directory/presets', 'preset'),
        fetchDirectoryKind('/directory/skills', 'skill'),
      ])

      return this.buildSnapshot('available', undefined, items)
    } catch (error) {
      return this.buildSnapshot(
        'error',
        `拉取 Web 底座目录失败：${error instanceof Error ? error.message : String(error)}`,
        [],
      )
    }
  }

  /**
   * Read offline toolbox state without triggering network I/O.
   * @returns current offline toolbox snapshot.
   */
  async snapshot(): Promise<ToolboxSnapshot> {
    const hub = this.store.getConfig().cloudHub
    const connected = hub.enabled && hub.baseUrl !== ''
    return Promise.resolve(this.buildSnapshot(connected ? 'available' : 'disconnected', undefined, []))
  }

  private buildSnapshot(
    cloudCatalogStatus: ToolboxSnapshot['cloudCatalogStatus'],
    cloudCatalogMessage: string | undefined,
    cloudCatalog: readonly CloudCatalogItem[],
  ): ToolboxSnapshot {
    const hub = this.store.getConfig().cloudHub
    const bridgeOpenApiUrl = this.getBridgeOpenApiUrl?.()
    return {
      skillsDir: this.skillsDir,
      ...(bridgeOpenApiUrl === undefined ? {} : { bridgeOpenApiUrl }),
      bundledPlugins: this.listBundledPlugins(),
      skills: this.listSkills(),
      mcpServers: this.readMcpServers(),
      customPresets: this.listCustomPresets(),
      cloudHubConnected: hub.enabled && hub.baseUrl !== '',
      cloudCatalogStatus,
      ...(cloudCatalogMessage === undefined ? {} : { cloudCatalogMessage }),
      cloudCatalog,
    }
  }
}
