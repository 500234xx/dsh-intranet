// @vitest-environment jsdom
/** Interactive tests for the top-level ToolboxPage and ToolboxSection tabs (bundled plugins & Web hub MCP mount). */

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ToolboxPage } from '../src/client/ToolboxPage.tsx'
import { zh, type XiaoxinDesktopLocaleKey } from '../src/client/locales.ts'
import type { XiaoxinDesktopApi } from '../src/client/api.ts'
import type { ToolboxSnapshot } from '../src/types.ts'

afterEach(cleanup)

function createToolboxSnapshot(overrides?: Partial<ToolboxSnapshot>): ToolboxSnapshot {
  return {
    skillsDir: '/tmp/dsh-home/skills',
    bridgeOpenApiUrl: 'http://127.0.0.1:18935/api/open/v1',
    bundledPlugins: [
      {
        id: 'dsh-univer-office',
        npmName: 'dsh-univer-office',
        version: '0.6.2',
        title: 'Univer 全功能办公文档在线编辑套件',
        description: '覆盖 Word/Excel 实时可视化预览即编辑',
        source: 'community',
        defaultEnabled: true,
        installed: true,
        enabled: true,
      },
      {
        id: 'dsh-xmind-excel',
        npmName: 'dsh-xmind-excel',
        version: '1.0.6',
        title: '思维导图转 Excel 推进台账',
        description: '思维导图无损转换',
        source: 'community',
        defaultEnabled: false,
        installed: true,
        enabled: false,
      },
    ],
    skills: [],
    mcpServers: {},
    customPresets: [],
    cloudHubConnected: true,
    cloudCatalogStatus: 'available',
    cloudCatalog: [
      {
        id: 'doc',
        kind: 'mcp',
        title: '文档与 OFD 转换服务',
        description: '支持 OFD/Word/PDF 互转',
        version: 'native',
        category: '文档处理',
        status: 'online',
        mcpTools: ['convert_document'],
        mcpMounted: false,
      },
    ],
    ...overrides,
  }
}

function createMockApi(initial: ToolboxSnapshot) {
  const toggleBundledPlugin = vi.fn(async (npmName: string, enabled: boolean) => ({
    ok: true,
    requiresRestart: true,
    snapshot: createToolboxSnapshot({
      bundledPlugins: initial.bundledPlugins.map(item => (
        item.npmName === npmName ? { ...item, enabled } : item
      )),
    }),
  }))
  const mountHubMcp = vi.fn(async (serviceId: string) => ({
    ok: true,
    serverName: `hub-${serviceId}`,
    url: `http://127.0.0.1:18935/api/open/v1/${serviceId}/mcp`,
    snapshot: createToolboxSnapshot({
      cloudCatalog: initial.cloudCatalog.map(item => (
        item.id === serviceId ? { ...item, mcpMounted: true } : item
      )),
    }),
  }))
  const pullHubCatalog = vi.fn(async () => initial)
  const api: XiaoxinDesktopApi = {
    getConfig: vi.fn(),
    upsertModel: vi.fn(),
    deleteModel: vi.fn(),
    setDefaultModel: vi.fn(),
    probeModel: vi.fn(),
    probeHub: vi.fn(),
    saveHub: vi.fn(),
    syncHub: vi.fn(),
    saveServices: vi.fn(),
    listMemories: vi.fn(),
    saveMemory: vi.fn(),
    deleteMemory: vi.fn(),
    getToolbox: vi.fn(async () => initial),
    importSkill: vi.fn(),
    deleteSkill: vi.fn(),
    saveMcpServers: vi.fn(),
    saveCustomPreset: vi.fn(),
    deleteCustomPreset: vi.fn(),
    installPlugin: vi.fn(),
    toggleBundledPlugin,
    mountHubMcp,
    pullHubCatalog,
  }
  return { api, spies: { toggleBundledPlugin, mountHubMcp, pullHubCatalog } }
}

describe('ToolboxPage and ToolboxSection', () => {
  const t = (key: XiaoxinDesktopLocaleKey) => zh[key]

  it('renders bundled curated plugins by default, toggles plugins, and mounts Web hub MCP services', async () => {
    const { api, spies } = createMockApi(createToolboxSnapshot())
    const onOpenPluginManager = vi.fn()
    render(<ToolboxPage api={api} t={t} onOpenPluginManager={onOpenPluginManager} />)

    expect(await screen.findByText('Univer 全功能办公文档在线编辑套件')).toBeTruthy()
    expect(screen.getByText('思维导图转 Excel 推进台账')).toBeTruthy()

    // Jump to native plugin manager
    fireEvent.click(screen.getByText(zh['toolbox.openPluginManager']))
    expect(onOpenPluginManager).toHaveBeenCalledOnce()

    // Toggle an installed optional plugin ON
    fireEvent.click(screen.getByText(zh['toolbox.bundledEnableButton']))
    await vi.waitFor(() => {
      expect(spies.toggleBundledPlugin).toHaveBeenCalledWith('dsh-xmind-excel', true)
    })

    // Switch to Web Hub catalog tab and mount MCP service via loopback
    fireEvent.click(screen.getByText(zh['toolbox.tabCloud']))
    expect(await screen.findByText('文档与 OFD 转换服务')).toBeTruthy()
    fireEvent.click(screen.getByText(zh['toolbox.cloudMountMcpButton']))
    await vi.waitFor(() => {
      expect(spies.mountHubMcp).toHaveBeenCalledWith('doc')
    })
  })
})
