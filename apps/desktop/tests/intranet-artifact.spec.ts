/** The intranet installer checks the actual archived and unpacked runtime bytes. */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import type { WriteStream } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { finished } from 'node:stream/promises'
import { afterEach, expect, it } from 'vitest'
import { verifyIntranetArtifact } from '../scripts/intranet-artifact.mjs'

const require = createRequire(import.meta.url)
const builderRequire = createRequire(require.resolve('app-builder-lib/package.json'))
const { createPackageWithOptions } = builderRequire('@electron/asar') as {
  createPackageWithOptions: (source: string, destination: string, options: object) => Promise<WriteStream>
}
const roots: string[] = []
afterEach(async () => { await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))) })

async function artifact(files: Record<string, string>, unpack = false): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-intranet-artifact-'))
  roots.push(root)
  const source = join(root, 'source')
  const resources = join(root, 'resources')
  await mkdir(source)
  await mkdir(resources)
  for (const [path, text] of Object.entries(files)) {
    const destination = join(source, path)
    await mkdir(join(destination, '..'), { recursive: true })
    await writeFile(destination, text)
  }
  await finished(await createPackageWithOptions(source, join(resources, 'app.asar'), unpack ? { unpack: '**/*.js' } : {}))
  return resources
}

it.each([false, true])('accepts a nonempty local runtime and writes a report (unpacked: %s)', async (unpack) => {
  const resources = await artifact({ 'dsh/runtime.js': 'export const endpoint = "http://127.0.0.1/llm"', 'lib/main.js': '// shell' }, unpack)
  expect(await verifyIntranetArtifact(resources)).toEqual({ files: 2, runtimeTextFiles: 1, shellTextFiles: 1 })
  expect(JSON.parse(await readFile(join(resources, 'intranet-verification.json'), 'utf8')))
    .toEqual({ files: 2, runtimeTextFiles: 1, shellTextFiles: 1 })
})

it.each([false, true])('rejects a public endpoint in installed bytes (unpacked: %s)', async (unpack) => {
  const resources = await artifact({ 'dsh/runtime.js': 'fetch("https://dsh-otel-collector.deepseeksvc.com/v1/logs")' }, unpack)
  await expect(verifyIntranetArtifact(resources)).rejects.toThrow('forbidden host: dsh/runtime.js')
})

it('rejects a removed package even when it contains no public domain', async () => {
  const resources = await artifact({
    'dsh/runtime.js': '// local runtime',
    'dsh/node_modules/electron-updater/package.json': '{}',
  })
  await expect(verifyIntranetArtifact(resources)).rejects.toThrow('removed package:')
})

it('rejects an empty runtime corpus', async () => {
  const resources = await artifact({ 'lib/main.js': '// missing dsh runtime' })
  await expect(verifyIntranetArtifact(resources)).rejects.toThrow('missing installed runtime corpus')
})


it('checks shell scripts as well as the bundled dsh runtime', async () => {
  const resources = await artifact({
    'dsh/runtime.js': '// local runtime', 'lib/main.js': 'fetch("https://api.deepseek.com/ping")',
  })
  await expect(verifyIntranetArtifact(resources)).rejects.toThrow('forbidden host: lib/main.js')
})
