/** Settings -> Personal Memory section backed directly by local `.dsh-meow/memory.db`. */

import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import type { InjectFace } from '@deepseek-ai/dsh-client-ui-slots'
import type { SettingsSectionOwnerProps } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { MemoryCategoryKey, MemoryListResult, MemoryRecord } from '../types.ts'
import type { XiaoxinDesktopApi } from './api.ts'
import type { XiaoxinDesktopLocaleKey } from './locales.ts'
import styles from './XiaoxinSections.module.css'

/** Injected props supplied by the client plugin when mounting {@link MemorySection}. */
export interface MemorySectionInjected {
  readonly api: XiaoxinDesktopApi
  readonly t: (key: XiaoxinDesktopLocaleKey) => string
}

/** Combined owner and injected props for {@link MemorySection}. */
export type MemorySectionProps = Partial<SettingsSectionOwnerProps> & Partial<InjectFace<MemorySectionInjected>>

const CATEGORY_KEYS: readonly MemoryCategoryKey[] = ['user', 'soul', 'rules', 'fact', 'project', 'lesson', 'topic']

function categoryLabelKey(category: MemoryCategoryKey | 'all'): XiaoxinDesktopLocaleKey {
  if (category === 'all') return 'memory.catAll'
  if (category === 'user') return 'memory.catUser'
  if (category === 'soul') return 'memory.catSoul'
  if (category === 'rules') return 'memory.catRules'
  if (category === 'fact') return 'memory.catFact'
  if (category === 'project') return 'memory.catProject'
  if (category === 'lesson') return 'memory.catLesson'
  return 'memory.catTopic'
}

interface MemoryDraft {
  readonly id?: string
  readonly category: MemoryCategoryKey
  readonly title: string
  readonly content: string
  readonly keywords: string
  readonly project: string
  readonly goal: string
  readonly importance: number
}

function blankDraft(category: MemoryCategoryKey = 'fact'): MemoryDraft {
  return {
    category,
    title: '',
    content: '',
    keywords: '',
    project: '',
    goal: '',
    importance: 2,
  }
}

function recordToDraft(record: MemoryRecord): MemoryDraft {
  return {
    id: record.id,
    category: record.category,
    title: record.title,
    content: record.content,
    keywords: record.keywords.join(', '),
    project: record.project,
    goal: record.goal,
    importance: record.importance,
  }
}

/**
 * Render the pure-local Personal Memory settings section.
 * @param props - owner `close` callback and injected `api` + `t`.
 * @returns settings section element.
 */
export function MemorySection(props: MemorySectionProps) {
  if (props.api === undefined || props.t === undefined) return null
  return <MemorySectionInner api={props.api} t={props.t} />
}

