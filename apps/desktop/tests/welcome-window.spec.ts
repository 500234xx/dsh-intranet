import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveDesktopLocale } from '../src/locale.ts'
import { needsWelcome, WELCOME_IPC, type WelcomeOperations } from '../src/welcome-api.ts'

const electron = vi.hoisted(() => ({
  create: vi.fn<(options: unknown) => ReturnType<typeof createWindow>>(),
  root: '/desktop-app',
  handlers: new Map<string, (event: unknown, value?: unknown) => Promise<unknown>>(),
}))
vi.mock('electron', () => ({
  app: { getAppPath: () => electron.root },
  BrowserWindow: vi.fn(function (options: unknown) { return electron.create(options) }),
  ipcMain: {
    handle: (name: string, handler: (event: unknown, value?: unknown) => Promise<unknown>) => {
      if (electron.handlers.has(name)) throw new Error(`duplicate IPC handler: ${name}`)
      electron.handlers.set(name, handler)
    },
    removeHandler: (name: string) => electron.handlers.delete(name),
  },
}))

const { openWelcomeWindow, welcomeWindowOptions } = await import('../src/welcome-window.ts')

function createWindow() {
  return {
    webContents: {
      mainFrame: {},
      setWindowOpenHandler: vi.fn<(handler: () => { action: string }) => void>(),
      on: vi.fn<(name: string, handler: (event: { preventDefault(): void }) => void) => void>(),
    },
    loadFile: vi.fn<(path: string) => Promise<undefined>>().mockResolvedValue(undefined),
    isDestroyed: vi.fn().mockReturnValue(false),
    destroy: vi.fn(),
    show: vi.fn(),
    once: vi.fn<(name: string, callback: () => void) => void>(),
  }
}

beforeEach(() => { electron.create.mockReset(); electron.handlers.clear() })

const operations: WelcomeOperations = {
  saveDirectModel: () => Promise.resolve({ ok: true }),
  probeDirectModel: () => Promise.resolve({ ok: true, status: 200, latencyMs: 12, message: 'OK' }),
  connectHub: () => Promise.resolve({ ok: true }),
  probeHub: () => Promise.resolve({ ok: true, status: 200, latencyMs: 15, message: 'OK', models: ['dsh-fast'] }),
  skip: () => Promise.resolve(),
}

describe('desktop intranet welcome window', () => {
  it.each(['darwin', 'win32', 'linux'] as const)('keeps the %s welcome window fixed-size and sandboxed', (platform) => {
    const options = welcomeWindowOptions(platform, resolveDesktopLocale('zh-CN'))
    expect(options).toMatchObject({
      width: 640, height: 740, useContentSize: true, center: true, show: false,
      resizable: false, maximizable: false, fullscreenable: false,
      webPreferences: {
        nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true,
        additionalArguments: ['--dsh-welcome-locale=zh-CN'],
      },
    })
    expect(options.webPreferences?.preload).toMatch(/preload-welcome\.cjs$/u)
    if (platform === 'darwin') {
      expect(options.vibrancy).toBe('menu')
      expect(options.visualEffectState).toBe('active')
    } else if (platform === 'win32') {
      expect(options.backgroundMaterial).toBe('acrylic')
      expect(options.titleBarOverlay).toMatchObject({ height: 42 })
    } else {
      expect(options.backgroundColor).toBe('#FFFFFF')
    }
  })

  it('waits for its local document and blocks renderer navigation', async () => {
    const window = createWindow()
    const loaded = Promise.withResolvers<undefined>()
    window.loadFile.mockReturnValue(loaded.promise)
    electron.create.mockReturnValue(window)
    const opening = openWelcomeWindow(resolveDesktopLocale('en'), operations)
    expect(window.show).not.toHaveBeenCalled()
    expect(window.loadFile).toHaveBeenCalledWith(join(electron.root, 'renderer', 'welcome.html'))
    expect(window.webContents.setWindowOpenHandler.mock.calls[0]![0]()).toEqual({ action: 'deny' })
    const event = { preventDefault: vi.fn() }
    window.webContents.on.mock.calls[0]![1](event)
    expect(event.preventDefault).toHaveBeenCalledOnce()
    loaded.resolve(undefined)
    expect(await opening).toBe(window)
    expect(window.show).toHaveBeenCalledOnce()
  })

  it('destroys a window whose document fails to load and cleans up IPC handlers', async () => {
    const window = createWindow()
    window.loadFile.mockRejectedValue(new Error('missing welcome document'))
    electron.create.mockReturnValue(window)
    await expect(openWelcomeWindow(resolveDesktopLocale('en'), operations)).rejects.toThrow('missing welcome document')
    expect(window.destroy).toHaveBeenCalledOnce()
    expect(electron.handlers.size).toBe(0)
  })

  it('validates sender ownership and payloads and removes handlers on close', async () => {
    const window = createWindow()
    electron.create.mockReturnValue(window)
    const saveDirectModel = vi.fn((payload: Parameters<typeof operations.saveDirectModel>[0]) => operations.saveDirectModel(payload))
    const connectHub = vi.fn((payload: Parameters<typeof operations.connectHub>[0]) => operations.connectHub(payload))
    const skip = vi.fn(() => operations.skip())
    await openWelcomeWindow(resolveDesktopLocale('zh-CN'), { ...operations, saveDirectModel, connectHub, skip })
    const own = { sender: window.webContents, senderFrame: window.webContents.mainFrame }

    const saveDirect = electron.handlers.get(WELCOME_IPC.saveDirectModel)!
    await expect(saveDirect({ ...own, senderFrame: {} }, {})).rejects.toThrow('unowned frame')
    expect(await saveDirect(own, { modelId: 'qwen38-27b', endpointUrl: 'ftp://invalid', protocol: 'openai-completions', urlMode: 'base', authMode: 'none' })).toEqual({ ok: false })
    expect(saveDirectModel).not.toHaveBeenCalled()

    expect(await saveDirect(own, {
      modelId: 'qwen38-27b',
      endpointUrl: 'http://intranet-llm.local/v1',
      protocol: 'openai-completions',
      urlMode: 'base',
      authMode: 'verbatim',
      apiKey: 'raw-key',
    })).toEqual({ ok: true })
    expect(saveDirectModel).toHaveBeenCalledOnce()

    const saveHub = electron.handlers.get(WELCOME_IPC.connectHub)!
    expect(await saveHub(own, { baseUrl: 'http://hub.local:8000', apiKey: '' })).toEqual({ ok: false })
    expect(await saveHub(own, { baseUrl: 'http://hub.local:8000', apiKey: 'ak-test' })).toEqual({ ok: true })
    expect(connectHub).toHaveBeenCalledOnce()

    await electron.handlers.get(WELCOME_IPC.skip)!(own)
    expect(skip).toHaveBeenCalledOnce()

    window.once.mock.calls[0]![1]()
    expect(electron.handlers.size).toBe(0)
  })

  it('only requires welcome when neither an intranet route nor a native model key is configured', () => {
    expect(needsWelcome({ hasConfiguredRoute: false, hasApiKey: false })).toBe(true)
    expect(needsWelcome({ hasConfiguredRoute: true, hasApiKey: false })).toBe(false)
    expect(needsWelcome({ hasConfiguredRoute: false, hasApiKey: true })).toBe(false)
    expect(needsWelcome({ hasConfiguredRoute: true, hasApiKey: true })).toBe(false)
  })
})
