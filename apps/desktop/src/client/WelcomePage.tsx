/** Dual-mode Xiaoxin Desktop intranet welcome presentation; all writes stay in the preload. */

import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type {
  WelcomeApi,
  WelcomeDirectModelInput,
  WelcomeProbeResult,
} from '../welcome-api.ts'

type WelcomeTab = 'direct' | 'hub'
type ProtocolValue = WelcomeDirectModelInput['protocol']
type UrlModeValue = WelcomeDirectModelInput['urlMode']
type AuthModeValue = WelcomeDirectModelInput['authMode']

const DEFAULT_MODEL_ID = 'qwen38-27b'

function parseExtraBody(raw: string): { ok: true; value?: Readonly<Record<string, unknown>> } | { ok: false } {
  const trimmed = raw.trim()
  if (trimmed === '') return { ok: true }
  try {
    const parsed: unknown = JSON.parse(trimmed)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return { ok: false }
    return { ok: true, value: parsed as Record<string, unknown> }
  } catch {
    return { ok: false }
  }
}

/**
 * Render the standalone dual-mode intranet welcome flow using shell-owned operations and localized copy.
 * Tab 1 configures a direct five-element intranet LLM; Tab 2 optionally connects outbound to a Xiaoxin Web hub.
 * @param props.api - isolated preload API; no stored credentials ever reach the renderer.
 * @returns dual-mode welcome workbench with connectivity probe and skip actions.
 */
