import type {
  ChatMessage,
  ConversationTree,
  SessionEntry,
  TreeNode,
} from './types.js'

export function formatConversationPreview(summary: string | null): string {
  const trimmed = summary?.trim()
  if (!trimmed) return 'Untitled'
  return [...trimmed].slice(0, 100).join('')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isSessionEntry(value: unknown): value is SessionEntry {
  if (!isRecord(value) || typeof value.type !== 'string') return false
  switch (value.type) {
    case 'session':
      return value.v === 2 && typeof value.id === 'string' && typeof value.createdAt === 'number'
    case 'system':
      return (
        typeof value.id === 'string' &&
        value.parentId === null &&
        typeof value.content === 'string' &&
        typeof value.ts === 'number'
      )
    case 'system_update':
      return (
        typeof value.targetId === 'string' &&
        typeof value.content === 'string' &&
        typeof value.ts === 'number'
      )
    case 'message':
      return (
        typeof value.id === 'string' &&
        typeof value.parentId === 'string' &&
        (value.role === 'user' || value.role === 'assistant') &&
        typeof value.content === 'string' &&
        typeof value.ts === 'number'
      )
    case 'summary':
      return (
        (value.summary === null || typeof value.summary === 'string') &&
        typeof value.ts === 'number'
      )
    case 'delete':
      return typeof value.targetId === 'string' && typeof value.ts === 'number'
    default:
      return false
  }
}

export function parseJsonlEntries(raw: string): { entries: SessionEntry[]; malformedLines: number } {
  const entries: SessionEntry[] = []
  let malformedLines = 0
  const lines = raw.split(/\r?\n/)
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed) continue
    try {
      const parsed: unknown = JSON.parse(trimmed)
      if (isSessionEntry(parsed)) {
        entries.push(parsed)
      } else {
        malformedLines++
      }
    } catch {
      malformedLines++
    }
  }
  return { entries, malformedLines }
}

/**
 * Replays an append-only session log into a clean, visible conversation tree.
 * Any node targeted by a `delete` tombstone entry — along with all of its
 * descendants — is excluded so deleted subtrees are invisible to both backend
 * context assembly and the UI.
 */
export function materializeTree(
  entries: readonly SessionEntry[],
  fallbackId = ''
): ConversationTree {
  let id = fallbackId
  let createdAt = 0
  let updatedAt = 0
  let summary: string | null = null
  let rootId: string | null = null

  const rawNodes = new Map<string, TreeNode>()
  const insertionOrder = new Map<string, number>()
  const tombstones = new Set<string>()
  let seq = 0

  for (const entry of entries) {
    switch (entry.type) {
      case 'session': {
        id = entry.id
        createdAt = entry.createdAt
        if (entry.createdAt > updatedAt) updatedAt = entry.createdAt
        break
      }
      case 'system': {
        if (!rootId) rootId = entry.id
        rawNodes.set(entry.id, {
          id: entry.id,
          role: 'system',
          content: entry.content,
          parentId: null,
          children: [],
          createdAt: entry.ts,
        })
        if (!insertionOrder.has(entry.id)) insertionOrder.set(entry.id, seq++)
        if (entry.ts > updatedAt) updatedAt = entry.ts
        break
      }
      case 'system_update': {
        const target = rawNodes.get(entry.targetId)
        if (target && target.role === 'system') {
          rawNodes.set(entry.targetId, { ...target, content: entry.content })
        }
        if (entry.ts > updatedAt) updatedAt = entry.ts
        break
      }
      case 'message': {
        rawNodes.set(entry.id, {
          id: entry.id,
          role: entry.role,
          content: entry.content,
          parentId: entry.parentId,
          children: [],
          createdAt: entry.ts,
          model: entry.model,
          status: entry.status ?? 'complete',
          error: entry.error,
        })
        if (!insertionOrder.has(entry.id)) insertionOrder.set(entry.id, seq++)
        if (entry.ts > updatedAt) updatedAt = entry.ts
        break
      }
      case 'summary': {
        summary = entry.summary
        break
      }
      case 'delete': {
        tombstones.add(entry.targetId)
        if (entry.ts > updatedAt) updatedAt = entry.ts
        break
      }
    }
  }

  if (!rootId) {
    throw new Error(`Session ${id || '(unknown)'} has no root system entry`)
  }

  // Root node can never be tombstoned.
  tombstones.delete(rootId)

  // Build raw adjacency list so we can compute the full reachable live tree
  // from root while stopping at any tombstoned node.
  const rawChildren = new Map<string, string[]>()
  for (const node of rawNodes.values()) {
    if (!node.parentId) continue
    let list = rawChildren.get(node.parentId)
    if (!list) {
      list = []
      rawChildren.set(node.parentId, list)
    }
    list.push(node.id)
  }

  for (const children of rawChildren.values()) {
    children.sort((a, b) => {
      const na = rawNodes.get(a)!
      const nb = rawNodes.get(b)!
      const dt = na.createdAt - nb.createdAt
      if (dt !== 0) return dt
      return (insertionOrder.get(a) ?? 0) - (insertionOrder.get(b) ?? 0)
    })
  }

  const visibleNodes: Record<string, TreeNode> = {}
  const visited = new Set<string>()
  const stack: string[] = [rootId]

  while (stack.length > 0) {
    const currentId = stack.pop()!
    if (visited.has(currentId) || tombstones.has(currentId)) continue
    const node = rawNodes.get(currentId)
    if (!node) continue
    visited.add(currentId)

    const liveChildren = (rawChildren.get(currentId) ?? []).filter(
      (cid) => !tombstones.has(cid) && rawNodes.has(cid) && !visited.has(cid)
    )
    visibleNodes[currentId] = {
      ...node,
      children: liveChildren,
    }
    for (let i = liveChildren.length - 1; i >= 0; i--) {
      stack.push(liveChildren[i])
    }
  }

  return {
    id,
    rootId,
    summary,
    createdAt,
    updatedAt,
    nodes: visibleNodes,
  }
}

