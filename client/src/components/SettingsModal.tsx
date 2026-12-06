import React, { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Separator } from '@/components/ui/separator'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { type ConversationStore, useNodeContent } from '@/store/conversation-store'

export default function SettingsModal({
  open,
  onOpenChange,
  store,
  rootId,
  enabledModels,
  modelLabels,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  store: ConversationStore
  rootId: string
  enabledModels: string[]
  modelLabels: Record<string, string>
}) {
  const systemPrompt = useNodeContent(store, rootId)
  const navigate = useNavigate()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(systemPrompt)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [collapsed, setCollapsed] = useState(true)

  const isLong = useMemo(() => systemPrompt.length > 200, [systemPrompt])

  async function handleSave() {
    setSaveError(null)
    setSaving(true)
    try {
      await store.updateSystemPrompt(draft)
      setEditing(false)
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save system prompt')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!saving) {
          if (!nextOpen) {
            setEditing(false)
            setSaveError(null)
          }
          onOpenChange(nextOpen)
        }
      }}
    >
      <DialogContent className="max-h-[82vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>
            Manage enabled models and the system prompt for this conversation.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-medium text-foreground">Enabled models</h3>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  onOpenChange(false)
                  navigate('/models')
                }}
              >
                Manage models
              </Button>
            </div>
            <div className="rounded-lg border border-border bg-card p-3">
              {enabledModels.length === 0 ? (
                <div className="text-xs text-muted-foreground">Loading models…</div>
              ) : (
                <div className="flex flex-wrap gap-2" aria-label="Enabled models">
                  {enabledModels.map((id) => (
                    <Badge key={id} variant="secondary" className="font-mono text-xs font-normal">
                      {modelLabels[id] || id}
                    </Badge>
                  ))}
                </div>
              )}
            </div>
          </section>

          <Separator />

          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-medium text-foreground">System prompt</h3>
                {!editing && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setSaveError(null)
                      setDraft(systemPrompt)
                      setEditing(true)
                    }}
                  >
                    Edit
                  </Button>
                )}
              </div>
              {!editing && isLong && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setCollapsed((c) => !c)}
                >
                  {collapsed ? 'Show more' : 'Show less'}
                </Button>
              )}
            </div>

            <div className="rounded-lg border border-border bg-card p-3.5 text-sm">
              {editing ? (
                <div className="space-y-3">
                  <Textarea
                    rows={6}
                    value={draft}
                    disabled={saving}
                    onChange={(e) => setDraft(e.target.value)}
                  />
                  {saveError && <div className="text-xs text-destructive">{saveError}</div>}
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={saving}
                      onClick={() => {
                        setSaveError(null)
                        setEditing(false)
                        setDraft(systemPrompt)
                      }}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={saving}
                      onClick={() => void handleSave()}
                    >
                      {saving ? 'Saving…' : 'Save'}
                    </Button>
                  </div>
                </div>
              ) : (
                <div
                  className={cn(
                    'whitespace-pre-wrap text-sm leading-relaxed text-foreground/90',
                    isLong && collapsed && 'max-h-40 overflow-hidden'
                  )}
                >
                  {systemPrompt || <span className="text-muted-foreground">(empty)</span>}
                </div>
              )}
            </div>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  )
}
