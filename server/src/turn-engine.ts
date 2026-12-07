import crypto from 'node:crypto'
import type {
  ChatMessage,
  TerminalMessageStatus,
  TreeNode,
  TurnRequest,
  TurnStreamEvent,
} from '@treechat/shared'
import { buildContextPath } from '@treechat/shared'

import type { ChatProvider } from './chat-provider.js'
import { formatUpstreamError } from './chat-provider.js'
import { HttpError } from './errors.js'
import type { ModelRegistry } from './model-registry.js'
import { assertNodeId, assertUuid } from './storage/ids.js'
import type { SessionStore } from './storage/session-store.js'

export type PreparedTurn = {
  conversationId: string
  userNode: TreeNode
  createdUserNode: boolean
  contextMessages: ChatMessage[]
  models: string[]
}

function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const e = err as { name?: string; message?: string }
  return e.name === 'AbortError' || e.name === 'APIUserAbortError' || /abort/i.test(String(e.message ?? ''))
}

/**
 * Coordinates atomic conversation turns: validates inputs and models before
 * streaming starts, persists user messages once, builds prompt context on the
 * server, runs one or more sibling model streams concurrently, and persists
 * each finalized assistant message to the JSONL session log.
 */
export class TurnEngine {
  private readonly sessionStore: SessionStore
  private readonly modelRegistry: ModelRegistry
  private readonly chatProvider: ChatProvider
  private readonly beforeTurn?: (models: string[]) => void
  private readonly activeStreams = new Map<string, { conversationId: string; controller: AbortController }>()

  constructor(deps: {
    sessionStore: SessionStore
    modelRegistry: ModelRegistry
    chatProvider: ChatProvider
    beforeTurn?: (models: string[]) => void
  }) {
    this.sessionStore = deps.sessionStore
    this.modelRegistry = deps.modelRegistry
    this.chatProvider = deps.chatProvider
    this.beforeTurn = deps.beforeTurn
  }

  abortStream(nodeId: string, conversationId?: string): boolean {
    const active = this.activeStreams.get(nodeId)
    if (!active || (conversationId !== undefined && active.conversationId !== conversationId)) return false
    active.controller.abort()
    return true
  }

  abortStreams(nodeIds: Iterable<string>): number {
    let count = 0
    for (const id of nodeIds) {
      if (this.abortStream(id)) count++
    }
    return count
  }

  abortConversation(conversationId: string): number {
    let count = 0
    for (const active of this.activeStreams.values()) {
      if (active.conversationId === conversationId) {
        active.controller.abort()
        count++
      }
    }
    return count
  }

  abortAll(): void {
    for (const active of this.activeStreams.values()) {
      active.controller.abort()
    }
  }

  async prepareTurn(conversationIdRaw: string, body: unknown): Promise<PreparedTurn> {
    const conversationId = assertUuid(conversationIdRaw, 'conversationId')
    const req = validateTurnRequest(body)
    const models = await this.modelRegistry.resolveModelsStrict(req.models)
    this.beforeTurn?.(models)

    if (req.mode === 'send') {
      const { userNode, tree } = await this.sessionStore.prepareTurnUserNode(conversationId, {
        parentId: req.parentId,
        content: req.content,
      })
      const contextMessages = buildContextPath(tree.nodes, userNode.id)
      return { conversationId, userNode, createdUserNode: true, contextMessages, models }
    }

    if (req.mode === 'edit') {
      const existingTree = await this.sessionStore.loadConversation(conversationId)
      const original = existingTree.nodes[req.targetUserNodeId]
      if (!original) {
        throw new HttpError(404, `User node not found: ${req.targetUserNodeId}`)
      }
      if (original.role !== 'user' || !original.parentId) {
        throw new HttpError(400, 'Only user messages can be edited into a sibling branch')
      }
      const { userNode, tree } = await this.sessionStore.prepareTurnUserNode(conversationId, {
        parentId: original.parentId,
        content: req.content,
      })
      const contextMessages = buildContextPath(tree.nodes, userNode.id)
      return { conversationId, userNode, createdUserNode: true, contextMessages, models }
    }

    const existingTree = await this.sessionStore.loadConversation(conversationId)
    const userNode = existingTree.nodes[req.userNodeId]
    if (!userNode) {
      throw new HttpError(404, `User node not found: ${req.userNodeId}`)
    }
    if (userNode.role !== 'user') {
      throw new HttpError(400, 'Retry must target a user message')
    }
    const contextMessages = buildContextPath(existingTree.nodes, userNode.id)
    return { conversationId, userNode, createdUserNode: false, contextMessages, models }
  }

