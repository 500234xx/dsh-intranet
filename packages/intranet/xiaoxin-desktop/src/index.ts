/**
 * `@deepseek-ai/dsh-intranet-desktop` — Host runtime plugin for Xiaoxin Desktop (geek intranet edition).
 * Starts the loopback `127.0.0.1:18935` bridge (with `EADDRINUSE` dynamic fallback), installs bundled
 * pure-offline general skills idempotently, exports `DSH_OPEN_API_URL` / `DSH_SPEECH_TRANSCRIBE_URL`,
 * syncs managed intranet models into `llm-pi-ai`, registers intranet speech and KB tools, mounts
 * `/api/xiaoxin-desktop/*` routes (models, hub, services, local memory, dual-source toolbox), and
 * injects Xiaoxin branding + Qingheng CSS tokens.
 * @module @deepseek-ai/dsh-intranet-desktop
 */

import { delimiter, join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-agent-preset-registry'
import type {} from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-credentials'
import type {} from '@deepseek-ai/dsh-experimental-speech-to-text'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type {} from '@deepseek-ai/dsh-mcp-manager'
import type {} from '@deepseek-ai/dsh-plugin-manager'
import type {} from '@deepseek-ai/dsh-settings'
import type {} from '@deepseek-ai/dsh-shell-env'
import type {} from '@deepseek-ai/dsh-tools'
import { registerXiaoxinBranding } from './branding.ts'
import { XiaoxinConfigStore } from './config-store.ts'
import { registerXiaoxinHttpRoutes } from './http-routes.ts'
import { registerXiaoxinKbTools } from './kb-tools.ts'
import { DEFAULT_LOOPBACK_PORT, XiaoxinLoopbackBridge } from './loopback-bridge.ts'
import { LocalMemoryStore } from './memory-store.ts'
import { installBundledCli, installBundledSkills } from './skills-installer.ts'
import { registerIntranetSpeechProvider } from './speech-provider.ts'
import { XiaoxinToolboxService } from './toolbox-service.ts'
import type { LocalMcpServerSpec, MemoryCategoryKey } from './types.ts'

export {
  QINGHENG_THEME_CSS,
  XIAOXIN_BRAND_DATA_URI,
  XIAOXIN_BRAND_SVG,
  XIAOXIN_DESKTOP_TITLE,
  registerXiaoxinBranding,
} from './branding.ts'
export {
  CLOUD_HUB_KEY_REF,
  CLOUD_HUB_PROVIDER_ID,
  LOCAL_BRIDGE_TOKEN_ENV,
  XiaoxinConfigStore,
  modelCredentialRef,
  normalizeNodeSlug,
  serviceCredentialRef,
} from './config-store.ts'
export type { XiaoxinConfigStoreHostServices, XiaoxinConfigStoreOptions } from './config-store.ts'
export { registerXiaoxinHttpRoutes } from './http-routes.ts'
export type { XiaoxinRouteExtensions } from './http-routes.ts'
export { createXiaoxinKbTools, registerXiaoxinKbTools } from './kb-tools.ts'
export {
  DEFAULT_BRIDGE_TIMEOUT_MS,
  DEFAULT_LOOPBACK_PORT,
  DEFAULT_PROBE_TIMEOUT_MS,
  XiaoxinLoopbackBridge,
  buildHubOpenApiCandidates,
  buildOutboundAuthHeader,
  classifyOpenGatewayCapability,
  probeCloudHub,
  probeModelNode,
  resolveHubOpenApiUrl,
  resolveModelTargetUrl,
  rewriteModelRequestBody,
} from './loopback-bridge.ts'
export type { LoopbackBridgeOptions, OpenGatewayCapability, SecretResolver } from './loopback-bridge.ts'
export { LocalMemoryStore, MEMORY_CATEGORIES, resolveLocalMemoryDbPath } from './memory-store.ts'
export type { MemoryQueryOptions } from './memory-store.ts'
export {
  BUNDLED_GENERAL_SKILL_IDS,
  installBundledCli,
  installBundledSkills,
  resolveBundledBinRoot,
  resolveBundledSkillsRoot,
} from './skills-installer.ts'
export type { BundledCliInstallResult, BundledSkillInstallResult } from './skills-installer.ts'
export {
  INTRANET_SPEECH_PROVIDER_ID,
  createIntranetSpeechProvider,
  registerIntranetSpeechProvider,
} from './speech-provider.ts'
export { XiaoxinToolboxService, extractZipEntries } from './toolbox-service.ts'
export type { XiaoxinToolboxServiceOptions } from './toolbox-service.ts'
export type * from './types.ts'

/** Stable Cordis plugin name. */
export const name = 'xiaoxin-desktop'

/**
 * Required top-level Cordis services (empty: the loopback bridge and branding activate
 * unconditionally, while every optional Host service mounts reactively via `ctx.inject`).
 */
export const inject: readonly string[] = []

/** Optional Host services wired opportunistically via reactive `ctx.inject` scopes or live lookups. */
export const OPTIONAL_HOST_SERVICES = [
  'agentPresets',
  'connection',
  'settings',
  'credentials',
  'shellEnv',
  'speechToText',
  'tools',
  'mcpManager',
  'pluginManager',
  'webServer',
] as const

/** Plugin configuration schema. */
export interface Config {
  /** Preferred loopback bind port (`DSH_OPEN_LOOPBACK_PORT` overrides when set). */
  readonly loopbackPort: number
}

/** Schemastery validator for {@link Config}. */
export const Config: z<Config> = z.object({
  loopbackPort: z.natural().max(65535).default(DEFAULT_LOOPBACK_PORT),
})

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Resolve the preferred loopback port: respects explicit `DSH_OPEN_LOOPBACK_PORT` when non-empty
 * and valid, otherwise falls back to `configPort` (default `18935`).
 * @param envValue - raw `DSH_OPEN_LOOPBACK_PORT` environment string.
 * @param configPort - validated `Config.loopbackPort`.
 * @returns resolved loopback port number.
 */
export function resolvePreferredLoopbackPort(envValue: string | undefined, configPort: number): number {
  const trimmed = envValue?.trim()
  if (trimmed !== undefined && trimmed !== '') {
    const parsed = Number(trimmed)
    if (Number.isSafeInteger(parsed) && parsed >= 0 && parsed <= 65535) return parsed
  }
  return configPort
}

/**
 * Activate the Xiaoxin Desktop intranet runtime on the Host Cordis context.
 * Awaits the loopback bridge listener before resolving so Host readiness guarantees live routes.
 * @param ctx - Host Cordis context.
 * @param config - validated plugin configuration.
 */
export async function apply(ctx: Context, config: Config): Promise<void> {
  const store = new XiaoxinConfigStore({ ctx })
  const memoryStore = new LocalMemoryStore(store.dshHome)
  const preferredPort = resolvePreferredLoopbackPort(process.env.DSH_OPEN_LOOPBACK_PORT, config.loopbackPort)
  const bridge = new XiaoxinLoopbackBridge({
    preferredPort,
    getConfig: () => store.getConfig(),
    resolveSecret: ref => store.resolveSecret(ref),
    log: {
      info: (message) => { ctx.logger.info(message) },
      warn: (message) => { ctx.logger.warn(message) },
    },
  })
  const toolbox = new XiaoxinToolboxService({
    dshHome: store.dshHome,
    store,
    ctx,
    getBridgeOpenApiUrl: () => bridge.openApiBaseUrl,
  })

  try {
    installBundledSkills(store.dshHome)
  } catch (error) {
    ctx.logger.warn('xiaoxin-desktop: failed to install bundled skills', error)
  }

  let cliBinDir = join(store.dshHome, 'bin')
  let cliScriptPath = join(cliBinDir, 'dsh-open.py')
  try {
    const cliResult = installBundledCli(store.dshHome)
    cliBinDir = cliResult.binDir
    cliScriptPath = cliResult.scriptPath
  } catch (error) {
    ctx.logger.warn('xiaoxin-desktop: failed to install bundled dsh-open CLI', error)
  }

  ctx.effect(() => registerXiaoxinBranding(ctx), 'xiaoxin-desktop: branding injection')

  ctx.effect(() => {
    const previousPath = process.env.PATH
    const segments = (previousPath ?? '').split(delimiter).filter(Boolean)
    const alreadyPresent = segments.some(segment => (
      process.platform === 'win32'
        ? segment.toLowerCase() === cliBinDir.toLowerCase()
        : segment === cliBinDir
    ))
    if (!alreadyPresent) {
      process.env.PATH = previousPath ? `${cliBinDir}${delimiter}${previousPath}` : cliBinDir
    }
    return () => {
      if (!alreadyPresent) {
        if (previousPath === undefined) delete process.env.PATH
        else process.env.PATH = previousPath
      }
    }
  }, 'xiaoxin-desktop: dsh-open PATH')

  let disposed = false
  const isDisposed = (): boolean => disposed
  const previousOpenUrl = process.env.DSH_OPEN_API_URL
  const previousSpeechUrl = process.env.DSH_SPEECH_TRANSCRIBE_URL

  const bridgeReady = bridge.start().then(async () => {
    if (isDisposed()) {
      await bridge.stop()
      return
    }
    const openApiUrl = bridge.openApiBaseUrl
    const speechUrl = `${openApiUrl}/speech/v1/audio/transcriptions`
    process.env.DSH_OPEN_API_URL = openApiUrl
    process.env.DSH_SPEECH_TRANSCRIBE_URL = speechUrl
  }).catch((error: unknown) => {
    ctx.logger.error('xiaoxin-desktop: loopback bridge startup failed', error)
  })

  ctx.effect(() => async () => {
    disposed = true
    await bridgeReady
    await bridge.stop()
    if (previousOpenUrl === undefined) delete process.env.DSH_OPEN_API_URL
    else process.env.DSH_OPEN_API_URL = previousOpenUrl
    if (previousSpeechUrl === undefined) delete process.env.DSH_SPEECH_TRANSCRIBE_URL
    else process.env.DSH_SPEECH_TRANSCRIBE_URL = previousSpeechUrl
  }, 'xiaoxin-desktop: loopback bridge lifecycle')

  const routeExtensions = {
    ensureReady: () => bridgeReady,
    memory: {
      list: (url: URL) => {
        const category = url.searchParams.get('category')
        const project = url.searchParams.get('project')
        const query = url.searchParams.get('q')
        return Promise.resolve(memoryStore.list({
          ...(category !== null && category !== '' ? { category } : {}),
          ...(project !== null && project !== '' ? { project } : {}),
          ...(query !== null && query !== '' ? { query } : {}),
        }))
      },
      save: (body: Record<string, unknown>) => {
        const keywords = Array.isArray(body.keywords)
          ? body.keywords.map(item => String(item ?? ''))
          : typeof body.keywords === 'string'
            ? body.keywords.split(/[,，、\n]+/u).map(item => item.trim()).filter(Boolean)
            : undefined
        const saved = memoryStore.save({
          ...(typeof body.id === 'string' && body.id.trim() !== '' ? { id: body.id.trim() } : {}),
          ...(typeof body.previousCategory === 'string' ? { previousCategory: body.previousCategory } : {}),
          category: (typeof body.category === 'string' ? body.category : 'fact') as MemoryCategoryKey,
          ...(typeof body.title === 'string' ? { title: body.title } : {}),
          content: typeof body.content === 'string' ? body.content : '',
          ...(typeof body.importance === 'number' ? { importance: body.importance } : {}),
          ...(keywords === undefined ? {} : { keywords }),
          ...(typeof body.project === 'string' ? { project: body.project } : {}),
          ...(typeof body.goal === 'string' ? { goal: body.goal } : {}),
        })
        return Promise.resolve({ ok: true, item: saved })
      },
      remove: (body: Record<string, unknown>) => Promise.resolve(memoryStore.remove(
        typeof body.id === 'string' ? body.id : '',
        typeof body.category === 'string' ? body.category : undefined,
      )),
    },
    toolbox: {
      snapshot: () => toolbox.snapshot(),
      importSkill: (body: Record<string, unknown>) => toolbox.importSkill({
        ...(typeof body.id === 'string' ? { id: body.id } : {}),
        ...(typeof body.content === 'string' ? { content: body.content } : {}),
        ...(typeof body.zipBase64 === 'string' ? { zipBase64: body.zipBase64 } : {}),
      }),
      deleteSkill: (body: Record<string, unknown>) => toolbox.deleteSkill(typeof body.id === 'string' ? body.id : ''),
      saveMcpServers: (body: Record<string, unknown>) => {
        const raw = isRecord(body.mcpServers) ? body.mcpServers : {}
        return toolbox.saveMcpServers(raw as Record<string, LocalMcpServerSpec>)
      },
      saveCustomPreset: (body: Record<string, unknown>) => toolbox.saveCustomPreset({
        id: typeof body.id === 'string' ? body.id : '',
        title: typeof body.title === 'string' ? body.title : '',
        ...(typeof body.description === 'string' ? { description: body.description } : {}),
        systemPrompt: typeof body.systemPrompt === 'string' ? body.systemPrompt : '',
        ...(Array.isArray(body.skills) ? { skills: body.skills.filter((item): item is string => typeof item === 'string') } : {}),
      }),
      deleteCustomPreset: (body: Record<string, unknown>) => toolbox.deleteCustomPreset(typeof body.id === 'string' ? body.id : ''),
      installPlugin: (body: Record<string, unknown>) => toolbox.installLocalPlugin(
        typeof body.specifier === 'string' ? body.specifier : '',
      ),
      toggleBundledPlugin: (body: Record<string, unknown>) => toolbox.toggleBundledPlugin(
        typeof body.npmName === 'string' ? body.npmName : '',
        body.enabled === true,
      ),
      mountHubMcp: (body: Record<string, unknown>) => toolbox.mountHubMcpService(
        typeof body.serviceId === 'string' ? body.serviceId : '',
      ),
      pullHubCatalog: () => toolbox.pullHubCatalog(),
    },
  }

  ctx.inject(['connection'], (scope) => {
    scope.effect(() => registerXiaoxinHttpRoutes(scope, store, bridge, routeExtensions), 'xiaoxin-desktop: http routes')
  })

  ctx.inject(['shellEnv'], (scope) => {
    scope.effect(() => {
      const shellEnv = scope.get('shellEnv')
      if (shellEnv === undefined) return () => {}
      return shellEnv.register({
        name: 'xiaoxin-desktop',
        variables: {
          DSH_OPEN_API_URL: { description: 'Local Xiaoxin Desktop loopback Open-Gateway base URL.' },
          DSH_SPEECH_TRANSCRIBE_URL: { description: 'Local Xiaoxin Desktop loopback speech transcription URL.' },
          DSH_OPEN_CLI: { description: 'Path to the zero-dependency dsh-open.py CLI script.' },
          DSH_OPEN_BIN_DIR: { description: 'Directory containing dsh-open and dsh-open.cmd wrappers.' },
        },
        resolve: () => ({
          DSH_OPEN_API_URL: bridge.openApiBaseUrl,
          DSH_SPEECH_TRANSCRIBE_URL: `${bridge.openApiBaseUrl}/speech/v1/audio/transcriptions`,
          DSH_OPEN_CLI: cliScriptPath,
          DSH_OPEN_BIN_DIR: cliBinDir,
        }),
      })
    }, 'xiaoxin-desktop: shellEnv')
  })

  ctx.inject(['credentials'], (scope) => {
    scope.effect(() => {
      void store.ensureLocalBridgeCredential().catch((error: unknown) => {
        scope.logger.warn('xiaoxin-desktop: failed to seed local bridge credential', error)
      })
      return () => {}
    }, 'xiaoxin-desktop: bridge credential')
  })

  ctx.inject(['settings'], (scope) => {
    scope.effect(() => {
      let active = true
      void bridgeReady.then(async () => {
        if (!active || isDisposed() || bridge.port <= 0) return
        await store.syncToHarnessSettings(bridge.origin)
      }).catch((error: unknown) => {
        scope.logger.warn('xiaoxin-desktop: initial settings sync failed', error)
      })
      return () => { active = false }
    }, 'xiaoxin-desktop: settings sync')
  })

  ctx.inject(['speechToText'], (scope) => {
    scope.effect(() => registerIntranetSpeechProvider(scope, () => bridge.openApiBaseUrl), 'xiaoxin-desktop: speech')
  })

  ctx.inject(['tools'], (scope) => {
    scope.effect(() => registerXiaoxinKbTools(scope, () => bridge.openApiBaseUrl), 'xiaoxin-desktop: kb tools')
  })

  ctx.inject(['mcpManager'], (scope) => {
    scope.effect(() => {
      let active = true
      void bridgeReady.then(() => {
        if (!active || isDisposed() || bridge.port <= 0) return
        toolbox.syncMcpManager()
      }).catch((error: unknown) => {
        scope.logger.warn('xiaoxin-desktop: mcp sync failed', error)
      })
      return () => {
        active = false
        toolbox.disposeMcpRegistrations()
      }
    }, 'xiaoxin-desktop: mcp sync')
  })

  ctx.inject(['agentPresets'], (scope) => {
    scope.effect(() => {
      void toolbox.syncCustomPresets().catch((error: unknown) => {
        scope.logger.warn('xiaoxin-desktop: custom presets sync failed', error)
      })
      return () => toolbox.disposeCustomPresetRegistrations()
    }, 'xiaoxin-desktop: custom presets sync')
  })

  await bridgeReady
}
