import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  Check,
  Copy,
  GitBranch,
  Maximize2,
  MessageSquarePlus,
  Minimize2,
  Pencil,
  RefreshCw,
  Square,
  Trash2,
} from 'lucide-react'

import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { pickEnabledModel } from '@/lib/model-utils'
import { cn } from '@/lib/utils'
import {
  type ConversationStore,
  type NodeMeta,
  useNodeContent,
} from '@/store/conversation-store'
import Composer from './Composer'
import MarkdownBody from './MarkdownBody'
import ModelSelectList from './ModelSelectList'

export type NodeCallbacks = {
  onSelect: (id: string) => void
  onSendFrom: (parentId: string, text: string, model: string) => void
  onSendAllFrom: (parentId: string, text: string, primaryModel: string) => void
  onRetry: (userNodeId: string, model?: string) => void
  onRetryAll: (userNodeId: string, primaryModel?: string) => void
  onEditUser: (userNodeId: string, newContent: string, model: string) => void
  onStopNode: (nodeId: string) => void
  onDelete: (nodeId: string) => void
}

export type MessageControls = {
  nodes: Record<string, NodeMeta>
  selectedLeafId: string
  store: ConversationStore
  models: string[]
  defaultModel: string
  lastModel: string
  labels: Record<string, string>
  callbacks: NodeCallbacks
}

type Props = MessageControls & {
  nodeId: string
  selectOnClick?: boolean
  dockComposer?: boolean
  siblingIndex?: number
  siblingCount?: number
}

