/** Pure-local SQLite `.dsh-meow/memory.db` CRUD unit tests with zero cloud dependencies. */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { LocalMemoryStore } from '../src/memory-store.ts'

const tempDirs: string[] = []
function makeTempHome(): string {
  const dir = mkdtempSync(join(tmpdir(), 'xiaoxin-memory-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe('LocalMemoryStore (.dsh-meow/memory.db)', () => {
  it('returns empty snapshot before the database exists and supports full CRUD + category migration', () => {
    const dshHome = makeTempHome()
    const store = new LocalMemoryStore(dshHome)

    const initial = store.list()
    expect(initial.dbExists).toBe(false)
    expect(initial.total).toBe(0)
    expect(initial.items).toEqual([])

    const fact = store.save({
      category: 'fact',
      title: '内网代理端口',
      content: '本地回环桥接默认监听 127.0.0.1:18935',
      importance: 3,
      keywords: ['回环桥', '18935'],
      project: 'xiaoxin-desktop',
    })
    expect(fact.id).toMatch(/^manual-/u)
    expect(fact.category).toBe('fact')
    expect(fact.sourceLabel).toBe('手动新增')

    const topic = store.save({
      category: 'topic',
      title: '季度报告',
      content: '每周五汇总进度',
      goal: '按时提交',
      project: 'work',
    })
    expect(topic.goal).toBe('按时提交')

    const all = store.list()
    expect(all.dbExists).toBe(true)
    expect(all.total).toBe(2)
    expect(all.counts.fact).toBe(1)
    expect(all.counts.topic).toBe(1)
    expect(all.projects).toEqual(['work', 'xiaoxin-desktop'])

    const searchHits = store.list({ query: '18935' })
    expect(searchHits.items).toHaveLength(1)
    expect(searchHits.items[0]!.id).toBe(fact.id)

    // Edit and migrate category from `fact` to `rules`
    const moved = store.save({
      id: fact.id,
      previousCategory: 'fact',
      category: 'rules',
      title: '回环端口硬性规则',
      content: '仅允许监听 127.0.0.1 回环地址',
      importance: 3,
      keywords: ['安全', '回环'],
      project: 'xiaoxin-desktop',
    })
    expect(moved.category).toBe('rules')
    expect(moved.sourceLabel).toBe('手动编辑')

    const afterMove = store.list()
    expect(afterMove.counts.fact).toBe(0)
    expect(afterMove.counts.rules).toBe(1)

    const removed = store.remove(fact.id)
    expect(removed).toEqual({ ok: true, id: fact.id, category: 'rules' })
    expect(store.list().total).toBe(1)
  })
})
