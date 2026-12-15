import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { join } from 'node:path'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import type { MenuItemConstructorOptions } from 'electron'
import { DESKTOP_IPC } from '../src/ipc.ts'
import { en, zh } from '../src/locale.ts'

type InvokeEvent = { sender?: unknown; senderFrame: { url: string } }
type InvokeHandler = (event: InvokeEvent, ...args: unknown[]) => unknown

const fileDrag = vi.hoisted(() => ({ dispose: vi.fn<() => Promise<void>>(), install: vi.fn() }))
vi.mock('../src/file-drag.ts', () => ({ installDesktopFileDrag: () => { fileDrag.install(); return fileDrag.dispose } }))

vi.mock('../src/web-document.ts', () => ({
  authenticateWebHost: async () => 'test-cookie',
  serveWebDocument: vi.fn(),
  forwardWebRequest: vi.fn(),
  removeLegacyHostCookies: harness.removeLegacyHostCookies,
}))

const harness = await vi.hoisted(async () => {
  const { EventEmitter } = await import('node:events')
  function deferred() {
    let resolve!: () => void
    let reject!: (error: Error) => void
    const promise = new Promise<void>((accept, decline) => { resolve = accept; reject = decline })
    return { promise, resolve, reject }
  }
  const windows: FakeWindow[] = []
  const powerMonitor = new EventEmitter()
  const hosts: FakeHost[] = []
  const handlers = new Map<string, InvokeHandler>()
  let preparing = deferred()
  let prepared = deferred()
  let hostStarted = deferred()
  let navigated = deferred()
  let dialogShown = deferred()
  let quitCompleted = deferred()
  const readLoginShell = async (base: NodeJS.ProcessEnv) => ({
    environment: { ...base, DSH_TEST_LOGIN_SHELL: 'login' },
    failures: [],
  })
  const loginShell = vi.fn((base: NodeJS.ProcessEnv, _config: unknown, _options: { signal?: AbortSignal }) => readLoginShell(base))
  const popup = vi.fn()
  const menuBuilder = vi.fn<(template: MenuItemConstructorOptions[]) => { popup: typeof popup }>(() => ({ popup }))
  const menu = Object.assign(menuBuilder, { buildFromTemplate: menuBuilder, setApplicationMenu: vi.fn() })
  class FakeWindow extends EventEmitter {
    destroyed = false
    readonly urls: string[] = []
    readonly webContents = Object.assign(new EventEmitter(), {
      id: 42,
      setWindowOpenHandler: vi.fn(),
      openDevTools: vi.fn(),
      getURL: () => this.urls.at(-1) ?? '',
      mainFrame: { url: '' },
      getZoomFactor: () => 1,
      isDestroyed: () => this.destroyed,
      setIgnoreMenuShortcuts: vi.fn(),
      focus: vi.fn(),
      sendInputEvent: vi.fn(),
      send: vi.fn(),
    })
    readonly shown = deferred()
    readonly show = vi.fn(() => { this.shown.resolve() })
    readonly showInactive = vi.fn()
    readonly hide = vi.fn()
    readonly focus = vi.fn()
    readonly restore = vi.fn()
    readonly setSize = vi.fn()
    readonly getBounds = vi.fn(() => ({ x: 0, y: 0, width: 800, height: 700 }))
    readonly setMinimumSize = vi.fn()
    readonly setTitleBarOverlay = vi.fn()
    readonly setVibrancy = vi.fn()
    readonly setBackgroundColor = vi.fn()
    constructor(readonly options: { show: boolean }) {
      super()
      windows.push(this)
    }
    isDestroyed() { return this.destroyed }
    isFullScreen() { return false }
    setFullScreen = vi.fn()
    isMinimized() { return false }
    isVisible() { return true }
    isFocused() { return true }
    async loadURL(url: string) {
      this.urls.push(url)
      this.webContents.mainFrame.url = url
      if (url === 'dsh-app://app/') navigated.resolve()
    }
    static getAllWindows() { return windows.filter(window => !window.destroyed) }
    setMenu() {}
    destroy() { this.destroyed = true; this.emit('closed') }
    close() {
      const event = { preventDefault: vi.fn() }
      this.emit('close', event)
      if (event.preventDefault.mock.calls.length === 0) this.destroy()
    }
  }
  class FakeHost {
    readonly inspectQuit = vi.fn(async () => ({ activeTasks: false, scheduledTasks: false }))
    url = 'http://127.0.0.1:3080/?token=test'
    fetch = vi.fn(async () => Response.json({ loggedIn: false, hasApiKey: true, writable: true, localePreference: null, themePreference: 'system' }))
    readonly ready = deferred()
    readonly exited = deferred()
    readonly start = vi.fn(() => { hostStarted.resolve(); return this.ready.promise.then(() => ({ url: this.url, injections: [] })) })
    readonly stop = vi.fn(() => {
      this.ready.reject(new Error('child stopped'))
      return this.exited.promise
    })
    constructor(
      readonly node: string, readonly runtime: string, readonly profile: string,
      readonly inspectPort?: number, readonly environment?: NodeJS.ProcessEnv, readonly onFailure?: (error: Error) => void,
      readonly primaryRuntime?: string,
      readonly packageManager?: { pnpm: string; nodeBin: string },
    ) { hosts.push(this) }
  }
  const app = Object.assign(new EventEmitter(), {
    isPackaged: true,
    name: 'Desktop test',
    whenReady: () => Promise.resolve(),
    getLocale: (): string => 'zh-CN',
    getPreferredSystemLanguages: () => ['zh-CN'],
    getVersion: () => '0.2.2-rc.2',
    getAppPath: (): string => 'desktop-test-app',
    setAppLogsPath: vi.fn(),
    getPath: vi.fn<(name: string) => string>(),
    setAboutPanelOptions: vi.fn(),
    requestSingleInstanceLock: () => true,
    setAsDefaultProtocolClient: vi.fn(),
    exit: vi.fn(),
    relaunch: vi.fn(),
    focus: vi.fn(),
    quit: vi.fn(() => {
      const event = { preventDefault: vi.fn() }
      app.emit('before-quit', event)
      if (event.preventDefault.mock.calls.length === 0) quitCompleted.resolve()
    }),
  })
  const nativeTheme = new class extends EventEmitter {
    themeSource = 'system'
    shouldUseDarkColors = false
  }()
  class FakeTray extends EventEmitter {
    readonly setToolTip = vi.fn()
    readonly setContextMenu = vi.fn()
    readonly destroy = vi.fn()
  }
  return {
    windows, hosts, handlers, app, FakeWindow, FakeHost, powerMonitor, nativeTheme, FakeTray,
    menu, popup, socketHeaders: vi.fn(), connectWelcome: vi.fn(), removeLegacyHostCookies: vi.fn(async () => {}), hostCookies: {},
    loginShell, readLoginShell,
    ipcOn: vi.fn(),
    dialog: { showOpenDialog: vi.fn(), showErrorBox: vi.fn(), showMessageBox: vi.fn() },
    openExternal: vi.fn(async () => {}),
    showItemInFolder: vi.fn(),
    protocolHandle: vi.fn<(scheme: string, handler: (request: Request) => Response | Promise<Response>) => void>(),
    applyRelease: vi.fn(() => { preparing.resolve(); return prepared.promise }),
    disableAllPlugins: vi.fn(async () => 'desktop-test-profile/cordis.patch.yml.bak'),
    get preparing() { return preparing },
    get prepared() { return prepared },
    get hostStarted() { return hostStarted },
    get navigated() { return navigated },
    get dialogShown() { return dialogShown },
    get quitCompleted() { return quitCompleted },
    reset() {
      windows.length = 0
      hosts.length = 0
      handlers.clear()
      app.removeAllListeners()
      powerMonitor.removeAllListeners()
      app.isPackaged = true
      loginShell.mockReset().mockImplementation(base => readLoginShell(base))
      nativeTheme.removeAllListeners()
      nativeTheme.themeSource = 'system'
      nativeTheme.shouldUseDarkColors = false
      preparing = deferred()
      prepared = deferred()
      hostStarted = deferred()
      navigated = deferred()
      dialogShown = deferred()
      quitCompleted = deferred()
      fileDrag.install.mockReset()
      fileDrag.dispose.mockReset().mockResolvedValue(undefined)
    },
  }
})

