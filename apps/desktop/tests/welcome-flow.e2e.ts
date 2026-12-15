/** Built Desktop Host intranet welcome acceptance; runs after repository build with zero public network calls. */

import { createServer } from 'node:http'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DesktopHostProcess } from '../src/host-process.ts'
import { connectDesktopWelcome, type DesktopWelcomeBackend } from '../src/welcome-backend.ts'
import { authenticateWebHost } from '../src/web-document.ts'
import { builtHost, prepareDesktopHome } from './harness.ts'

afterEach(() => { vi.unstubAllEnvs() })

async function startMockIntranetLlm() {
  const server = createServer((req, res) => {
    if (req.headers.authorization !== 'raw-e2e-token') {
      res.writeHead(401, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: 'unauthorized' }))
      return
    }
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ id: 'cmpl-e2e', choices: [{ message: { content: 'ok' } }] }))
  })
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', () => { resolve() }) })
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('missing mock listener')
  return {
    origin: `http://127.0.0.1:${String(address.port)}`,
    close: () => new Promise<void>((resolve) => {
      server.close(() => { resolve() })
      server.closeAllConnections()
    }),
  }
}

describe.skipIf(!existsSync(builtHost))('built Desktop intranet welcome flow', () => {
  it('persists intranet five-element direct model routes across Host restarts without public endpoints', async () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-desktop-welcome-'))
    let host: DesktopHostProcess | undefined
    const mockLlm = await startMockIntranetLlm()
    try {
      const { project, paths } = await prepareDesktopHome(root)
      const nodeBin = join(root, 'runtime/primary-runtime/dependencies/node/bin')
      mkdirSync(nodeBin, { recursive: true })
      cpSync(process.execPath, join(nodeBin, process.platform === 'win32' ? 'node.exe' : 'node'))
      writeFileSync(join(paths.profile, 'cordis.patch.yml'), '- id: webserver\n  config:\n    host: 127.0.0.1\n    port: 0\n')
      let backend: DesktopWelcomeBackend | undefined
      const restart = async (): Promise<void> => {
        await host?.stop()
        host = new DesktopHostProcess(
          process.execPath,
          project,
          paths.profile,
          undefined,
          { ...process.env, DSH_OPEN_LOOPBACK_PORT: '0' },
          undefined,
          join(root, 'runtime', 'primary-runtime'),
        )
        const { url } = await host.start()
        backend = connectDesktopWelcome(url, await authenticateWebHost(url))
      }
      const status = async () => backend!.read()

      await restart()
      expect(await status()).toMatchObject({ hasConfiguredRoute: false })

      writeFileSync(
        join(paths.profile, 'cordis.patch.yml'),
        readFileSync(join(paths.profile, 'cordis.patch.yml'), 'utf8') + '- id: locale\n  config:\n    preference: zh\n',
      )
      await restart()
      expect(await status()).toMatchObject({ hasConfiguredRoute: false, localePreference: 'zh' })

      const probe = await backend!.probeDirectModel({
        modelId: 'qwen38-27b',
        protocol: 'openai-completions',
        urlMode: 'base',
        endpointUrl: `${mockLlm.origin}/api/llm`,
        authMode: 'verbatim',
        apiKey: 'raw-e2e-token',
      })
      expect(probe).toMatchObject({ ok: true })

      expect(await backend!.saveDirectModel({
        displayName: '内网模型',
        modelId: 'qwen38-27b',
        protocol: 'openai-completions',
        urlMode: 'base',
        endpointUrl: `${mockLlm.origin}/api/llm`,
        authMode: 'verbatim',
        apiKey: 'raw-e2e-token',
      })).toEqual({ ok: true })
      expect(await status()).toMatchObject({ hasConfiguredRoute: true, localePreference: 'zh' })

      await restart()
      expect(await status()).toMatchObject({ hasConfiguredRoute: true })
    } finally {
      await host?.stop()
      await mockLlm.close()
      rmSync(root, { recursive: true, force: true })
    }
  })
})
