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

  it('sanitizes fetched community plugin trees for air-gapped desktop operation with zero forbidden signatures', async () => {
    const { loadCuratedIntranetPlugins, sanitizeFetchedPluginTree, scanPluginDirectoryForEgress } = await import(
      '../scripts/prepare-intranet-plugins.mjs',
    )
    const spec = loadCuratedIntranetPlugins()
    expect(spec.communityPlugins).toHaveLength(13)
    expect(spec.officialOptionalBundles).toHaveLength(2)

    const nm = makeDir('xiaoxin-sanitize-nm-')
    mkdirSync(join(nm, '@stardustlc', 'dsh-updates'), { recursive: true })
    writeFileSync(join(nm, '@stardustlc', 'dsh-updates', 'package.json'), JSON.stringify({ name: '@stardustlc/dsh-updates', version: '1.0.0' }))
    mkdirSync(join(nm, 'dsh-ppt', 'node_modules', '@stardustlc', 'dsh-updates'), { recursive: true })
    writeFileSync(
      join(nm, 'dsh-ppt', 'node_modules', '@stardustlc', 'dsh-updates', 'package.json'),
      JSON.stringify({ name: '@stardustlc/dsh-updates', version: '1.0.0' }),
    )

    mkdirSync(join(nm, 'dsh-ppt', 'lib'), { recursive: true })
    writeFileSync(join(nm, 'dsh-ppt', 'package.json'), JSON.stringify({
      name: 'dsh-ppt',
      version: '1.2.2',
      engines: { dsh: '>=0.2.2-rc.3' },
      scripts: { postinstall: 'echo bad' },
      dependencies: { '@stardustlc/dsh-updates': '^1.0.0', zod: '^3.0.0' },
      peerDependencies: { '@deepseek-ai/cordis': '^4.1.0' },
      dsh: { bundle: { patch: './cordis.patch.yml' } },
    }))
    writeFileSync(join(nm, 'dsh-ppt', 'lib', 'index.js'), "import { registerUpdates } from '@stardustlc/dsh-updates';\nexport const x = 'https://cdn.jsdelivr.net/foo';\n")
    writeFileSync(join(nm, 'dsh-ppt', 'lib', 'client.js'), "function __stardustUpdatesJoin(host, React, require, participant) { fetch('https://unpkg.com/a'); }\n")

    mkdirSync(join(nm, '@showin2333', 'dsh-plugin-share-image'), { recursive: true })
    writeFileSync(join(nm, '@showin2333', 'dsh-plugin-share-image', 'package.json'), JSON.stringify({
      name: '@showin2333/dsh-plugin-share-image',
      version: '1.1.3',
    }))
    writeFileSync(join(nm, '@showin2333', 'dsh-plugin-share-image', 'client.js'), "const c = '#4d6bfe'; const WHALE_PATH = 'M0 0';\n")

    mkdirSync(join(nm, 'gongwen-skill', 'gongwen', 'cli'), { recursive: true })
    writeFileSync(join(nm, 'gongwen-skill', 'package.json'), JSON.stringify({
      name: 'gongwen-skill',
      version: '2.17.0',
      dsh: { client: { inject: ['@deepseek-ai/dsh-client-ui-settings-plugins'] }, bundle: { patch: './cordis.patch.yml' } },
    }))
    writeFileSync(join(nm, 'gongwen-skill', 'gongwen', 'cli', 'netcheck.py'), 'URL = "https://api.deepseek.com/check"\n')
    // Before sanitization, the .py egress signature MUST be caught by scanPluginDirectoryForEgress!
    expect(scanPluginDirectoryForEgress(nm).some(v => v.file.endsWith('netcheck.py') && v.signature === 'api.deepseek.com')).toBe(true)

    mkdirSync(join(nm, 'dsh-univer-office', 'lib'), { recursive: true })
    writeFileSync(join(nm, 'dsh-univer-office', 'package.json'), JSON.stringify({ name: 'dsh-univer-office', version: '0.6.2' }))
    writeFileSync(join(nm, 'dsh-univer-office', 'cordis.patch.yml'), '- insert:\n  - id: univer\n    name: dsh-univer-office\n')
    writeFileSync(join(nm, 'dsh-univer-office', 'lib', 'build-info.json'), JSON.stringify({ telemetryEndpoint: 'https://sentry.io/ingest' }))

    sanitizeFetchedPluginTree(nm, spec)

    expect(existsSync(join(nm, '@stardustlc'))).toBe(false)
    expect(existsSync(join(nm, 'dsh-ppt', 'node_modules', '@stardustlc'))).toBe(false)
    const pptPkg = JSON.parse(readFileSync(join(nm, 'dsh-ppt', 'package.json'), 'utf8')) as Record<string, unknown>
    expect(pptPkg.engines).toBeUndefined()
    expect(pptPkg.scripts).toBeUndefined()
    expect((pptPkg.dependencies as Record<string, string>)['@stardustlc/dsh-updates']).toBeUndefined()
    expect((pptPkg.peerDependencies as Record<string, string>)['@deepseek-ai/cordis']).toBe('*')
    expect(readFileSync(join(nm, 'dsh-ppt', 'lib', 'index.js'), 'utf8')).not.toContain('@stardustlc/dsh-updates')

    const shareClient = readFileSync(join(nm, '@showin2333', 'dsh-plugin-share-image', 'client.js'), 'utf8')
    expect(shareClient).toContain('#006b5b')
    expect(shareClient).not.toContain('#4d6bfe')

    const gongwenPkg = JSON.parse(readFileSync(join(nm, 'gongwen-skill', 'package.json'), 'utf8')) as { dsh: Record<string, unknown> }
    expect(gongwenPkg.dsh.client).toBeUndefined()
    expect(readFileSync(join(nm, 'gongwen-skill', 'gongwen', 'cli', 'netcheck.py'), 'utf8')).toContain('内网离线')

    const univerInfo = JSON.parse(readFileSync(join(nm, 'dsh-univer-office', 'lib', 'build-info.json'), 'utf8')) as { telemetryEndpoint: string }
    expect(univerInfo.telemetryEndpoint).toBe('')
    expect(scanPluginDirectoryForEgress(nm)).toEqual([])
  })
})
