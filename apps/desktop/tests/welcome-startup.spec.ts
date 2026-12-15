vi.mock('../src/web-document.ts', () => ({
  authenticateWebHost: async () => 'test-cookie',
  serveWebDocument: vi.fn(),
  forwardWebRequest: vi.fn(),
  removeLegacyHostCookies: async () => {},
}))
/** Intranet welcome startup uses Host metadata before transitioning to the workspace. */

import { afterEach, expect, it, vi } from 'vitest'
import type { BrowserWindowConstructorOptions } from 'electron'
import type { DesktopLocale } from '../src/locale.ts'
import type { WelcomeOperations } from '../src/welcome-api.ts'
import { DESKTOP_IPC } from '../src/ipc.ts'

const state = vi.hoisted(() => ({
  appListeners: new Map<string, (...args: unknown[]) => void>(),
  beforeRead: vi.fn(async () => {}),
  beforeWelcome: vi.fn(async () => {}),
  quit: vi.fn(),
  startHost: vi.fn().mockResolvedValue({ url: 'http://127.0.0.1:3080/?token=test', injections: [] }),
  stopHost: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
  loadWorkspace: vi.fn<(url: string) => Promise<void>>().mockResolvedValue(undefined),
  showWorkspace: vi.fn(),
  showInactiveWorkspace: vi.fn(),
  focusWorkspace: vi.fn(),
  openDevTools: vi.fn(),
  closeWelcome: vi.fn(),
  welcomeLocale: undefined as DesktopLocale | undefined,
  preference: 'zh',
  themePreference: 'light' as 'light' | 'dark' | 'system',
  hasConfiguredRoute: false,
  hasApiKey: false,
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  listeners: new Map<string, (...args: unknown[]) => void>(),
  contents: undefined as { mainFrame: { url: string }; send: ReturnType<typeof vi.fn> } | undefined,
  windowOptions: undefined as BrowserWindowConstructorOptions | undefined,
  menu: vi.fn(),
  operations: undefined as WelcomeOperations | undefined,
  nativeTheme: { themeSource: 'system', shouldUseDarkColors: false, on: vi.fn(), removeListener: vi.fn() },
  saveDirectModel: vi.fn(async () => ({ ok: true })),
  connectHub: vi.fn(async () => ({ ok: true })),
}))

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    name: 'Harness',
    requestSingleInstanceLock: () => true,
    setAsDefaultProtocolClient: vi.fn(),
    whenReady: () => Promise.resolve(),
    getLocale: () => 'en',
    getVersion: () => '1.0.0',
    setAboutPanelOptions: vi.fn(),
    getAppPath: () => '/development-app',
    getPath: (name: string) => name === 'userData' ? '/desktop-user-data' : `/development-${name}`,
    setAppLogsPath: vi.fn(),
    getPreferredSystemLanguages: () => ['zh-CN'],
    on: (name: string, callback: (...args: unknown[]) => void) => { state.appListeners.set(name, callback) },
    quit: state.quit,
    exit: vi.fn(),
  },
  powerMonitor: { on: vi.fn(), off: vi.fn() },
  BrowserWindow: class {
    constructor(options: BrowserWindowConstructorOptions) { state.windowOptions = options }
    private ready: (() => void) | undefined
    webContents = {
      mainFrame: { url: 'dsh-app://app/' },
      setWindowOpenHandler: vi.fn(),
      on: vi.fn(),
      once: vi.fn(),
      send: vi.fn(),
      openDevTools: state.openDevTools,
    }
    static getAllWindows() { return [] }
    once(name: string, callback: () => void) { if (name === 'ready-to-show') this.ready = callback; return this }
    on() { return this }
    isDestroyed() { return false }
    isMinimized() { return false }
    restore = vi.fn()
    focus = state.focusWorkspace
    hide = vi.fn()
    setBackgroundColor = vi.fn()
    show = state.showWorkspace
    showInactive = state.showInactiveWorkspace
    async loadURL(url: string) { state.contents = this.webContents; await state.loadWorkspace(url); this.ready?.() }
  },
  nativeTheme: state.nativeTheme,
  session: {
    defaultSession: {
      on: vi.fn(),
      cookies: {},
      setPermissionCheckHandler: vi.fn(),
      setPermissionRequestHandler: vi.fn(),
      webRequest: { onBeforeSendHeaders: vi.fn() },
    },
  },
  protocol: { registerSchemesAsPrivileged: vi.fn(), handle: vi.fn() },
  ipcMain: {
    handle: (name: string, callback: (...args: unknown[]) => unknown) => { state.handlers.set(name, callback) },
    on: (name: string, callback: (...args: unknown[]) => void) => { state.listeners.set(name, callback) },
  },
  dialog: { showErrorBox: vi.fn(), showMessageBox: vi.fn() },
  Menu: { buildFromTemplate: state.menu, setApplicationMenu: vi.fn() },
  nativeImage: { createFromPath: (path: string) => ({ path }) },
}))
vi.mock('../src/tray.ts', () => ({ DesktopTray: class { relabel() {} dispose() {} } }))
vi.mock('../src/paths.ts', () => ({ resolveDesktopPaths: () => ({ profile: '/profile' }) }))
vi.mock('../src/login-shell-environment.ts', async importOriginal => ({
  ...await importOriginal<typeof import('../src/login-shell-environment.ts')>(),
  readDesktopLoginShellEnvironment: async (base: NodeJS.ProcessEnv) => ({ environment: base, failures: [] }),
}))
vi.mock('../src/project-manager.ts', () => ({
  DesktopProjectManager: class {
    applyRelease = vi.fn(async () => {})
    disableAllPlugins = vi.fn(async () => undefined)
  },
}))
vi.mock('../src/host-process.ts', () => ({
  DesktopHostProcess: class {
    start = state.startHost
    stop = state.stopHost
    inspectQuit = vi.fn(async () => ({ activeTasks: false }))
    resolveDragResource = vi.fn()
  },
}))
vi.mock('../src/welcome-backend.ts', () => ({
  connectDesktopWelcome: () => ({
    readLocalePreference: async () => state.preference,
    read: async () => {
      await state.beforeRead()
      return {
        hasConfiguredRoute: state.hasConfiguredRoute,
        hasApiKey: state.hasApiKey,
        localePreference: state.preference,
        themePreference: state.themePreference,
      }
    },
    saveDirectModel: state.saveDirectModel,
    probeDirectModel: vi.fn(async () => ({ ok: true, latencyMs: 10, message: 'OK' })),
    connectHub: state.connectHub,
    probeHub: vi.fn(async () => ({ ok: true, latencyMs: 10, message: 'OK', models: ['dsh-fast'] })),
  }),
}))
vi.mock('../src/welcome-window.ts', () => ({
  openWelcomeWindow: async (locale: DesktopLocale, operations: WelcomeOperations) => {
    state.welcomeLocale = locale
    state.operations = operations
    await state.beforeWelcome()
    return {
      once: vi.fn(),
      close: state.closeWelcome,
      isDestroyed: () => false,
      show: vi.fn(),
      focus: vi.fn(),
      webContents: { send: vi.fn() },
    }
  },
}))

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

