import { useSyncExternalStore } from 'react'
import type {
  ConversationTree,
  MessageStatus,
  Role,
  TreeNode,
  TurnRequest,
  TurnStreamEvent,
} from '@treechat/shared'
import { collectSubtreeIds, computeSubtreeSpans } from '@treechat/shared'

import * as defaultApi from '../lib/api'
import { saveDefaultSystemPrompt, systemPromptForNewConversation } from '../systemPrompt'

export type NodeMeta = {
  id: string
  role: Role
  parentId: string | null
  children: string[]
  createdAt: number
  model?: string
  status?: MessageStatus
  error?: string
}

export type TopologySnapshot = {
  conversationId: string | null
  rootId: string
  summary: string | null
  selectedLeafId: string
  nodes: Record<string, NodeMeta>
  subtreeCols: Map<string, number>
  loading: boolean
  error: string | null
}

export type StoreApi = Pick<
  typeof defaultApi,
  | 'createConversation'
  | 'loadConversation'
  | 'patchConversation'
  | 'deleteNodeSubtree'
  | 'abortStream'
  | 'streamTurn'
>

type Listener = () => void

function stripContent(node: TreeNode): NodeMeta {
  return {
    id: node.id,
    role: node.role,
    parentId: node.parentId,
    children: [...node.children],
    createdAt: node.createdAt,
    model: node.model,
    status: node.status,
    error: node.error,
  }
}

function makeDraftSnapshot(systemPrompt: string): {
  topology: TopologySnapshot
  rootContent: string
} {
  const rootId = crypto.randomUUID()
  const rootMeta: NodeMeta = {
    id: rootId,
    role: 'system',
    parentId: null,
    children: [],
    createdAt: Date.now(),
  }
  const nodes: Record<string, NodeMeta> = { [rootId]: rootMeta }
  return {
    topology: {
      conversationId: null,
      rootId,
      summary: null,
      selectedLeafId: rootId,
      nodes,
      subtreeCols: computeSubtreeSpans(nodes, rootId),
      loading: false,
      error: null,
    },
    rootContent: systemPrompt,
  }
}

function scheduleFrame(cb: () => void): void {
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(cb)
  } else {
    queueMicrotask(cb)
  }
}

/**
 * Separates rarely changing tree topology from high-frequency per-node
 * streaming text. Stream deltas batch into at most one update per animation
 * frame and notify only the specific node being streamed, so the rest of the
 * conversation tree performs zero React work.
 */
export class ConversationStore {
  private readonly api: StoreApi
  private topology: TopologySnapshot
  private readonly contents = new Map<string, string>()
  private readonly topologyListeners = new Set<Listener>()
  private readonly contentListeners = new Map<string, Set<Listener>>()
  private readonly dirtyContentIds = new Set<string>()
  private contentFlushScheduled = false
  private readonly activeRequests = new Set<AbortController>()
  private loadGeneration = 0

  constructor(opts?: { api?: StoreApi; initialSystemPrompt?: string }) {
    this.api = opts?.api ?? defaultApi
    const prompt = opts?.initialSystemPrompt ?? systemPromptForNewConversation()
    const draft = makeDraftSnapshot(prompt)
    this.topology = draft.topology
    this.contents.set(draft.topology.rootId, draft.rootContent)
  }

  getTopology = (): TopologySnapshot => this.topology

  subscribeTopology = (listener: Listener): (() => void) => {
    this.topologyListeners.add(listener)
    return () => {
      this.topologyListeners.delete(listener)
    }
  }

  getNodeContent = (nodeId: string): string => {
    return this.contents.get(nodeId) ?? ''
  }

  subscribeNodeContent = (nodeId: string, listener: Listener): (() => void) => {
    let set = this.contentListeners.get(nodeId)
    if (!set) {
      set = new Set()
      this.contentListeners.set(nodeId, set)
    }
    set.add(listener)
    return () => {
      const current = this.contentListeners.get(nodeId)
      if (!current) return
      current.delete(listener)
      if (current.size === 0) this.contentListeners.delete(nodeId)
    }
  }

  selectNode(nodeId: string): void {
    if (!this.topology.nodes[nodeId] || this.topology.selectedLeafId === nodeId) return
    this.setTopology({ ...this.topology, selectedLeafId: nodeId })
  }