vi.mock('electron', () => ({
  app: harness.app,
  BrowserWindow: harness.FakeWindow,
  dialog: harness.dialog,
  shell: { openExternal: harness.openExternal, showItemInFolder: harness.showItemInFolder },
  nativeTheme: harness.nativeTheme,
  ipcMain: {
    on: harness.ipcOn,
    handle: (channel: string, handler: InvokeHandler) => {
      if (harness.handlers.has(channel)) throw new Error(`duplicate IPC handler ${channel}`)
      harness.handlers.set(channel, handler)
    },
    removeHandler: (channel: string) => { harness.handlers.delete(channel) },
  },
  Menu: { setApplicationMenu: harness.menu.setApplicationMenu, buildFromTemplate: harness.menu },
  session: {
    defaultSession: {
      on: vi.fn(),
      cookies: harness.hostCookies,
      setPermissionCheckHandler: vi.fn(),
      setPermissionRequestHandler: vi.fn(),
      webRequest: { onBeforeSendHeaders: harness.socketHeaders },
    },
  },
  protocol: { registerSchemesAsPrivileged: vi.fn(), handle: harness.protocolHandle },
  powerMonitor: harness.powerMonitor,
  Tray: harness.FakeTray,
  nativeImage: { createFromPath: (path: string) => ({ path }) },
}))
vi.mock('../src/login-shell-environment.ts', async importOriginal => ({
  ...await importOriginal<typeof import('../src/login-shell-environment.ts')>(),
  readDesktopLoginShellEnvironment: harness.loginShell,
}))
vi.mock('../src/paths.ts', () => ({ resolveDesktopPaths: () => ({ profile: 'desktop-test-profile' }) }))
vi.mock('../src/project-manager.ts', () => ({
  DesktopProjectManager: class {
    readonly applyRelease = harness.applyRelease
    disableAllPlugins = harness.disableAllPlugins
  },
}))
vi.mock('../src/host-process.ts', async importOriginal => ({
  ...await importOriginal<typeof import('../src/host-process.ts')>(),
  DesktopHostProcess: harness.FakeHost,
}))
vi.mock('../src/welcome-backend.ts', () => ({
  connectDesktopWelcome: (...args: unknown[]) => {
    harness.connectWelcome(...args)
    return {
      analyticsEnabled: async () => false,
      report: vi.fn(async () => {}),
      readLocalePreference: async () => null,
      read: async (): Promise<unknown> => (await harness.hosts.at(-1)!.fetch()).json() as Promise<unknown>,
      save: async () => ({ ok: true }),
      account: { watch: vi.fn(() => () => {}), state: async () => ({ status: 'signed-out', attempt: null, links: { usageUrl: '', topUpUrl: '' } }) },
    }
  },
}))

