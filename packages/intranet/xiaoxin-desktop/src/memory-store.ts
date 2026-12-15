/**
 * Pure-local personal long-term memory store operating directly on `<dshHome>/.dsh-meow/memory.db`
 * via Node 24's built-in `node:sqlite` (`DatabaseSync`).
 * Compatible with the seven-table `meow-memory` SQLite schema (`user`, `soul`, `rules`, `fact`,
 * `project`, `lesson`, `topic`) with zero cloud dependencies.
 */

import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type {
  MemoryCategoryKey,
  MemoryCategoryMeta,
  MemoryListResult,
  MemoryRecord,
  MemoryWriteInput,
} from './types.ts'

/** Canonical seven-category metadata matching `meow-memory`. */
export const MEMORY_CATEGORIES: readonly MemoryCategoryMeta[] = [
  { key: 'user', label: '用户画像', description: '关于个人身份、岗位与长期背景', hasProject: false, hasGoal: false },
  { key: 'soul', label: '协作风格', description: '期望的回复语气、结构与互动习惯', hasProject: false, hasGoal: false },
  { key: 'rules', label: '硬性规则', description: '格式规范、写作标准与必须遵循的准则', hasProject: true, hasGoal: false },
  { key: 'fact', label: '长期事实', description: '长期有效的业务事实、指标口径与环境知识', hasProject: true, hasGoal: false },
  { key: 'project', label: '项目上下文', description: '特定项目或场景下的上下文', hasProject: true, projectRequired: true, hasGoal: false },
  { key: 'lesson', label: '经验教训', description: '避坑记录、排查心得与最佳实践', hasProject: true, hasGoal: false },
  { key: 'topic', label: '主题笔记', description: '持续跟进的周期事项与长期目标', hasProject: true, hasGoal: true },
]

const CATEGORY_MAP = new Map<MemoryCategoryKey, MemoryCategoryMeta>(
  MEMORY_CATEGORIES.map(meta => [meta.key, meta]),
)

const COMMON_COLS_DDL = `
  id TEXT PRIMARY KEY,
  title TEXT,
  content TEXT NOT NULL,
  importance INTEGER NOT NULL DEFAULT 1,
  keywords TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'active',
  source_session TEXT,
  hit_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_accessed_at INTEGER,
  editHistory_infoFrom TEXT
`

const SCHEMA_DDL: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS user (${COMMON_COLS_DDL})`,
  `CREATE TABLE IF NOT EXISTS soul (${COMMON_COLS_DDL})`,
  `CREATE TABLE IF NOT EXISTS rules (${COMMON_COLS_DDL}, project TEXT)`,
  `CREATE TABLE IF NOT EXISTS fact (${COMMON_COLS_DDL}, project TEXT)`,
  `CREATE TABLE IF NOT EXISTS project (${COMMON_COLS_DDL}, project TEXT NOT NULL, subcategory TEXT)`,
  `CREATE TABLE IF NOT EXISTS lesson (${COMMON_COLS_DDL}, corrected INTEGER NOT NULL DEFAULT 0, project TEXT)`,
  `CREATE TABLE IF NOT EXISTS topic (${COMMON_COLS_DDL}, goal TEXT, project TEXT)`,
]

/** Filter parameters accepted when querying personal memories. */
export interface MemoryQueryOptions {
  readonly category?: string
  readonly project?: string
  readonly query?: string
  readonly status?: string
}

function isCategoryKey(value: string): value is MemoryCategoryKey {
  return CATEGORY_MAP.has(value as MemoryCategoryKey)
}

function parseKeywords(raw: unknown): readonly string[] {
  if (Array.isArray(raw)) {
    return raw.map(item => String(item ?? '').trim()).filter(Boolean).slice(0, 24)
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (trimmed === '') return []
    try {
      const parsed: unknown = JSON.parse(trimmed)
      if (Array.isArray(parsed)) {
        return parsed.map(item => String(item ?? '').trim()).filter(Boolean).slice(0, 24)
      }
    } catch {
      return trimmed.split(/[,，、\n]+/u).map(item => item.trim()).filter(Boolean).slice(0, 24)
    }
  }
  return []
}

function normalizeImportance(value: unknown, fallback: 1 | 2 | 3 = 2): 1 | 2 | 3 {
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) return fallback
  const rounded = Math.round(numeric)
  if (rounded <= 1) return 1
  if (rounded >= 3) return 3
  return 2
}

function normalizeProject(meta: MemoryCategoryMeta, rawProject: unknown): string | null {
  if (!meta.hasProject) return null
  const value = typeof rawProject === 'string' ? rawProject.trim() : ''
  if (value === '' || value === 'global' || value === '全局') {
    return meta.projectRequired === true ? '全局' : null
  }
  return value.slice(0, 80)
}

function todayStamp(ts = Date.now()): string {
  const date = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${String(date.getFullYear())}${pad(date.getMonth() + 1)}${pad(date.getDate())}`
}

