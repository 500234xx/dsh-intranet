/** 本地 OpenAI 兼容服务收到的 Authorization 与用户填写的 Key 完全一致。 */
import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { once } from 'node:events'
import { Context } from '@deepseek-ai/cordis'
import LlmRuntime from '@deepseek-ai/dsh-llm'
import * as LlmPiAi from '@deepseek-ai/dsh-llm-pi-ai'
import { afterEach, expect, it } from 'vitest'
import { intranetProviderConfig, normalizeIntranetSetup } from '@deepseek-ai/dsh-app-boot/src/intranet-desktop.ts'

const servers: { close: () => Promise<void> }[] = []

afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => server.close()))
})

async function chatServer(): Promise<{ url: string; headers: IncomingMessage['headers'][]; paths: string[] }> {
  const headers: IncomingMessage['headers'][] = []
  const paths: string[] = []
  const server = createServer((request: IncomingMessage, response: ServerResponse) => {
    headers.push(request.headers)
    paths.push(request.url ?? '')
    const frames = [
      '{"choices":[{"delta":{"role":"assistant","content":""},"index":0}]}',
      '{"choices":[{"delta":{"content":"ok"},"index":0}]}',
      '{"choices":[{"delta":{},"index":0,"finish_reason":"stop"}],"usage":{"prompt_tokens":1,"completion_tokens":1}}',
      '[DONE]',
    ]
    response.writeHead(200, { 'content-type': 'text/event-stream' })
    for (const frame of frames) response.write(`data: ${frame}\n\n`)
    response.end()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('missing port')
  servers.push({ close: () => new Promise((resolve) => { server.close(() => { resolve() }) }) })
  return { url: `http://127.0.0.1:${String(address.port)}`, headers, paths }
}

async function send(authorization: string, baseURL: string): Promise<void> {
  const normalized = normalizeIntranetSetup({ model: 'qwen38-27b', baseURL, authorization })
  if (!normalized.ok) throw new Error(normalized.reason)
  const ctx = new Context()
  await ctx.plugin(LlmRuntime)
  await ctx.plugin(LlmPiAi, { providers: { intranet: intranetProviderConfig(normalized.value) } })
  const chunks = []
  for await (const chunk of ctx.llm.stream({
    provider: 'intranet', model: 'qwen38-27b', messages: [],
  })) chunks.push(chunk)
  await ctx.fiber.dispose()
  expect(chunks.at(-1)).toMatchObject({ type: 'finish' })
}

it.each(['Bearer x', 'x'])('sends Authorization %j unchanged to <base>/chat/completions', async (authorization) => {
  const server = await chatServer()
  await send(authorization, `${server.url}/lmp-cloud-ias-server/api/llm`)
  expect(server.paths[0]).toBe('/lmp-cloud-ias-server/api/llm/chat/completions')
  expect(server.headers[0]?.authorization).toBe(authorization)
})
