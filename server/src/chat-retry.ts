import { setTimeout as sleep } from 'node:timers/promises'
import OpenAI from 'openai'

const MAX_ATTEMPTS = 3
const MAX_RETRY_WAIT_MS = 20_000
const RETRY_QUOTA = 500
const TRANSIENT = { baseDelayMs: 50, cost: 14 }
const THROTTLED = { baseDelayMs: 1000, cost: 5 }

type OpenRouterErrorMetadata = {
  limit_source?: string
  headers?: Record<string, string>
}

type RetryDetails = {
  baseDelayMs: number
  cost: number
  minimumDelayMs: number
}

function getRetryDetails(error: unknown): RetryDetails | undefined {
  if (error instanceof OpenAI.APIConnectionError) {
    return { ...TRANSIENT, minimumDelayMs: 0 }
  }
  if (!(error instanceof OpenAI.APIError) || error.headers?.['x-should-retry'] === 'false') return

  const { status } = error
  const metadata = (error.error as { metadata?: OpenRouterErrorMetadata } | undefined)?.metadata
  const limitSource = metadata?.limit_source
  if (limitSource === 'openrouter_free_tier_daily') return

  const throttled = status === 429 || (status === 402 && limitSource === 'openrouter_in_flight_budget')
  const serverError = status !== undefined && status >= 500 && status < 600
  const transient = status === 408 || status === 409 || serverError
  if (!throttled && !transient) return

  const metadataHeaders = Object.entries(metadata?.headers ?? {})
  const getHeader = (name: string) =>
    error.headers?.[name] ?? metadataHeaders.find(([key]) => key.toLowerCase() === name)?.[1]
  const now = Date.now()
  const resetAt = status === 429 ? Number(getHeader('x-ratelimit-reset')) : NaN
  const minimumDelayMs = Math.max(
    0,
    parseRetryAfter(getHeader('retry-after'), now),
    Number(getHeader('retry-after-ms')) || 0,
    Number.isFinite(resetAt) ? resetAt - now : 0,
  )

  return { ...(throttled ? THROTTLED : TRANSIENT), minimumDelayMs }
}

function parseRetryAfter(value: string | undefined, now: number): number {
  if (value === undefined) return 0
  const seconds = Number(value)
  if (!Number.isNaN(seconds)) return seconds * 1000

  const retryAt = Date.parse(value)
  return Number.isFinite(retryAt) ? retryAt - now : 0
}

export function createChatRetry() {
  let tokens = RETRY_QUOTA

  return async function retry<T>(request: () => PromiseLike<T>, signal: AbortSignal): Promise<T> {
    let remainingWaitMs = MAX_RETRY_WAIT_MS
    let lastRetryCost = 1

    for (let attempt = 1; ; attempt++) {
      signal.throwIfAborted()
      try {
        const result = await request()
        tokens = Math.min(RETRY_QUOTA, tokens + lastRetryCost)
        return result
      } catch (error) {
        if (signal.aborted || attempt === MAX_ATTEMPTS) throw error

        const details = getRetryDetails(error)
        if (!details || tokens < details.cost || details.minimumDelayMs > remainingWaitMs) throw error

        const backoffMs = details.baseDelayMs * 2 ** (attempt - 1)
        const availableJitterMs = Math.min(backoffMs, remainingWaitMs - details.minimumDelayMs)
        const waitMs = Math.ceil(details.minimumDelayMs + Math.random() * availableJitterMs)
        await sleep(waitMs, undefined, { signal })
        signal.throwIfAborted()

        // Another request may have used the remaining retry tokens during the wait.
        if (tokens < details.cost) throw error
        tokens -= details.cost
        lastRetryCost = details.cost
        remainingWaitMs -= waitMs
      }
    }
  }
}