const MessageNode = React.memo(function MessageNode({
  nodeId,
  nodes,
  selectedLeafId,
  store,
  models,
  defaultModel,
  lastModel,
  labels,
  callbacks,
  selectOnClick = false,
  dockComposer = false,
  siblingIndex = 0,
  siblingCount = 1,
}: Props) {
  const node = nodes[nodeId]
  const content = useNodeContent(store, nodeId)

  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)
  const [userExpanded, setUserExpanded] = useState(false)
  const [branchComposerOpen, setBranchComposerOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const copyTimer = useRef<number | null>(null)

  const parentAssistantModel = node?.parentId ? nodes[node.parentId]?.model : undefined
  const [editModel, setEditModel] = useState<string>(
    pickEnabledModel(parentAssistantModel || lastModel, models, defaultModel)
  )

  useEffect(() => {
    setEditModel((current) =>
      pickEnabledModel(current || parentAssistantModel || lastModel, models, defaultModel)
    )
  }, [parentAssistantModel, lastModel, models, defaultModel])

  useEffect(() => {
    return () => {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current)
    }
  }, [])

  const isLongUserContent = useMemo(() => {
    if (!node || node.role !== 'user' || editing || !content) return false
    const lines = content.split('\n')
    const longestLine = lines.reduce((m, l) => Math.max(m, l.length), 0)
    return content.length >= 800 || lines.length >= 14 || longestLine >= 240
  }, [node, editing, content])

  if (!node) return null

  const isActive = selectOnClick && selectedLeafId === node.id
  const isStreaming = node.status === 'streaming'
  const isLeaf = node.children.length === 0
  const showComposer = node.role === 'assistant' && !isStreaming && (isLeaf || branchComposerOpen)

  function handleCopy() {
    if (!content) return
    void navigator.clipboard?.writeText(content).then(() => {
      setCopied(true)
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current)
      copyTimer.current = window.setTimeout(() => setCopied(false), 1600)
    })
  }

  return (
    <div
      className={cn(
        'flex flex-col',
        dockComposer && showComposer ? 'flex-1' : 'gap-1.5',
        dockComposer && !showComposer && 'flex-1'
      )}
    >
      {siblingCount > 1 && (
        <div className="flex items-center gap-1.5 px-1 text-xs text-muted-foreground">
          <GitBranch className="size-3 text-primary" />
          <span className="tabular-nums">
            Branch {siblingIndex + 1} of {siblingCount}
          </span>
        </div>
      )}

      <div
        data-node-id={node.id}
        data-node-role={node.role}
        onClick={selectOnClick ? () => callbacks.onSelect(node.id) : undefined}
        className={cn(
          'w-full rounded-xl px-4 py-3 transition-colors',
          dockComposer && showComposer && 'flex-1 pb-2',
          node.role === 'user'
            ? 'bg-card text-card-foreground'
            : 'bg-transparent',
          isActive && node.role === 'assistant' && 'bg-card/45',
          isActive && node.role === 'user' && 'ring-1 ring-primary/35'
        )}
      >
        {editing ? (
          <div onClick={(e) => e.stopPropagation()} className="flex flex-col gap-3">
            <Textarea
              rows={4}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              className="resize-y text-[15px]"
            />
            <div className="flex flex-wrap items-center justify-end gap-2">
              <ModelSelectList
                models={models}
                value={editModel}
                labels={labels}
                prefix="Model"
                align="end"
                onSelect={setEditModel}
              />
              <Button type="button" variant="outline" size="sm" onClick={() => setEditing(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={!draft.trim()}
                onClick={() => {
                  setEditing(false)
                  callbacks.onEditUser(node.id, draft, editModel)
                }}
              >
                Save branch
              </Button>
            </div>
          </div>
        ) : (
          <>
            {node.role === 'assistant' ? (
              <div className="tc-markdown">
                {content ? (
                  <MarkdownBody content={content} />
                ) : isStreaming ? (
                  <span className="inline-flex items-center gap-2 font-sans text-sm text-muted-foreground">
                    <span className="size-2 animate-pulse rounded-full bg-primary" />
                    Generating…
                  </span>
                ) : node.status === 'error' ? null : (
                  <span className="font-sans text-sm text-muted-foreground">(empty response)</span>
                )}
              </div>
            ) : (
              <div
                className={cn(
                  'whitespace-pre-wrap break-words text-[15px] leading-relaxed',
                  isLongUserContent && !userExpanded && 'user-content-clamped'
                )}
              >
                {content}
              </div>
            )}

            {node.status === 'error' && node.error && (
              <Alert variant="destructive" className="mt-3">
                <AlertCircle />
                <AlertDescription className="whitespace-pre-wrap">{node.error}</AlertDescription>
              </Alert>
            )}
          </>
        )}

        <div
          className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex min-w-0 items-center gap-2">
            {node.role === 'user' && <span className="font-medium text-muted-foreground">You</span>}
            {node.role === 'assistant' && node.model && (
              <span className="max-w-[240px] truncate text-muted-foreground">
                {labels[node.model] || node.model}
              </span>
            )}
            {node.status === 'aborted' && <Badge variant="accent">Stopped</Badge>}
            {node.status === 'error' && <Badge variant="destructive">Error</Badge>}
          </div>

          <div className="flex items-center gap-1">
            {node.role === 'assistant' && (
              <>
                {isStreaming && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => callbacks.onStopNode(node.id)}
                    aria-label="Stop generating"
                    className="h-7 gap-1.5 px-2.5 text-xs"
                  >
                    <Square className="size-3 fill-current" />
                    Stop
                  </Button>
                )}

                {content && !isStreaming && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={copied ? 'Copied response' : 'Copy response'}
                        onClick={handleCopy}
                      >
                        {copied ? (
                          <Check className="size-4 text-primary" />
                        ) : (
                          <Copy className="size-4" />
                        )}
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>{copied ? 'Copied' : 'Copy'}</TooltipContent>
                  </Tooltip>
                )}

                {!isLeaf && !isStreaming && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant={branchComposerOpen ? 'secondary' : 'ghost'}
                        size="icon-sm"
                        aria-label={
                          branchComposerOpen ? 'Close branch reply box' : 'Reply on a new branch'
                        }
                        onClick={() => setBranchComposerOpen((o) => !o)}
                      >
                        <MessageSquarePlus className="size-4" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>
                      {branchComposerOpen ? 'Close reply box' : 'Reply on a new branch'}
                    </TooltipContent>
                  </Tooltip>
                )}

                {node.parentId && !isStreaming && (
                  <DropdownMenu>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Retry message"
                          >
                            <RefreshCw className="size-4" />
                          </Button>
                        </DropdownMenuTrigger>
                      </TooltipTrigger>
                      <TooltipContent>Retry</TooltipContent>
                    </Tooltip>

                    <DropdownMenuContent align="end" side="top">
                      <DropdownMenuGroup>
                        <DropdownMenuItem
                          onSelect={() =>
                            callbacks.onRetry(node.parentId!, node.model || defaultModel)
                          }
                        >
                          Retry
                        </DropdownMenuItem>
                        {models.length > 1 && (
                          <DropdownMenuItem
                            onSelect={() =>
                              callbacks.onRetryAll(node.parentId!, node.model || defaultModel)
                            }
                          >
                            Retry all enabled models ({models.length})
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuGroup>
                      <DropdownMenuSub>
                        <DropdownMenuSubTrigger className="mt-1">Retry with model</DropdownMenuSubTrigger>
                        <DropdownMenuSubContent>
                          <DropdownMenuRadioGroup
                            value={node.model || defaultModel}
                            onValueChange={(m) => callbacks.onRetry(node.parentId!, m)}
                          >
                            {models.map((m) => (
                              <DropdownMenuRadioItem key={m} value={m}>
                                {labels[m] || m}
                              </DropdownMenuRadioItem>
                            ))}
                          </DropdownMenuRadioGroup>
                        </DropdownMenuSubContent>
                      </DropdownMenuSub>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}

                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Delete message"
                      onClick={() => setConfirmDeleteOpen(true)}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Delete branch</TooltipContent>
                </Tooltip>
              </>
            )}

            {node.role === 'user' && (
              <>
                {isLongUserContent && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={userExpanded ? 'Collapse long message' : 'Expand long message'}
                        onClick={() => setUserExpanded((e) => !e)}
                      >
                        {userExpanded ? (
                          <Minimize2 className="size-4" />
                        ) : (
                          <Maximize2 className="size-4" />
                        )}
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>{userExpanded ? 'Collapse' : 'Expand'}</TooltipContent>
                  </Tooltip>
                )}

                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Edit message"
                      onClick={() => {
                        setDraft(content)
                        setEditing(true)
                      }}
                    >
                      <Pencil className="size-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Edit into a new branch</TooltipContent>
                </Tooltip>

                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Delete message"
                      onClick={() => setConfirmDeleteOpen(true)}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Delete branch</TooltipContent>
                </Tooltip>
              </>
            )}
          </div>
        </div>
      </div>

      {showComposer && (
        <Composer
          placeholder={isLeaf ? 'Reply…' : 'Reply on a new branch…'}
          models={models}
          defaultModel={defaultModel}
          initialModel={node.model || lastModel || defaultModel}
          labels={labels}
          autoFocus={!isLeaf && branchComposerOpen}
          docked={dockComposer}
          onSend={(text, model) => {
            setBranchComposerOpen(false)
            callbacks.onSendFrom(node.id, text, model)
          }}
          onSendAll={(text, primaryModel) => {
            setBranchComposerOpen(false)
            callbacks.onSendAllFrom(node.id, text, primaryModel)
          }}
        />
      )}

      <AlertDialog open={confirmDeleteOpen} onOpenChange={setConfirmDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this branch?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes this message and all replies below it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => callbacks.onDelete(nodeId)}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
})

export default MessageNode
