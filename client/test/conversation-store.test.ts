import type { ConversationTree, TurnStreamEvent } from '@treechat/shared'
import { describe, expect, it, vi } from 'vitest'

import { ConversationStore, type StoreApi } from '../src/store/conversation-store'

class MemoryStorage implements Storage {
  private data = new Map<string, string>()
  get length() {
    return this.data.size
  }
  key(index: number) {
    return [...this.data.keys()][index] ?? null
  }
  getItem(key: string) {
    return this.data.has(key) ? this.data.get(key)! : null
  }
  setItem(key: string, value: string) {
    this.data.set(key, String(value))
  }
  removeItem(key: string) {
    this.data.delete(key)
  }
  clear() {
    this.data.clear()
  }
}

function makeFakeApi(overrides?: Partial<StoreApi>): StoreApi {
  return {
    createConversation: vi.fn(async (systemPrompt: string): Promise<ConversationTree> => ({
      id: '11111111-1111-4111-8111-111111111111',
      rootId: 'sys-server',
      summary: null,
      createdAt: 100,
      updatedAt: 100,
      nodes: {
        'sys-server': {
          id: 'sys-server',
          role: 'system',
          content: systemPrompt,
          parentId: null,
          children: [],
          createdAt: 100,
        },
      },
    })),
    loadConversation: vi.fn(),
    patchConversation: vi.fn(async (id, patch) => ({ id, ...patch })),
    deleteNodeSubtree: vi.fn(async (_cid, nid) => ({ ok: true as const, removedIds: [nid] })),
    abortStream: vi.fn(async () => {}),
    streamTurn: vi.fn(async () => {}),
    ...overrides,
  }
}

describe('ConversationStore', () => {
  it('isolates streaming deltas from topology updates so sibling nodes do not re-render', async () => {
    const events: TurnStreamEvent[] = [
      {
        type: 'user_created',
        node: {
          id: 'u1',
          role: 'user',
          content: 'Hi',
          parentId: 'sys-server',
          children: [],
          createdAt: 101,
          status: 'complete',
        },
      },
      {
        type: 'assistant_start',
        node: {
          id: 'a1',
          role: 'assistant',
          content: '',
          parentId: 'u1',
          children: [],
          createdAt: 102,
          model: 'openai/gpt-5.2-chat',
          status: 'streaming',
        },
      },
      { type: 'delta', nodeId: 'a1', text: 'Hello ' },
      { type: 'delta', nodeId: 'a1', text: 'world' },
      { type: 'assistant_done', nodeId: 'a1', status: 'complete' },
    ]

    let topologyNotificationsDuringDeltas = 0
    let inDeltaPhase = false

    const api = makeFakeApi({
      streamTurn: vi.fn(async (_cid, _req, onEvent) => {
        onEvent(events[0])
        onEvent(events[1])
        inDeltaPhase = true
        onEvent(events[2])
        onEvent(events[3])
        inDeltaPhase = false
        onEvent(events[4])
      }),
    })

    const store = new ConversationStore({ api, initialSystemPrompt: 'Be helpful.' })
    store.subscribeTopology(() => {
      if (inDeltaPhase) topologyNotificationsDuringDeltas++
    })

    let a1Updates = 0
    store.subscribeNodeContent('a1', () => {
      a1Updates++
    })

    let u1Updates = 0
    store.subscribeNodeContent('u1', () => {
      u1Updates++
    })

    const onCreated = vi.fn()
    const draftRootId = store.getTopology().rootId
    await store.runTurn(
      { mode: 'send', parentId: draftRootId, content: 'Hi', models: ['openai/gpt-5.2-chat'] },
      { onConversationCreated: onCreated }
    )

    expect(onCreated).toHaveBeenCalledWith('11111111-1111-4111-8111-111111111111')
    expect(topologyNotificationsDuringDeltas).toBe(0)
    expect(store.getNodeContent('a1')).toBe('Hello world')
    expect(store.getTopology().nodes.a1.status).toBe('complete')
    expect(a1Updates).toBeGreaterThanOrEqual(2)
    expect(u1Updates).toBe(1)
  })

  it('persists system prompt to default storage and active conversation, propagating errors', async () => {
    const storage = new MemoryStorage()
    const patchConversation = vi.fn(async () => {
      throw new Error('disk full')
    })
    const api = makeFakeApi({ patchConversation })
    const store = new ConversationStore({ api, initialSystemPrompt: 'Initial' })

    // Draft conversation updates default storage without calling patchConversation.
    await store.updateSystemPrompt('Draft prompt', storage)
    expect(storage.getItem('treechat-default-system-prompt')).toBe('Draft prompt')
    expect(patchConversation).not.toHaveBeenCalled()

    // Persisted conversation calls patchConversation and propagates errors.
    await store.runTurn({
      mode: 'send',
      parentId: store.getTopology().rootId,
      content: 'Hi',
      models: ['openai/gpt-5.2-chat'],
    })
    await expect(store.updateSystemPrompt('New prompt', storage)).rejects.toThrow('disk full')
    expect(patchConversation).toHaveBeenCalledWith('11111111-1111-4111-8111-111111111111', {
      systemPrompt: 'New prompt',
    })
  })
})
