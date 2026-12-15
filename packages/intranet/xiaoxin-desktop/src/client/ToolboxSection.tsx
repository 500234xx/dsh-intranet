/** Settings -> Dual-Source Desktop Toolbox section (offline local + optional Web hub catalog). */

import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import type { InjectFace } from '@deepseek-ai/dsh-client-ui-slots'
import type { SettingsSectionOwnerProps } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { LocalMcpServerSpec, ToolboxSnapshot } from '../types.ts'
import type { XiaoxinDesktopApi } from './api.ts'
import type { XiaoxinDesktopLocaleKey } from './locales.ts'
import styles from './XiaoxinSections.module.css'

/** Injected props supplied by the client plugin when mounting {@link ToolboxSection}. */
export interface ToolboxSectionInjected {
  readonly api: XiaoxinDesktopApi
  readonly t: (key: XiaoxinDesktopLocaleKey) => string
  readonly onOpenPluginManager?: () => void
}

/** Combined owner and injected props for {@link ToolboxSection}. */
export type ToolboxSectionProps = Partial<SettingsSectionOwnerProps> & Partial<InjectFace<ToolboxSectionInjected>>

type ToolboxTab = 'bundled' | 'skills' | 'mcp' | 'presets' | 'plugins' | 'cloud'

interface McpRowDraft {
  readonly rowKey: string
  readonly name: string
  readonly transport: 'stdio' | 'streamable-http' | 'sse'
  readonly target: string
  readonly argsText: string
  readonly disabled: boolean
  readonly cwd?: string
  readonly env?: Readonly<Record<string, string>>
  readonly headers?: Readonly<Record<string, string>>
}

let nextMcpRowSeq = 0

function specsToRows(map: Readonly<Record<string, LocalMcpServerSpec>>): McpRowDraft[] {
  return Object.entries(map).map(([name, spec]) => {
    const transport: McpRowDraft['transport'] = spec.transport === 'sse'
      ? 'sse'
      : spec.transport === 'streamable-http' || (spec.transport === undefined && Boolean(spec.url))
        ? 'streamable-http'
        : 'stdio'
    return {
      rowKey: `mcp-${name}-${String(nextMcpRowSeq++)}`,
      name,
      transport,
      target: transport === 'stdio' ? (spec.command ?? '') : (spec.url ?? ''),
      argsText: (spec.args ?? []).join(' '),
      disabled: spec.disabled === true,
      ...(spec.cwd === undefined ? {} : { cwd: spec.cwd }),
      ...(spec.env === undefined ? {} : { env: spec.env }),
      ...(spec.headers === undefined ? {} : { headers: spec.headers }),
    }
  })
}

/**
 * Render the Dual-Source Desktop Toolbox settings page or top-level panel body.
 * @param props - owner `close` callback and injected `api` + `t`.
 * @returns toolbox section element.
 */
export function ToolboxSection(props: ToolboxSectionProps) {
  if (props.api === undefined || props.t === undefined) return null
  return (
    <ToolboxSectionInner
      api={props.api}
      t={props.t}
      {...(props.close === undefined ? {} : { close: props.close })}
      {...(props.onOpenPluginManager === undefined ? {} : { onOpenPluginManager: props.onOpenPluginManager })}
    />
  )
}

