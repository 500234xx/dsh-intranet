/**
 * Dual-source Desktop Toolbox backend:
 * 1. 100% offline local management of `$DSH_HOME/skills/` (`.md` and validated `.zip` archives),
 *    `$DSH_HOME/mcp-servers.json` (synced live to `ctx.mcpManager`), `$DSH_HOME/custom-presets/*.json`,
 *    and local `.tgz` / directory plugin installs routed through native `ctx.pluginManager.installBundle()`.
 * 2. Optional unidirectional outbound pull from a connected Xiaoxin Web hub (`GET /api/open/v1/toolbox/catalog`).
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
import { BUNDLED_GENERAL_SKILL_IDS } from './skills-installer.ts'
import type {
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

/** Options for {@link XiaoxinToolboxService}. */
export interface XiaoxinToolboxServiceOptions {
  readonly dshHome: string
  readonly store: XiaoxinConfigStore
  readonly ctx?: Context
  readonly fetcher?: typeof fetch
}

/**
 * Manages offline local toolbox resources and optional unidirectional Web hub catalog pull.
 */
export class XiaoxinToolboxService {
  readonly dshHome: string
  readonly skillsDir: string
  readonly mcpConfigPath: string
  readonly customPresetsDir: string
  private readonly store: XiaoxinConfigStore
  private readonly ctx: Context | undefined
  private readonly fetcher: typeof fetch
  private mcpDisposers: Array<() => void> = []
  private presetDisposers: Array<() => Promise<void>> = []

  /** @param options - `$DSH_HOME`, config store, optional Cordis context, and optional fetch override. */
  constructor(options: XiaoxinToolboxServiceOptions) {
    this.dshHome = options.dshHome
    this.skillsDir = join(options.dshHome, 'skills')
    this.mcpConfigPath = join(options.dshHome, 'mcp-servers.json')
    this.customPresetsDir = join(options.dshHome, 'custom-presets')
    this.store = options.store
    this.ctx = options.ctx
    this.fetcher = options.fetcher ?? fetch
  }

  /** List all installed skills under `$DSH_HOME/skills/`. */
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

  /** Read structured `mcpServers` JSON map from `$DSH_HOME/mcp-servers.json`. */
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
      const transport = spec.transport ?? (spec.url ? 'streamable-http' : 'stdio')
      if (transport !== 'stdio' && transport !== 'streamable-http') {
        throw new Error(`MCP 服务 ${cleanName} 的传输模式不受支持（仅支持 stdio 或 streamable-http）：${transport}`)
      }
      if (transport === 'stdio' && (!spec.command || spec.command.trim() === '')) {
        throw new Error(`stdio MCP 服务 ${cleanName} 必须指定 command`)
      }
      if (transport === 'streamable-http' && (!spec.url || !/^https?:\/\//iu.test(spec.url.trim()))) {
        throw new Error(`HTTP MCP 服务 ${cleanName} 必须指定合法的 http(s) URL`)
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

  /** Reconcile saved local MCP servers with the optional live `ctx.mcpManager` service. */
  syncMcpManager(servers: Readonly<Record<string, LocalMcpServerSpec>> = this.readMcpServers()): void {
    this.disposeMcpRegistrations()
    const manager = this.ctx?.get('mcpManager')
    if (manager === undefined) return
    for (const [serverName, spec] of Object.entries(servers)) {
      if (spec.disabled === true) continue
      if (spec.transport !== undefined && spec.transport !== 'stdio' && spec.transport !== 'streamable-http') continue
      try {
        const transport = spec.transport ?? (spec.url ? 'streamable-http' : 'stdio')
        const dispose = manager.register(serverName, {
          transport,
          ...(spec.command === undefined ? {} : { command: spec.command }),
          ...(spec.args === undefined ? {} : { args: [...spec.args] }),
          ...(spec.cwd === undefined ? {} : { cwd: spec.cwd }),
          ...(spec.env === undefined ? {} : { env: { ...spec.env } }),
          ...(spec.url === undefined ? {} : { url: spec.url }),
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
    const registry = this.ctx?.get('agentPresets')
    if (registry === undefined) return
    const presets = this.listCustomPresets()
    for (let idx = 0; idx < presets.length; idx++) {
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
        this.presetDisposers.push(dispose)
      } catch (error) {
        this.ctx?.logger.warn(`xiaoxin-desktop: failed to register custom preset ${preset.id}`, error)
      }
    }
  }

  /** Unregister all custom digital employee presets owned by this service. */
  async disposeCustomPresetRegistrations(): Promise<void> {
    const pending = this.presetDisposers.splice(0)
    await Promise.allSettled(pending.map(dispose => dispose()))
  }

  /** List user-authored custom digital employee presets under `$DSH_HOME/custom-presets/`. */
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

  /** Save or update one user-authored custom digital employee preset and sync `ctx.agentPresets`. */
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

  /** Delete one user-authored custom digital employee preset and sync `ctx.agentPresets`. */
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

  /**
   * Pull optional authorized catalog items outbound from a connected Xiaoxin Web hub.
   * Returns a clean `disconnected` state when no Web hub is enabled.
   * @returns complete toolbox snapshot including cloud catalog status.
   */
  async pullHubCatalog(): Promise<ToolboxSnapshot> {
    const hub = this.store.getConfig().cloudHub
    if (!hub.enabled || hub.baseUrl === '') {
      return this.buildSnapshot('disconnected', undefined, [])
    }
    const token = await this.store.resolveSecret(hub.apiKeyRef)
    const url = `${hub.baseUrl.replace(/\/+$/u, '')}/api/open/v1/toolbox/catalog`
    try {
      const response = await this.fetcher(url, {
        method: 'GET',
        headers: {
          accept: 'application/json',
          ...(token ? { authorization: /^bearer\s+/iu.test(token) ? token : `Bearer ${token}` } : {}),
        },
        signal: AbortSignal.timeout(10_000),
      })
      if (!response.ok) {
        return this.buildSnapshot('error', `Web 底座工具箱目录返回 HTTP ${String(response.status)}`, [])
      }
      const parsed: unknown = await response.json()
      const rawList = Array.isArray(parsed)
        ? parsed
        : isRecord(parsed) && Array.isArray(parsed.items)
          ? parsed.items
          : isRecord(parsed) && Array.isArray(parsed.data)
            ? parsed.data
            : []
      const catalog: CloudCatalogItem[] = rawList
        .filter((entry): entry is Record<string, unknown> => isRecord(entry) && typeof entry.id === 'string')
        .map(entry => ({
          id: String(entry.id),
          kind: entry.kind === 'skill' || entry.kind === 'mcp' || entry.kind === 'preset' || entry.kind === 'app'
            ? entry.kind
            : 'plugin',
          title: typeof entry.title === 'string' ? entry.title : String(entry.id),
          description: typeof entry.description === 'string' ? entry.description : '',
          version: typeof entry.version === 'string' ? entry.version : '1.0.0',
          ...(typeof entry.downloadUrl === 'string' ? { downloadUrl: entry.downloadUrl } : {}),
        }))
      return this.buildSnapshot('available', undefined, catalog)
    } catch (error) {
      return this.buildSnapshot(
        'error',
        `拉取 Web 底座目录失败：${error instanceof Error ? error.message : String(error)}`,
        [],
      )
    }
  }

  /** Read offline toolbox state without triggering network I/O. */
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
    return {
      skillsDir: this.skillsDir,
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
