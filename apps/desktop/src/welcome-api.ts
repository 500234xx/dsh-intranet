/** 内网配置页暴露给独立渲染进程的操作。 */

import type { DesktopLocale } from './locale.ts'
import type { IntranetSetupInput } from '@deepseek-ai/dsh-app-boot/src/intranet-desktop.ts'

/** 配置页存在期间才注册的私有通道。 */
export const WELCOME_IPC = {
  saveSetup: 'dsh-welcome:save-setup',
  readSetup: 'dsh-welcome:read-setup',
  takeNotice: 'dsh-welcome:take-notice',
} as const

/** 写入结果不带 Host 诊断，避免把 Key 带回界面。 */
export type WelcomeSaveResult = { readonly ok: true } | { readonly ok: false; readonly reason?: 'required' | 'base-url' | 'failed' }

/** 配置页预填的模型名，可改。放在渲染端能直接引用的契约文件里，不带 Node API。 */
export const INTRANET_DEFAULT_MODEL = 'qwen38-27b'

/** 配置页打开时可以预填的三项。Key 只在本机窗口里出现。 */
export interface IntranetSetupDraft {
  readonly model: string
  readonly baseURL: string
  readonly authorization: string
}

/** 主进程提供给配置页的操作。 */
export interface WelcomeOperations {
  /** @returns 已保存的三项；模型名为空时由页面预填默认值。 */
  readSetup(): Promise<IntranetSetupDraft>
  /**
   * 写入 intranet provider 并进入主界面。
   * @param input - 模型名、API 地址、Authorization 完整值。
   * @returns 是否写入成功。
   */
  saveSetup(input: IntranetSetupInput): Promise<WelcomeSaveResult>
}

/** 渲染进程看到的配置页 API。 */
export type WelcomeApi = DesktopLocale & WelcomeOperations

/**
 * 内网 provider 没配齐时显示配置页。不再看 DeepSeek 登录或 apiKeyEnv。
 * @param authentication - `hasApiKey` 表示模型名、地址、Key 都已写入。
 * @returns 三者任一为空时为 true。
 */
export function needsWelcome(authentication: { readonly hasApiKey?: boolean }): boolean {
  return authentication.hasApiKey !== true
}