function MemorySectionInner({ api, t }: MemorySectionInjected) {
  const [data, setData] = useState<MemoryListResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [category, setCategory] = useState<MemoryCategoryKey | 'all'>('all')
  const [query, setQuery] = useState('')
  const [draft, setDraft] = useState<MemoryDraft | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      const next = await api.listMemories({
        ...(category === 'all' ? {} : { category }),
        ...(query.trim() === '' ? {} : { query: query.trim() }),
      })
      setData(next)
    } catch {
      setNotice({ kind: 'err', text: t('common.requestFailed') })
    } finally {
      setLoading(false)
    }
  }, [api, category, query, t])

  useEffect(() => {
    void refresh()
  }, [refresh])

  async function handleSave(event: FormEvent) {
    event.preventDefault()
    if (draft === null) return
    if (draft.content.trim() === '') {
      setNotice({ kind: 'err', text: t('memory.errContentRequired') })
      return
    }
    setBusy(true)
    setNotice(null)
    try {
      const res = await api.saveMemory({
        ...(draft.id === undefined ? {} : { id: draft.id }),
        category: draft.category,
        title: draft.title.trim(),
        content: draft.content.trim(),
        importance: draft.importance,
        keywords: draft.keywords.split(/[,，、]+/u).map(item => item.trim()).filter(Boolean),
        project: draft.project.trim(),
        goal: draft.goal.trim(),
      })
      if (res.ok) {
        setDraft(null)
        setNotice({ kind: 'ok', text: t('common.saved') })
        await refresh()
      } else {
        setNotice({ kind: 'err', text: res.error ?? t('common.requestFailed') })
      }
    } catch {
      setNotice({ kind: 'err', text: t('common.requestFailed') })
    } finally {
      setBusy(false)
    }
  }

  async function handleDelete(id: string) {
    setBusy(true)
    setNotice(null)
    try {
      const res = await api.deleteMemory(id)
      if (res.ok) {
        setNotice({ kind: 'ok', text: t('common.saved') })
        await refresh()
      } else {
        setNotice({ kind: 'err', text: res.error ?? t('common.requestFailed') })
      }
    } catch {
      setNotice({ kind: 'err', text: t('common.requestFailed') })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className={styles.page}>
      <header className={styles.header}>
        <h2 className={styles.title}>{t('memory.title')}</h2>
        <p className={styles.subtitle}>{t('memory.subtitle')}</p>
      </header>

      {notice !== null && (
        <div role={notice.kind === 'err' ? 'alert' : 'status'} className={notice.kind === 'ok' ? styles.statusOk : styles.statusErr}>
          {notice.text}
        </div>
      )}

      <div className={styles.card}>
        <div className={styles.cardHeader}>
          <div className={styles.metaRow}>
            <span>{t('memory.dbPathLabel')}: <code className={styles.mono}>{data?.dbPath ?? ''}</code></span>
          </div>
          <div className={styles.actionsBar}>
            <button type="button" className={styles.button} disabled={busy} onClick={() => { void refresh() }}>
              {t('common.refresh')}
            </button>
            <button
              type="button"
              className={styles.buttonPrimary}
              disabled={busy}
              onClick={() => { setDraft(blankDraft(category === 'all' ? 'fact' : category)) }}
            >
              {t('memory.newButton')}
            </button>
          </div>
        </div>

        <div className={styles.tabs}>
          {(['all', ...CATEGORY_KEYS] as const).map(item => (
            <button
              key={item}
              type="button"
              className={category === item ? styles.tabActive : styles.tab}
              onClick={() => { setCategory(item) }}
            >
              {t(categoryLabelKey(item))}
            </button>
          ))}
        </div>

        <input
          className={styles.input}
          type="search"
          placeholder={t('memory.searchPlaceholder')}
          value={query}
          onChange={(event) => { setQuery(event.target.value) }}
        />

        {draft !== null && (
          <form className={styles.form} onSubmit={(event) => { void handleSave(event) }}>
            <div className={styles.grid2}>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>{t('memory.fieldCategory')}</span>
                <select
                  className={styles.select}
                  value={draft.category}
                  onChange={(event) => { setDraft({ ...draft, category: event.target.value as MemoryCategoryKey }) }}
                >
                  {CATEGORY_KEYS.map(item => (
                    <option key={item} value={item}>{t(categoryLabelKey(item))}</option>
                  ))}
                </select>
              </label>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>{t('memory.fieldTitle')}</span>
                <input
                  className={styles.input}
                  type="text"
                  value={draft.title}
                  onChange={(event) => { setDraft({ ...draft, title: event.target.value }) }}
                />
              </label>
            </div>

            <label className={styles.field}>
              <span className={styles.fieldLabel}>{t('memory.fieldContent')}</span>
              <textarea
                className={styles.textarea}
                value={draft.content}
                onChange={(event) => { setDraft({ ...draft, content: event.target.value }) }}
              />
            </label>

            <div className={styles.grid2}>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>{t('memory.fieldKeywords')}</span>
                <input
                  className={styles.input}
                  type="text"
                  value={draft.keywords}
                  onChange={(event) => { setDraft({ ...draft, keywords: event.target.value }) }}
                />
              </label>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>{t('memory.fieldProject')}</span>
                <input
                  className={styles.input}
                  type="text"
                  value={draft.project}
                  onChange={(event) => { setDraft({ ...draft, project: event.target.value }) }}
                />
              </label>
            </div>

            {draft.category === 'topic' && (
              <label className={styles.field}>
                <span className={styles.fieldLabel}>{t('memory.fieldGoal')}</span>
                <input
                  className={styles.input}
                  type="text"
                  value={draft.goal}
                  onChange={(event) => { setDraft({ ...draft, goal: event.target.value }) }}
                />
              </label>
            )}

            <div className={styles.actionsBar}>
              <button type="submit" className={styles.buttonPrimary} disabled={busy}>
                {busy ? t('common.saving') : t('common.save')}
              </button>
              <button type="button" className={styles.button} disabled={busy} onClick={() => { setDraft(null) }}>
                {t('common.cancel')}
              </button>
            </div>
          </form>
        )}

        {loading && data === null ? (
          <p className={styles.empty}>{t('common.loading')}</p>
        ) : data === null || data.items.length === 0 ? (
          <p className={styles.empty}>{t('memory.empty')}</p>
        ) : (
          <div className={styles.list}>
            {data.items.map(record => (
              <div key={record.id} className={styles.row}>
                <div className={styles.rowMain}>
                  <div className={styles.rowTitle}>
                    <span className={`${styles.badge} ${styles.badgeAccent}`}>{t(categoryLabelKey(record.category))}</span>
                    {record.title !== '' && <span>{record.title}</span>}
                    {record.project !== '' && <span className={styles.badge}>{record.project}</span>}
                  </div>
                  <div>{record.content}</div>
                  {record.keywords.length > 0 && (
                    <div className={styles.metaRow}>
                      {record.keywords.map(kw => <span key={kw} className={styles.badge}>{kw}</span>)}
                    </div>
                  )}
                </div>
                <div className={styles.rowActions}>
                  <button type="button" className={styles.button} disabled={busy} onClick={() => { setDraft(recordToDraft(record)) }}>
                    {t('common.edit')}
                  </button>
                  <button type="button" className={styles.buttonDanger} disabled={busy} onClick={() => { void handleDelete(record.id) }}>
                    {t('common.delete')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