function parseSourceLabel(editHistory: unknown, isCreate: boolean): string {
  const text = typeof editHistory === 'string' ? editHistory.trim() : ''
  if (text === '') return isCreate ? '会话沉淀' : '记忆更新'
  const parts = text.split(';').map(item => item.trim()).filter(Boolean)
  const last = parts.at(-1) ?? text
  if (/^user-create/iu.test(last)) return '手动新增'
  if (/^user-edit/iu.test(last)) return '手动编辑'
  if (/^jot-/iu.test(last)) return '对话即时记住'
  if (/^reflect-/iu.test(last)) return '对话复盘沉淀'
  if (/^dream-/iu.test(last)) return '自动整理归并'
  return isCreate ? '自动沉淀' : '自动更新'
}

function textCell(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return ''
}

function mapRow(meta: MemoryCategoryMeta, row: Record<string, unknown>): MemoryRecord {
  const rawProject = meta.hasProject && typeof row.project === 'string' ? row.project.trim() : ''
  const project = rawProject !== '' && rawProject !== '全局' ? rawProject : ''
  const createdAt = Number(row.created_at ?? 0)
  const updatedAt = Number(row.updated_at ?? createdAt)
  return {
    id: textCell(row.id),
    category: meta.key,
    title: typeof row.title === 'string' ? row.title : '',
    content: textCell(row.content),
    importance: normalizeImportance(row.importance, 1),
    keywords: parseKeywords(row.keywords),
    status: typeof row.status === 'string' ? row.status : 'active',
    project,
    goal: meta.hasGoal && typeof row.goal === 'string' ? row.goal : '',
    sourceSession: typeof row.source_session === 'string' ? row.source_session : '',
    hitCount: Number(row.hit_count ?? 0),
    createdAt,
    updatedAt,
    sourceLabel: parseSourceLabel(row.editHistory_infoFrom, createdAt === updatedAt),
  }
}

/**
 * Resolve the local `.dsh-meow/memory.db` path for a given `$DSH_HOME` (or explicit `DSH_MEMORY_DB_PATH`).
 * @param dshHome - `$DSH_HOME` root directory.
 * @param overridePath - optional explicit SQLite file path.
 * @returns absolute SQLite file path.
 */
export function resolveLocalMemoryDbPath(dshHome: string, overridePath?: string): string {
  if (overridePath !== undefined && overridePath.trim() !== '') return resolve(overridePath)
  const envPath = process.env.DSH_MEMORY_DB_PATH?.trim()
  if (envPath !== undefined && envPath !== '') return resolve(envPath)
  return join(dshHome, '.dsh-meow', 'memory.db')
}

/**
 * Local SQLite personal memory repository with zero cloud dependency.
 */
export class LocalMemoryStore {
  /** Absolute path to the local SQLite memory database file. */
  readonly dbPath: string

  /** @param dshHome - `$DSH_HOME` root directory. @param overridePath - optional SQLite path override. */
  constructor(dshHome: string, overridePath?: string) {
    this.dbPath = resolveLocalMemoryDbPath(dshHome, overridePath)
  }

  private open(createIfMissing: boolean): DatabaseSync | null {
    const exists = existsSync(this.dbPath)
    if (!exists && !createIfMissing) return null
    if (!exists) mkdirSync(dirname(this.dbPath), { recursive: true })
    const db = new DatabaseSync(this.dbPath)
    db.exec('PRAGMA busy_timeout = 5000;')
    if (createIfMissing) {
      db.exec('PRAGMA journal_mode = WAL;')
      for (const ddl of SCHEMA_DDL) db.exec(ddl)
    }
    return db
  }