  async streamPreparedTurn(
    prepared: PreparedTurn,
    emit: (event: TurnStreamEvent) => void,
    requestSignal: AbortSignal
  ): Promise<void> {
    if (prepared.createdUserNode) {
      emit({ type: 'user_created', node: prepared.userNode })
    }

    const baseTs = Date.now()
    const targets = prepared.models.map((model, idx) => ({
      model,
      nodeId: crypto.randomUUID(),
      createdAt: baseTs + idx,
    }))

    await Promise.allSettled(
      targets.map((target) =>
        this.runSingleAssistantStream({
          conversationId: prepared.conversationId,
          parentId: prepared.userNode.id,
          contextMessages: prepared.contextMessages,
          model: target.model,
          nodeId: target.nodeId,
          createdAt: target.createdAt,
          emit,
          requestSignal,
        })
      )
    )
  }

  private async runSingleAssistantStream(params: {
    conversationId: string
    parentId: string
    contextMessages: ChatMessage[]
    model: string
    nodeId: string
    createdAt: number
    emit: (event: TurnStreamEvent) => void
    requestSignal: AbortSignal
  }): Promise<void> {
    const controller = new AbortController()
    const onRequestAbort = () => controller.abort()
    if (params.requestSignal.aborted) {
      controller.abort()
    } else {
      params.requestSignal.addEventListener('abort', onRequestAbort, { once: true })
    }

    this.activeStreams.set(params.nodeId, {
      conversationId: params.conversationId,
      controller,
    })

    const initialNode: TreeNode = {
      id: params.nodeId,
      role: 'assistant',
      content: '',
      parentId: params.parentId,
      children: [],
      createdAt: params.createdAt,
      model: params.model,
      status: 'streaming',
    }
    params.emit({ type: 'assistant_start', node: initialNode })

    let content = ''
    let status: TerminalMessageStatus = 'complete'
    let errorMessage: string | undefined

    try {
      const iterable = this.chatProvider.streamCompletion({
        model: params.model,
        messages: params.contextMessages,
        signal: controller.signal,
      })

      for await (const delta of iterable) {
        if (!delta) continue
        content += delta
        params.emit({ type: 'delta', nodeId: params.nodeId, text: delta })
        if (controller.signal.aborted) {
          status = 'aborted'
          break
        }
      }

      if (controller.signal.aborted) {
        status = 'aborted'
      }
    } catch (err: unknown) {
      if (controller.signal.aborted || isAbortError(err)) {
        status = 'aborted'
      } else {
        status = 'error'
        errorMessage = formatUpstreamError(err)
      }
    } finally {
      params.requestSignal.removeEventListener('abort', onRequestAbort)
      this.activeStreams.delete(params.nodeId)
    }

    try {
      await this.sessionStore.appendMessage(params.conversationId, {
        id: params.nodeId,
        parentId: params.parentId,
        role: 'assistant',
        content,
        model: params.model,
        status,
        error: errorMessage,
        ts: params.createdAt,
      })
    } catch (persistErr: unknown) {
      // If the conversation or parent node was deleted while streaming, skip persistence quietly.
      if (!(persistErr instanceof HttpError && persistErr.status === 404)) {
        console.error('[turn-engine] failed to persist assistant message:', persistErr)
      }
    }

    params.emit({
      type: 'assistant_done',
      nodeId: params.nodeId,
      status,
      ...(errorMessage ? { error: errorMessage } : {}),
    })
  }
}

function validateTurnRequest(body: unknown): TurnRequest {
  if (!body || typeof body !== 'object') {
    throw new HttpError(400, 'Request body must be a JSON object')
  }
  const b = body as Record<string, unknown>
  const mode = b.mode
  const models = Array.isArray(b.models)
    ? b.models.map((m) => String(m || '').trim()).filter(Boolean)
    : []

  if (mode === 'send') {
    const parentId = assertNodeId(b.parentId, 'parentId')
    const content = typeof b.content === 'string' ? b.content.trim() : ''
    if (!content) throw new HttpError(400, 'Message content cannot be empty')
    return { mode: 'send', parentId, content, models }
  }

  if (mode === 'edit') {
    const targetUserNodeId = assertNodeId(b.targetUserNodeId, 'targetUserNodeId')
    const content = typeof b.content === 'string' ? b.content.trim() : ''
    if (!content) throw new HttpError(400, 'Message content cannot be empty')
    return { mode: 'edit', targetUserNodeId, content, models }
  }

  if (mode === 'retry') {
    const userNodeId = assertNodeId(b.userNodeId, 'userNodeId')
    return { mode: 'retry', userNodeId, models }
  }

  throw new HttpError(400, 'mode must be one of: send, edit, retry')
}
