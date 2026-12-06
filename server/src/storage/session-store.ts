import crypto from 'node:crypto'
import { constants as FS_CONSTANTS } from 'node:fs'
import fsp from 'node:fs/promises'
import type {
  ConversationListItem,
  ConversationTree,
  DeleteEntry,
  MessageEntry,
  SessionEntry,
  SummaryEntry,
  SystemUpdateEntry,
  TerminalMessageStatus,
  TreeNode,
} from '@treechat/shared'
import {
  collectSubtreeIds,
  formatConversationPreview,
  materializeTree,
  parseJsonlEntries,
} from '@treechat/shared'

import { modelsDir, sessionFilePath, sessionsDir } from '../config.js'
import { HttpError } from '../errors.js'
import { appendJsonlLines, mkdirp, pathExists } from './fs-utils.js'
import { assertNodeId, assertUuid } from './ids.js'
import { MutexMap } from './mutex.js'

export type AppendMessageInput = {
  id?: string
  parentId: string
  role: 'user' | 'assistant'
  content: string
  model?: string
  status?: TerminalMessageStatus
  error?: string
  ts?: number
}

export class SessionStore {
  private readonly dataDir: string
  private readonly locks = new MutexMap<string>()
  private readonly index = new Map<string, ConversationListItem>()
  private initialized = false

  constructor(dataDir: string) {
    this.dataDir = dataDir
  }

  async init(): Promise<void> {
    if (this.initialized) return
    await mkdirp(this.dataDir)
    await mkdirp(sessionsDir(this.dataDir))
    await mkdirp(modelsDir(this.dataDir))
    await this.rebuildIndex()
    this.initialized = true
  }

  async checkHealth(): Promise<void> {
    await this.ensureInitialized()
    await fsp.access(this.dataDir, FS_CONSTANTS.R_OK | FS_CONSTANTS.W_OK)
  }

  async listConversations(): Promise<ConversationListItem[]> {
    await this.ensureInitialized()
    return [...this.index.values()].sort((a, b) => {
      const dt = b.updatedAt - a.updatedAt
      if (dt !== 0) return dt
      return b.id.localeCompare(a.id)
    })
  }

  async createConversation(systemPrompt = ''): Promise<ConversationTree> {
    await this.ensureInitialized()
    const id = crypto.randomUUID()
    const rootId = crypto.randomUUID()
    const now = Date.now()
    const entries: SessionEntry[] = [
      { v: 2, type: 'session', id, createdAt: now },
      { type: 'system', id: rootId, parentId: null, content: systemPrompt, ts: now },
    ]

    await this.locks.runExclusive(id, async () => {
      const filePath = sessionFilePath(this.dataDir, id)
      await appendJsonlLines(filePath, entries)
      this.index.set(id, {
        id,
        summary: null,
        preview: formatConversationPreview(null),
        createdAt: now,
        updatedAt: now,
      })
    })

    return materializeTree(entries, id)
  }

  async loadConversation(conversationIdRaw: string): Promise<ConversationTree> {
    await this.ensureInitialized()
    const conversationId = assertUuid(conversationIdRaw, 'conversationId')
    return this.locks.runExclusive(conversationId, () => this.readTreeUnlocked(conversationId))
  }

  async appendMessage(conversationIdRaw: string, input: AppendMessageInput): Promise<TreeNode> {
    await this.ensureInitialized()
    const conversationId = assertUuid(conversationIdRaw, 'conversationId')
    const id = input.id ? assertNodeId(input.id, 'id') : crypto.randomUUID()
    const parentId = assertNodeId(input.parentId, 'parentId')
    const ts = typeof input.ts === 'number' && Number.isFinite(input.ts) ? input.ts : Date.now()

    return this.locks.runExclusive(conversationId, async () => {
      const tree = await this.readTreeUnlocked(conversationId)
      if (!tree.nodes[parentId]) {
        throw new HttpError(404, `Parent node not found: ${parentId}`)
      }

      const entry: MessageEntry = {
        type: 'message',
        id,
        parentId,
        role: input.role,
        content: input.content,
        ...(input.model ? { model: input.model } : {}),
        ...(input.status ? { status: input.status } : {}),
        ...(input.error ? { error: input.error } : {}),
        ts,
      }
      await appendJsonlLines(sessionFilePath(this.dataDir, conversationId), [entry])
      this.touchIndex(conversationId, ts)

      return {
        id,
        role: input.role,
        content: input.content,
        parentId,
        children: [],
        createdAt: ts,
        model: input.model,
        status: input.status ?? 'complete',
        error: input.error,
      }
    })
  }

