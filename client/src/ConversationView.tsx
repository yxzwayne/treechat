import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { GitBranch, Info, PanelLeftClose, PanelLeftOpen, SquarePen } from 'lucide-react'

import Composer from '@/components/Composer'
import LeftSidebar from '@/components/LeftSidebar'
import MessageNode, { type NodeCallbacks } from '@/components/MessageNode'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { pickEnabledModel } from '@/lib/model-utils'
import { cn } from '@/lib/utils'
import { useApp } from '@/store/app-context'
import { useTopology } from '@/store/conversation-store'

function lastModelStorageKey(conversationId: string | null): string {
  return `treechat-last-model:${conversationId ?? 'global'}`
}

export default function ConversationView() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { store, models, defaultModel, labels, refreshConversations, showToast } = useApp()
  const topology = useTopology(store)

  const [leftOpen, setLeftOpen] = useState<boolean>(() => {
    try {
      if (typeof window !== 'undefined' && window.innerWidth < 768) return false
      const v = localStorage.getItem('treechat-left-open')
      if (v == null) return true
      return v === '1' || v === 'true'
    } catch {
      return true
    }
  })

  const [preferredModelId, setPreferredModelId] = useState<string | null>(null)

  useEffect(() => {
    if (!id) {
      if (store.getTopology().conversationId !== null) {
        store.resetToDraft()
      }
      return
    }

    if (store.getTopology().conversationId === id) return

    let active = true
    void store.loadConversation(id).then((ok) => {
      if (active && !ok) {
        showToast('Conversation not found')
        navigate('/', { replace: true })
      }
    })
    return () => {
      active = false
    }
  }, [id, navigate, showToast, store])

  useEffect(() => {
    try {
      localStorage.setItem('treechat-left-open', leftOpen ? '1' : '0')
    } catch {}
  }, [leftOpen])

  useEffect(() => {
    try {
      setPreferredModelId(localStorage.getItem(lastModelStorageKey(topology.conversationId)))
    } catch {
      setPreferredModelId(null)
    }
  }, [topology.conversationId])

  const lastModel = pickEnabledModel(preferredModelId, models, defaultModel)

  const rememberModel = useCallback(
    (model: string, targetConversationId: string | null = store.getTopology().conversationId) => {
      setPreferredModelId(model)
      try {
        localStorage.setItem(lastModelStorageKey(targetConversationId), model)
      } catch {}
    },
    [store]
  )

  const executeTurn = useCallback(
    async (request: Parameters<typeof store.runTurn>[0], primaryModel: string) => {
      let createdId: string | null = null
      try {
        await store.runTurn(request, {
          onConversationCreated: (newId) => {
            createdId = newId
            rememberModel(primaryModel, newId)
            navigate(`/c/${newId}`, { replace: true })
            void refreshConversations()
          },
          onTurnFinished: () => {
            void refreshConversations()
          },
        })
        if (!createdId) rememberModel(primaryModel)
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to send message')
      }
    },
    [navigate, refreshConversations, rememberModel, showToast, store]
  )

  const callbacks = useMemo<NodeCallbacks>(
    () => ({
      onSelect: (leafId) => store.selectNode(leafId),
      onSendFrom: (parentId, text, model) => {
        const chosen = pickEnabledModel(model, models, defaultModel)
        void executeTurn({ mode: 'send', parentId, content: text, models: [chosen] }, chosen)
      },
      onSendAllFrom: (parentId, text, primaryModel) => {
        const chosenPrimary = pickEnabledModel(primaryModel, models, defaultModel)
        const targetModels = models.length > 0 ? models : [chosenPrimary]
        void executeTurn(
          { mode: 'send', parentId, content: text, models: targetModels },
          chosenPrimary
        )
      },
      onRetry: (userNodeId, modelOverride) => {
        const chosen = pickEnabledModel(modelOverride || lastModel, models, defaultModel)
        void executeTurn({ mode: 'retry', userNodeId, models: [chosen] }, chosen)
      },
      onRetryAll: (userNodeId, primaryOverride) => {
        const chosenPrimary = pickEnabledModel(primaryOverride || lastModel, models, defaultModel)
        const targetModels = models.length > 0 ? models : [chosenPrimary]
        void executeTurn(
          { mode: 'retry', userNodeId, models: targetModels },
          chosenPrimary
        )
      },
      onEditUser: (targetUserNodeId, newContent, model) => {
        const chosen = pickEnabledModel(model, models, defaultModel)
        void executeTurn(
          { mode: 'edit', targetUserNodeId, content: newContent, models: [chosen] },
          chosen
        )
      },
      onStopNode: (nodeId) => {
        void store.stopNode(nodeId)
      },
      onDelete: (nodeId) => {
        void store
          .deleteSubtree(nodeId)
          .then(() => refreshConversations())
          .catch((err) => {
            showToast(`Delete failed: ${err instanceof Error ? err.message : 'server error'}`)
          })
      },
    }),
    [defaultModel, executeTurn, lastModel, models, refreshConversations, showToast, store]
  )

  const root = topology.nodes[topology.rootId]
  const totalLeafColumns = topology.subtreeCols.get(topology.rootId) ?? 1
  const headerTitle = topology.conversationId
    ? topology.summary?.trim() || 'Untitled conversation'
    : ''

  return (
    <div className="h-dvh bg-background text-foreground">
      {/* Anchored top-left brand + controls: never shift position between collapsed and expanded sidebar */}
      <div className="fixed left-4 top-0 z-50 flex h-[var(--topbar-h)] items-center gap-2.5">
        <span className="select-none text-sm font-semibold tracking-tight text-foreground">
          Treechat
        </span>

        <div className="flex items-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setLeftOpen((o) => !o)}
                aria-label={leftOpen ? 'Close sidebar' : 'Open sidebar'}
              >
                {leftOpen ? (
                  <PanelLeftClose className="size-4" />
                ) : (
                  <PanelLeftOpen className="size-4" />
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{leftOpen ? 'Close sidebar' : 'Open sidebar'}</TooltipContent>
          </Tooltip>

          {!leftOpen && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => {
                    store.resetToDraft()
                    navigate('/')
                  }}
                  aria-label="New chat"
                >
                  <SquarePen className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>New chat</TooltipContent>
            </Tooltip>
          )}
        </div>
      </div>

      <header
        className={cn(
          'fixed inset-x-0 top-0 z-20 flex h-[var(--topbar-h)] items-center justify-between gap-3 bg-background/85 pr-4 backdrop-blur-sm',
          leftOpen ? 'pl-[136px] md:left-[var(--sidebar-w)] md:pl-4' : 'pl-[172px]'
        )}
      >
        <div className="flex min-w-0 items-center gap-2">
          {headerTitle && (
            <h1 className="truncate text-sm font-medium text-foreground">{headerTitle}</h1>
          )}

          {root && root.children.length > 0 && totalLeafColumns > 1 && (
            <Badge variant="accent" className="shrink-0 gap-1 font-normal tabular-nums">
              <GitBranch className="size-3" />
              {totalLeafColumns} branches
            </Badge>
          )}
        </div>
      </header>

      {leftOpen && <LeftSidebar onClose={() => setLeftOpen(false)} />}

      <main
        className={cn(
          'h-full overflow-auto scroll-pt-[calc(var(--topbar-h)+12px)] px-4 pb-16 pt-[calc(var(--topbar-h)+16px)] pr-10',
          leftOpen && 'md:ml-[var(--sidebar-w)]'
        )}
      >
        {topology.loading ? (
          <div className="flex max-w-[var(--col-w)] flex-col gap-4">
            <Skeleton className="h-20 w-full rounded-xl" />
            <Skeleton className="h-32 w-full rounded-xl" />
          </div>
        ) : !root || root.children.length === 0 ? (
          <div className="mx-auto flex min-h-[calc(100%-3rem)] max-w-[var(--col-w)] flex-col justify-center gap-4">
            {topology.conversationId ? (
              <Alert variant="info">
                <Info />
                <AlertDescription>
                  This conversation is empty. Send a message below to begin, or branch later by
                  editing a prompt or retrying a response.
                </AlertDescription>
              </Alert>
            ) : (
              <div className="flex flex-col gap-1.5 px-1">
                <h2 className="text-2xl font-semibold tracking-tight text-foreground">
                  Start a branching conversation
                </h2>
                <p className="text-sm text-muted-foreground">
                  Send to one model or compare every enabled model side by side. Edit any prompt or
                  retry any reply without losing earlier paths.
                </p>
              </div>
            )}

            <Composer
              placeholder={
                topology.conversationId
                  ? 'Send a message…'
                  : 'Ask a question or explore an idea…'
              }
              models={models}
              defaultModel={defaultModel}
              initialModel={preferredModelId ?? lastModel}
              labels={labels}
              onSend={(text, model) => callbacks.onSendFrom(topology.rootId, text, model)}
              onSendAll={(text, model) => callbacks.onSendAllFrom(topology.rootId, text, model)}
            />
          </div>
        ) : (
          <div className="flex items-start gap-[var(--col-gap)]">
            {root.children.map((childId, idx) => {
              const cols = topology.subtreeCols.get(childId) ?? 1
              const extra = Math.max(0, cols - 1)
              return (
                <div
                  className="tree-column flex flex-col gap-2"
                  key={childId}
                  style={{ ['--extra-cols' as string]: extra }}
                >
                  <MessageNode
                    nodeId={childId}
                    nodes={topology.nodes}
                    selectedLeafId={topology.selectedLeafId}
                    subtreeCols={topology.subtreeCols}
                    store={store}
                    models={models}
                    defaultModel={defaultModel}
                    lastModel={lastModel}
                    labels={labels}
                    callbacks={callbacks}
                    siblingIndex={idx}
                    siblingCount={root.children.length}
                  />
                </div>
              )
            })}
          </div>
        )}
      </main>
    </div>
  )
}
