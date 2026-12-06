import type {
  CatalogSearchResponse,
  ConversationListItem,
  ConversationTree,
  EnabledModelsDetailedResponse,
  ModelsResponse,
  TurnRequest,
  TurnStreamEvent,
} from '@treechat/shared'

async function readErrorMessage(response: Response, fallback: string): Promise<string> {
  const text = await response.text().catch(() => '')
  if (!text) return fallback
  try {
    const parsed = JSON.parse(text) as { error?: string }
    if (parsed?.error) return parsed.error
  } catch {
    // Plain text error body.
  }
  return text
}

async function requestJson<T>(url: string, init?: RequestInit, fallbackError = 'Request failed'): Promise<T> {
  const response = await fetch(url, init)
  if (!response.ok) {
    throw new Error(await readErrorMessage(response, `${fallbackError} (${response.status})`))
  }
  return (await response.json()) as T
}

export function listConversations(): Promise<ConversationListItem[]> {
  return requestJson('/api/conversations', undefined, 'Failed to list conversations')
}

export function createConversation(systemPrompt: string): Promise<ConversationTree> {
  return requestJson(
    '/api/conversations',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ systemPrompt }),
    },
    'Failed to create conversation'
  )
}

export function loadConversation(id: string): Promise<ConversationTree> {
  return requestJson(`/api/conversations/${encodeURIComponent(id)}`, undefined, 'Failed to load conversation')
}

export function patchConversation(
  id: string,
  patch: { summary?: string | null; systemPrompt?: string }
): Promise<{ id: string; summary?: string | null; preview?: string; systemPrompt?: string }> {
  return requestJson(
    `/api/conversations/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    },
    'Failed to update conversation'
  )
}

export async function deleteConversation(id: string): Promise<void> {
  await requestJson(`/api/conversations/${encodeURIComponent(id)}`, { method: 'DELETE' }, 'Failed to delete conversation')
}

export function deleteNodeSubtree(
  conversationId: string,
  nodeId: string
): Promise<{ ok: true; removedIds: string[] }> {
  return requestJson(
    `/api/conversations/${encodeURIComponent(conversationId)}/nodes/${encodeURIComponent(nodeId)}`,
    { method: 'DELETE' },
    'Failed to delete message'
  )
}

export async function abortStream(conversationId: string, nodeId: string): Promise<void> {
  await fetch(
    `/api/conversations/${encodeURIComponent(conversationId)}/streams/${encodeURIComponent(nodeId)}/abort`,
    { method: 'POST' }
  ).catch(() => {})
}

export async function streamTurn(
  conversationId: string,
  request: TurnRequest,
  onEvent: (event: TurnStreamEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  const response = await fetch(`/api/conversations/${encodeURIComponent(conversationId)}/turns`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
    signal,
  })

  if (!response.ok) {
    throw new Error(await readErrorMessage(response, `Turn failed (${response.status})`))
  }
  if (!response.body) {
    throw new Error('Server returned an empty stream')
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  const processBuffer = (flushAll: boolean) => {
    const blocks = buffer.split('\n\n')
    if (!flushAll) {
      buffer = blocks.pop() ?? ''
    } else {
      buffer = ''
    }
    for (const block of blocks) {
      if (!block.trim()) continue
      const dataLines: string[] = []
      for (const line of block.split('\n')) {
        if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trimStart())
        }
      }
      if (dataLines.length === 0) continue
      const payload = dataLines.join('\n')
      try {
        onEvent(JSON.parse(payload) as TurnStreamEvent)
      } catch {
        // Ignore malformed SSE frames.
      }
    }
  }

  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    processBuffer(false)
  }

  buffer += decoder.decode()
  processBuffer(true)
}

// --- Models ---

export function fetchAllowedModels(): Promise<ModelsResponse> {
  return requestJson('/api/models', undefined, 'Failed to load models')
}

export function fetchEnabledModelsDetailed(): Promise<EnabledModelsDetailedResponse> {
  return requestJson('/api/models/enabled', undefined, 'Failed to load enabled models')
}

export function searchCatalogModels(params: {
  q?: string
  provider?: string
  limit?: number
  offset?: number
  random?: boolean
}): Promise<CatalogSearchResponse> {
  const query = new URLSearchParams()
  if (params.q) query.set('q', params.q)
  if (params.provider) query.set('provider', params.provider)
  if (typeof params.limit === 'number') query.set('limit', String(params.limit))
  if (typeof params.offset === 'number') query.set('offset', String(params.offset))
  if (params.random) query.set('random', '1')
  return requestJson(`/api/openrouter/models?${query.toString()}`, undefined, 'Failed to search models')
}

export function enableModel(id: string): Promise<EnabledModelsDetailedResponse> {
  return requestJson(
    '/api/models/enabled',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    },
    'Failed to enable model'
  )
}

export function disableModel(id: string): Promise<EnabledModelsDetailedResponse> {
  return requestJson(
    `/api/models/enabled/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
    'Failed to remove model'
  )
}

export function setDefaultModel(id: string): Promise<EnabledModelsDetailedResponse> {
  return requestJson(
    '/api/models/default',
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    },
    'Failed to set default model'
  )
}
