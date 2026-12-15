/** Localized welcome copy and intranet route configuration actions exposed to the welcome renderer. */

import { contextBridge, ipcRenderer } from 'electron'
import { resolveDesktopLocale } from './locale.ts'
import { resolveIntranetWelcomeMessages } from './welcome-locale.ts'
import {
  WELCOME_IPC,
  type WelcomeActionResult,
  type WelcomeApi,
  type WelcomeDirectModelInput,
  type WelcomeHubInput,
  type WelcomeProbeResult,
} from './welcome-api.ts'

const prefix = '--dsh-welcome-locale='
const locale = process.argv.find(argument => argument.startsWith(prefix))?.slice(prefix.length)
if (locale === undefined) throw new Error('desktop welcome: missing window locale')
const desktopLocale = resolveDesktopLocale(locale)
const api: WelcomeApi = {
  ...desktopLocale,
  intranet: resolveIntranetWelcomeMessages(desktopLocale.id),
  saveDirectModel: (input: WelcomeDirectModelInput) =>
    ipcRenderer.invoke(WELCOME_IPC.saveDirectModel, input) as Promise<WelcomeActionResult>,
  probeDirectModel: (input: WelcomeDirectModelInput) =>
    ipcRenderer.invoke(WELCOME_IPC.probeDirectModel, input) as Promise<WelcomeProbeResult>,
  connectHub: (input: WelcomeHubInput) =>
    ipcRenderer.invoke(WELCOME_IPC.connectHub, input) as Promise<WelcomeActionResult>,
  probeHub: (input: WelcomeHubInput) =>
    ipcRenderer.invoke(WELCOME_IPC.probeHub, input) as Promise<WelcomeProbeResult>,
  skip: () => ipcRenderer.invoke(WELCOME_IPC.skip) as Promise<void>,
}
contextBridge.exposeInMainWorld('dshWelcome', api)
