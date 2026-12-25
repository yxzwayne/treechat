import { createServer, type Server, type ServerResponse } from 'node:http'
import { setTimeout as sleep } from 'node:timers/promises'
import OpenAI from 'openai'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createOpenAIChatProvider, type ChatProvider } from '../src/chat-provider.js'
import { createChatRetry } from '../src/chat-retry.js'
import { loadConfig } from '../src/config.js'

vi.mock('node:timers/promises', { spy: true })

function respondWithError(
  response: ServerResponse,
  status: number,
  metadata: Record<string, unknown> = {},
  headers: Record<string, string> = {}
): void {
  response.writeHead(status, { 'content-type': 'application/json', ...headers })
  response.end(JSON.stringify({ error: { code: status, message: 'Upstream error', metadata } }))
}

function respondWithStream(response: ServerResponse, endWithError = false): void {
  response.writeHead(200, { 'content-type': 'text/event-stream' })
  response.write('data: {"choices":[{"delta":{"content":"hello"}}]}\n\n')
  response.end(endWithError
    ? 'data: {"error":{"code":503,"message":"Stream interrupted"}}\n\n'
    : 'data: [DONE]\n\n')
}

describe('chat provider retries', () => {
  let server: Server
  let provider: ChatProvider
  let requests: string[]
  let replies: Array<(response: ServerResponse) => void>

  beforeEach(async () => {
    requests = []
    replies = []
    server = createServer(async (request, response) => {
      let body = ''
      for await (const chunk of request) body += chunk
      requests.push(JSON.parse(body).model)
      const reply = replies.shift()
      if (reply) reply(response)
      else respondWithError(response, 400)
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Test server is not listening on TCP')
    provider = createOpenAIChatProvider(loadConfig({
      OPENROUTER_BASE_URL: `http://127.0.0.1:${address.port}/api/v1`,
      OPENROUTER_API_KEY: 'test-key',
    }))
    vi.mocked(sleep).mockResolvedValue(undefined)
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    vi.mocked(sleep).mockReset()
    await new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve()))
  })

  async function stream(signal = new AbortController().signal, onDelta?: (text: string) => void) {
    const output: string[] = []
    for await (const delta of provider.streamCompletion({
      model: 'openrouter/free',
      messages: [{ role: 'user', content: 'Hi' }],
      signal,
    })) {
      output.push(delta)
      onDelta?.(delta)
    }
    return output.join('')
  }

  it('uses full jitter and honors OpenRouter reset timestamps on the same model', async () => {
    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now)
    replies.push(
      response => respondWithError(response, 503),
      response => respondWithError(response, 429, {
        limit_source: 'openrouter_free_tier_per_minute',
        headers: { 'X-RateLimit-Reset': String(now + 3000) },
      }, { 'Retry-After': '2' }),
      response => respondWithStream(response),
    )

    await expect(stream()).resolves.toBe('hello')
    expect(requests).toEqual(['openrouter/free', 'openrouter/free', 'openrouter/free'])
    expect(vi.mocked(sleep).mock.calls.map(([ms]) => ms)).toEqual([25, 4000])
  })

  it('stops after three attempts on a persistent transient failure', async () => {
    replies.push(
      response => response.destroy(),
      response => respondWithError(response, 503),
      response => respondWithError(response, 503),
    )
    await expect(stream()).rejects.toMatchObject({ status: 503 })
    expect(requests).toHaveLength(3)
    expect(vi.mocked(sleep).mock.calls.map(([ms]) => ms)).toEqual([25, 50])
  })

  it('follows an HTTP-date retry hint for a temporarily exhausted in-flight budget', async () => {
    const now = Math.floor(Date.now() / 1000) * 1000
    vi.spyOn(Date, 'now').mockReturnValue(now)
    replies.push(
      response => respondWithError(response, 402, {
        limit_source: 'openrouter_in_flight_budget',
      }, { 'Retry-After': new Date(now + 2000).toUTCString() }),
      response => respondWithStream(response),
    )

    await expect(stream()).resolves.toBe('hello')
    expect(requests).toHaveLength(2)
    expect(vi.mocked(sleep).mock.calls.map(([ms]) => ms)).toEqual([2500])
  })

  it.each([
    { status: 401 },
    { status: 402, metadata: { limit_source: 'openrouter_key_limit' } },
    { status: 429, metadata: { limit_source: 'openrouter_free_tier_daily' } },
    { status: 429, headers: { 'Retry-After': '60' } },
  ])('fails fast when retrying cannot help (HTTP $status)', async ({ status, metadata, headers }) => {
    replies.push(response => respondWithError(response, status, metadata, headers))
    await expect(stream()).rejects.toMatchObject({ status })
    expect(requests).toHaveLength(1)
    expect(sleep).not.toHaveBeenCalled()
  })

  it('cancels a pending retry when the caller stops the request', async () => {
    const controller = new AbortController()
    const { setTimeout: actualSleep } = await vi.importActual<typeof import('node:timers/promises')>('node:timers/promises')
    let onBackoff = () => {}
    const backoffStarted = new Promise<void>(resolve => { onBackoff = resolve })
    vi.mocked(sleep).mockImplementationOnce((ms, value, options) => {
      onBackoff()
      return actualSleep(ms, value, options)
    })
    replies.push(response => respondWithError(response, 429, {}, { 'Retry-After': '10' }))

    const outcome = expect(stream(controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    await backoffStarted
    controller.abort()
    await outcome
    expect(requests).toHaveLength(1)
  })

  it('reports an interrupted stream after delivering its partial output', async () => {
    const emit = vi.fn()
    replies.push(response => respondWithStream(response, true))

    await expect(stream(undefined, emit)).rejects.toThrow('Stream interrupted')
    expect(emit.mock.calls).toEqual([['hello']])
    expect(requests).toHaveLength(1)
    expect(sleep).not.toHaveBeenCalled()
  })

  it('limits retry traffic across requests and recovers as requests succeed', async () => {
    const retry = createChatRetry()
    const signal = new AbortController().signal
    const error = new OpenAI.APIConnectionError({})
    const failing = vi.fn().mockRejectedValue(error)

    for (let i = 0; i < 18; i++) await expect(retry(failing, signal)).rejects.toBe(error)

    failing.mockClear()
    await expect(retry(failing, signal)).rejects.toBe(error)
    expect(failing).toHaveBeenCalledTimes(1)

    for (let i = 0; i < 4; i++) await retry(async () => 'ok', signal)
    failing.mockClear().mockRejectedValueOnce(error).mockResolvedValueOnce('ok')
    await expect(retry(failing, signal)).resolves.toBe('ok')
    expect(failing).toHaveBeenCalledTimes(2)
  })
})