it('opens intranet welcome when unconfigured and enters workspace upon saving a direct model', async () => {
  vi.resetModules()
  vi.clearAllMocks()
  state.preference = 'zh'
  state.themePreference = 'light'
  state.hasConfiguredRoute = false
  state.hasApiKey = false
  state.operations = undefined

  vi.stubEnv('DSH_CLIENT_VERSION', '1.2.3')
  vi.stubEnv('DSH_DESKTOP_DEV_PROJECT_DIR', '/development-profile')
  vi.stubEnv('DSH_DESKTOP_NODE_BINARY', '/runtime/node')
  vi.stubEnv('DSH_DESKTOP_PNPM_ENTRY', '/runtime/pnpm')
  vi.stubEnv('DSH_DESKTOP_DSH_DIR', '/runtime/dsh')
  vi.stubEnv('DSH_DESKTOP_PRIMARY_RUNTIME_DIR', '/runtime/primary-runtime')
  vi.stubEnv('DSH_DESKTOP_HOST_INSPECT_PORT', undefined)
  vi.stubEnv('DSH_DESKTOP_OPEN_DEVTOOLS', '0')

  await import('../src/main.ts')
  await vi.waitFor(() => { expect(state.operations).toBeDefined() })

  expect(state.startHost).toHaveBeenCalledOnce()
  expect(state.welcomeLocale).toMatchObject({ id: 'zh-CN' })
  expect(state.showWorkspace).not.toHaveBeenCalled()

  const result = await state.operations!.saveDirectModel({
    modelId: 'qwen38-27b',
    protocol: 'openai-completions',
    urlMode: 'base',
    endpointUrl: 'http://intranet-llm.local/v1',
    authMode: 'verbatim',
    apiKey: 'raw-key',
  })
  expect(result).toEqual({ ok: true })
  expect(state.saveDirectModel).toHaveBeenCalledOnce()
  expect(state.showWorkspace).toHaveBeenCalledOnce()
  expect(state.closeWelcome).toHaveBeenCalledOnce()
  expect(state.contents!.send).toHaveBeenCalledWith(DESKTOP_IPC.enterWorkspace)

  state.hasConfiguredRoute = true
  const onboardingCheck = state.handlers.get(DESKTOP_IPC.onboardingApiKey)!
  const event = { sender: state.contents, senderFrame: state.contents!.mainFrame }
  expect(await onboardingCheck(event)).toBe(true)
})
