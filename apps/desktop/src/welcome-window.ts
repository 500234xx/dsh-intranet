/** Native intranet welcome window and its presentation-only renderer. */

import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { app, BrowserWindow, ipcMain, type BrowserWindowConstructorOptions, type IpcMainInvokeEvent } from 'electron'
import type { DesktopLocale } from './locale.ts'
import { resolveIntranetWelcomeMessages } from './welcome-locale.ts'
import {
  WELCOME_IPC,
  type WelcomeDirectModelInput,
  type WelcomeHubInput,
  type WelcomeOperations,
} from './welcome-api.ts'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseDirectModelInput(raw: unknown): WelcomeDirectModelInput | null {
  if (!isRecord(raw)) return null
  if (typeof raw.modelId !== 'string' || typeof raw.endpointUrl !== 'string') return null
  const modelId = raw.modelId.trim()
  const endpointUrl = raw.endpointUrl.trim()
  if (modelId === '' || !/^https?:\/\//iu.test(endpointUrl)) return null
  const protocol = raw.protocol === 'anthropic-messages' ? 'anthropic-messages' : raw.protocol === 'openai-completions' ? 'openai-completions' : null
  const urlMode = raw.urlMode === 'exact' ? 'exact' : raw.urlMode === 'base' ? 'base' : null
  const authMode = raw.authMode === 'none' || raw.authMode === 'bearer' || raw.authMode === 'verbatim' || raw.authMode === 'custom-header'
    ? raw.authMode
    : null
  if (protocol === null || urlMode === null || authMode === null) return null
  const displayName = typeof raw.displayName === 'string' && raw.displayName.trim() !== '' ? raw.displayName.trim() : undefined
  const authHeaderName = typeof raw.authHeaderName === 'string' && raw.authHeaderName.trim() !== '' ? raw.authHeaderName.trim() : undefined
  if (authMode === 'custom-header' && authHeaderName === undefined) return null
  const apiKey = typeof raw.apiKey === 'string' ? raw.apiKey.trim() : undefined
  const extraBody = isRecord(raw.extraBody) ? raw.extraBody : undefined
  return {
    ...(displayName === undefined ? {} : { displayName }),
    modelId,
    protocol,
    urlMode,
    endpointUrl,
    authMode,
    ...(authHeaderName === undefined ? {} : { authHeaderName }),
    ...(apiKey === undefined || apiKey === '' ? {} : { apiKey }),
    ...(extraBody === undefined ? {} : { extraBody }),
  }
}

function parseHubInput(raw: unknown): WelcomeHubInput | null {
  if (!isRecord(raw)) return null
  if (typeof raw.baseUrl !== 'string' || typeof raw.apiKey !== 'string') return null
  const baseUrl = raw.baseUrl.trim()
  const apiKey = raw.apiKey.trim()
  if (!/^https?:\/\//iu.test(baseUrl) || apiKey === '') return null
  return { baseUrl, apiKey }
}

/**
 * Resolve the fixed-size welcome window's native material and controls.
 * @param platform - operating system hosting Electron.
 * @param locale - shell-owned localized copy.
 * @returns sandboxed window options with a locale-only preload.
 */
export function welcomeWindowOptions(platform: NodeJS.Platform, locale: DesktopLocale): BrowserWindowConstructorOptions {
  const intranet = resolveIntranetWelcomeMessages(locale.id)
  return {
    width: 640,
    height: 740,
    useContentSize: true,
    center: true,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    show: false,
    title: intranet.windowTitle,
    backgroundColor: platform === 'darwin' || platform === 'win32' ? '#00000000' : '#FFFFFF',
    ...(platform === 'darwin' ? {
      titleBarStyle: 'hidden',
      trafficLightPosition: { x: 21, y: 21 },
      vibrancy: 'menu',
      visualEffectState: 'active',
    } as const : {}),
    ...(platform === 'win32' ? {
      titleBarStyle: 'hidden',
      titleBarOverlay: { color: '#00000000', symbolColor: '#0F1115', height: 42 },
      backgroundMaterial: 'acrylic',
    } as const : {}),
    webPreferences: {
      preload: fileURLToPath(new URL('./preload-welcome.cjs', import.meta.url)),
      additionalArguments: [`--dsh-welcome-locale=${locale.id}`],
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
    },
  }
}

let disposeActiveHandlers: (() => void) | undefined

/**
 * Open the process's sole intranet welcome window with desktop-owned operations.
 * Replaces IPC ownership immediately; the caller closes the previous native window.
 * @param locale - shell-owned localized copy.
 * @param operations - direct model setup, optional Web hub connect, probes, and skip action.
 * @returns the visible window; a failed load destroys it before rejecting.
 */
export async function openWelcomeWindow(locale: DesktopLocale, operations: WelcomeOperations): Promise<BrowserWindow> {
  const options = welcomeWindowOptions(process.platform, locale)
  const window = new BrowserWindow(options)
  disposeActiveHandlers?.()
  let active = true
  const disposeHandlers = (): void => {
    if (!active) return
    active = false
    for (const channel of [
      WELCOME_IPC.saveDirectModel,
      WELCOME_IPC.probeDirectModel,
      WELCOME_IPC.connectHub,
      WELCOME_IPC.probeHub,
      WELCOME_IPC.skip,
    ]) {
      ipcMain.removeHandler(channel)
    }
    disposeActiveHandlers = undefined
  }
  disposeActiveHandlers = disposeHandlers
  const assertSender = (event: IpcMainInvokeEvent): void => {
    if (!active || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) {
      throw new Error('desktop welcome: rejected action from an unowned frame')
    }
  }
  ipcMain.handle(WELCOME_IPC.saveDirectModel, async (event, payload: unknown) => {
    assertSender(event)
    const parsed = parseDirectModelInput(payload)
    if (parsed === null) return { ok: false }
    return operations.saveDirectModel(parsed)
  })
  ipcMain.handle(WELCOME_IPC.probeDirectModel, async (event, payload: unknown) => {
    assertSender(event)
    const parsed = parseDirectModelInput(payload)
    if (parsed === null) return { ok: false, latencyMs: 0, message: resolveIntranetWelcomeMessages(locale.id).errEndpointRequired }
    return operations.probeDirectModel(parsed)
  })
  ipcMain.handle(WELCOME_IPC.connectHub, async (event, payload: unknown) => {
    assertSender(event)
    const parsed = parseHubInput(payload)
    if (parsed === null) return { ok: false }
    return operations.connectHub(parsed)
  })
  ipcMain.handle(WELCOME_IPC.probeHub, async (event, payload: unknown) => {
    assertSender(event)
    const parsed = parseHubInput(payload)
    if (parsed === null) return { ok: false, latencyMs: 0, message: resolveIntranetWelcomeMessages(locale.id).errHubRequired }
    return operations.probeHub(parsed)
  })
  ipcMain.handle(WELCOME_IPC.skip, async (event) => {
    assertSender(event)
    await operations.skip()
  })
  window.once('closed', disposeHandlers)
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => { event.preventDefault() })
  try {
    await window.loadFile(join(app.getAppPath(), 'renderer', 'welcome.html'))
  } catch (error) {
    disposeHandlers()
    if (!window.isDestroyed()) window.destroy()
    throw error
  }
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- Another window can replace ownership during loadFile.
  if (active && !window.isDestroyed()) {
    window.show()
  }
  return window
}
