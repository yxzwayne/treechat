import type { ChatMessage } from '@treechat/shared'
import OpenAI from 'openai'

import { createChatRetry } from './chat-retry.js'
import type { ServerConfig } from './config.js'

export interface ChatProvider {
  streamCompletion(params: {
    model: string
    messages: ChatMessage[]
    signal: AbortSignal
  }): AsyncIterable<string>
}

export function formatUpstreamError(err: unknown): string {
  const e = err as {
    status?: number
    message?: string
    error?: {
      message?: string
      metadata?: {
        requested_providers?: unknown
        available_providers?: unknown
      }
    }
  }
  const status = typeof e?.status === 'number' && Number.isFinite(e.status) ? e.status : undefined
  const message = String(e?.error?.message || e?.message || 'Upstream model error').trim()
  const meta = e?.error?.metadata
  const requestedProviders = Array.isArray(meta?.requested_providers)
    ? meta.requested_providers.filter(Boolean)
    : []
  const availableProviders = Array.isArray(meta?.available_providers)
    ? meta.available_providers.filter(Boolean)
    : []

  const lines: string[] = [message || 'Upstream model error']
  if (requestedProviders.length) lines.push(`Requested providers: ${requestedProviders.join(', ')}`)
  if (availableProviders.length) lines.push(`Available providers: ${availableProviders.join(', ')}`)
  if (status === 404 && message.toLowerCase().includes('no allowed providers are available')) {
    lines.push(
      'Tip: your OpenRouter API key provider allowlist may exclude all providers for this model.'
    )
  }
  return lines.join('\n')
}

export function createOpenAIChatProvider(config: ServerConfig, options?: {
  beforeAttempt?: (model: string, messages: readonly ChatMessage[]) => void
  maxTokens?: number
  timeoutMs?: number
  freeOnly?: boolean
}): ChatProvider {
  const client = new OpenAI({
    apiKey: config.apiKey,
    baseURL: config.baseUrl,
    maxRetries: 0,
    defaultHeaders: {
      'HTTP-Referer': config.siteUrl,
      'X-Title': config.appName,
    },
  })
  const retry = createChatRetry()

  return {
    async *streamCompletion({ model, messages, signal }) {
      const requestSignal = options?.timeoutMs
        ? AbortSignal.any([signal, AbortSignal.timeout(options.timeoutMs)])
        : signal
      const completion = await retry(
        () => {
          options?.beforeAttempt?.(model, messages)
          return client.chat.completions.create({
            model, messages, stream: true, max_tokens: options?.maxTokens,
            ...(options?.freeOnly && { provider: { max_price: { prompt: 0, completion: 0, request: 0 } } }),
          }, { signal: requestSignal })
        },
        requestSignal
      )

      for await (const part of completion) {
        if (requestSignal.aborted) break
        const delta = part.choices?.[0]?.delta?.content
        if (delta) yield delta
      }
      if (requestSignal.aborted && !signal.aborted) requestSignal.throwIfAborted()
    },
  }
}

export function createMockChatProvider(defaultDelayMs = 25): ChatProvider {
  return {
    async *streamCompletion({ model, messages, signal }) {
      const lastUser = [...messages].reverse().find((m) => m.role === 'user')
      const prompt = lastUser?.content ?? 'Hi'

      if (prompt.includes('[error]')) {
        yield `Starting response from **${model}** before encountering an upstream error...\n\n`
        await sleepAbortable(60, signal)
        throw new Error(`Simulated upstream provider failure for ${model} (429 rate limited)`)
      }

      const isSlow = prompt.includes('[slow]')
      const delayMs = isSlow ? 160 : defaultDelayMs

      const body = isSlow
        ? `Streaming a deliberately slow response from **${model}** so you can test the Stop button mid-stream.\n\n` +
          `1. First checkpoint reached cleanly.\n` +
          `2. Second checkpoint demonstrates incremental rendering.\n` +
          `3. Third checkpoint verifies partial persistence on abort.\n` +
          `4. Fourth checkpoint completes if left running.`
        : `Here is a mock response from **${model}** to:\n\n> ${prompt.slice(0, 140)}\n\n` +
          `- Context messages received: \`${messages.length}\`\n` +
          `- Branch-aware reply ready for follow-up or retry.\n\n` +
          `\`\`\`ts\nexport const model = ${JSON.stringify(model)}\n\`\`\``

      const tokens = body.split(/(\s+)/)
      for (const token of tokens) {
        if (signal.aborted) return
        if (delayMs > 0) {
          await sleepAbortable(delayMs, signal)
        }
        if (signal.aborted) return
        if (token) yield token
      }
    },
  }
}

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve()
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}
