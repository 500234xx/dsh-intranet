/** Operations available to the isolated native intranet welcome renderer. */

import type { DesktopLocale } from './locale.ts'
import type { IntranetWelcomeMessages } from './welcome-locale.ts'

/** Private native welcome channels, installed only while its window exists. */
export const WELCOME_IPC = {
  saveDirectModel: 'dsh-welcome:save-direct-model',
  probeDirectModel: 'dsh-welcome:probe-direct-model',
  connectHub: 'dsh-welcome:connect-hub',
  probeHub: 'dsh-welcome:probe-hub',
  skip: 'dsh-welcome:skip',
} as const

/** Payload submitted from Tab 1 (Direct Intranet Model). */
export interface WelcomeDirectModelInput {
  readonly displayName?: string
  readonly modelId: string
  readonly protocol: 'openai-completions' | 'anthropic-messages'
  readonly urlMode: 'base' | 'exact'
  readonly endpointUrl: string
  readonly authMode: 'none' | 'bearer' | 'verbatim' | 'custom-header'
  readonly authHeaderName?: string
  readonly apiKey?: string
  readonly extraBody?: Readonly<Record<string, unknown>>
}

/** Payload submitted from Tab 2 (Optional Xiaoxin Web Hub). */
export interface WelcomeHubInput {
  readonly baseUrl: string
  readonly apiKey: string
}

/** Safe outcome for write operations in Welcome. */
export interface WelcomeActionResult {
  readonly ok: boolean
  readonly error?: string
}

/** Safe outcome for connectivity probes in Welcome. */
export interface WelcomeProbeResult {
  readonly ok: boolean
  readonly status?: number
  readonly latencyMs: number
  readonly message: string
  readonly models?: readonly string[]
}

/** Host-owned operations used by the dual-mode intranet welcome window. */
export interface WelcomeOperations {
  /** Save a direct five-element intranet model and enter the workspace. */
  saveDirectModel(input: WelcomeDirectModelInput): Promise<WelcomeActionResult>
  /** Probe a direct intranet model with a minimal `max_tokens=1` request. */
  probeDirectModel(input: WelcomeDirectModelInput): Promise<WelcomeProbeResult>
  /** Connect outbound to an optional Xiaoxin Web hub, sync tiers, and enter the workspace. */
  connectHub(input: WelcomeHubInput): Promise<WelcomeActionResult>
  /** Probe an optional Xiaoxin Web hub outbound and list discovered model tiers. */
  probeHub(input: WelcomeHubInput): Promise<WelcomeProbeResult>
  /** Enter the workspace without saving a route during this launch. */
  skip(): Promise<void>
}

/** Complete preload API exposed to the welcome renderer as `window.dshWelcome`. */
export type WelcomeApi = DesktopLocale & WelcomeOperations & {
  readonly intranet: IntranetWelcomeMessages
}

/** Configuration facts supplied at cold start. */
export interface WelcomeAuthentication {
  /** True when at least one Xiaoxin direct model or connected Web hub is configured. */
  readonly hasConfiguredRoute: boolean
  /** True when at least one native `llm-pi-ai` provider credential is configured. */
  readonly hasApiKey: boolean
}

/**
 * Decide whether startup requires the intranet welcome window.
 * @param authentication - current intranet route and native `llm-pi-ai` key presence.
 * @returns true only when neither a Xiaoxin route nor a native model key is configured.
 */
export function needsWelcome(authentication: WelcomeAuthentication): boolean {
  return !authentication.hasConfiguredRoute && !authentication.hasApiKey
}
