import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { sessionFilePath } from '../src/config.js'
import { SessionStore } from '../src/storage/session-store.js'

describe('SessionStore (JSONL)', () => {
  let tmpDir: string
  let store: SessionStore

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'treechat-store-'))
    store = new SessionStore(tmpDir)
    await store.init()
  })

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true })
  })

  it('creates, appends branches, and reloads conversations from one JSONL file', async () => {
    const created = await store.createConversation('You are concise.')
    const u1 = await store.appendMessage(created.id, {
      parentId: created.rootId,
      role: 'user',
      content: 'Hello',
    })
    const a1 = await store.appendMessage(created.id, {
      parentId: u1.id,
      role: 'assistant',
      content: 'Answer A',
      model: 'openai/gpt-5.2-chat',
      status: 'complete',
    })
    const a2 = await store.appendMessage(created.id, {
      parentId: u1.id,
      role: 'assistant',
      content: 'Answer B',
      model: 'anthropic/claude-sonnet-4.5',
      status: 'complete',
    })

    // Fresh store instance rebuilds index from disk.
    const reloadedStore = new SessionStore(tmpDir)
    await reloadedStore.init()
    const list = await reloadedStore.listConversations()
    expect(list).toHaveLength(1)
    expect(list[0].id).toBe(created.id)
    expect(list[0].preview).toBe('Untitled')

    const loaded = await reloadedStore.loadConversation(created.id)
    expect(loaded.nodes[u1.id].children).toEqual([a1.id, a2.id])
    expect(loaded.nodes[a1.id].content).toBe('Answer A')
    expect(loaded.nodes[a2.id].content).toBe('Answer B')
  })

  it('appends non-destructive delete tombstones that hide the subtree from backend and UI', async () => {
    const created = await store.createConversation('Sys')
    const u1 = await store.appendMessage(created.id, {
      parentId: created.rootId,
      role: 'user',
      content: 'Prompt',
    })
    const a1 = await store.appendMessage(created.id, {
      parentId: u1.id,
      role: 'assistant',
      content: 'Branch 1',
      model: 'm1',
    })
    const u2 = await store.appendMessage(created.id, {
      parentId: a1.id,
      role: 'user',
      content: 'Deep child',
    })
    const a2 = await store.appendMessage(created.id, {
      parentId: u1.id,
      role: 'assistant',
      content: 'Branch 2',
      model: 'm2',
    })

    const removed = await store.deleteNodeSubtree(created.id, a1.id)
    expect([...removed].sort()).toEqual([a1.id, u2.id].sort())

    // Materialized tree hides a1 and u2 completely.
    const tree = await store.loadConversation(created.id)
    expect(tree.nodes[a1.id]).toBeUndefined()
    expect(tree.nodes[u2.id]).toBeUndefined()
    expect(tree.nodes[u1.id].children).toEqual([a2.id])

    // Backend refuses appending under a tombstoned parent.
    await expect(
      store.appendMessage(created.id, {
        parentId: u2.id,
        role: 'assistant',
        content: 'Should fail',
      })
    ).rejects.toThrow(/Parent node not found/)

    // Underlying JSONL log still contains the historical records plus the tombstone line.
    const raw = await fs.readFile(sessionFilePath(tmpDir, created.id), 'utf8')
    expect(raw).toContain('"type":"delete"')
    expect(raw).toContain('Branch 1')
  })

  it('updates system prompt and summary without mutating updatedAt on summary', async () => {
    const created = await store.createConversation('Initial')
    await store.updateSystemPrompt(created.id, 'Updated')
    const afterPrompt = await store.loadConversation(created.id)
    expect(afterPrompt.nodes[created.rootId].content).toBe('Updated')

    await store.updateSummary(created.id, 'Architecture notes')
    const afterSummary = await store.loadConversation(created.id)
    expect(afterSummary.summary).toBe('Architecture notes')
    expect(afterSummary.updatedAt).toBe(afterPrompt.updatedAt)

    const list = await store.listConversations()
    expect(list[0].preview).toBe('Architecture notes')
  })
})
