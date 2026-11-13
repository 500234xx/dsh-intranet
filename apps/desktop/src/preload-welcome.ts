/** 配置页预加载：只暴露三项读写，不接触账号。 */

import { contextBridge, ipcRenderer } from 'electron'
import { resolveDesktopLocale } from './locale.ts'
import { WELCOME_IPC, type IntranetSetupDraft, type WelcomeApi, type WelcomeSaveResult } from './welcome-api.ts'
import type { IntranetSetupInput } from '@deepseek-ai/dsh-app-boot/src/intranet-desktop.ts'

const prefix = '--dsh-welcome-locale='
const locale = process.argv.find(argument => argument.startsWith(prefix))?.slice(prefix.length)
if (locale === undefined) throw new Error('desktop welcome: missing window locale')
const api: WelcomeApi = {
  ...resolveDesktopLocale(locale),
  readSetup: () => ipcRenderer.invoke(WELCOME_IPC.readSetup) as Promise<IntranetSetupDraft>,
  saveSetup: (input: IntranetSetupInput) => ipcRenderer.invoke(WELCOME_IPC.saveSetup, input) as Promise<WelcomeSaveResult>,
}
contextBridge.exposeInMainWorld('dshWelcome', api)