/**
 * Walks from `nodeId` up to the root and returns the ordered LLM message list.
 * Omits an empty root system prompt so upstream providers never receive a blank
 * system turn.
 */
export function buildContextPath(
  nodes: Record<string, Pick<TreeNode, 'id' | 'role' | 'content' | 'parentId'>>,
  nodeId: string
): ChatMessage[] {
  const start = nodes[nodeId]
  if (!start) {
    throw new Error(`Node not found in conversation tree: ${nodeId}`)
  }

  const chain: Array<Pick<TreeNode, 'id' | 'role' | 'content' | 'parentId'>> = []
  const seen = new Set<string>()
  let cur: Pick<TreeNode, 'id' | 'role' | 'content' | 'parentId'> | undefined = start

  while (cur) {
    if (seen.has(cur.id)) break
    seen.add(cur.id)
    chain.push(cur)
    if (!cur.parentId) break
    cur = nodes[cur.parentId]
  }

  chain.reverse()

  const messages: ChatMessage[] = []
  for (const node of chain) {
    if (node.role === 'system' && node.content.trim() === '') continue
    messages.push({ role: node.role, content: node.content })
  }
  return messages
}

export function collectSubtreeIds(
  nodes: Record<string, Pick<TreeNode, 'children'>>,
  startId: string
): Set<string> {
  const result = new Set<string>()
  if (!nodes[startId]) return result
  const stack = [startId]
  while (stack.length > 0) {
    const id = stack.pop()!
    if (result.has(id)) continue
    result.add(id)
    const node = nodes[id]
    if (!node) continue
    for (const childId of node.children) {
      stack.push(childId)
    }
  }
  return result
}

export function computeSubtreeSpans(
  nodes: Record<string, Pick<TreeNode, 'children'>>,
  rootId: string
): Map<string, number> {
  const memo = new Map<string, number>()
  const visiting = new Set<string>()

  const spanOf = (id: string): number => {
    const cached = memo.get(id)
    if (cached !== undefined) return cached
    if (visiting.has(id)) return 1
    const node = nodes[id]
    if (!node || node.children.length === 0) {
      memo.set(id, 1)
      return 1
    }
    visiting.add(id)
    let sum = 0
    for (const childId of node.children) {
      if (nodes[childId]) sum += spanOf(childId)
    }
    visiting.delete(id)
    const span = Math.max(1, sum)
    memo.set(id, span)
    return span
  }

  if (nodes[rootId]) {
    spanOf(rootId)
  }
  return memo
}
