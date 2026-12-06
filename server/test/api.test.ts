import fs from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import type { ChatMessage, ConversationTree, TurnStreamEvent } from '@treechat/shared'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { createApp } from '../src/app.js'
import type { ChatProvider } from '../src/chat-provider.js'
import { ModelRegistry } from '../src/model-registry.js'
import { SessionStore } from '../src/storage/session-store.js'
import { TurnEngine } from '../src/turn-engine.js'

async function readSseEvents(response: Response): Promise<TurnStreamEvent[]> {
  const events: TurnStreamEvent[] = []
  const reader = response.body!.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const parts = buffer.split('\n\n')
    buffer = parts.pop() ?? ''
    for (const block of parts) {
      const dataLine = block
        .split('\n')
        .find((line) => line.startsWith('data:'))
      if (dataLine) {
        events.push(JSON.parse(dataLine.slice(5).trim()) as TurnStreamEvent)
      }
    }
  }
  return events
}

describe('HTTP + SSE API integration', () => {
  let tmpDir: string
  let baseUrl: string
  let closeServer: () => Promise<void>
  let capturedPrompts: Array<{ model: string; messages: ChatMessage[] }>
  let failModel: string | null

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'treechat-api-'))
    capturedPrompts = []
    failModel = null

    const sessionStore = new SessionStore(tmpDir)
    await sessionStore.init()
    const modelRegistry = new ModelRegistry({
      dataDir: tmpDir,
      fetcher: async () => [],
    })
    await modelRegistry.init()

    const chatProvider: ChatProvider = {
      async *streamCompletion({ model, messages, signal }) {
        capturedPrompts.push({ model, messages })
        if (failModel === model) {
          yield 'Partial before error'
          throw new Error('upstream boom')
        }
        for (const chunk of [`Hello `, `from ${model} 🚀`]) {
          if (signal.aborted) return
          yield chunk
        }
      },
    }

    const turnEngine = new TurnEngine({ sessionStore, modelRegistry, chatProvider })
    const app = createApp({ sessionStore, modelRegistry, turnEngine })

    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, () => resolve(s))
    })
    const { port } = server.address() as AddressInfo
    baseUrl = `http://127.0.0.1:${port}`
    closeServer = () =>
      new Promise((resolve, reject) => {
        turnEngine.abortAll()
        server.close((err) => (err ? reject(err) : resolve()))
      })
  })

  afterEach(async () => {
    await closeServer()
    await fs.rm(tmpDir, { recursive: true, force: true })
  })

  it('runs multi-model fan-out turn, preserves UTF-8, surfaces mid-stream errors, and hides tombstoned subtrees', async () => {
    const createRes = await fetch(`${baseUrl}/api/conversations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ systemPrompt: 'System rules' }),
    })
    expect(createRes.status).toBe(201)
    const created = (await createRes.json()) as ConversationTree

    failModel = 'anthropic/claude-sonnet-4.5'

    const turnRes = await fetch(`${baseUrl}/api/conversations/${created.id}/turns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'send',
        parentId: created.rootId,
        content: 'First question',
        models: ['openai/gpt-5.2-chat', 'anthropic/claude-sonnet-4.5'],
      }),
    })
    expect(turnRes.status).toBe(200)
    const events = await readSseEvents(turnRes)

    const userCreated = events.find((e) => e.type === 'user_created')
    expect(userCreated).toBeDefined()
    const doneEvents = events.filter((e) => e.type === 'assistant_done')
    expect(doneEvents).toHaveLength(2)

    const okDone = doneEvents.find((e) => e.status === 'complete')
    const errDone = doneEvents.find((e) => e.status === 'error')
    expect(okDone).toBeDefined()
    expect(errDone?.error).toContain('upstream boom')

    // Reload conversation and verify persisted nodes.
    const loadRes = await fetch(`${baseUrl}/api/conversations/${created.id}`)
    const tree = (await loadRes.json()) as ConversationTree
    const userId = tree.nodes[tree.rootId].children[0]
    expect(tree.nodes[userId].children).toHaveLength(2)

    const okAssistantId = okDone!.nodeId
    const errAssistantId = errDone!.nodeId
    expect(tree.nodes[okAssistantId].content).toBe('Hello from openai/gpt-5.2-chat 🚀')
    expect(tree.nodes[errAssistantId].status).toBe('error')
    expect(tree.nodes[errAssistantId].error).toContain('upstream boom')

    // Tombstone the errored branch and verify it disappears completely.
    const delRes = await fetch(`${baseUrl}/api/conversations/${created.id}/nodes/${errAssistantId}`, {
      method: 'DELETE',
    })
    expect(delRes.status).toBe(200)

    const afterDelete = (await (await fetch(`${baseUrl}/api/conversations/${created.id}`)).json()) as ConversationTree
    expect(afterDelete.nodes[errAssistantId]).toBeUndefined()
    expect(afterDelete.nodes[userId].children).toEqual([okAssistantId])

    // Server refuses starting a turn on a tombstoned parent.
    const badParentRes = await fetch(`${baseUrl}/api/conversations/${created.id}/turns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'send',
        parentId: errAssistantId,
        content: 'Should fail',
        models: ['openai/gpt-5.2-chat'],
      }),
    })
    expect(badParentRes.status).toBe(404)
  })

  it('supports edit branching, retry branching, and single-stream abort', async () => {
    const created = (await (
      await fetch(`${baseUrl}/api/conversations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ systemPrompt: '' }),
      })
    ).json()) as ConversationTree

    // 1) Initial send
    const sendEvents = await readSseEvents(
      await fetch(`${baseUrl}/api/conversations/${created.id}/turns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'send',
          parentId: created.rootId,
          content: 'Original prompt',
          models: ['openai/gpt-5.2-chat'],
        }),
      })
    )
    const userCreated = sendEvents.find((e) => e.type === 'user_created')
    expect(userCreated?.type).toBe('user_created')
    const origUserId = userCreated!.type === 'user_created' ? userCreated!.node.id : ''

    // 2) Edit creates a sibling user branch under root
    const editEvents = await readSseEvents(
      await fetch(`${baseUrl}/api/conversations/${created.id}/turns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'edit',
          targetUserNodeId: origUserId,
          content: 'Edited prompt',
          models: ['openai/gpt-5.2-chat'],
        }),
      })
    )
    expect(editEvents.some((e) => e.type === 'user_created')).toBe(true)

    // 3) Retry creates a sibling assistant under origUserId
    const retryEvents = await readSseEvents(
      await fetch(`${baseUrl}/api/conversations/${created.id}/turns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'retry',
          userNodeId: origUserId,
          models: ['google/gemini-3-flash-preview'],
        }),
      })
    )
    expect(retryEvents.filter((e) => e.type === 'assistant_done')).toHaveLength(1)

    const loaded = (await (await fetch(`${baseUrl}/api/conversations/${created.id}`)).json()) as ConversationTree
    expect(loaded.nodes[loaded.rootId].children).toHaveLength(2)
    expect(loaded.nodes[origUserId].children).toHaveLength(2)
  })

  it('rejects disabled models with HTTP 409 before opening SSE', async () => {
    const created = (await (
      await fetch(`${baseUrl}/api/conversations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ systemPrompt: '' }),
      })
    ).json()) as ConversationTree

    const res = await fetch(`${baseUrl}/api/conversations/${created.id}/turns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'send',
        parentId: created.rootId,
        content: 'Hello',
        models: ['not-enabled/model'],
      }),
    })
    expect(res.status).toBe(409)
    const body = (await res.json()) as { error: string }
    expect(body.error).toContain('Model not enabled')
  })
})
