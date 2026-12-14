/** Settings -> Intranet Models & Services section for Xiaoxin Desktop. */

import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import type { InjectFace } from '@deepseek-ai/dsh-client-ui-slots'
import type { SettingsSectionOwnerProps } from '@deepseek-ai/dsh-client-ui-settings/client'
import type {
  IntranetAuthMode,
  IntranetEndpointUrlMode,
  IntranetModelNode,
  IntranetModelProtocol,
  ProbeResult,
  StandaloneServicesConfig,
  XiaoxinConfigSnapshot,
} from '../types.ts'
import type { XiaoxinDesktopApi } from './api.ts'
import type { XiaoxinDesktopLocaleKey } from './locales.ts'
import styles from './XiaoxinSections.module.css'

/** Injected props supplied by the client plugin when mounting {@link IntranetModelsSection}. */
export interface IntranetModelsSectionInjected {
  readonly api: XiaoxinDesktopApi
  readonly t: (key: XiaoxinDesktopLocaleKey) => string
}

/** Combined owner and injected props for {@link IntranetModelsSection}. */
export type IntranetModelsSectionProps = Partial<SettingsSectionOwnerProps> & Partial<InjectFace<IntranetModelsSectionInjected>>

interface ModelDraft {
  readonly id?: string
  readonly displayName: string
  readonly modelId: string
  readonly protocol: IntranetModelProtocol
  readonly urlMode: IntranetEndpointUrlMode
  readonly endpointUrl: string
  readonly authMode: IntranetAuthMode
  readonly authHeaderName: string
  readonly apiKey: string
  readonly clearApiKey: boolean
  readonly extraBodyText: string
  readonly setAsDefault: boolean
}

interface ServiceDraft {
  readonly enabled: boolean
  readonly baseUrl: string
  readonly authMode: IntranetAuthMode
  readonly authHeaderName: string
  readonly apiKey: string
  readonly hasApiKey: boolean
}

const SERVICE_KINDS = ['ocr', 'speech', 'doc', 'kb'] as const
type ServiceKind = (typeof SERVICE_KINDS)[number]

function blankModelDraft(): ModelDraft {
  return {
    displayName: '',
    modelId: '',
    protocol: 'openai-completions',
    urlMode: 'base',
    endpointUrl: '',
    authMode: 'verbatim',
    authHeaderName: '',
    apiKey: '',
    clearApiKey: false,
    extraBodyText: '',
    setAsDefault: true,
  }
}

function modelToDraft(node: IntranetModelNode): ModelDraft {
  return {
    id: node.id,
    displayName: node.displayName,
    modelId: node.modelId,
    protocol: node.protocol,
    urlMode: node.urlMode,
    endpointUrl: node.endpointUrl,
    authMode: node.authMode,
    authHeaderName: node.authHeaderName ?? '',
    apiKey: '',
    clearApiKey: false,
    extraBodyText: node.extraBody === undefined ? '' : JSON.stringify(node.extraBody),
    setAsDefault: false,
  }
}

function buildServiceDrafts(services: StandaloneServicesConfig): Record<ServiceKind, ServiceDraft> {
  const map = {} as Record<ServiceKind, ServiceDraft>
  for (const kind of SERVICE_KINDS) {
    const current = services[kind]
    map[kind] = {
      enabled: current?.enabled === true,
      baseUrl: current?.baseUrl ?? '',
      authMode: current?.authMode ?? 'verbatim',
      authHeaderName: current?.authHeaderName ?? '',
      apiKey: '',
      hasApiKey: current?.hasApiKey === true,
    }
  }
  return map
}

function serviceLabelKey(kind: ServiceKind): XiaoxinDesktopLocaleKey {
  if (kind === 'ocr') return 'services.ocrLabel'
  if (kind === 'speech') return 'services.speechLabel'
  if (kind === 'doc') return 'services.docLabel'
  return 'services.kbLabel'
}

/**
 * Render the Intranet Models & Services settings page.
 * Coexists alongside upstream `Settings -> Models` without disabling native providers.
 * @param props - owner `close` callback and injected `api` + `t`.
 * @returns settings section element.
 */
export function IntranetModelsSection(props: IntranetModelsSectionProps) {
  if (props.api === undefined || props.t === undefined) return null
  return <IntranetModelsSectionInner api={props.api} t={props.t} />
}