async function bootDesktop(): Promise<(typeof harness.hosts)[number]> {
  await import('../src/main.ts')
  await harness.preparing.promise
  harness.prepared.resolve()
  await harness.hostStarted.promise
  const host = harness.hosts[0]!
  host.ready.resolve()
  await harness.windows[0]!.shown.promise
  return host
}

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  harness.reset()
  const userData = mkdtempSync(join(tmpdir(), 'dsh-main-user-data-'))
  onTestFinished(() => { rmSync(userData, { recursive: true, force: true }) })
  harness.app.getPath.mockImplementation(name => name === 'userData' ? userData : join(userData, `desktop-test-${name}`))
  harness.dialog.showMessageBox.mockImplementation((options: { title?: string }) => {
    if (options.title !== en.startupFailed && options.title !== zh.startupFailed) return Promise.resolve({ response: 1 })
    harness.dialogShown.resolve()
    return new Promise(() => {})
  })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'info').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.stubEnv('DSH_DESKTOP_PNPM_ENTRY', 'test-pnpm')
  vi.stubEnv('DSH_DESKTOP_DSH_DIR', 'test-runtime')
  vi.stubEnv('DSH_DESKTOP_PRIMARY_RUNTIME_DIR', 'test-primary-runtime')
  vi.stubGlobal('process', { ...process, platform: 'win32', arch: 'x64', resourcesPath: 'desktop-test-resources' })
  vi.stubEnv('DSH_DESKTOP_HOST_INSPECT_PORT', undefined)
  vi.stubEnv('DSH_CLIENT_VERSION', '0.2.2-rc.2')
})

afterEach(async () => {
  harness.prepared.resolve()
  for (const host of harness.hosts) { host.ready.resolve(); host.exited.resolve() }
  harness.app.quit()
  await harness.quitCompleted.promise
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('intranet desktop main startup', () => {
  it.each([true, false])('selects the package manager before Host startup (packaged=%s)', async (packaged) => {
    harness.app.isPackaged = packaged
    const host = await bootDesktop()
    expect(host.node).toBe(process.execPath)
    expect(host.primaryRuntime).toBe(packaged
      ? join('desktop-test-resources', 'runtime', 'primary-runtime') : 'test-primary-runtime')
    expect(host.packageManager).toMatchObject({
      pnpm: packaged
        ? join('desktop-test-resources', 'runtime', 'primary-runtime', 'dependencies', 'pnpm', 'bin', 'pnpm.mjs')
        : 'test-pnpm',
      nodeBin: packaged ? join('desktop-test-resources', 'runtime', 'bin') : join('desktop-test-app', 'scripts', 'node-bin'),
    })
  })

  it('registers zero public updater or DeepSeek platform IPC handlers and writes no crash logs', async () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-main-intranet-'))
    onTestFinished(() => { rmSync(root, { recursive: true, force: true }) })
    writeFileSync(join(root, 'app.asar'), 'archive fixture')
    harness.app.isPackaged = false
    vi.stubEnv('DSH_DESKTOP_DSH_DIR', join(root, 'app.asar', 'dsh'))
    await bootDesktop()
    const channels = [...harness.handlers.keys()]
    expect(channels).toContain(DESKTOP_IPC.boot)
    expect(channels.some(name => name.includes('update'))).toBe(false)
    expect(channels.some(name => name.includes('platform'))).toBe(false)
    expect(existsSync(harness.app.getPath('logs'))).toBe(false)
  })
})