  resetToDraft(): void {
    this.loadGeneration++
    this.abortAllActiveRequests()
    const draft = makeDraftSnapshot(systemPromptForNewConversation())
    this.contents.clear()
    this.dirtyContentIds.clear()
    this.contents.set(draft.topology.rootId, draft.rootContent)
    this.setTopology(draft.topology)
    this.notifyContentIds([draft.topology.rootId])
  }

  async loadConversation(conversationId: string): Promise<boolean> {
    if (this.topology.conversationId === conversationId && !this.topology.loading && !this.topology.error) {
      return true
    }

    const gen = ++this.loadGeneration
    this.abortAllActiveRequests()
    this.setTopology({
      ...this.topology,
      conversationId,
      loading: true,
      error: null,
    })

    try {
      const tree = await this.api.loadConversation(conversationId)
      if (gen !== this.loadGeneration) return false
      this.hydrateTree(tree)
      return true
    } catch (err) {
      if (gen !== this.loadGeneration) return false
      const message = err instanceof Error ? err.message : 'Failed to load conversation'
      this.setTopology({
        ...this.topology,
        loading: false,
        error: message,
      })
      return false
    }
  }

  async runTurn(
    request: TurnRequest,
    opts?: {
      onConversationCreated?: (conversationId: string) => void
      onTurnFinished?: () => void
    }
  ): Promise<void> {
    let convId = this.topology.conversationId
    let effectiveRequest: TurnRequest = request

    if (!convId) {
      const currentSystemPrompt = this.getNodeContent(this.topology.rootId)
      const created = await this.api.createConversation(currentSystemPrompt)
      convId = created.id
      const previousRootId = this.topology.rootId
      this.hydrateTree(created)
      if (effectiveRequest.mode === 'send' && effectiveRequest.parentId === previousRootId) {
        effectiveRequest = { ...effectiveRequest, parentId: created.rootId }
      }
      opts?.onConversationCreated?.(convId)
    }

    const controller = new AbortController()
    this.activeRequests.add(controller)
    const startedIds: string[] = []

    try {
      await this.api.streamTurn(
        convId,
        effectiveRequest,
        (event) => {
          if (event.type === 'assistant_start') {
            startedIds.push(event.node.id)
          }
          this.applyStreamEvent(event)
        },
        controller.signal
      )
    } catch (err) {
      const aborted = controller.signal.aborted
      if (!aborted) {
        const message = err instanceof Error ? err.message : 'Streaming failed'
        if (startedIds.length > 0) {
          for (const nodeId of startedIds) {
            const node = this.topology.nodes[nodeId]
            if (node?.status === 'streaming') {
              this.finishAssistantNode(nodeId, 'error', message)
            }
          }
        } else {
          throw err
        }
      }
    } finally {
      this.activeRequests.delete(controller)
      this.flushDirtyContentsNow()
      opts?.onTurnFinished?.()
    }
  }

  async stopNode(nodeId: string): Promise<void> {
    const convId = this.topology.conversationId
    if (!convId) return
    await this.api.abortStream(convId, nodeId)
  }

  async deleteSubtree(nodeId: string): Promise<void> {
    const convId = this.topology.conversationId
    const target = this.topology.nodes[nodeId]
    if (!target || nodeId === this.topology.rootId) return

    if (convId) {
      await this.api.deleteNodeSubtree(convId, nodeId)
    }

    const toDelete = collectSubtreeIds(this.topology.nodes, nodeId)
    const nextNodes: Record<string, NodeMeta> = {}
    for (const [id, node] of Object.entries(this.topology.nodes)) {
      if (toDelete.has(id)) {
        this.contents.delete(id)
        this.dirtyContentIds.delete(id)
        continue
      }
      const nextChildren = node.children.filter((cid) => !toDelete.has(cid))
      nextNodes[id] =
        nextChildren.length === node.children.length ? node : { ...node, children: nextChildren }
    }

    let selectedLeafId = this.topology.selectedLeafId
    if (toDelete.has(selectedLeafId)) {
      let curParent = target.parentId
      while (curParent && toDelete.has(curParent)) {
        curParent = this.topology.nodes[curParent]?.parentId ?? null
      }
      selectedLeafId = curParent ?? this.topology.rootId
    }

    this.setTopology({
      ...this.topology,
      nodes: nextNodes,
      selectedLeafId,
      subtreeCols: computeSubtreeSpans(nextNodes, this.topology.rootId),
    })
  }

