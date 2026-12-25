import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import ConversationBranches from '../src/components/ConversationBranches'
import { TooltipProvider } from '../src/components/ui/tooltip'
import { ConversationStore, type NodeMeta, type StoreApi } from '../src/store/conversation-store'

async function makeStore(contents: Record<string, string>): Promise<ConversationStore> {
  const api: StoreApi = {
    createConversation: vi.fn(),
    loadConversation: vi.fn(async () => ({
      id: '11111111-1111-4111-8111-111111111111',
      rootId: 'root',
      summary: null,
      createdAt: 1,
      updatedAt: 4,
      nodes: {
        root: { id: 'root', role: 'system', content: '', parentId: null, children: ['u1'], createdAt: 1 },
        u1: { id: 'u1', role: 'user', content: contents.u1 ?? '', parentId: 'root', children: ['a1', 'a2'], createdAt: 2 },
        a1: {
          id: 'a1',
          role: 'assistant',
          content: contents.a1 ?? '',
          parentId: 'u1',
          children: [],
          createdAt: 3,
          model: 'openai/gpt-5.2-chat',
          status: 'complete',
        },
        a2: {
          id: 'a2',
          role: 'assistant',
          content: contents.a2 ?? '',
          parentId: 'u1',
          children: [],
          createdAt: 4,
          model: 'openai/gpt-5.2-chat',
          status: 'complete',
        },
      },
    })),
    patchConversation: vi.fn(),
    deleteNodeSubtree: vi.fn(),
    abortStream: vi.fn(),
    streamTurn: vi.fn(),
  }
  const store = new ConversationStore(api)
  await store.loadConversation('11111111-1111-4111-8111-111111111111')
  return store
}

function makeCallbacks() {
  return {
    onSelect: vi.fn(),
    onSendFrom: vi.fn(),
    onSendAllFrom: vi.fn(),
    onRetry: vi.fn(),
    onRetryAll: vi.fn(),
    onEditUser: vi.fn(),
    onStopNode: vi.fn(),
    onDelete: vi.fn(),
  }
}

describe('branch composer docking and radius', () => {
  const nodes: Record<string, NodeMeta> = {
    root: { id: 'root', role: 'system', parentId: null, children: ['u1'], createdAt: 1 },
    u1: { id: 'u1', role: 'user', parentId: 'root', children: ['a1', 'a2'], createdAt: 2 },
    a1: {
      id: 'a1',
      role: 'assistant',
      parentId: 'u1',
      children: [],
      createdAt: 3,
      model: 'openai/gpt-5.2-chat',
      status: 'complete',
    },
    a2: {
      id: 'a2',
      role: 'assistant',
      parentId: 'u1',
      children: [],
      createdAt: 4,
      model: 'openai/gpt-5.2-chat',
      status: 'complete',
    },
  }

  const subtreeCols = new Map<string, number>([
    ['root', 2],
    ['u1', 2],
    ['a1', 1],
    ['a2', 1],
  ])

  it('docks the leaf composer inside a focused stacked branch card with flat top and matching bottom radius', async () => {
    const store = await makeStore({ u1: 'Hello', a1: 'Branch 1 reply', a2: 'Branch 2 reply' })
    const html = renderToStaticMarkup(
      <TooltipProvider>
        <ConversationBranches
          rootId="root"
          nodes={nodes}
          selectedLeafId="a1"
          subtreeCols={subtreeCols}
          expanded={false}
          store={store}
          models={['openai/gpt-5.2-chat']}
          defaultModel="openai/gpt-5.2-chat"
          lastModel="openai/gpt-5.2-chat"
          labels={{}}
          callbacks={makeCallbacks()}
        />
      </TooltipProvider>
    )

    const composerMatch = html.match(/<div[^>]*data-composer=""[^>]*>/)
    expect(composerMatch).not.toBeNull()
    expect(composerMatch![0]).toContain('data-composer-docked=""')
    expect(composerMatch![0]).toContain('rounded-t-none')
    expect(composerMatch![0]).toContain('rounded-b-[calc(var(--radius-2xl)-1px)]')
    expect(composerMatch![0]).not.toContain('rounded-xl')

    const messageMatch = html.match(/<div[^>]*data-node-id="a1"[^>]*>/)
    expect(messageMatch).not.toBeNull()
    expect(messageMatch![0]).toContain('flex-1')
  })

  it('keeps standard rounded-xl styling for composers in expanded branch view', async () => {
    const store = await makeStore({ u1: 'Hello', a1: 'Branch 1 reply', a2: 'Branch 2 reply' })
    const html = renderToStaticMarkup(
      <TooltipProvider>
        <ConversationBranches
          rootId="root"
          nodes={nodes}
          selectedLeafId="a1"
          subtreeCols={subtreeCols}
          expanded={true}
          store={store}
          models={['openai/gpt-5.2-chat']}
          defaultModel="openai/gpt-5.2-chat"
          lastModel="openai/gpt-5.2-chat"
          labels={{}}
          callbacks={makeCallbacks()}
        />
      </TooltipProvider>
    )

    const composerMatches = html.match(/<div[^>]*data-composer=""[^>]*>/g) ?? []
    expect(composerMatches.length).toBe(2)
    for (const tag of composerMatches) {
      expect(tag).not.toContain('data-composer-docked')
      expect(tag).toContain('rounded-xl')
      expect(tag).not.toContain('rounded-t-none')
    }
  })
})