function ToolboxSectionInner({ api, t, close, onOpenPluginManager }: ToolboxSectionInjected & { readonly close?: () => void }) {
  const [tab, setTab] = useState<ToolboxTab>('bundled')
  const [snapshot, setSnapshot] = useState<ToolboxSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  const [skillId, setSkillId] = useState('')
  const [skillContent, setSkillContent] = useState('')

  const [mcpRows, setMcpRows] = useState<McpRowDraft[]>([])

  const [presetId, setPresetId] = useState('')
  const [presetTitle, setPresetTitle] = useState('')
  const [presetDesc, setPresetDesc] = useState('')
  const [presetPrompt, setPresetPrompt] = useState('')

  const [pluginPath, setPluginPath] = useState('')

  const applySnapshot = useCallback((next: ToolboxSnapshot) => {
    setSnapshot(next)
    setMcpRows(specsToRows(next.mcpServers))
  }, [])

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      applySnapshot(await api.getToolbox())
    } catch {
      setNotice({ kind: 'err', text: t('common.requestFailed') })
    } finally {
      setLoading(false)
    }
  }, [api, applySnapshot, t])

  useEffect(() => {
    void refresh()
  }, [refresh])

  async function handleImportSkill(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setNotice(null)
    try {
      const res = await api.importSkill({ id: skillId.trim(), content: skillContent })
      if (res.ok && res.snapshot !== undefined) {
        applySnapshot(res.snapshot)
        setSkillId('')
        setSkillContent('')
        setNotice({ kind: 'ok', text: t('common.saved') })
      } else {
        setNotice({ kind: 'err', text: res.error ?? t('common.requestFailed') })
      }
    } catch {
      setNotice({ kind: 'err', text: t('common.requestFailed') })
    } finally {
      setBusy(false)
    }
  }

  async function handleDeleteSkill(id: string) {
    setBusy(true)
    setNotice(null)
    try {
      const res = await api.deleteSkill(id)
      if (res.ok && res.snapshot !== undefined) {
        applySnapshot(res.snapshot)
        setNotice({ kind: 'ok', text: t('common.saved') })
      } else {
        setNotice({ kind: 'err', text: res.error ?? t('common.requestFailed') })
      }
    } catch {
      setNotice({ kind: 'err', text: t('common.requestFailed') })
    } finally {
      setBusy(false)
    }
  }

  async function handleSaveMcp(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setNotice(null)
    try {
      const payload: Record<string, LocalMcpServerSpec> = {}
      for (const row of mcpRows) {
        const cleanName = row.name.trim()
        if (cleanName === '') continue
        if (row.transport === 'stdio') {
          const args = row.argsText.trim() === '' ? [] : row.argsText.trim().split(/\s+/u)
          payload[cleanName] = {
            transport: 'stdio',
            command: row.target.trim(),
            args,
            ...(row.cwd === undefined ? {} : { cwd: row.cwd }),
            ...(row.env === undefined ? {} : { env: row.env }),
            ...(row.disabled ? { disabled: true } : {}),
          }
        } else {
          payload[cleanName] = {
            transport: 'streamable-http',
            url: row.target.trim(),
            ...(row.headers === undefined ? {} : { headers: row.headers }),
            ...(row.disabled ? { disabled: true } : {}),
          }
        }
      }
      const res = await api.saveMcpServers(payload)
      if (res.ok && res.snapshot !== undefined) {
        applySnapshot(res.snapshot)
        setNotice({ kind: 'ok', text: t('common.saved') })
      } else {
        setNotice({ kind: 'err', text: res.error ?? t('common.requestFailed') })
      }
    } catch {
      setNotice({ kind: 'err', text: t('common.requestFailed') })
    } finally {
      setBusy(false)
    }
  }

  async function handleSavePreset(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setNotice(null)
    try {
      const res = await api.saveCustomPreset({
        id: presetId.trim(),
        title: presetTitle.trim(),
        description: presetDesc.trim(),
        systemPrompt: presetPrompt,
        skills: [],
      })
      if (res.ok && res.snapshot !== undefined) {
        applySnapshot(res.snapshot)
        setPresetId('')
        setPresetTitle('')
        setPresetDesc('')
        setPresetPrompt('')
        setNotice({ kind: 'ok', text: t('common.saved') })
      } else {
        setNotice({ kind: 'err', text: res.error ?? t('common.requestFailed') })
      }
    } catch {
      setNotice({ kind: 'err', text: t('common.requestFailed') })
    } finally {
      setBusy(false)
    }
  }

  async function handleDeletePreset(id: string) {
    setBusy(true)
    setNotice(null)
    try {
      const res = await api.deleteCustomPreset(id)
      if (res.ok && res.snapshot !== undefined) {
        applySnapshot(res.snapshot)
        setNotice({ kind: 'ok', text: t('common.saved') })
      } else {
        setNotice({ kind: 'err', text: res.error ?? t('common.requestFailed') })
      }
    } catch {
      setNotice({ kind: 'err', text: t('common.requestFailed') })
    } finally {
      setBusy(false)
    }
  }

  async function handleInstallPlugin(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setNotice(null)
    try {
      const res = await api.installPlugin(pluginPath.trim())
      if (res.ok) {
        setPluginPath('')
        await refresh()
        setNotice({ kind: 'ok', text: t('common.saved') })
      } else {
        setNotice({ kind: 'err', text: res.error ?? t('common.requestFailed') })
      }
    } catch {
      setNotice({ kind: 'err', text: t('common.requestFailed') })
    } finally {
      setBusy(false)
    }
  }

  async function handleToggleBundledPlugin(npmName: string, enabled: boolean) {
    setBusy(true)
    setNotice(null)
    try {
      const res = await api.toggleBundledPlugin(npmName, enabled)
      if (res.ok && res.snapshot !== undefined) {
        applySnapshot(res.snapshot)
        setNotice({ kind: 'ok', text: t('toolbox.bundledToggleSaved') })
      } else {
        setNotice({ kind: 'err', text: res.error ?? t('common.requestFailed') })
      }
    } catch {
      setNotice({ kind: 'err', text: t('common.requestFailed') })
    } finally {
      setBusy(false)
    }
  }

  async function handleMountHubMcp(serviceId: string) {
    setBusy(true)
    setNotice(null)
    const previousCatalog = snapshot?.cloudCatalog ?? []
    try {
      const res = await api.mountHubMcp(serviceId)
      if (res.ok && res.snapshot !== undefined) {
        const fallbackSnapshot: ToolboxSnapshot = {
          ...res.snapshot,
          cloudCatalog: previousCatalog.map(item => (
            item.id === serviceId ? { ...item, mcpMounted: true } : item
          )),
        }
        const refreshed = await api.pullHubCatalog().catch(() => fallbackSnapshot)
        applySnapshot(refreshed)
        setNotice({ kind: 'ok', text: t('toolbox.cloudMcpMountedNotice') })
      } else {
        setNotice({ kind: 'err', text: res.error ?? t('common.requestFailed') })
      }
    } catch {
      setNotice({ kind: 'err', text: t('common.requestFailed') })
    } finally {
      setBusy(false)
    }
  }

  async function handlePullCatalog() {
    setBusy(true)
    setNotice(null)
    try {
      applySnapshot(await api.pullHubCatalog())
    } catch {
      setNotice({ kind: 'err', text: t('common.requestFailed') })
    } finally {
      setBusy(false)
    }
  }

  function handleSelectCloudTab() {
    setTab('cloud')
    if (snapshot !== null && snapshot.cloudHubConnected && snapshot.cloudCatalog.length === 0 && !busy) {
      void handlePullCatalog()
    }
  }

  function handleOpenPluginManager() {
    close?.()
    onOpenPluginManager?.()
  }

  return (
    <section className={styles.page}>
      <header className={styles.header}>
        <h2 className={styles.title}>{t('toolbox.title')}</h2>
        <p className={styles.subtitle}>{t('toolbox.subtitle')}</p>
      </header>

      {notice !== null && (
        <div role={notice.kind === 'err' ? 'alert' : 'status'} className={notice.kind === 'ok' ? styles.statusOk : styles.statusErr}>
          {notice.text}
        </div>
      )}

      <div className={styles.tabs}>
        <button type="button" className={tab === 'bundled' ? styles.tabActive : styles.tab} onClick={() => { setTab('bundled') }}>
          {t('toolbox.tabBundled')}
        </button>
        <button type="button" className={tab === 'skills' ? styles.tabActive : styles.tab} onClick={() => { setTab('skills') }}>
          {t('toolbox.tabSkills')}
        </button>
        <button type="button" className={tab === 'mcp' ? styles.tabActive : styles.tab} onClick={() => { setTab('mcp') }}>
          {t('toolbox.tabMcp')}
        </button>
        <button type="button" className={tab === 'presets' ? styles.tabActive : styles.tab} onClick={() => { setTab('presets') }}>
          {t('toolbox.tabPresets')}
        </button>
        <button type="button" className={tab === 'plugins' ? styles.tabActive : styles.tab} onClick={() => { setTab('plugins') }}>
          {t('toolbox.tabPlugins')}
        </button>
        <button type="button" className={tab === 'cloud' ? styles.tabActive : styles.tab} onClick={handleSelectCloudTab}>
          {t('toolbox.tabCloud')}
        </button>
      </div>

      {tab === 'bundled' && (
        <div className={styles.card}>
          <div className={styles.cardHeader}>
            <span className={styles.subtitle}>{t('toolbox.bundledHint')}</span>
            {onOpenPluginManager !== undefined && (
              <button type="button" className={styles.button} onClick={handleOpenPluginManager}>
                {t('toolbox.openPluginManager')}
              </button>
            )}
          </div>
          {loading && snapshot === null ? (
            <p className={styles.empty}>{t('common.loading')}</p>
          ) : (
            <div className={styles.list}>
              {(snapshot?.bundledPlugins ?? []).map(plugin => (
                <div key={plugin.npmName} className={styles.row}>
                  <div className={styles.rowMain}>
                    <div className={styles.rowTitle}>
                      <span>{plugin.title}</span>
                      <span className={styles.badge}>
                        {plugin.source === 'official'
                          ? t('toolbox.bundledSourceOfficial')
                          : t('toolbox.bundledSourceCommunity')}
                      </span>
                      <code className={styles.mono}>{plugin.version}</code>
                      {plugin.enabled ? (
                        <span className={`${styles.badge} ${styles.badgeAccent}`}>{t('common.enabled')}</span>
                      ) : plugin.installed ? (
                        <span className={styles.badge}>{t('common.disabled')}</span>
                      ) : (
                        <span className={styles.badge}>{t('toolbox.bundledNotInstalled')}</span>
                      )}
                    </div>
                    {plugin.description !== '' && <div className={styles.subtitle}>{plugin.description}</div>}
                    <div className={styles.metaRow}>
                      <code className={styles.mono}>{plugin.npmName}</code>
                    </div>
                  </div>
                  <div className={styles.rowActions}>
                    <button
                      type="button"
                      className={plugin.enabled ? styles.button : styles.buttonPrimary}
                      disabled={busy || (!plugin.enabled && !plugin.installed)}
                      onClick={() => { void handleToggleBundledPlugin(plugin.npmName, !plugin.enabled) }}
                    >
                      {plugin.enabled ? t('toolbox.bundledDisableButton') : t('toolbox.bundledEnableButton')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'skills' && (
        <div className={styles.card}>
          <div className={styles.metaRow}>
            <span>{t('toolbox.skillsDirLabel')}: <code className={styles.mono}>{snapshot?.skillsDir ?? ''}</code></span>
          </div>

          <form className={styles.form} onSubmit={(event) => { void handleImportSkill(event) }}>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>{t('toolbox.skillIdLabel')}</span>
              <input
                className={styles.input}
                type="text"
                placeholder={t('toolbox.skillIdPlaceholder')}
                value={skillId}
                onChange={(event) => { setSkillId(event.target.value) }}
              />
            </label>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>{t('toolbox.skillContentLabel')}</span>
              <textarea
                className={styles.textarea}
                placeholder={t('toolbox.skillContentPlaceholder')}
                value={skillContent}
                onChange={(event) => { setSkillContent(event.target.value) }}
              />
            </label>
            <div className={styles.actionsBar}>
              <button type="submit" className={styles.buttonPrimary} disabled={busy}>
                {t('toolbox.skillImportButton')}
              </button>
            </div>
          </form>

          {loading && snapshot === null ? (
            <p className={styles.empty}>{t('common.loading')}</p>
          ) : snapshot === null || snapshot.skills.length === 0 ? (
            <p className={styles.empty}>{t('toolbox.skillsEmpty')}</p>
          ) : (
            <div className={styles.list}>
              {snapshot.skills.map(skill => (
                <div key={skill.id} className={styles.row}>
                  <div className={styles.rowMain}>
                    <div className={styles.rowTitle}>
                      <code className={styles.mono}>{skill.id}</code>
                      {skill.builtin && <span className={`${styles.badge} ${styles.badgeAccent}`}>{t('toolbox.builtinTag')}</span>}
                    </div>
                    {skill.description !== '' && <div className={styles.subtitle}>{skill.description}</div>}
                  </div>
                  <div className={styles.rowActions}>
                    <button type="button" className={styles.buttonDanger} disabled={busy} onClick={() => { void handleDeleteSkill(skill.id) }}>
                      {t('common.delete')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'mcp' && (
        <form className={styles.card} onSubmit={(event) => { void handleSaveMcp(event) }}>
          <div className={styles.actionsBar}>
            <button
              type="button"
              className={styles.button}
              disabled={busy}
              onClick={() => {
                setMcpRows([
                  ...mcpRows,
                  { rowKey: `mcp-new-${String(nextMcpRowSeq++)}`, name: '', transport: 'stdio', target: '', argsText: '', disabled: false },
                ])
              }}
            >
              {t('toolbox.mcpAddRow')}
            </button>
            <button type="submit" className={styles.buttonPrimary} disabled={busy}>
              {t('toolbox.mcpSaveButton')}
            </button>
          </div>

          {mcpRows.length === 0 ? (
            <p className={styles.empty}>{t('toolbox.mcpEmpty')}</p>
          ) : (
            <div className={styles.list}>
              {mcpRows.map((row, index) => (
                <div key={row.rowKey} className={styles.form}>
                  <div className={styles.grid2}>
                    <input
                      className={styles.input}
                      type="text"
                      placeholder={t('toolbox.mcpNamePlaceholder')}
                      value={row.name}
                      onChange={(event) => {
                        setMcpRows(mcpRows.map((item, i) => i === index ? { ...item, name: event.target.value } : item))
                      }}
                    />
                    <select
                      className={styles.select}
                      value={row.transport}
                      onChange={(event) => {
                        setMcpRows(mcpRows.map((item, i) => i === index
                          ? { ...item, transport: event.target.value as McpRowDraft['transport'] }
                          : item))
                      }}
                    >
                      <option value="stdio">{t('toolbox.mcpTransportStdio')}</option>
                      <option value="streamable-http">{t('toolbox.mcpTransportHttp')}</option>
                      <option value="sse">{t('toolbox.mcpTransportSse')}</option>
                    </select>
                  </div>
                  <div className={styles.grid2}>
                    <input
                      className={styles.input}
                      type="text"
                      placeholder={t('toolbox.mcpCommandPlaceholder')}
                      value={row.target}
                      onChange={(event) => {
                        setMcpRows(mcpRows.map((item, i) => i === index ? { ...item, target: event.target.value } : item))
                      }}
                    />
                    {row.transport === 'stdio' && (
                      <input
                        className={styles.input}
                        type="text"
                        placeholder={t('toolbox.mcpArgsPlaceholder')}
                        value={row.argsText}
                        onChange={(event) => {
                          setMcpRows(mcpRows.map((item, i) => i === index ? { ...item, argsText: event.target.value } : item))
                        }}
                      />
                    )}
                  </div>
                  <div className={styles.actionsBar}>
                    <button
                      type="button"
                      className={styles.buttonDanger}
                      disabled={busy}
                      onClick={() => { setMcpRows(mcpRows.filter((_, i) => i !== index)) }}
                    >
                      {t('common.delete')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </form>
      )}

      {tab === 'presets' && (
        <div className={styles.card}>
          <form className={styles.form} onSubmit={(event) => { void handleSavePreset(event) }}>
            <div className={styles.grid2}>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>{t('toolbox.presetIdLabel')}</span>
                <input
                  className={styles.input}
                  type="text"
                  value={presetId}
                  onChange={(event) => { setPresetId(event.target.value) }}
                />
              </label>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>{t('toolbox.presetTitleLabel')}</span>
                <input
                  className={styles.input}
                  type="text"
                  value={presetTitle}
                  onChange={(event) => { setPresetTitle(event.target.value) }}
                />
              </label>
            </div>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>{t('toolbox.presetDescLabel')}</span>
              <input
                className={styles.input}
                type="text"
                value={presetDesc}
                onChange={(event) => { setPresetDesc(event.target.value) }}
              />
            </label>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>{t('toolbox.presetPromptLabel')}</span>
              <textarea
                className={styles.textarea}
                value={presetPrompt}
                onChange={(event) => { setPresetPrompt(event.target.value) }}
              />
            </label>
            <div className={styles.actionsBar}>
              <button type="submit" className={styles.buttonPrimary} disabled={busy}>
                {t('toolbox.presetSaveButton')}
              </button>
            </div>
          </form>

          {loading && snapshot === null ? (
            <p className={styles.empty}>{t('common.loading')}</p>
          ) : snapshot === null || snapshot.customPresets.length === 0 ? (
            <p className={styles.empty}>{t('toolbox.presetsEmpty')}</p>
          ) : (
            <div className={styles.list}>
              {snapshot.customPresets.map(preset => (
                <div key={preset.id} className={styles.row}>
                  <div className={styles.rowMain}>
                    <div className={styles.rowTitle}>
                      <span>{preset.title}</span>
                      <code className={styles.mono}>{preset.id}</code>
                    </div>
                    {preset.description !== '' && <div className={styles.subtitle}>{preset.description}</div>}
                  </div>
                  <div className={styles.rowActions}>
                    <button type="button" className={styles.buttonDanger} disabled={busy} onClick={() => { void handleDeletePreset(preset.id) }}>
                      {t('common.delete')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'plugins' && (
        <form className={styles.card} onSubmit={(event) => { void handleInstallPlugin(event) }}>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>{t('toolbox.pluginPathLabel')}</span>
            <input
              className={styles.input}
              type="text"
              placeholder={t('toolbox.pluginPathPlaceholder')}
              value={pluginPath}
              onChange={(event) => { setPluginPath(event.target.value) }}
            />
          </label>
          <div className={styles.actionsBar}>
            <button type="submit" className={styles.buttonPrimary} disabled={busy}>
              {t('toolbox.pluginInstallButton')}
            </button>
          </div>
        </form>
      )}

      {tab === 'cloud' && (
        <div className={styles.card}>
          {snapshot === null || !snapshot.cloudHubConnected ? (
            <p className={styles.empty}>{t('toolbox.cloudDisconnected')}</p>
          ) : (
            <>
              <div className={styles.actionsBar}>
                <button type="button" className={styles.buttonPrimary} disabled={busy} onClick={() => { void handlePullCatalog() }}>
                  {t('toolbox.cloudRefreshButton')}
                </button>
                <button type="button" className={styles.button} disabled={busy} onClick={() => { void handleMountHubMcp('combo') }}>
                  {t('toolbox.cloudMountComboButton')}
                </button>
              </div>
              {snapshot.cloudCatalogMessage !== undefined && (
                <div role="alert" className={styles.statusErr}>{snapshot.cloudCatalogMessage}</div>
              )}
              {snapshot.cloudCatalog.length === 0 ? (
                <p className={styles.empty}>{t('toolbox.cloudEmpty')}</p>
              ) : (
                <div className={styles.list}>
                  {snapshot.cloudCatalog.map(item => (
                    <div key={item.id} className={styles.row}>
                      <div className={styles.rowMain}>
                        <div className={styles.rowTitle}>
                          <span>{item.title}</span>
                          <span className={styles.badge}>{item.category ?? item.kind}</span>
                          {item.status !== undefined && <span className={styles.badge}>{item.status}</span>}
                          <code className={styles.mono}>{item.version}</code>
                          {item.mcpMounted === true && (
                            <span className={`${styles.badge} ${styles.badgeAccent}`}>{t('toolbox.cloudMcpMountedBadge')}</span>
                          )}
                        </div>
                        {item.description !== '' && <div className={styles.subtitle}>{item.description}</div>}
                        {item.mcpTools !== undefined && item.mcpTools.length > 0 && (
                          <div className={styles.metaRow}>
                            <code className={styles.mono}>{item.mcpTools.join(', ')}</code>
                          </div>
                        )}
                      </div>
                      {item.kind === 'mcp' && (
                        <div className={styles.rowActions}>
                          <button
                            type="button"
                            className={item.mcpMounted === true ? styles.button : styles.buttonPrimary}
                            disabled={busy}
                            onClick={() => { void handleMountHubMcp(item.id) }}
                          >
                            {item.mcpMounted === true ? t('toolbox.cloudMcpMountedBadge') : t('toolbox.cloudMountMcpButton')}
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  )
}