  async updateSystemPrompt(prompt: string, storage?: Storage | null): Promise<void> {
    saveDefaultSystemPrompt(prompt, storage)
    const convId = this.topology.conversationId
    if (convId) {
      await this.api.patchConversation(convId, { systemPrompt: prompt })
    }
    this.contents.set(this.topology.rootId, prompt)
    this.notifyContentIds([this.topology.rootId])
  }

  updateSummaryLocally(summary: string | null): void {
    if (this.topology.summary === summary) return
    this.setTopology({ ...this.topology, summary })
  }

  private hydrateTree(tree: ConversationTree): void {
    this.contents.clear()
    this.dirtyContentIds.clear()
    const nodes: Record<string, NodeMeta> = {}
    for (const [id, node] of Object.entries(tree.nodes)) {
      nodes[id] = stripContent(node)
      this.contents.set(id, node.content)
    }
    this.setTopology({
      conversationId: tree.id,
      rootId: tree.rootId,
      summary: tree.summary,
      selectedLeafId: tree.rootId,
      nodes,
      subtreeCols: computeSubtreeSpans(nodes, tree.rootId),
      loading: false,
      error: null,
    })
    this.notifyContentIds(Object.keys(nodes))
  }

  private applyStreamEvent(event: TurnStreamEvent): void {
    switch (event.type) {
      case 'user_created': {
        this.insertNode(event.node)
        break
      }
      case 'assistant_start': {
        this.insertNode(event.node)
        break
      }
      case 'delta': {
        const prev = this.contents.get(event.nodeId) ?? ''
        this.contents.set(event.nodeId, prev + event.text)
        this.scheduleContentNotify(event.nodeId)
        break
      }
      case 'assistant_done': {
        this.flushDirtyContentsNow()
        this.finishAssistantNode(event.nodeId, event.status, event.error)
        break
      }
    }
  }

  private insertNode(node: TreeNode): void {
    const meta = stripContent(node)
    const nextNodes: Record<string, NodeMeta> = {
      ...this.topology.nodes,
      [node.id]: meta,
    }
    if (node.parentId && nextNodes[node.parentId]) {
      const parent = nextNodes[node.parentId]
      if (!parent.children.includes(node.id)) {
        nextNodes[node.parentId] = {
          ...parent,
          children: [...parent.children, node.id],
        }
      }
    }
    this.contents.set(node.id, node.content)
    this.setTopology({
      ...this.topology,
      nodes: nextNodes,
      selectedLeafId: node.id,
      subtreeCols: computeSubtreeSpans(nextNodes, this.topology.rootId),
    })
    this.notifyContentIds([node.id])
  }

  private finishAssistantNode(
    nodeId: string,
    status: Exclude<MessageStatus, 'streaming'>,
    error?: string
  ): void {
    const existing = this.topology.nodes[nodeId]
    if (!existing) return
    const nextNodes: Record<string, NodeMeta> = {
      ...this.topology.nodes,
      [nodeId]: {
        ...existing,
        status,
        error,
      },
    }
    this.setTopology({
      ...this.topology,
      nodes: nextNodes,
    })
  }

  private scheduleContentNotify(nodeId: string): void {
    this.dirtyContentIds.add(nodeId)
    if (this.contentFlushScheduled) return
    this.contentFlushScheduled = true
    scheduleFrame(() => {
      this.flushDirtyContentsNow()
    })
  }

  private flushDirtyContentsNow(): void {
    this.contentFlushScheduled = false
    if (this.dirtyContentIds.size === 0) return
    const ids = [...this.dirtyContentIds]
    this.dirtyContentIds.clear()
    this.notifyContentIds(ids)
  }

  private notifyContentIds(ids: readonly string[]): void {
    for (const id of ids) {
      const listeners = this.contentListeners.get(id)
      if (!listeners) continue
      for (const listener of listeners) {
        listener()
      }
    }
  }

  private setTopology(next: TopologySnapshot): void {
    this.topology = next
    for (const listener of this.topologyListeners) {
      listener()
    }
  }

  private abortAllActiveRequests(): void {
    for (const controller of this.activeRequests) {
      controller.abort()
    }
    this.activeRequests.clear()
  }
}

export function useTopology(store: ConversationStore): TopologySnapshot {
  return useSyncExternalStore(store.subscribeTopology, store.getTopology, store.getTopology)
}

export function useNodeContent(store: ConversationStore, nodeId: string): string {
  return useSyncExternalStore(
    (cb) => store.subscribeNodeContent(nodeId, cb),
    () => store.getNodeContent(nodeId),
    () => store.getNodeContent(nodeId)
  )
}