export function Welcome({ api }: { api: WelcomeApi }) {
  const { intranet: copy } = api
  const [tab, setTab] = useState<WelcomeTab>('direct')
  const [modelId, setModelId] = useState(DEFAULT_MODEL_ID)
  const [endpointUrl, setEndpointUrl] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [protocol, setProtocol] = useState<ProtocolValue>('openai-completions')
  const [urlMode, setUrlMode] = useState<UrlModeValue>('base')
  const [authMode, setAuthMode] = useState<AuthModeValue>('verbatim')
  const [authHeaderName, setAuthHeaderName] = useState('')
  const [extraBodyText, setExtraBodyText] = useState('')

  const [hubUrl, setHubUrl] = useState('')
  const [hubKey, setHubKey] = useState('')

  const [busy, setBusy] = useState(false)
  const [probing, setProbing] = useState(false)
  const [error, setError] = useState('')
  const [probeFeedback, setProbeFeedback] = useState<WelcomeProbeResult | null>(null)
  const busyRef = useRef(false)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    document.documentElement.lang = api.id
    document.title = copy.windowTitle
    return () => { mounted.current = false }
  }, [api.id, copy.windowTitle])

  function switchTab(next: WelcomeTab) {
    if (busyRef.current) return
    setTab(next)
    setError('')
    setProbeFeedback(null)
  }

  function buildDirectInput(): WelcomeDirectModelInput | null {
    const cleanModel = modelId.trim()
    const cleanUrl = endpointUrl.trim()
    const cleanKey = apiKey.trim()
    const cleanHeader = authHeaderName.trim()
    if (cleanModel === '') {
      setError(copy.errModelRequired)
      return null
    }
    if (!/^https?:\/\//iu.test(cleanUrl)) {
      setError(copy.errEndpointRequired)
      return null
    }
    if (authMode === 'custom-header' && cleanHeader === '') {
      setError(copy.errCustomHeaderRequired)
      return null
    }
    const extra = parseExtraBody(extraBodyText)
    if (!extra.ok) {
      setError(copy.errExtraBodyInvalid)
      return null
    }
    return {
      displayName: cleanModel,
      modelId: cleanModel,
      protocol,
      urlMode,
      endpointUrl: cleanUrl,
      authMode,
      ...(cleanHeader === '' ? {} : { authHeaderName: cleanHeader }),
      ...(cleanKey === '' ? {} : { apiKey: cleanKey }),
      ...(extra.value === undefined ? {} : { extraBody: extra.value }),
    }
  }

  async function handleProbeDirect() {
    if (busyRef.current) return
    setError('')
    setProbeFeedback(null)
    const payload = buildDirectInput()
    if (payload === null) return
    busyRef.current = true
    setProbing(true)
    try {
      const result = await api.probeDirectModel(payload)
      if (mounted.current) setProbeFeedback(result)
    } catch {
      if (mounted.current) setError(copy.errSaveFailed)
    } finally {
      busyRef.current = false
      if (mounted.current) setProbing(false)
    }
  }

  async function handleSaveDirect(event: FormEvent) {
    event.preventDefault()
    if (busyRef.current) return
    setError('')
    const payload = buildDirectInput()
    if (payload === null) return
    busyRef.current = true
    setBusy(true)
    try {
      const result = await api.saveDirectModel(payload)
      if (!mounted.current) return
      if (result.ok) {
        setApiKey('')
      } else {
        setError(result.error ?? copy.errSaveFailed)
      }
    } catch {
      if (mounted.current) setError(copy.errSaveFailed)
    } finally {
      busyRef.current = false
      if (mounted.current) setBusy(false)
    }
  }

  async function handleProbeHub() {
    if (busyRef.current) return
    setError('')
    setProbeFeedback(null)
    const cleanUrl = hubUrl.trim()
    const cleanKey = hubKey.trim()
    if (!/^https?:\/\//iu.test(cleanUrl) || cleanKey === '') {
      setError(copy.errHubRequired)
      return
    }
    busyRef.current = true
    setProbing(true)
    try {
      const result = await api.probeHub({ baseUrl: cleanUrl, apiKey: cleanKey })
      if (mounted.current) setProbeFeedback(result)
    } catch {
      if (mounted.current) setError(copy.errSaveFailed)
    } finally {
      busyRef.current = false
      if (mounted.current) setProbing(false)
    }
  }

  async function handleConnectHub(event: FormEvent) {
    event.preventDefault()
    if (busyRef.current) return
    setError('')
    const cleanUrl = hubUrl.trim()
    const cleanKey = hubKey.trim()
    if (!/^https?:\/\//iu.test(cleanUrl) || cleanKey === '') {
      setError(copy.errHubRequired)
      return
    }
    busyRef.current = true
    setBusy(true)
    try {
      const result = await api.connectHub({ baseUrl: cleanUrl, apiKey: cleanKey })
      if (!mounted.current) return
      if (result.ok) {
        setHubKey('')
      } else {
        setError(result.error ?? copy.errSaveFailed)
      }
    } catch {
      if (mounted.current) setError(copy.errSaveFailed)
    } finally {
      busyRef.current = false
      if (mounted.current) setBusy(false)
    }
  }

  async function handleSkip() {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError('')
    try {
      await api.skip()
      if (mounted.current) {
        setApiKey('')
        setHubKey('')
      }
    } catch {
      if (mounted.current) setError(copy.errSkipFailed)
    } finally {
      busyRef.current = false
      if (mounted.current) setBusy(false)
    }
  }

  const disabled = busy || probing

  return (
    <>
      <div className="titlebar" aria-hidden="true" />
      <main className="welcome" aria-labelledby="welcome-heading">
        <header className="welcome-header">
          <img className="brand" src="assets/welcome-brand.svg" alt={copy.windowTitle} width="56" height="56" />
          <h1 id="welcome-heading" className="welcome-title">{copy.windowTitle}</h1>
          <p className="welcome-subtitle">{copy.brandSubtitle}</p>
        </header>

        <div className="welcome-tabs" role="tablist">
          <button
            id="tab-direct"
            type="button"
            role="tab"
            aria-selected={tab === 'direct'}
            className={tab === 'direct' ? 'tab active' : 'tab'}
            disabled={disabled}
            onClick={() => { switchTab('direct') }}
          >
            {copy.tabDirect}
          </button>
          <button
            id="tab-hub"
            type="button"
            role="tab"
            aria-selected={tab === 'hub'}
            className={tab === 'hub' ? 'tab active' : 'tab'}
            disabled={disabled}
            onClick={() => { switchTab('hub') }}
          >
            {copy.tabHub}
          </button>
        </div>

        <section className="welcome-body">
          {tab === 'direct' ? (
            <form id="direct-form" className="welcome-form" noValidate onSubmit={(event) => { void handleSaveDirect(event) }} aria-busy={disabled}>
              <p className="lead">{copy.directLead}</p>

              <div className="field">
                <label htmlFor="direct-model-id">{copy.modelIdLabel}</label>
                <input
                  id="direct-model-id"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={copy.modelIdPlaceholder}
                  value={modelId}
                  disabled={disabled}
                  onChange={(event) => { setModelId(event.target.value); setError('') }}
                />
              </div>

              <div className="field">
                <label htmlFor="direct-endpoint-url">{copy.endpointLabel}</label>
                <input
                  id="direct-endpoint-url"
                  type="url"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={copy.endpointPlaceholder}
                  value={endpointUrl}
                  disabled={disabled}
                  onChange={(event) => { setEndpointUrl(event.target.value); setError('') }}
                />
              </div>

              <div className="field">
                <label htmlFor="direct-api-key">{copy.apiKeyLabel}</label>
                <input
                  id="direct-api-key"
                  type="password"
                  autoComplete="new-password"
                  spellCheck={false}
                  placeholder={copy.apiKeyPlaceholder}
                  value={apiKey}
                  disabled={disabled}
                  onChange={(event) => { setApiKey(event.target.value); setError('') }}
                />
              </div>

              <button
                id="toggle-advanced"
                type="button"
                className="link-button"
                aria-expanded={advancedOpen}
                onClick={() => { setAdvancedOpen(open => !open) }}
              >
                {advancedOpen ? copy.advancedToggleHide : copy.advancedToggleShow}
              </button>

              {advancedOpen && (
                <div className="advanced-drawer">
                  <div className="field-row">
                    <div className="field">
                      <label htmlFor="direct-protocol">{copy.protocolLabel}</label>
                      <select
                        id="direct-protocol"
                        value={protocol}
                        disabled={disabled}
                        onChange={(event) => { setProtocol(event.target.value as ProtocolValue) }}
                      >
                        <option value="openai-completions">{copy.protocolOpenAi}</option>
                        <option value="anthropic-messages">{copy.protocolAnthropic}</option>
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="direct-url-mode">{copy.urlModeLabel}</label>
                      <select
                        id="direct-url-mode"
                        value={urlMode}
                        disabled={disabled}
                        onChange={(event) => { setUrlMode(event.target.value as UrlModeValue) }}
                      >
                        <option value="base">{copy.urlModeBase}</option>
                        <option value="exact">{copy.urlModeExact}</option>
                      </select>
                    </div>
                  </div>

                  <div className="field">
                    <label htmlFor="direct-auth-mode">{copy.authModeLabel}</label>
                    <select
                      id="direct-auth-mode"
                      value={authMode}
                      disabled={disabled}
                      onChange={(event) => { setAuthMode(event.target.value as AuthModeValue) }}
                    >
                      <option value="verbatim">{copy.authVerbatim}</option>
                      <option value="bearer">{copy.authBearer}</option>
                      <option value="custom-header">{copy.authCustomHeader}</option>
                      <option value="none">{copy.authNone}</option>
                    </select>
                  </div>

                  {authMode === 'custom-header' && (
                    <div className="field">
                      <label htmlFor="direct-auth-header">{copy.authHeaderNameLabel}</label>
                      <input
                        id="direct-auth-header"
                        type="text"
                        autoComplete="off"
                        spellCheck={false}
                        placeholder={copy.authHeaderNamePlaceholder}
                        value={authHeaderName}
                        disabled={disabled}
                        onChange={(event) => { setAuthHeaderName(event.target.value); setError('') }}
                      />
                    </div>
                  )}

                  <div className="field">
                    <label htmlFor="direct-extra-body">{copy.extraBodyLabel}</label>
                    <input
                      id="direct-extra-body"
                      type="text"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder={copy.extraBodyPlaceholder}
                      value={extraBodyText}
                      disabled={disabled}
                      onChange={(event) => { setExtraBodyText(event.target.value); setError('') }}
                    />
                  </div>
                </div>
              )}

              {error !== '' && <p id="welcome-error" className="feedback error" role="alert">{error}</p>}
              {probeFeedback !== null && (
                <p id="welcome-probe" className={`feedback ${probeFeedback.ok ? 'success' : 'error'}`} role="status">
                  {probeFeedback.message}
                </p>
              )}

              <div className="form-actions">
                <button
                  id="probe-direct"
                  type="button"
                  className="secondary"
                  disabled={disabled}
                  onClick={() => { void handleProbeDirect() }}
                >
                  {probing ? copy.probingButton : copy.probeButton}
                </button>
                <button
                  id="save-direct"
                  type="submit"
                  className="primary"
                  disabled={disabled}
                >
                  {busy ? copy.savingButton : copy.saveDirectButton}
                </button>
              </div>
            </form>
          ) : (
            <form id="hub-form" className="welcome-form" noValidate onSubmit={(event) => { void handleConnectHub(event) }} aria-busy={disabled}>
              <p className="lead">{copy.hubLead}</p>

              <div className="field">
                <label htmlFor="hub-base-url">{copy.hubUrlLabel}</label>
                <input
                  id="hub-base-url"
                  type="url"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={copy.hubUrlPlaceholder}
                  value={hubUrl}
                  disabled={disabled}
                  onChange={(event) => { setHubUrl(event.target.value); setError('') }}
                />
              </div>

              <div className="field">
                <label htmlFor="hub-api-key">{copy.hubKeyLabel}</label>
                <input
                  id="hub-api-key"
                  type="password"
                  autoComplete="new-password"
                  spellCheck={false}
                  placeholder={copy.hubKeyPlaceholder}
                  value={hubKey}
                  disabled={disabled}
                  onChange={(event) => { setHubKey(event.target.value); setError('') }}
                />
              </div>

              {error !== '' && <p id="welcome-error" className="feedback error" role="alert">{error}</p>}
              {probeFeedback !== null && (
                <div id="welcome-probe" className={`feedback ${probeFeedback.ok ? 'success' : 'error'}`} role="status">
                  <p>{probeFeedback.message}</p>
                  {probeFeedback.ok && probeFeedback.models !== undefined && probeFeedback.models.length > 0 && (
                    <p>{`${copy.hubModelsSyncedPrefix}${probeFeedback.models.join(', ')}`}</p>
                  )}
                </div>
              )}

              <div className="form-actions">
                <button
                  id="probe-hub"
                  type="button"
                  className="secondary"
                  disabled={disabled}
                  onClick={() => { void handleProbeHub() }}
                >
                  {probing ? copy.probingButton : copy.hubProbeButton}
                </button>
                <button
                  id="save-hub"
                  type="submit"
                  className="primary"
                  disabled={disabled}
                >
                  {busy ? copy.savingButton : copy.saveHubButton}
                </button>
              </div>
            </form>
          )}
        </section>

        <footer className="welcome-footer">
          <button
            id="skip-welcome"
            type="button"
            className="skip-button"
            disabled={disabled}
            onClick={() => { void handleSkip() }}
          >
            {copy.skipButton}
          </button>
        </footer>
      </main>
    </>
  )
}
