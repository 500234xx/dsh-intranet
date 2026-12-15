/**
 * Strict-proxy Cordis runtime smoke for `@deepseek-ai/dsh-intranet-desktop`:
 * verifies that `apply(ctx, config)` and every module it wires only accesses services explicitly
 * declared in `export const inject` (throwing immediately on any undeclared `ctx.get(...)` or
 * `ctx.inject([...])` call), mounts routes/tools/env reactively even when Cordis services arrive
 * asynchronously after plugin activation, and cleanly tears down bridge + env vars on disposal.
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as xiaoxinDesktop from '../src/index.ts'
import { Config, OPTIONAL_HOST_SERVICES, apply, inject, name, resolvePreferredLoopbackPort } from '../src/index.ts'

describe('xiaoxin-desktop Cordis runtime & inject smoke', () => {
  const tempDirs: string[] = []
  afterEach(() => {
    vi.unstubAllEnvs()
    while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true })
  })

  it('defaults loopback port to 18935 when DSH_OPEN_LOOPBACK_PORT is unset or blank', () => {
    expect(resolvePreferredLoopbackPort(undefined, 18935)).toBe(18935)
    expect(resolvePreferredLoopbackPort('', 18935)).toBe(18935)
    expect(resolvePreferredLoopbackPort('   ', 18935)).toBe(18935)
    expect(resolvePreferredLoopbackPort('0', 18935)).toBe(0)
    expect(resolvePreferredLoopbackPort('19999', 18935)).toBe(19999)
  })

  it('activates cleanly on a real Cordis v4 Context and mounts routes reactively when connection arrives later', async () => {
    expect(Array.isArray(inject)).toBe(true)
    const dshHome = mkdtempSync(join(tmpdir(), 'xiaoxin-cordis-real-'))
    tempDirs.push(dshHome)
    vi.stubEnv('DSH_HOME', dshHome)
    vi.stubEnv('DSH_OPEN_LOOPBACK_PORT', '0')
    delete process.env.DSH_OPEN_API_URL
    delete process.env.DSH_SPEECH_TRANSCRIBE_URL

    const root = new Context()
    const mountedRoutes: string[] = []
    const fork = await root.plugin(xiaoxinDesktop, { loopbackPort: 0 })
    try {
      expect(process.env.DSH_OPEN_API_URL).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/api\/open\/v1$/u)
      const health = await fetch(process.env.DSH_OPEN_API_URL!.replace('/api/open/v1', '/healthz'))
      expect(health.status).toBe(200)

      // Provide `connection` AFTER `xiaoxin-desktop` activated to verify reactive `ctx.inject`.
      root.provide('connection', {
        fetch: {
          register: (route: { path: string }) => {
            mountedRoutes.push(route.path)
            return () => Promise.resolve()
          },
        },
      } as never)
      await vi.waitFor(() => {
        expect(mountedRoutes).toContain('/api/xiaoxin-desktop/config')
        expect(mountedRoutes).toContain('/api/xiaoxin-desktop/llm/probe')
      })
    } finally {
      await fork.dispose()
    }
    expect(process.env.DSH_OPEN_API_URL).toBeUndefined()
  })

  it('only accesses declared Host services, mounts reactively on async service arrival, and tears down cleanly', async () => {
    expect(name).toBe('xiaoxin-desktop')
    const declaredServices = new Set<string>([...inject, ...OPTIONAL_HOST_SERVICES])
    expect(declaredServices.size).toBeGreaterThan(0)

    const dshHome = mkdtempSync(join(tmpdir(), 'xiaoxin-cordis-smoke-'))
    tempDirs.push(dshHome)
    vi.stubEnv('DSH_HOME', dshHome)
    vi.stubEnv('DSH_OPEN_LOOPBACK_PORT', '0')
    delete process.env.DSH_OPEN_API_URL
    delete process.env.DSH_SPEECH_TRANSCRIBE_URL

    const effects: Array<() => Promise<void> | void> = []
    const mountedRoutes: string[] = []
    const registeredTools: string[] = []
    const shellEnvResolvers: Array<() => Record<string, string>> = []
    const pendingInjects: Array<{ deps: readonly string[]; callback: (scope: Context) => void }> = []

    const services: Record<string, unknown> = {
      shellEnv: {
        register: (entry: { resolve: () => Record<string, string> }) => {
          shellEnvResolvers.push(entry.resolve)
          return () => {}
        },
      },
      tools: {
        register: (tool: { name: string }) => {
          registeredTools.push(tool.name)
          return () => {}
        },
      },
      connection: {
        fetch: {
          register: (route: { path: string }) => {
            mountedRoutes.push(route.path)
            return () => Promise.resolve()
          },
        },
      },
      speechToText: {
        register: () => () => Promise.resolve(),
      },
    }

    const baseCtx = {
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      on: vi.fn(() => () => {}),
      effect: (fn: () => unknown) => {
        const disposer = fn()
        if (typeof disposer === 'function') effects.push(disposer as () => Promise<void> | void)
        return () => {}
      },
      inject: (deps: readonly string[], callback: (scope: Context) => void) => {
        for (const dep of deps) {
          if (!declaredServices.has(dep)) {
            throw new Error(`Undeclared Cordis inject scope: ctx.inject(['${dep}']) missing from declared Host services`)
          }
        }
        pendingInjects.push({ deps, callback })
      },
      get: (serviceName: string) => {
        if (!declaredServices.has(serviceName)) {
          throw new Error(`Undeclared Cordis service access: ctx.get('${serviceName}') missing from declared Host services`)
        }
        return services[serviceName]
      },
    }

    const strictCtx = new Proxy(baseCtx, {
      get(target, prop) {
        if (typeof prop === 'string' && !(prop in target)) {
          throw new Error(`Unexpected direct Cordis context property access: ctx.${prop}`)
        }
        return target[prop as keyof typeof target]
      },
    }) as never as Context

    const parsedConfig = Config({ loopbackPort: 0 })
    await apply(strictCtx, parsedConfig)

    expect(process.env.DSH_OPEN_API_URL).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/api\/open\/v1$/u)

    // Simulate Cordis services arriving asynchronously AFTER bridge startup
    for (const pending of pendingInjects) {
      if (pending.deps.every(dep => services[dep] !== undefined)) {
        pending.callback(strictCtx)
      }
    }

    expect(mountedRoutes).toContain('/api/xiaoxin-desktop/config')
    expect(registeredTools).toEqual(['xiaoxin_kb_spaces', 'xiaoxin_kb_search'])
    expect(shellEnvResolvers).toHaveLength(1)
    expect(shellEnvResolvers[0]!().DSH_OPEN_API_URL).toBe(process.env.DSH_OPEN_API_URL)

    const health = await fetch(process.env.DSH_OPEN_API_URL!.replace('/api/open/v1', '/healthz'))
    expect(health.status).toBe(200)

    for (const dispose of effects.reverse()) {
      await dispose()
    }
    expect(process.env.DSH_OPEN_API_URL).toBeUndefined()
    expect(process.env.DSH_SPEECH_TRANSCRIBE_URL).toBeUndefined()
  })
})
