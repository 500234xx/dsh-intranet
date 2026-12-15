// @vitest-environment jsdom
/** Interactive tests for `Settings -> Intranet Models & Services`. */

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { IntranetModelsSection } from '../src/client/IntranetModelsSection.tsx'
import { zh, type XiaoxinDesktopLocaleKey } from '../src/client/locales.ts'
import type { XiaoxinDesktopApi } from '../src/client/api.ts'
import type { XiaoxinConfigSnapshot } from '../src/types.ts'

afterEach(cleanup)

function baseSnapshot(): XiaoxinConfigSnapshot {
  return {
    bridgeOrigin: 'http://127.0.0.1:18935',
    openApiBaseUrl: 'http://127.0.0.1:18935/api/open/v1',
    hasConfiguredRoute: true,
    config: {
      schemaVersion: 1,
      defaultProvider: 'qwen-local',
      defaultModel: 'qwen38-27b',
      models: [
        {
          id: 'qwen-local',
          displayName: '内网 Qwen',
          modelId: 'qwen38-27b',
          protocol: 'openai-completions',
          urlMode: 'exact',
          endpointUrl: 'http://intranet-llm.local/api/llm',
          authMode: 'verbatim',
          hasApiKey: true,
          contextWindow: 200_000,
          maxTokens: 100_000,
          enabled: true,
        },
      ],
      cloudHub: {
        enabled: false,
        baseUrl: '',
        apiKeyRef: 'XIAOXIN_CLOUD_HUB_API_KEY',
        hasApiKey: false,
        syncedModels: [],
      },
      services: {},
    },
  }
}

function createMockApi(snapshot: XiaoxinConfigSnapshot) {
  const probeModel = vi.fn(async () => ({ ok: true, status: 200, latencyMs: 11, message: '连接成功（11ms）' }))
  const deleteModel = vi.fn(async () => ({ ok: true, snapshot: { ...snapshot, config: { ...snapshot.config, models: [] } } }))
  const upsertModel = vi.fn(async () => ({ ok: true, snapshot }))
  const saveHub = vi.fn(async () => ({
    ok: true,
    snapshot: {
      ...snapshot,
      config: {
        ...snapshot.config,
        cloudHub: {
          ...snapshot.config.cloudHub,
          enabled: true,
          baseUrl: 'http://hub.local:8000',
          syncedModels: ['dsh-fast'],
        },
      },
    },
  }))
  const api: XiaoxinDesktopApi = {
    getConfig: vi.fn(async () => snapshot),
    upsertModel,
    deleteModel,
    setDefaultModel: vi.fn(async () => ({ ok: true, snapshot })),
    probeModel,
    probeHub: vi.fn(async () => ({ ok: true, status: 200, latencyMs: 20, message: '已连接底座', models: ['dsh-fast'] })),
    saveHub,
    syncHub: vi.fn(async () => ({ ok: true, snapshot })),
    saveServices: vi.fn(async () => ({ ok: true, snapshot })),
    listMemories: vi.fn(),
    saveMemory: vi.fn(),
    deleteMemory: vi.fn(),
    getToolbox: vi.fn(),
    importSkill: vi.fn(),
    deleteSkill: vi.fn(),
    saveMcpServers: vi.fn(),
    saveCustomPreset: vi.fn(),
    deleteCustomPreset: vi.fn(),
    installPlugin: vi.fn(),
    toggleBundledPlugin: vi.fn(),
    mountHubMcp: vi.fn(),
    pullHubCatalog: vi.fn(),
  }
  return { api, spies: { probeModel, deleteModel, upsertModel, saveHub } }
}

describe('IntranetModelsSection', () => {
  const t = (key: XiaoxinDesktopLocaleKey) => zh[key]

  it('loads loopback bridge info and existing direct models and supports probing and deleting', async () => {
    const { api, spies } = createMockApi(baseSnapshot())
    render(<IntranetModelsSection close={vi.fn()} api={api} t={t} />)

    expect(await screen.findByText('http://127.0.0.1:18935')).toBeTruthy()
    expect(screen.getByText('内网 Qwen')).toBeTruthy()

    fireEvent.click(screen.getByText(zh['models.probeButton']))
    expect(await screen.findByText('连接成功（11ms）')).toBeTruthy()
    expect(spies.probeModel).toHaveBeenCalledWith({ id: 'qwen-local' })

    fireEvent.click(screen.getByText(zh['common.delete']))
    await vi.waitFor(() => {
      expect(spies.deleteModel).toHaveBeenCalledWith('qwen-local')
    })
  })

  it('adds a five-element model and connects an optional Xiaoxin Web hub without dropping direct models', async () => {
    const { api, spies } = createMockApi(baseSnapshot())
    render(<IntranetModelsSection close={vi.fn()} api={api} t={t} />)

    await screen.findByText('内网 Qwen')
    fireEvent.click(screen.getByText(zh['models.addButton']))

    fireEvent.change(screen.getByPlaceholderText(zh['models.placeholderModelId']), {
      target: { value: 'deepseek-r1-intranet' },
    })
    fireEvent.change(screen.getByPlaceholderText(zh['models.placeholderEndpoint']), {
      target: { value: 'http://r1.local/v1' },
    })
    fireEvent.click(screen.getByText(zh['common.save']))

    await vi.waitFor(() => {
      expect(spies.upsertModel).toHaveBeenCalledWith(expect.objectContaining({
        modelId: 'deepseek-r1-intranet',
        endpointUrl: 'http://r1.local/v1',
        authMode: 'verbatim',
      }))
    })

    fireEvent.click(screen.getByLabelText(zh['hub.enableLabel']))
    fireEvent.change(screen.getByPlaceholderText(zh['hub.baseUrlPlaceholder']), {
      target: { value: 'http://hub.local:8000' },
    })
    fireEvent.change(screen.getByPlaceholderText(zh['hub.apiKeyPlaceholder']), {
      target: { value: 'ak-demo' },
    })
    fireEvent.click(screen.getByText(zh['hub.saveButton']))

    await vi.waitFor(() => {
      expect(spies.saveHub).toHaveBeenCalledWith({
        enabled: true,
        baseUrl: 'http://hub.local:8000',
        apiKey: 'ak-demo',
        syncModels: true,
      })
    })
    expect(await screen.findByText('dsh-fast')).toBeTruthy()
    expect(screen.getByText('内网 Qwen')).toBeTruthy()
  })
})
