/** Unit tests for the Dual-Source Desktop Toolbox (offline local + optional Web hub pull). */

import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { XiaoxinConfigStore } from '../src/config-store.ts'
import { XiaoxinToolboxService } from '../src/toolbox-service.ts'

const tempDirs: string[] = []
function makeTempHome(): string {
  const dir = mkdtempSync(join(tmpdir(), 'xiaoxin-toolbox-'))
  tempDirs.push(dir)
  return dir
}

/** Build a valid uncompressed (store method 0) ZIP buffer containing the given relative entries. */
function buildStoreZip(entries: readonly { path: string; content: string }[]): Buffer {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.path, 'utf8')
    const dataBuf = Buffer.from(entry.content, 'utf8')
    const localHeader = Buffer.alloc(30 + nameBuf.length)
    localHeader.writeUInt32LE(0x04034b50, 0)
    localHeader.writeUInt16LE(20, 4)
    localHeader.writeUInt16LE(0, 8) // method 0 (stored)
    localHeader.writeUInt32LE(dataBuf.length, 18)
    localHeader.writeUInt32LE(dataBuf.length, 22)
    localHeader.writeUInt16LE(nameBuf.length, 26)
    nameBuf.copy(localHeader, 30)
    locals.push(localHeader, dataBuf)

    const centralHeader = Buffer.alloc(46 + nameBuf.length)
    centralHeader.writeUInt32LE(0x02014b50, 0)
    centralHeader.writeUInt16LE(20, 4)
    centralHeader.writeUInt16LE(20, 6)
    centralHeader.writeUInt16LE(0, 10)
    centralHeader.writeUInt32LE(dataBuf.length, 20)
    centralHeader.writeUInt32LE(dataBuf.length, 24)
    centralHeader.writeUInt16LE(nameBuf.length, 28)
    centralHeader.writeUInt32LE(offset, 42)
    nameBuf.copy(centralHeader, 46)
    centrals.push(centralHeader)

    offset += localHeader.length + dataBuf.length
  }

  const centralBuf = Buffer.concat(centrals)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralBuf.length, 12)
  eocd.writeUInt32LE(offset, 16)

  return Buffer.concat([...locals, centralBuf, eocd])
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe('XiaoxinToolboxService', () => {
  it('supports offline skill (.md and .zip), structured mcpServers, and custom presets CRUD', async () => {
    const dshHome = makeTempHome()
    const store = new XiaoxinConfigStore({ dshHome })
    const toolbox = new XiaoxinToolboxService({ dshHome, store })

    // 1. Import raw markdown skill
    const mdRes = await toolbox.importSkill({
      id: 'local-check',
      content: '---\nname: local-check\ndescription: "Local verification skill"\n---\n# Check',
    })
    expect(mdRes.skillId).toBe('local-check')
    expect(mdRes.snapshot.skills.map(s => s.id)).toEqual(['local-check'])

    // 2. Import ZIP skill archive with nested scripts/
    const zipBuf = buildStoreZip([
      { path: 'zip-skill/SKILL.md', content: '---\nname: zip-skill\ndescription: "From zip"\n---\n# Zip' },
      { path: 'zip-skill/scripts/run.py', content: 'print("ok")\n' },
    ])
    const zipRes = await toolbox.importSkill({ zipBase64: zipBuf.toString('base64') })
    expect(zipRes.skillId).toBe('zip-skill')
    expect(existsSync(join(dshHome, 'skills', 'zip-skill', 'scripts', 'run.py'))).toBe(true)

    // Reject path traversal inside ZIP
    const badZip = buildStoreZip([{ path: '../escape/SKILL.md', content: '# bad' }])
    await expect(toolbox.importSkill({ zipBase64: badZip.toString('base64') })).rejects.toThrow('路径穿越')

    // 3. Save structured mcpServers JSON
    const mcpRes = await toolbox.saveMcpServers({
      'local-sqlite': { transport: 'stdio', command: 'python3', args: ['-m', 'mcp_server_sqlite'] },
      'intranet-http': { transport: 'streamable-http', url: 'http://intranet-mcp.local/mcp' },
    })
    expect(Object.keys(mcpRes.snapshot.mcpServers)).toEqual(['local-sqlite', 'intranet-http'])
    expect(readFileSync(toolbox.mcpConfigPath, 'utf8')).toContain('local-sqlite')

    // 4. Custom presets CRUD
    const presetRes = await toolbox.saveCustomPreset({
      id: 'qa-helper',
      title: '质检助手',
      description: '本地自定义数字员工',
      systemPrompt: '你是质检助手。',
      skills: ['local-check'],
    })
    expect(presetRes.snapshot.customPresets).toHaveLength(1)
    await toolbox.deleteCustomPreset('qa-helper')
    expect((await toolbox.snapshot()).customPresets).toEqual([])

    // 5. Delete local skill
    await toolbox.deleteSkill('local-check')
    expect((await toolbox.snapshot()).skills.map(s => s.id)).toEqual(['zip-skill'])
  })

  it('reports disconnected when no Web hub is enabled and pulls catalog outbound when connected', async () => {
    const dshHome = makeTempHome()
    const store = new XiaoxinConfigStore({ dshHome })
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({
      items: [
        { id: 'audit-pack', kind: 'app', title: '项目审计专员包', description: '独立业务包', version: '1.2.0' },
      ],
    }))
    const toolbox = new XiaoxinToolboxService({ dshHome, store, fetcher })

    const offline = await toolbox.pullHubCatalog()
    expect(offline.cloudHubConnected).toBe(false)
    expect(offline.cloudCatalogStatus).toBe('disconnected')
    expect(fetcher).not.toHaveBeenCalled()

    await store.updateCloudHub({
      enabled: true,
      baseUrl: 'http://hub.local:8000',
      apiKey: 'ak-catalog-token',
    }, 'http://127.0.0.1:18935')
    const online = await toolbox.pullHubCatalog()
    expect(online.cloudHubConnected).toBe(true)
    expect(online.cloudCatalogStatus).toBe('available')
    expect(online.cloudCatalog).toHaveLength(1)
    expect(online.cloudCatalog[0]!.id).toBe('audit-pack')
    expect(fetcher).toHaveBeenCalledOnce()
    const [fetchUrl, fetchInit] = fetcher.mock.calls[0]!
    expect(fetchUrl).toBe('http://hub.local:8000/api/open/v1/toolbox/catalog')
    expect(fetchInit).toMatchObject({
      method: 'GET',
      headers: { authorization: 'Bearer ak-catalog-token' },
    })
  })
})
