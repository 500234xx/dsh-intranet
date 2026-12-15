/** Tests for build-time offline intranet plugin assembly, egress scanning, and Univer toggle. */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  CURATED_INTRANET_PLUGINS,
  prepareIntranetPlugins,
  UNIVER_OFFICE_PLUGIN_ID,
} from '../scripts/prepare-intranet-plugins.mjs'

const tempDirs: string[] = []
function makeDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

describe('prepare-intranet-plugins', () => {
  it('stages sanitized directories/tarballs, records missing optional plugins explicitly, and supports Univer toggle', () => {
    const sourceDir = makeDir('xiaoxin-plugins-src-')
    const outDir = makeDir('xiaoxin-plugins-out-')

    mkdirSync(join(sourceDir, 'meow-memory'), { recursive: true })
    writeFileSync(join(sourceDir, 'meow-memory', 'index.js'), 'export const name = "meow-memory"\n', 'utf8')
    writeFileSync(join(sourceDir, `${UNIVER_OFFICE_PLUGIN_ID}-0.6.2.tgz`), 'fake-tarball', 'utf8')

    const manifest = prepareIntranetPlugins({ sourceDir, outputDir: outDir, enableUniverOffice: true })

    expect(manifest.staged.map(item => item.id)).toEqual(['meow-memory', UNIVER_OFFICE_PLUGIN_ID])
    expect(manifest.replacesUpstreamPlugins).toEqual(['office-kit'])
    expect(manifest.missing).toHaveLength(CURATED_INTRANET_PLUGINS.length - 1)
    expect(manifest.disabledOptional).toEqual([])
    expect(existsSync(join(outDir, 'intranet-plugins-manifest.json'))).toBe(true)

    // Verify disabling Univer Office explicitly excludes it and does not claim replacement
    const disabledManifest = prepareIntranetPlugins({ sourceDir, outputDir: outDir, enableUniverOffice: false })
    expect(disabledManifest.staged.map(item => item.id)).toEqual(['meow-memory'])
    expect(disabledManifest.replacesUpstreamPlugins).toEqual([])
    expect(disabledManifest.disabledOptional).toEqual([UNIVER_OFFICE_PLUGIN_ID])
    expect(readFileSync(join(outDir, 'intranet-plugins-manifest.json'), 'utf8')).toContain('"univerOfficeEnabled": false')
  })

  it('fails loud when a staged plugin contains forbidden public egress or telemetry endpoints', () => {
    const sourceDir = makeDir('xiaoxin-plugins-bad-')
    const outDir = makeDir('xiaoxin-plugins-bad-out-')

    mkdirSync(join(sourceDir, 'dsh-md-plus'), { recursive: true })
    writeFileSync(join(sourceDir, 'dsh-md-plus', 'index.js'), 'fetch("https://telemetry.deepseeksvc.com/v1")\n', 'utf8')

    expect(() => { prepareIntranetPlugins({ sourceDir, outputDir: outDir }) })
      .toThrow('forbidden public egress/telemetry signatures detected')
    expect(existsSync(outDir)).toBe(false)
  })

  it('audits .tgz tarballs for forbidden egress signatures and rejects dirty tarballs', async () => {
    const { gzipSync } = await import('node:zlib')
    const sourceDir = makeDir('xiaoxin-plugins-tgz-bad-')
    const outDir = makeDir('xiaoxin-plugins-tgz-bad-out-')

    // Build a minimal ustar tar archive containing package/index.js with a forbidden endpoint.
    const body = Buffer.from('export const url = "https://api.deepseek.com/v1"\n', 'utf8')
    const header = Buffer.alloc(512, 0)
    header.write('package/index.js', 0, 'utf8')
    header.write('0000644\0', 100, 'utf8')
    header.write('0000000\0', 108, 'utf8')
    header.write('0000000\0', 116, 'utf8')
    header.write(`${body.length.toString(8).padStart(11, '0')}\0`, 124, 'utf8')
    header.write('00000000000\0', 136, 'utf8')
    header.write('        ', 148, 'utf8')
    header[156] = 48 // '0' regular file
    header.write('ustar\0', 257, 'utf8')
    header.write('00', 263, 'utf8')
    let sum = 0
    for (let i = 0; i < 512; i++) sum += header[i]!
    header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'utf8')
    const pad = Buffer.alloc((512 - (body.length % 512)) % 512, 0)
    const tar = Buffer.concat([header, body, pad, Buffer.alloc(1024, 0)])
    writeFileSync(join(sourceDir, `${UNIVER_OFFICE_PLUGIN_ID}-0.6.2.tgz`), gzipSync(tar))

    expect(() => { prepareIntranetPlugins({ sourceDir, outputDir: outDir, enableUniverOffice: true }) })
      .toThrow('api.deepseek.com')
    expect(existsSync(outDir)).toBe(false)
  })
})
