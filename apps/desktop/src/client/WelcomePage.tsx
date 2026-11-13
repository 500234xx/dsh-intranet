/** 内网配置页：模型名、API 地址、Key。Key 原样作为 Authorization 头。 */
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { INTRANET_DEFAULT_MODEL } from '@deepseek-ai/dsh-app-boot/src/intranet-desktop.ts'
import type { WelcomeApi } from '../welcome-api.ts'

/**
 * 渲染三项输入。保存成功后由主进程进入主界面。
 * @param props.api - 隔离预加载 API，不包含登录或官方 Key。
 * @returns 配置表单。
 */
export function Welcome({ api }: { api: WelcomeApi }) {
  const { messages: m } = api
  const [model, setModel] = useState(INTRANET_DEFAULT_MODEL)
  const [baseURL, setBaseURL] = useState('')
  const [authorization, setAuthorization] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    document.documentElement.lang = api.id
    document.title = m.intranetSetupTitle
    void api.readSetup().then((draft) => {
      if (!mounted.current) return
      setModel(draft.model === '' ? INTRANET_DEFAULT_MODEL : draft.model)
      setBaseURL(draft.baseURL)
      setAuthorization(draft.authorization)
    }).catch(() => {
      // 读不到已存配置时仍用预填模型名，用户可以重新填写。
    })
    return () => { mounted.current = false }
  }, [api, m.intranetSetupTitle])

  async function save(event: FormEvent) {
    event.preventDefault()
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError('')
    try {
      const result = await api.saveSetup({ model, baseURL, authorization })
      if (!mounted.current) return
      if (!result.ok) {
        setError(result.reason === 'base-url' ? m.intranetBaseUrlInvalid
          : result.reason === 'required' ? m.intranetFieldRequired : m.intranetSaveFailed)
      }
    } catch {
      if (mounted.current) setError(m.intranetSaveFailed)
    } finally {
      busyRef.current = false
      if (mounted.current) setBusy(false)
    }
  }

  return <>
    <div className="titlebar" aria-hidden="true" />
    <main className="welcome" aria-labelledby="intranet-title">
      <img className="brand" src="assets/welcome-brand.svg" alt={m.welcomeBrand} width="472" height="40" />
      <form id="intranet-form" className="key-form" noValidate onSubmit={(event) => { void save(event) }} aria-busy={busy}>
        <header className="key-heading">
          <h1 id="intranet-title">{m.intranetSetupTitle}</h1>
          <p id="intranet-description">{m.intranetSetupDescription}</p>
        </header>
        <div className="intranet-fields">
          <label className="key-field" htmlFor="intranet-model">{m.intranetModelLabel}
            <input id="intranet-model" value={model} disabled={busy} autoCapitalize="off" spellCheck={false}
              onChange={(event) => { setModel(event.target.value); setError('') }} />
          </label>
          <label className="key-field" htmlFor="intranet-base-url">{m.intranetBaseUrlLabel}
            <input id="intranet-base-url" value={baseURL} disabled={busy} autoCapitalize="off" spellCheck={false}
              placeholder={m.intranetBaseUrlPlaceholder}
              onChange={(event) => { setBaseURL(event.target.value); setError('') }} />
          </label>
          <label className="key-field" htmlFor="intranet-key">{m.intranetKeyLabel}
            <input id="intranet-key" value={authorization} disabled={busy} autoCapitalize="off" spellCheck={false} autoComplete="off"
              aria-describedby="intranet-key-hint intranet-error"
              onChange={(event) => { setAuthorization(event.target.value); setError('') }} />
          </label>
          <p id="intranet-key-hint">{m.intranetKeyHint}</p>
          <p id="intranet-error" className="key-error" role="alert" hidden={error === ''}>{error}</p>
        </div>
      </form>
      <div className="actions">
        <button id="intranet-save" className="primary" type="submit" form="intranet-form" disabled={busy}>{m.intranetSave}</button>
      </div>
    </main>
  </>
}