  private existingTables(db: DatabaseSync): Set<string> {
    const rows = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name?: unknown }>
    return new Set(rows.map(row => textCell(row.name)))
  }

  /**
   * List memories matching optional category, project, and keyword filters.
   * @param options - filter criteria.
   * @returns aggregated counts, project roster, and matching records.
   */
  list(options: MemoryQueryOptions = {}): MemoryListResult {
    const counts: Record<MemoryCategoryKey, number> = {
      user: 0,
      soul: 0,
      rules: 0,
      fact: 0,
      project: 0,
      lesson: 0,
      topic: 0,
    }
    const db = this.open(false)
    if (db === null) {
      return {
        dbExists: false,
        dbPath: this.dbPath,
        total: 0,
        counts,
        projects: [],
        items: [],
      }
    }
    try {
      const tables = this.existingTables(db)
      const status = options.status ?? 'active'
      const allItems: MemoryRecord[] = []
      const projectSet = new Set<string>()
      for (const meta of MEMORY_CATEGORIES) {
        if (!tables.has(meta.key)) continue
        const sql = status === 'all'
          ? `SELECT * FROM "${meta.key}" ORDER BY updated_at DESC`
          : `SELECT * FROM "${meta.key}" WHERE status = ? ORDER BY updated_at DESC`
        const rows = (status === 'all'
          ? db.prepare(sql).all()
          : db.prepare(sql).all(status)) as Record<string, unknown>[]
        counts[meta.key] = rows.length
        for (const row of rows) {
          const mapped = mapRow(meta, row)
          if (mapped.project !== '') projectSet.add(mapped.project)
          allItems.push(mapped)
        }
      }

      const categoryFilter = options.category?.trim() ?? ''
      const projectFilter = options.project?.trim() ?? ''
      const queryLower = (options.query ?? '').trim().toLowerCase()
      const filtered = allItems.filter((item) => {
        if (categoryFilter !== '' && categoryFilter !== 'all' && item.category !== categoryFilter) return false
        if (projectFilter !== '' && projectFilter !== 'all') {
          if (projectFilter === 'global') {
            if (item.project !== '') return false
          } else if (item.project !== projectFilter) {
            return false
          }
        }
        if (queryLower !== '') {
          const haystack = `${item.title} ${item.content} ${item.project} ${item.goal} ${item.keywords.join(' ')}`.toLowerCase()
          if (!haystack.includes(queryLower)) return false
        }
        return true
      })
      filtered.sort((left, right) => (right.updatedAt - left.updatedAt) || (right.createdAt - left.createdAt))

      return {
        dbExists: true,
        dbPath: this.dbPath,
        total: allItems.length,
        counts,
        projects: [...projectSet].sort((left, right) => left.localeCompare(right, 'zh-CN')),
        items: filtered,
      }
    } finally {
      db.close()
    }
  }

  /**
   * Create a new memory record or update an existing record by `id`.
   * @param input - memory fields with optional existing `id` and `previousCategory`.
   * @returns persisted memory record.
   */
  save(input: MemoryWriteInput & { readonly id?: string; readonly previousCategory?: string }): MemoryRecord {
    const content = input.content.trim()
    if (content === '') throw new Error('记忆内容不能为空')
    if (!isCategoryKey(input.category)) throw new Error(`无效的记忆分类：${String(input.category)}`)
    const meta = CATEGORY_MAP.get(input.category)
    if (meta === undefined) throw new Error(`无效的记忆分类：${input.category}`)
    const title = input.title?.trim() ? input.title.trim() : null
    const importance = normalizeImportance(input.importance, 2)
    const keywords = JSON.stringify(parseKeywords(input.keywords))
    const project = normalizeProject(meta, input.project)
    const goal = meta.hasGoal ? (input.goal?.trim() ? input.goal.trim() : null) : null
    const now = Date.now()

    const db = this.open(true)
    if (db === null) throw new Error('无法打开本机记忆数据库')
    try {
      const existingId = input.id?.trim() ?? ''
      if (existingId === '') {
        const id = `manual-${now.toString(36)}-${randomBytes(6).toString('hex')}`
        const editHistory = `user-create-${todayStamp(now)}`
        const cols = ['id', 'title', 'content', 'importance', 'keywords', 'status', 'hit_count', 'created_at', 'updated_at', 'editHistory_infoFrom']
        const vals: Array<string | number | null> = [id, title, content, importance, keywords, 'active', 0, now, now, editHistory]
        if (meta.hasProject) {
          cols.push('project')
          vals.push(project)
        }
        if (meta.hasGoal) {
          cols.push('goal')
          vals.push(goal)
        }
        const placeholders = cols.map(() => '?').join(', ')
        db.prepare(`INSERT INTO "${meta.key}" (${cols.join(', ')}) VALUES (${placeholders})`).run(...vals)
        const row = db.prepare(`SELECT * FROM "${meta.key}" WHERE id = ?`).get(id) as Record<string, unknown>
        return mapRow(meta, row)
      }

      // Locate existing record across either previousCategory or all tables.
      const prevKey = input.previousCategory !== undefined && isCategoryKey(input.previousCategory)
        ? input.previousCategory
        : this.findCategoryForId(db, existingId)
      if (prevKey === undefined) throw new Error('待更新的记忆记录不存在')

      const existing = db.prepare(`SELECT * FROM "${prevKey}" WHERE id = ?`).get(existingId) as Record<string, unknown> | undefined
      if (existing === undefined) throw new Error('待更新的记忆记录不存在')
      const prevHistory = typeof existing.editHistory_infoFrom === 'string' ? existing.editHistory_infoFrom.trim() : ''
      const nextHistory = prevHistory === '' ? `user-edit-${todayStamp(now)}` : `${prevHistory}; user-edit-${todayStamp(now)}`

      if (prevKey === meta.key) {
        const sets = ['title = ?', 'content = ?', 'importance = ?', 'keywords = ?', 'updated_at = ?', 'editHistory_infoFrom = ?']
        const vals: Array<string | number | null> = [title, content, importance, keywords, now, nextHistory]
        if (meta.hasProject) {
          sets.push('project = ?')
          vals.push(project)
        }
        if (meta.hasGoal) {
          sets.push('goal = ?')
          vals.push(goal)
        }
        vals.push(existingId)
        db.prepare(`UPDATE "${meta.key}" SET ${sets.join(', ')} WHERE id = ?`).run(...vals)
      } else {
        const cols = ['id', 'title', 'content', 'importance', 'keywords', 'status', 'source_session', 'hit_count', 'created_at', 'updated_at', 'last_accessed_at', 'editHistory_infoFrom']
        const vals: Array<string | number | null> = [
          existingId,
          title,
          content,
          importance,
          keywords,
          typeof existing.status === 'string' ? existing.status : 'active',
          typeof existing.source_session === 'string' ? existing.source_session : null,
          Number(existing.hit_count ?? 0),
          Number(existing.created_at ?? now),
          now,
          typeof existing.last_accessed_at === 'number' ? existing.last_accessed_at : null,
          nextHistory,
        ]
        if (meta.hasProject) {
          cols.push('project')
          vals.push(project)
        }
        if (meta.hasGoal) {
          cols.push('goal')
          vals.push(goal)
        }
        const placeholders = cols.map(() => '?').join(', ')
        db.exec('BEGIN')
        try {
          db.prepare(`INSERT INTO "${meta.key}" (${cols.join(', ')}) VALUES (${placeholders})`).run(...vals)
          db.prepare(`DELETE FROM "${prevKey}" WHERE id = ?`).run(existingId)
          db.exec('COMMIT')
        } catch (error) {
          try { db.exec('ROLLBACK') } catch (_rollbackError: unknown) {
            // Preserve the original transaction error.
          }
          throw error
        }
      }
      const updated = db.prepare(`SELECT * FROM "${meta.key}" WHERE id = ?`).get(existingId) as Record<string, unknown>
      return mapRow(meta, updated)
    } finally {
      db.close()
    }
  }

  /**
   * Delete one memory record by id (optionally scoped to a known category).
   * @param id - memory record id.
   * @param category - optional category hint.
   * @returns deleted record identity.
   */
  remove(id: string, category?: string): { readonly ok: true; readonly id: string; readonly category: MemoryCategoryKey } {
    const cleanId = id.trim()
    if (cleanId === '') throw new Error('缺少记忆标识 id')
    const db = this.open(false)
    if (db === null) throw new Error('记忆数据库不存在')
    try {
      const targetCategory = category !== undefined && isCategoryKey(category)
        ? category
        : this.findCategoryForId(db, cleanId)
      if (targetCategory === undefined) throw new Error('记忆记录不存在')
      const result = db.prepare(`DELETE FROM "${targetCategory}" WHERE id = ?`).run(cleanId)
      if (Number(result.changes) === 0) throw new Error('记忆记录不存在')
      return { ok: true, id: cleanId, category: targetCategory }
    } finally {
      db.close()
    }
  }

  private findCategoryForId(db: DatabaseSync, id: string): MemoryCategoryKey | undefined {
    const tables = this.existingTables(db)
    for (const meta of MEMORY_CATEGORIES) {
      if (!tables.has(meta.key)) continue
      const hit = db.prepare(`SELECT id FROM "${meta.key}" WHERE id = ?`).get(id)
      if (hit !== undefined) return meta.key
    }
    return undefined
  }
}
