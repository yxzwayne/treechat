import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Monitor, Moon, PanelLeftOpen, SquarePen, Sun } from 'lucide-react'

import Composer from '@/components/Composer'
import LeftSidebar from '@/components/LeftSidebar'
import MessageNode, { type NodeCallbacks } from '@/components/MessageNode'
import SettingsModal from '@/components/SettingsModal'
import { Button } from '@/components/ui/button'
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
  const { store, theme, cycleTheme, models, defaultModel, labels, refreshConversations, showToast } =
    useApp()
  const topology = useTopology(store)

  const [leftOpen, setLeftOpen] = useState<boolean>(() => {
    try {
      const v = localStorage.getItem('treechat-left-open')
      if (v == null) return true
      return v === '1' || v === 'true'
    } catch {
      return true
    }
  })

  const [settingsOpen, setSettingsOpen] = useState(false)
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
        void executeTurn({ mode: 'send', parentId, content: text, models: targetModels }, chosenPrimary)
      },
      onRetry: (userNodeId, modelOverride) => {
        const chosen = pickEnabledModel(modelOverride || lastModel, models, defaultModel)
        void executeTurn({ mode: 'retry', userNodeId, models: [chosen] }, chosen)
      },
      onRetryAll: (userNodeId, primaryOverride) => {
        const chosenPrimary = pickEnabledModel(primaryOverride || lastModel, models, defaultModel)
        const targetModels = models.length > 0 ? models : [chosenPrimary]
        void executeTurn({ mode: 'retry', userNodeId, models: targetModels }, chosenPrimary)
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
  const themeLabel =
    theme === 'dark'
      ? 'Switch to light mode'
      : theme === 'light'
        ? 'Switch to auto (system)'
        : 'Switch to dark mode'

  return (
    <div className="h-full bg-background text-foreground">
      <header className="pointer-events-none fixed inset-x-0 top-0 z-20 flex h-[var(--topbar-h)] items-center justify-between px-3">
        <div className="pointer-events-auto flex items-center gap-1.5">
          {!leftOpen && (
            <>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => setLeftOpen(true)}
                    aria-label="Open sidebar"
                  >
                    <PanelLeftOpen className="size-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Open sidebar</TooltipContent>
              </Tooltip>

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
            </>
          )}
        </div>

        <div className="pointer-events-auto">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={cycleTheme}
                aria-label={themeLabel}
              >
                {theme === 'dark' ? (
                  <Sun className="size-4" />
                ) : theme === 'light' ? (
                  <Monitor className="size-4" />
                ) : (
                  <Moon className="size-4" />
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{themeLabel}</TooltipContent>
          </Tooltip>
        </div>
      </header>

      {leftOpen && (
        <LeftSidebar
          onClose={() => setLeftOpen(false)}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      )}

      <main
        className={cn(
          'h-full overflow-auto px-4 pb-12 pt-[calc(var(--topbar-h)+8px)]',
          leftOpen && 'ml-[var(--sidebar-w)]'
        )}
      >
        {topology.loading ? (
          <div className="max-w-[var(--col-w)] rounded-lg border border-border bg-card px-5 py-4 text-sm text-muted-foreground">
            Loading conversation…
          </div>
        ) : !root || root.children.length === 0 ? (
          <div className="max-w-[var(--col-w)] space-y-3">
            {topology.conversationId && (
              <div className="rounded-lg border border-border bg-card px-5 py-4 text-sm text-muted-foreground">
                This conversation is empty. Send a message below to begin. Edit any user message or
                retry an assistant response to branch side by side.
              </div>
            )}
            <Composer
              placeholder={
                topology.conversationId
                  ? 'Send a message'
                  : 'Start a new branching conversation'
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
            {root.children.map((childId) => {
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
                  />
                </div>
              )
            })}
          </div>
        )}
      </main>

      <SettingsModal
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        store={store}
        rootId={topology.rootId}
        enabledModels={models}
        modelLabels={labels}
      />
    </div>
  )
}
