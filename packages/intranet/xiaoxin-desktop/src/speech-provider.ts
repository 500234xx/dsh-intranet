/**
 * Registers the `intranet-speech` provider on optional `ctx.speechToText`, forwarding recorded WAV audio
 * to the local `127.0.0.1:18935/api/open/v1/speech/v1/audio/transcriptions` loopback bridge.
 */

import type { Context } from '@deepseek-ai/cordis'
import type { SpeechProvider, SpeechProviderId } from '@deepseek-ai/dsh-experimental-speech-to-text'
import type {} from '@deepseek-ai/dsh-experimental-speech-to-text'

/** Stable provider identifier for intranet loopback ASR transcription. */
export const INTRANET_SPEECH_PROVIDER_ID = 'intranet-speech' as SpeechProviderId

/**
 * Create a {@link SpeechProvider} backed by the local Xiaoxin loopback Open-Gateway bridge.
 * @param getOpenApiBaseUrl - resolver returning the live loopback `/api/open/v1` base URL.
 * @param fetcher - optional fetch implementation override for unit tests.
 * @returns speech provider forwarding audio to `/speech/v1/audio/transcriptions`.
 */
export function createIntranetSpeechProvider(
  getOpenApiBaseUrl: () => string,
  fetcher: typeof fetch = fetch,
): SpeechProvider {
  return {
    info: {
      id: INTRANET_SPEECH_PROVIDER_ID,
      name: '渝电小信内网语音转写（ASR）',
      location: 'host-local',
      languages: ['auto', 'zh', 'en'],
    },
    async transcribe(input, signal) {
      const startedAt = Date.now()
      const endpoint = `${getOpenApiBaseUrl().replace(/\/+$/u, '')}/speech/v1/audio/transcriptions`
      const form = new FormData()
      const audioBytes = new Uint8Array(input.audio.byteLength)
      audioBytes.set(input.audio)
      form.append('file', new Blob([audioBytes], { type: 'audio/wav' }), 'recording.wav')
      if (input.language && input.language !== 'auto') {
        form.append('language', input.language)
      }
      const response = await fetcher(endpoint, {
        method: 'POST',
        body: form,
        signal,
      })
      const rawText = await response.text()
      if (!response.ok) {
        let reason = rawText
        try {
          const parsed = JSON.parse(rawText) as {
            error?: string | { message?: unknown }
            message?: unknown
            detail?: unknown
          }
          if (typeof parsed.error === 'string' && parsed.error !== '') reason = parsed.error
          else if (parsed.error !== undefined && typeof parsed.error === 'object' && typeof parsed.error.message === 'string') {
            reason = parsed.error.message
          } else if (typeof parsed.message === 'string' && parsed.message !== '') {
            reason = parsed.message
          } else if (typeof parsed.detail === 'string' && parsed.detail !== '') {
            reason = parsed.detail
          }
        } catch {
          // Keep raw error body when not JSON.
        }
        throw new Error(`语音转写失败（HTTP ${String(response.status)}）：${reason.slice(0, 300)}`)
      }
      let text = ''
      try {
        const parsed = JSON.parse(rawText) as { text?: unknown }
        text = typeof parsed.text === 'string' ? parsed.text.trim() : rawText.trim()
      } catch {
        text = rawText.trim()
      }
      const inferenceSeconds = Math.max(0.001, (Date.now() - startedAt) / 1000)
      // Estimate PCM 16kHz mono 16-bit WAV duration when WAV header is present.
      const audioSeconds = input.audio.byteLength > 44
        ? Math.max(0.1, (input.audio.byteLength - 44) / 32_000)
        : 0
      return { text, audioSeconds, inferenceSeconds }
    },
  }
}

/**
 * Register the intranet speech provider whenever `ctx.speechToText` is available in the Host composition.
 * @param ctx - Host Cordis context.
 * @param getOpenApiBaseUrl - resolver returning the live loopback `/api/open/v1` base URL.
 * @returns disposer unregistering the provider.
 */
export function registerIntranetSpeechProvider(
  ctx: Context,
  getOpenApiBaseUrl: () => string,
): () => Promise<void> {
  const speech = ctx.get('speechToText')
  if (speech === undefined) return async () => {}
  return speech.register(createIntranetSpeechProvider(getOpenApiBaseUrl))
}
