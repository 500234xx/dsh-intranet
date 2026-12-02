/** 已构建的 Desktop Host：内网配置写入后重启仍然生效，不依赖 DeepSeek 账号。 */

import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DesktopHostProcess } from '../src/host-process.ts'
import { connectDesktopWelcome, type DesktopWelcomeBackend } from '../src/welcome-backend.ts'
import { authenticateWebHost } from '../src/web-document.ts'
import { builtHost, prepareDesktopHome } from './harness.ts'

describe.skipIf(!existsSync(builtHost))('built Desktop intranet setup', () => {
  it('writes the intranet provider and keeps it across a Host restart', async () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-desktop-intranet-'))
    let host: DesktopHostProcess | undefined
    try {
      const { project, paths } = await prepareDesktopHome(root)
      const nodeBin = join(root, 'runtime/primary-runtime/dependencies/node/bin')
      mkdirSync(nodeBin, { recursive: true })
      cpSync(process.execPath, join(nodeBin, process.platform === 'win32' ? 'node.exe' : 'node'))
      let backend: DesktopWelcomeBackend
      const restart = async (): Promise<void> => {
        await host?.stop()
        host = new DesktopHostProcess(process.execPath, project, paths.profile, undefined, process.env, undefined,
          join(root, 'runtime', 'primary-runtime'))
        const { url } = await host.start()
        backend = connectDesktopWelcome(url, await authenticateWebHost(url))
      }
      await restart()
      expect(await backend!.read()).toMatchObject({ hasApiKey: false, loggedIn: false })
      expect(await backend!.save({
        model: 'qwen38-27b',
        baseURL: 'http://127.0.0.1:9/llm',
        authorization: 'Bearer fixture',
      })).toEqual({ ok: true })
      expect(await backend!.read()).toMatchObject({
        hasApiKey: true, model: 'qwen38-27b', baseURL: 'http://127.0.0.1:9/llm', authorization: 'Bearer fixture',
      })
      await restart()
      expect(await backend!.read()).toMatchObject({ hasApiKey: true, authorization: 'Bearer fixture' })
      expect(readFileSync(join(paths.profile, 'cordis.patch.yml'), 'utf8')).toContain('intranet')
      expect(readFileSync(join(paths.profile, 'cordis.patch.yml'), 'utf8')).not.toContain('deepseek.com')
    } finally {
      await host?.stop()
      rmSync(root, { recursive: true, force: true })
    }
  })
})
