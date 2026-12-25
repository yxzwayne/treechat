export type Role = 'system' | 'user' | 'assistant'

export type MessageStatus = 'streaming' | 'complete' | 'aborted' | 'error'

export type TerminalMessageStatus = Exclude<MessageStatus, 'streaming'>

export type SessionHeaderEntry = {
  v: 2
  type: 'session'
  id: string
  createdAt: number
}

export type SystemEntry = {
  type: 'system'
  id: string
  parentId: null
  content: string
  ts: number
}

export type SystemUpdateEntry = {
  type: 'system_update'
  targetId: string
  content: string
  ts: number
}

export type MessageEntry = {
  type: 'message'
  id: string
  parentId: string
  role: 'user' | 'assistant'
  content: string
  model?: string
  status?: TerminalMessageStatus
  error?: string
  ts: number
}

export type SummaryEntry = {
  type: 'summary'
  summary: string | null
  ts: number
}

export type DeleteEntry = {
  type: 'delete'
  targetId: string
  ts: number
}

export type SessionEntry =
  | SessionHeaderEntry
  | SystemEntry
  | SystemUpdateEntry
  | MessageEntry
  | SummaryEntry
  | DeleteEntry

export type TreeNode = {
  id: string
  role: Role
  content: string
  parentId: string | null
  children: string[]
  createdAt: number
  model?: string
  status?: MessageStatus
  error?: string
}

export type ConversationTree = {
  id: string
  rootId: string
  summary: string | null
  createdAt: number
  updatedAt: number
  nodes: Record<string, TreeNode>
}

export type ConversationListItem = {
  id: string
  summary: string | null
  preview: string
  createdAt: number
  updatedAt: number
}

export type ChatMessage = {
  role: Role
  content: string
}

export type TurnRequest =
  | {
      mode: 'send'
      parentId: string
      content: string
      models: string[]
    }
  | {
      mode: 'edit'
      targetUserNodeId: string
      content: string
      models: string[]
    }
  | {
      mode: 'retry'
      userNodeId: string
      models: string[]
    }

export type TurnStreamEvent =
  | { type: 'user_created'; node: TreeNode }
  | { type: 'assistant_start'; node: TreeNode }
  | { type: 'delta'; nodeId: string; text: string }
  | { type: 'assistant_done'; nodeId: string; status: TerminalMessageStatus; error?: string }

export type CatalogModel = {
  id: string
  canonical_slug: string
  name: string
  created: number
  description: string
  context_length: number
  provider: string
}

export type ModelsResponse = {
  demo?: { liveReplies: boolean }
  models: string[]
  default: string
  labels: Record<string, string>
  updatedAt: number
}

export type EnabledModelsDetailedResponse = {
  models: CatalogModel[]
  default: string
  updatedAt: number
  stale: boolean
  fetchedAt: number
}

export type CatalogSearchResponse = {
  models: CatalogModel[]
  total: number
  providers: string[]
  stale: boolean
  fetchedAt: number
}