  /**
   * Atomically validates parent existence, appends a user node (for `send` or
   * `edit`), and returns both the created user node and the updated live tree
   * so the turn engine can build prompt context with zero TOCTOU race.
   */
  async prepareTurnUserNode(
    conversationIdRaw: string,
    params: { parentId: string; content: string }
  ): Promise<{ userNode: TreeNode; tree: ConversationTree }> {
    await this.ensureInitialized()
    const conversationId = assertUuid(conversationIdRaw, 'conversationId')
    const parentId = assertNodeId(params.parentId, 'parentId')
    const id = crypto.randomUUID()
    const ts = Date.now()

    return this.locks.runExclusive(conversationId, async () => {
      const tree = await this.readTreeUnlocked(conversationId)
      if (!tree.nodes[parentId]) {
        throw new HttpError(404, `Parent node not found: ${parentId}`)
      }

      const entry: MessageEntry = {
        type: 'message',
        id,
        parentId,
        role: 'user',
        content: params.content,
        status: 'complete',
        ts,
      }
      await appendJsonlLines(sessionFilePath(this.dataDir, conversationId), [entry])
      this.touchIndex(conversationId, ts)

      const userNode: TreeNode = {
        id,
        role: 'user',
        content: params.content,
        parentId,
        children: [],
        createdAt: ts,
        status: 'complete',
      }

      const parent = tree.nodes[parentId]
      const updatedTree: ConversationTree = {
        ...tree,
        updatedAt: Math.max(tree.updatedAt, ts),
        nodes: {
          ...tree.nodes,
          [parentId]: { ...parent, children: [...parent.children, id] },
          [id]: userNode,
        },
      }
      return { userNode, tree: updatedTree }
    })
  }

  async updateSystemPrompt(conversationIdRaw: string, content: string): Promise<{ rootId: string; content: string }> {
    await this.ensureInitialized()
    const conversationId = assertUuid(conversationIdRaw, 'conversationId')
    const ts = Date.now()

    return this.locks.runExclusive(conversationId, async () => {
      const tree = await this.readTreeUnlocked(conversationId)
      const entry: SystemUpdateEntry = {
        type: 'system_update',
        targetId: tree.rootId,
        content,
        ts,
      }
      await appendJsonlLines(sessionFilePath(this.dataDir, conversationId), [entry])
      this.touchIndex(conversationId, ts)
      return { rootId: tree.rootId, content }
    })
  }

  async updateSummary(
    conversationIdRaw: string,
    summary: string | null
  ): Promise<{ id: string; summary: string | null; preview: string }> {
    await this.ensureInitialized()
    const conversationId = assertUuid(conversationIdRaw, 'conversationId')
    const normalized = summary == null || summary.trim() === '' ? null : String(summary)
    if (normalized !== null && [...normalized].length > 100) {
      throw new HttpError(400, 'Summary must be 100 characters or fewer')
    }

    const ts = Date.now()
    await this.locks.runExclusive(conversationId, async () => {
      await this.assertSessionExistsUnlocked(conversationId)
      const entry: SummaryEntry = {
        type: 'summary',
        summary: normalized,
        ts,
      }
      await appendJsonlLines(sessionFilePath(this.dataDir, conversationId), [entry])
      const existing = this.index.get(conversationId)
      if (existing) {
        this.index.set(conversationId, {
          ...existing,
          summary: normalized,
          preview: formatConversationPreview(normalized),
        })
      }
    })

    return {
      id: conversationId,
      summary: normalized,
      preview: formatConversationPreview(normalized),
    }
  }

