import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Check, Cog, Palette, PanelLeftClose, PenLine, SquarePen, Trash2, X } from 'lucide-react'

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
import { Separator } from '@/components/ui/separator'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { deleteConversation, patchConversation } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useApp } from '@/store/app-context'

export default function LeftSidebar({
  onClose,
  onOpenSettings,
}: {
  onClose: () => void
  onOpenSettings: () => void
}) {
  const { conversations, refreshConversations, showToast, store } = useApp()
  const navigate = useNavigate()
  const { id } = useParams()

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
    <aside className="fixed inset-y-0 left-0 z-30 flex w-[var(--sidebar-w)] flex-col border-r border-sidebar-border bg-sidebar p-3 text-sm text-sidebar-foreground">
      <div className="mb-3 flex items-center justify-between px-1">
        <span className="text-base font-semibold tracking-tight">Treechat</span>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={onClose}
              aria-label="Close sidebar"
            >
              <PanelLeftClose className="size-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Close sidebar</TooltipContent>
        </Tooltip>
      </div>

      <Button
        type="button"
        variant="outline"
        size="sm"
        className="mb-3 w-full justify-start gap-2 bg-background"
        onClick={() => {
          store.resetToDraft()
          navigate('/')
        }}
      >
        <SquarePen className="size-4 text-primary" />
        New chat
      </Button>

      <div className="mb-1.5 px-2 text-xs font-medium text-muted-foreground">History</div>

      <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
        <div className="flex flex-col gap-0.5">
          {conversations.map((it) => {
            const isActive = id === it.id
            const isEditing = editingId === it.id
            return (
              <div
                key={it.id}
                onClick={() => {
                  if (!isEditing) navigate(`/c/${it.id}`)
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !isEditing) navigate(`/c/${it.id}`)
                }}
                title={it.preview || 'Untitled'}
                className={cn(
                  'tc-sidebar-row group relative flex items-center justify-between gap-1 rounded-md px-2 py-1.5 text-sm cursor-pointer',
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
                        className="absolute left-2 top-full z-40 mt-1 rounded-md border border-border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-md"
                      >
                        Limit to chat summary is 100 characters.
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    <span className="min-w-0 flex-1 truncate">{it.preview || 'Untitled'}</span>
                    <div
                      className="flex items-center opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Edit summary"
                        className="size-6 text-muted-foreground hover:text-foreground"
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
                        className="size-6 text-muted-foreground hover:text-destructive"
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
        </div>
      </div>

      <Separator className="my-2.5" />

      <div className="flex items-center justify-between gap-1">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="gap-1.5 text-xs text-muted-foreground"
              onClick={() => navigate('/design-system')}
            >
              <Palette className="size-3.5" />
              Design system
            </Button>
          </TooltipTrigger>
          <TooltipContent>Open shadcn component gallery</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={onOpenSettings}
              aria-label="Open settings"
            >
              <Cog className="size-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Settings</TooltipContent>
        </Tooltip>
      </div>

      <AlertDialog open={Boolean(confirmId)} onOpenChange={(open) => !open && !deleting && setConfirmId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete conversation?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes <span className="font-medium text-foreground">{confirmPreview}</span>{' '}
              and its session file from disk.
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
  )
}
