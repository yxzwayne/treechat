import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  Check,
  Cog,
  Monitor,
  Moon,
  PenLine,
  Search,
  SquarePen,
  Sun,
  Trash2,
  X,
} from 'lucide-react'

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
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { deleteConversation, patchConversation } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useApp } from '@/store/app-context'

export default function LeftSidebar({ onClose }: { onClose: () => void }) {
  const { conversations, refreshConversations, showToast, store, theme, cycleTheme } = useApp()
  const navigate = useNavigate()
  const { id } = useParams()

  const themeLabel =
    theme === 'dark'
      ? 'Switch to light mode'
      : theme === 'light'
        ? 'Switch to auto (system)'
        : 'Switch to dark mode'

  const [filterQuery, setFilterQuery] = useState('')
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [confirmPreview, setConfirmPreview] = useState('')
  const [deleting, setDeleting] = useState(false)

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingValue, setEditingValue] = useState('')
  const [saving, setSaving] = useState(false)
  const [limitNotice, setLimitNotice] = useState(false)
  const noticeTimer = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current)
    }
  }, [])

  const filteredConversations = useMemo(() => {
    const q = filterQuery.trim().toLowerCase()
    if (!q) return conversations
    return conversations.filter((item) => (item.preview || 'Untitled').toLowerCase().includes(q))
  }, [conversations, filterQuery])

  const closeIfMobile = useCallback(() => {
    if (window.innerWidth < 768) {
      onClose()
    }
  }, [onClose])

  const showLimitNotice = useCallback(() => {
    setLimitNotice(true)
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current)
    noticeTimer.current = window.setTimeout(() => setLimitNotice(false), 2000)
  }, [])

  const confirmDelete = useCallback(async () => {
    if (!confirmId || deleting) return
    const targetId = confirmId
    setDeleting(true)
    try {
      await deleteConversation(targetId)
      await refreshConversations()
      if (id === targetId) {
        store.resetToDraft()
        navigate('/')
      }
      setConfirmId(null)
    } catch (err) {
      showToast(`Delete failed: ${err instanceof Error ? err.message : 'server error'}`)
    } finally {
      setDeleting(false)
    }
  }, [confirmId, deleting, id, navigate, refreshConversations, showToast, store])

  const commitEdit = async (conversationId: string) => {
    if (saving) return
    if ([...editingValue].length > 100) {
      showToast('Summary must be 100 characters or fewer')
      return
    }
    setSaving(true)
    try {
      const normalized = editingValue.trim() === '' ? null : editingValue
      await patchConversation(conversationId, { summary: normalized })
      if (id === conversationId) {
        store.updateSummaryLocally(normalized)
      }
      await refreshConversations()
      setEditingId(null)
      setEditingValue('')
      setLimitNotice(false)
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save summary')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 z-30 bg-black/40 backdrop-blur-[1px] md:hidden"
      />
      <aside className="fixed inset-y-0 left-0 z-40 flex w-[var(--sidebar-w)] max-w-[85vw] flex-col bg-sidebar text-sm text-sidebar-foreground shadow-2xl md:z-30 md:shadow-none">
        {/* Reserve top bar height for the anchored Treechat wordmark + toggle + new-chat controls */}
        <div className="h-[var(--topbar-h)] shrink-0" />

        <div className="flex min-h-0 flex-1 flex-col px-3 pb-3 pt-1">
          <Button
            type="button"
            variant="ghost"
            className="mb-2 w-full justify-start gap-2.5 px-2 text-sm font-normal text-sidebar-foreground"
            onClick={() => {
              store.resetToDraft()
              navigate('/')
              closeIfMobile()
            }}
          >
            <SquarePen className="size-4 text-primary" />
            New chat
          </Button>

          {conversations.length > 0 && (
            <div className="relative mb-3">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
                placeholder="Filter chats…"
                aria-label="Filter conversation history"
                className="h-8 bg-background pl-8 pr-7 text-xs"
              />
              {filterQuery && (
                <button
                  type="button"
                  aria-label="Clear filter"
                  onClick={() => setFilterQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          )}

        <div className="mb-1.5 px-2 text-sm font-medium text-muted-foreground">History</div>

        <nav aria-label="Conversation history" className="min-h-0 flex-1 overflow-y-auto pr-0.5">
          <div className="flex flex-col gap-0.5">
            {filteredConversations.map((it) => {
              const isActive = id === it.id
              const isEditing = editingId === it.id
              return (
                <div
                  key={it.id}
                  onClick={() => {
                    if (!isEditing) {
                      navigate(`/c/${it.id}`)
                      closeIfMobile()
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  aria-current={isActive ? 'page' : undefined}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !isEditing) {
                      navigate(`/c/${it.id}`)
                      closeIfMobile()
                    }
                  }}
                  title={it.preview || 'Untitled'}
                  className={cn(
                    'tc-sidebar-row group relative flex items-center justify-between gap-1 rounded-md px-2 py-2 text-sm cursor-pointer',
                    isActive
                      ? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
                      : 'text-sidebar-foreground/85 hover:text-sidebar-accent-foreground'
                  )}
                >
                  {isEditing ? (
                    <div
                      className="flex flex-1 items-center gap-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Input
                        autoFocus
                        maxLength={100}
                        value={editingValue}
                        onChange={(e) => {
                          const prevLen = editingValue.length
                          const next = e.target.value.replace(/\r?\n/g, ' ')
                          if (prevLen < 100 && next.length === 100) showLimitNotice()
                          setEditingValue(next)
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.preventDefault()
                            e.stopPropagation()
                            setEditingId(null)
                            setEditingValue('')
                          } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                            e.preventDefault()
                            e.stopPropagation()
                            void commitEdit(it.id)
                          }
                        }}
                        placeholder="Untitled"
                        className="h-7 px-2 text-xs"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Save summary"
                        onClick={() => void commitEdit(it.id)}
                      >
                        <Check className="size-3.5 text-primary" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Cancel editing"
                        onClick={() => {
                          setEditingId(null)
                          setEditingValue('')
                        }}
                      >
                        <X className="size-3.5" />
                      </Button>
                      {limitNotice && (
                        <div
                          role="status"
                          className="absolute left-2 top-full z-40 mt-1 rounded-lg bg-popover px-2.5 py-1 text-xs text-popover-foreground shadow-lg"
                        >
                          Limit to chat summary is 100 characters.
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      <span className="min-w-0 flex-1 truncate">{it.preview || 'Untitled'}</span>
                      <div
                        className={cn(
                          'tc-row-actions flex items-center transition-opacity',
                          isActive
                            ? 'opacity-100'
                            : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
                        )}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Rename conversation"
                          className="size-7 text-muted-foreground hover:text-foreground"
                          onClick={() => {
                            setEditingId(it.id)
                            setEditingValue(it.summary ?? '')
                          }}
                        >
                          <PenLine className="size-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Delete conversation"
                          className="size-7 text-muted-foreground hover:text-destructive"
                          onClick={() => {
                            setConfirmId(it.id)
                            setConfirmPreview(it.preview || 'Untitled')
                          }}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </>
                  )}
                </div>
              )
            })}

            {conversations.length === 0 && (
              <div className="px-2 py-4 text-xs text-muted-foreground">No conversations yet.</div>
            )}
            {conversations.length > 0 && filteredConversations.length === 0 && (
              <div className="px-2 py-4 text-xs text-muted-foreground">
                No chats match &ldquo;{filterQuery}&rdquo;.
              </div>
            )}
          </div>
        </nav>

        <div className="mt-3 flex items-center justify-end gap-1 pt-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => {
                  navigate('/settings')
                  closeIfMobile()
                }}
                aria-label="Open settings"
              >
                <Cog className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Settings</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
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
        </div>

        <AlertDialog
          open={Boolean(confirmId)}
          onOpenChange={(open) => !open && !deleting && setConfirmId(null)}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete conversation?</AlertDialogTitle>
              <AlertDialogDescription>
                This permanently removes{' '}
                <span className="font-medium text-foreground">{confirmPreview}</span> and its
                session file from disk.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
              <AlertDialogAction disabled={deleting} onClick={() => void confirmDelete()}>
                {deleting ? 'Deleting…' : 'Delete'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </aside>
    </>
  )
}