function IntranetModelsSectionInner({ api, t }: IntranetModelsSectionInjected) {
  const [snapshot, setSnapshot] = useState<XiaoxinConfigSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const [editingModel, setEditingModel] = useState<ModelDraft | null>(null)
  const [modelProbe, setModelProbe] = useState<ProbeResult | null>(null)

  const [hubEnabled, setHubEnabled] = useState(false)
  const [hubUrl, setHubUrl] = useState('')
  const [hubKey, setHubKey] = useState('')
  const [hubProbe, setHubProbe] = useState<ProbeResult | null>(null)

  const [serviceDrafts, setServiceDrafts] = useState<Record<ServiceKind, ServiceDraft>>(() => buildServiceDrafts({}))

  const applySnapshot = useCallback((next: XiaoxinConfigSnapshot) => {
    setSnapshot(next)
    setHubEnabled(next.config.cloudHub.enabled)
    setHubUrl(next.config.cloudHub.baseUrl)
    setServiceDrafts(buildServiceDrafts(next.config.services))
  }, [])

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      const next = await api.getConfig()
      applySnapshot(next)
    } catch {
      setNotice({ kind: 'err', text: t('common.requestFailed') })
    } finally {
      setLoading(false)
    }
  }, [api, applySnapshot, t])

  useEffect(() => {
    void refresh()
  }, [refresh])

  function validateModelDraft(draft: ModelDraft): { ok: true; extraBody?: Readonly<Record<string, unknown>> } | { ok: false; err: string } {
    if (draft.modelId.trim() === '' || !/^https?:\/\//iu.test(draft.endpointUrl.trim())) {
      return { ok: false, err: t('models.errModelRequired') }
    }
    if (draft.authMode === 'custom-header' && draft.authHeaderName.trim() === '') {
      return { ok: false, err: t('models.errCustomHeaderRequired') }
    }
    if (draft.extraBodyText.trim() !== '') {
      try {
        const parsed: unknown = JSON.parse(draft.extraBodyText.trim())
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
          return { ok: false, err: t('models.errExtraBodyInvalid') }
        }
        return { ok: true, extraBody: parsed as Record<string, unknown> }
      } catch {
        return { ok: false, err: t('models.errExtraBodyInvalid') }
      }
    }
    return { ok: true }
  }

  async function handleProbeDraft() {
    if (editingModel === null) return
    const checked = validateModelDraft(editingModel)
    if (!checked.ok) {
      setNotice({ kind: 'err', text: checked.err })
      return
    }
    setBusy(true)
    setNotice(null)
    setModelProbe(null)
    try {
      const result = await api.probeModel({
        ...(editingModel.id === undefined ? {} : { id: editingModel.id }),
        modelId: editingModel.modelId.trim(),
        protocol: editingModel.protocol,
        urlMode: editingModel.urlMode,
        endpointUrl: editingModel.endpointUrl.trim(),
        authMode: editingModel.authMode,
        ...(editingModel.authHeaderName.trim() === '' ? {} : { authHeaderName: editingModel.authHeaderName.trim() }),
        ...(editingModel.apiKey.trim() === '' ? {} : { apiKey: editingModel.apiKey.trim() }),
        ...(checked.extraBody === undefined ? {} : { extraBody: checked.extraBody }),
      })
      setModelProbe(result)
    } catch {
      setNotice({ kind: 'err', text: t('common.requestFailed') })
    } finally {
      setBusy(false)
    }
  }

  async function handleSaveModel(event: FormEvent) {
    event.preventDefault()
    if (editingModel === null) return
    const checked = validateModelDraft(editingModel)
    if (!checked.ok) {
      setNotice({ kind: 'err', text: checked.err })
      return
    }
    setBusy(true)
    setNotice(null)
    try {
      const result = await api.upsertModel({
        ...(editingModel.id === undefined ? {} : { id: editingModel.id }),
        displayName: editingModel.displayName.trim() || editingModel.modelId.trim(),
        modelId: editingModel.modelId.trim(),
        protocol: editingModel.protocol,
        urlMode: editingModel.urlMode,
        endpointUrl: editingModel.endpointUrl.trim(),
        authMode: editingModel.authMode,
        ...(editingModel.authHeaderName.trim() === '' ? {} : { authHeaderName: editingModel.authHeaderName.trim() }),
        ...(editingModel.apiKey.trim() === '' ? {} : { apiKey: editingModel.apiKey.trim() }),
        ...(editingModel.clearApiKey ? { clearApiKey: true } : {}),
        ...(checked.extraBody === undefined ? {} : { extraBody: checked.extraBody }),
        setAsDefault: editingModel.setAsDefault,
      })
      if (result.ok && result.snapshot !== undefined) {
        applySnapshot(result.snapshot)
        setEditingModel(null)
        setModelProbe(null)
        setNotice({ kind: 'ok', text: t('common.saved') })
      } else {
        setNotice({ kind: 'err', text: result.error ?? t('common.requestFailed') })
      }
    } catch {
      setNotice({ kind: 'err', text: t('common.requestFailed') })
    } finally {
      setBusy(false)
    }
  }

  async function handleProbeExistingModel(node: IntranetModelNode) {
    setBusy(true)
    setModelProbe(null)
    setNotice(null)
    try {
      const result = await api.probeModel({ id: node.id })
      setModelProbe(result)
    } catch {
      setNotice({ kind: 'err', text: t('common.requestFailed') })
    } finally {
      setBusy(false)
    }
  }

  async function handleDeleteModel(id: string) {
    setBusy(true)
    setNotice(null)
    try {
      const result = await api.deleteModel(id)
      if (result.ok && result.snapshot !== undefined) {
        applySnapshot(result.snapshot)
        setNotice({ kind: 'ok', text: t('common.saved') })
      } else {
        setNotice({ kind: 'err', text: result.error ?? t('common.requestFailed') })
      }
    } catch {
      setNotice({ kind: 'err', text: t('common.requestFailed') })
    } finally {
      setBusy(false)
    }
  }

  async function handleSetDefault(provider: string, model: string) {
    setBusy(true)
    setNotice(null)
    try {
      const result = await api.setDefaultModel(provider, model)
      if (result.ok && result.snapshot !== undefined) {
        applySnapshot(result.snapshot)
        setNotice({ kind: 'ok', text: t('common.saved') })
      } else {
        setNotice({ kind: 'err', text: result.error ?? t('common.requestFailed') })
      }
    } catch {
      setNotice({ kind: 'err', text: t('common.requestFailed') })
    } finally {
      setBusy(false)
    }
  }

  async function handleProbeHub() {
    if (!/^https?:\/\//iu.test(hubUrl.trim())) {
      setNotice({ kind: 'err', text: t('hub.errUrlRequired') })
      return
    }
    setBusy(true)
    setHubProbe(null)
    setNotice(null)
    try {
      const result = await api.probeHub(hubUrl.trim(), hubKey.trim() || undefined)
      setHubProbe(result)
    } catch {
      setNotice({ kind: 'err', text: t('common.requestFailed') })
    } finally {
      setBusy(false)
    }
  }

  async function handleSaveHub(event: FormEvent) {
    event.preventDefault()
    if (hubEnabled && !/^https?:\/\//iu.test(hubUrl.trim())) {
      setNotice({ kind: 'err', text: t('hub.errUrlRequired') })
      return
    }
    setBusy(true)
    setNotice(null)
    try {
      const result = await api.saveHub({
        enabled: hubEnabled,
        baseUrl: hubUrl.trim(),
        ...(hubKey.trim() === '' ? {} : { apiKey: hubKey.trim() }),
        syncModels: hubEnabled,
      })
      if (result.ok && result.snapshot !== undefined) {
        applySnapshot(result.snapshot)
        setHubKey('')
        setNotice({ kind: 'ok', text: t('common.saved') })
      } else {
        setNotice({ kind: 'err', text: result.error ?? t('common.requestFailed') })
      }
    } catch {
      setNotice({ kind: 'err', text: t('common.requestFailed') })
    } finally {
      setBusy(false)
    }
  }

  async function handleSyncHub() {
    setBusy(true)
    setNotice(null)
    try {
      const result = await api.syncHub()
      if (result.ok && result.snapshot !== undefined) {
        applySnapshot(result.snapshot)
        if (result.probe !== undefined) setHubProbe(result.probe)
        setNotice({ kind: 'ok', text: t('common.saved') })
      } else {
        setNotice({ kind: 'err', text: result.error ?? t('common.requestFailed') })
      }
    } catch {
      setNotice({ kind: 'err', text: t('common.requestFailed') })
    } finally {
      setBusy(false)
    }
  }

  async function handleSaveServices(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setNotice(null)
    try {
      const payload: Partial<Record<ServiceKind, {
        readonly enabled: boolean
        readonly baseUrl: string
        readonly authMode: IntranetAuthMode
        readonly authHeaderName?: string
        readonly apiKey?: string
      }>> = {}
      for (const kind of SERVICE_KINDS) {
        const draft = serviceDrafts[kind]
        payload[kind] = {
          enabled: draft.enabled,
          baseUrl: draft.baseUrl.trim(),
          authMode: draft.authMode,
          ...(draft.authHeaderName.trim() === '' ? {} : { authHeaderName: draft.authHeaderName.trim() }),
          ...(draft.apiKey.trim() === '' ? {} : { apiKey: draft.apiKey.trim() }),
        }
      }
      const result = await api.saveServices(payload)
      if (result.ok && result.snapshot !== undefined) {
        applySnapshot(result.snapshot)
        setNotice({ kind: 'ok', text: t('common.saved') })
      } else {
        setNotice({ kind: 'err', text: result.error ?? t('common.requestFailed') })
      }
    } catch {
      setNotice({ kind: 'err', text: t('common.requestFailed') })
    } finally {
      setBusy(false)
    }
  }

  const models = snapshot?.config.models ?? []
  const syncedHubModels = snapshot?.config.cloudHub.syncedModels ?? []

  return (
    <section className={styles.page}>
      <header className={styles.header}>
        <h2 className={styles.title}>{t('models.title')}</h2>
        <p className={styles.subtitle}>{t('models.subtitle')}</p>
      </header>

      {notice !== null && (
        <div role={notice.kind === 'err' ? 'alert' : 'status'} className={notice.kind === 'ok' ? styles.statusOk : styles.statusErr}>
          {notice.text}
        </div>
      )}

      {loading && snapshot === null ? (
        <p className={styles.empty}>{t('common.loading')}</p>
      ) : (
        <>
          {snapshot !== null && (
            <div className={styles.card}>
              <div className={styles.cardHeader}>
                <h3 className={styles.cardTitle}>{t('models.bridgeTitle')}</h3>
                <button type="button" className={styles.button} disabled={busy} onClick={() => { void refresh() }}>
                  {t('common.refresh')}
                </button>
              </div>
              <div className={styles.metaRow}>
                <span>{t('models.bridgeOriginLabel')}: <code className={styles.mono}>{snapshot.bridgeOrigin}</code></span>
                <span>{t('models.bridgeOpenApiLabel')}: <code className={styles.mono}>{snapshot.openApiBaseUrl}</code></span>
              </div>
            </div>
          )}

          <div className={styles.card}>
            <div className={styles.cardHeader}>
              <h3 className={styles.cardTitle}>{t('models.directTitle')}</h3>
              <button
                type="button"
                className={styles.buttonPrimary}
                disabled={busy}
                onClick={() => {
                  setEditingModel(blankModelDraft())
                  setModelProbe(null)
                }}
              >
                {t('models.addButton')}
              </button>
            </div>

            {modelProbe !== null && (
              <div role="status" className={modelProbe.ok ? styles.statusOk : styles.statusErr}>
                {modelProbe.message}
              </div>
            )}

            {editingModel !== null && (
              <form className={styles.form} onSubmit={(event) => { void handleSaveModel(event) }}>
                <h4 className={styles.cardTitle}>
                  {editingModel.id === undefined ? t('models.createTitle') : t('models.editTitle')}
                </h4>
                <div className={styles.grid2}>
                  <label className={styles.field}>
                    <span className={styles.fieldLabel}>{t('models.fieldDisplayName')}</span>
                    <input
                      className={styles.input}
                      type="text"
                      placeholder={t('models.placeholderDisplayName')}
                      value={editingModel.displayName}
                      onChange={(event) => { setEditingModel({ ...editingModel, displayName: event.target.value }) }}
                    />
                  </label>
                  <label className={styles.field}>
                    <span className={styles.fieldLabel}>{t('models.fieldModelId')}</span>
                    <input
                      className={styles.input}
                      type="text"
                      placeholder={t('models.placeholderModelId')}
                      value={editingModel.modelId}
                      onChange={(event) => { setEditingModel({ ...editingModel, modelId: event.target.value }) }}
                    />
                  </label>
                </div>

                <label className={styles.field}>
                  <span className={styles.fieldLabel}>{t('models.fieldEndpoint')}</span>
                  <input
                    className={styles.input}
                    type="url"
                    placeholder={t('models.placeholderEndpoint')}
                    value={editingModel.endpointUrl}
                    onChange={(event) => { setEditingModel({ ...editingModel, endpointUrl: event.target.value }) }}
                  />
                </label>

                <div className={styles.grid2}>
                  <label className={styles.field}>
                    <span className={styles.fieldLabel}>{t('models.fieldProtocol')}</span>
                    <select
                      className={styles.select}
                      value={editingModel.protocol}
                      onChange={(event) => {
                        setEditingModel({ ...editingModel, protocol: event.target.value as IntranetModelProtocol })
                      }}
                    >
                      <option value="openai-completions">{t('models.protocolOpenAi')}</option>
                      <option value="anthropic-messages">{t('models.protocolAnthropic')}</option>
                    </select>
                  </label>
                  <label className={styles.field}>
                    <span className={styles.fieldLabel}>{t('models.fieldUrlMode')}</span>
                    <select
                      className={styles.select}
                      value={editingModel.urlMode}
                      onChange={(event) => {
                        setEditingModel({ ...editingModel, urlMode: event.target.value as IntranetEndpointUrlMode })
                      }}
                    >
                      <option value="base">{t('models.urlModeBase')}</option>
                      <option value="exact">{t('models.urlModeExact')}</option>
                    </select>
                  </label>
                </div>

                <div className={styles.grid2}>
                  <label className={styles.field}>
                    <span className={styles.fieldLabel}>{t('models.fieldAuthMode')}</span>
                    <select
                      className={styles.select}
                      value={editingModel.authMode}
                      onChange={(event) => {
                        setEditingModel({ ...editingModel, authMode: event.target.value as IntranetAuthMode })
                      }}
                    >
                      <option value="verbatim">{t('models.authVerbatim')}</option>
                      <option value="bearer">{t('models.authBearer')}</option>
                      <option value="custom-header">{t('models.authCustomHeader')}</option>
                      <option value="none">{t('models.authNone')}</option>
                    </select>
                  </label>
                  {editingModel.authMode === 'custom-header' && (
                    <label className={styles.field}>
                      <span className={styles.fieldLabel}>{t('models.fieldAuthHeader')}</span>
                      <input
                        className={styles.input}
                        type="text"
                        placeholder={t('models.placeholderAuthHeader')}
                        value={editingModel.authHeaderName}
                        onChange={(event) => { setEditingModel({ ...editingModel, authHeaderName: event.target.value }) }}
                      />
                    </label>
                  )}
                </div>

                <div className={styles.grid2}>
                  <label className={styles.field}>
                    <span className={styles.fieldLabel}>{t('models.fieldApiKey')}</span>
                    <input
                      className={styles.input}
                      type="password"
                      autoComplete="new-password"
                      placeholder={t('models.placeholderApiKey')}
                      value={editingModel.apiKey}
                      onChange={(event) => { setEditingModel({ ...editingModel, apiKey: event.target.value }) }}
                    />
                  </label>
                  <label className={styles.field}>
                    <span className={styles.fieldLabel}>{t('models.fieldExtraBody')}</span>
                    <input
                      className={styles.input}
                      type="text"
                      placeholder={t('models.placeholderExtraBody')}
                      value={editingModel.extraBodyText}
                      onChange={(event) => { setEditingModel({ ...editingModel, extraBodyText: event.target.value }) }}
                    />
                  </label>
                </div>

                <div className={styles.actionsBar}>
                  <label className={styles.checkboxRow}>
                    <input
                      type="checkbox"
                      checked={editingModel.setAsDefault}
                      onChange={(event) => { setEditingModel({ ...editingModel, setAsDefault: event.target.checked }) }}
                    />
                    <span>{t('models.fieldSetDefault')}</span>
                  </label>
                  {editingModel.id !== undefined && (
                    <label className={styles.checkboxRow}>
                      <input
                        type="checkbox"
                        checked={editingModel.clearApiKey}
                        onChange={(event) => { setEditingModel({ ...editingModel, clearApiKey: event.target.checked }) }}
                      />
                      <span>{t('models.fieldClearKey')}</span>
                    </label>
                  )}
                </div>

                <div className={styles.actionsBar}>
                  <button type="button" className={styles.button} disabled={busy} onClick={() => { void handleProbeDraft() }}>
                    {busy ? t('models.probingButton') : t('models.probeButton')}
                  </button>
                  <button type="submit" className={styles.buttonPrimary} disabled={busy}>
                    {busy ? t('common.saving') : t('common.save')}
                  </button>
                  <button
                    type="button"
                    className={styles.button}
                    disabled={busy}
                    onClick={() => { setEditingModel(null) }}
                  >
                    {t('common.cancel')}
                  </button>
                </div>
              </form>
            )}

            {models.length === 0 ? (
              <p className={styles.empty}>{t('models.directEmpty')}</p>
            ) : (
              <div className={styles.list}>
                {models.map((node) => {
                  const isDefault = snapshot?.config.defaultProvider === node.id && snapshot.config.defaultModel === node.modelId
                  return (
                    <div key={node.id} className={styles.row}>
                      <div className={styles.rowMain}>
                        <div className={styles.rowTitle}>
                          <span>{node.displayName}</span>
                          <code className={styles.mono}>{node.modelId}</code>
                          {isDefault && <span className={`${styles.badge} ${styles.badgeAccent}`}>{t('common.defaultBadge')}</span>}
                          <span className={styles.badge}>{node.hasApiKey ? t('common.keyConfigured') : t('common.keyEmpty')}</span>
                        </div>
                        <div className={styles.metaRow}>
                          <code className={styles.mono}>{node.endpointUrl}</code>
                          <span className={styles.badge}>{node.protocol}</span>
                          <span className={styles.badge}>{node.urlMode}</span>
                          <span className={styles.badge}>{node.authMode}</span>
                        </div>
                      </div>
                      <div className={styles.rowActions}>
                        <button type="button" className={styles.button} disabled={busy} onClick={() => { void handleProbeExistingModel(node) }}>
                          {t('models.probeButton')}
                        </button>
                        {!isDefault && (
                          <button type="button" className={styles.button} disabled={busy} onClick={() => { void handleSetDefault(node.id, node.modelId) }}>
                            {t('common.setDefault')}
                          </button>
                        )}
                        <button type="button" className={styles.button} disabled={busy} onClick={() => { setEditingModel(modelToDraft(node)) }}>
                          {t('common.edit')}
                        </button>
                        <button type="button" className={styles.buttonDanger} disabled={busy} onClick={() => { void handleDeleteModel(node.id) }}>
                          {t('common.delete')}
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          <form className={styles.card} onSubmit={(event) => { void handleSaveHub(event) }}>
            <div className={styles.cardHeader}>
              <h3 className={styles.cardTitle}>{t('hub.title')}</h3>
              <label className={styles.checkboxRow}>
                <input
                  type="checkbox"
                  checked={hubEnabled}
                  onChange={(event) => { setHubEnabled(event.target.checked) }}
                />
                <span>{t('hub.enableLabel')}</span>
              </label>
            </div>
            <p className={styles.subtitle}>{t('hub.subtitle')}</p>

            <div className={styles.grid2}>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>{t('hub.baseUrlLabel')}</span>
                <input
                  className={styles.input}
                  type="url"
                  placeholder={t('hub.baseUrlPlaceholder')}
                  value={hubUrl}
                  onChange={(event) => { setHubUrl(event.target.value) }}
                />
              </label>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>{t('hub.apiKeyLabel')}</span>
                <input
                  className={styles.input}
                  type="password"
                  autoComplete="new-password"
                  placeholder={t('hub.apiKeyPlaceholder')}
                  value={hubKey}
                  onChange={(event) => { setHubKey(event.target.value) }}
                />
              </label>
            </div>

            {hubProbe !== null && (
              <div role="status" className={hubProbe.ok ? styles.statusOk : styles.statusErr}>
                {hubProbe.message}
              </div>
            )}

            <div className={styles.actionsBar}>
              <button type="button" className={styles.button} disabled={busy} onClick={() => { void handleProbeHub() }}>
                {t('hub.probeButton')}
              </button>
              <button type="button" className={styles.button} disabled={busy || !hubEnabled} onClick={() => { void handleSyncHub() }}>
                {t('hub.syncButton')}
              </button>
              <button type="submit" className={styles.buttonPrimary} disabled={busy}>
                {t('hub.saveButton')}
              </button>
            </div>

            <div className={styles.field}>
              <span className={styles.fieldLabel}>{t('hub.syncedModelsLabel')}</span>
              {syncedHubModels.length === 0 ? (
                <p className={styles.empty}>{t('hub.syncedEmpty')}</p>
              ) : (
                <div className={styles.actionsBar}>
                  {syncedHubModels.map((tier) => {
                    const isDefault = snapshot?.config.defaultProvider === 'xiaoxin-cloud' && snapshot.config.defaultModel === tier
                    return (
                      <button
                        key={tier}
                        type="button"
                        className={isDefault ? styles.tabActive : styles.tab}
                        disabled={busy}
                        onClick={() => { void handleSetDefault('xiaoxin-cloud', tier) }}
                      >
                        {tier}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          </form>

          <form className={styles.card} onSubmit={(event) => { void handleSaveServices(event) }}>
            <h3 className={styles.cardTitle}>{t('services.title')}</h3>
            <p className={styles.subtitle}>{t('services.subtitle')}</p>

            <div className={styles.list}>
              {SERVICE_KINDS.map((kind) => {
                const draft = serviceDrafts[kind]
                return (
                  <div key={kind} className={styles.form}>
                    <div className={styles.cardHeader}>
                      <span className={styles.fieldLabel}>{t(serviceLabelKey(kind))}</span>
                      <label className={styles.checkboxRow}>
                        <input
                          type="checkbox"
                          checked={draft.enabled}
                          onChange={(event) => {
                            setServiceDrafts({
                              ...serviceDrafts,
                              [kind]: { ...draft, enabled: event.target.checked },
                            })
                          }}
                        />
                        <span>{draft.enabled ? t('common.enabled') : t('common.disabled')}</span>
                      </label>
                    </div>
                    <div className={styles.grid2}>
                      <input
                        className={styles.input}
                        type="url"
                        placeholder={t('services.urlPlaceholder')}
                        value={draft.baseUrl}
                        onChange={(event) => {
                          setServiceDrafts({
                            ...serviceDrafts,
                            [kind]: { ...draft, baseUrl: event.target.value },
                          })
                        }}
                      />
                      <select
                        className={styles.select}
                        value={draft.authMode}
                        onChange={(event) => {
                          setServiceDrafts({
                            ...serviceDrafts,
                            [kind]: { ...draft, authMode: event.target.value as IntranetAuthMode },
                          })
                        }}
                      >
                        <option value="verbatim">{t('models.authVerbatim')}</option>
                        <option value="bearer">{t('models.authBearer')}</option>
                        <option value="custom-header">{t('models.authCustomHeader')}</option>
                        <option value="none">{t('models.authNone')}</option>
                      </select>
                    </div>
                    <div className={styles.grid2}>
                      {draft.authMode === 'custom-header' && (
                        <input
                          className={styles.input}
                          type="text"
                          placeholder={t('models.placeholderAuthHeader')}
                          value={draft.authHeaderName}
                          onChange={(event) => {
                            setServiceDrafts({
                              ...serviceDrafts,
                              [kind]: { ...draft, authHeaderName: event.target.value },
                            })
                          }}
                        />
                      )}
                      <input
                        className={styles.input}
                        type="password"
                        autoComplete="new-password"
                        placeholder={t('services.keyPlaceholder')}
                        value={draft.apiKey}
                        onChange={(event) => {
                          setServiceDrafts({
                            ...serviceDrafts,
                            [kind]: { ...draft, apiKey: event.target.value },
                          })
                        }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>

            <div className={styles.actionsBar}>
              <button type="submit" className={styles.buttonPrimary} disabled={busy}>
                {t('services.saveButton')}
              </button>
            </div>
          </form>
        </>
      )}
    </section>
  )
}