  /**
   * Appends a Pi-style non-destructive `delete` tombstone entry. The targeted
   * node and its entire subtree become functionally invisible to both the
   * backend and UI on every subsequent read.
   */
  async deleteNodeSubtree(conversationIdRaw: string, targetIdRaw: string): Promise<Set<string>> {
    await this.ensureInitialized()
    const conversationId = assertUuid(conversationIdRaw, 'conversationId')
    const targetId = assertNodeId(targetIdRaw, 'nodeId')
    const ts = Date.now()

    return this.locks.runExclusive(conversationId, async () => {
      const tree = await this.readTreeUnlocked(conversationId)
      if (targetId === tree.rootId) {
        throw new HttpError(400, 'Cannot delete the root system node')
      }
      if (!tree.nodes[targetId]) {
        throw new HttpError(404, `Node not found: ${targetId}`)
      }

      const removedIds = collectSubtreeIds(tree.nodes, targetId)
      const entry: DeleteEntry = {
        type: 'delete',
        targetId,
        ts,
      }
      await appendJsonlLines(sessionFilePath(this.dataDir, conversationId), [entry])
      this.touchIndex(conversationId, ts)
      return removedIds
    })
  }

  async deleteConversation(conversationIdRaw: string): Promise<void> {
    await this.ensureInitialized()
    const conversationId = assertUuid(conversationIdRaw, 'conversationId')

    await this.locks.runExclusive(conversationId, async () => {
      await fsp.rm(sessionFilePath(this.dataDir, conversationId), { force: true })
      this.index.delete(conversationId)
    })
  }

  private async ensureInitialized(): Promise<void> {
    if (!this.initialized) {
      await this.init()
    }
  }

  private async assertSessionExistsUnlocked(conversationId: string): Promise<void> {
    const filePath = sessionFilePath(this.dataDir, conversationId)
    if (!(await pathExists(filePath))) {
      throw new HttpError(404, 'Conversation not found')
    }
  }

  private async readTreeUnlocked(conversationId: string): Promise<ConversationTree> {
    const filePath = sessionFilePath(this.dataDir, conversationId)
    let raw: string
    try {
      raw = await fsp.readFile(filePath, 'utf8')
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        throw new HttpError(404, 'Conversation not found')
      }
      throw err
    }

    const { entries, malformedLines } = parseJsonlEntries(raw)
    if (malformedLines > 0) {
      console.warn(`[session-store] skipped ${malformedLines} malformed line(s) in ${conversationId}.jsonl`)
    }
    return materializeTree(entries, conversationId)
  }

  private touchIndex(conversationId: string, updatedAt: number): void {
    const existing = this.index.get(conversationId)
    if (!existing) return
    if (updatedAt > existing.updatedAt) {
      this.index.set(conversationId, { ...existing, updatedAt })
    }
  }

  private async rebuildIndex(): Promise<void> {
    this.index.clear()
    const dir = sessionsDir(this.dataDir)
    let files: string[]
    try {
      files = await fsp.readdir(dir)
    } catch {
      return
    }

    await Promise.all(
      files
        .filter((name) => name.endsWith('.jsonl'))
        .map(async (name) => {
          const id = name.slice(0, -'.jsonl'.length)
          try {
            const raw = await fsp.readFile(sessionFilePath(this.dataDir, id), 'utf8')
            const { entries } = parseJsonlEntries(raw)
            const tree = materializeTree(entries, id)
            this.index.set(tree.id, {
              id: tree.id,
              summary: tree.summary,
              preview: formatConversationPreview(tree.summary),
              createdAt: tree.createdAt,
              updatedAt: tree.updatedAt,
            })
          } catch {
            // Skip unreadable or non-session files in the sessions directory.
          }
        })
    )
  }
}
