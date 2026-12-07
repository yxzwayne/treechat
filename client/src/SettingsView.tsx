import React, { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AlertCircle, ArrowUpRight, Monitor, Moon, Sun } from 'lucide-react'

import PageHeader from '@/components/PageHeader'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { type ThemeMode, useApp } from '@/store/app-context'
import { useNodeContent, useTopology } from '@/store/conversation-store'

const THEME_OPTIONS: Array<{ value: ThemeMode; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'auto', label: 'System', icon: Monitor },
]

export default function SettingsView() {
  const navigate = useNavigate()
  const { store, models, defaultModel, demo, labels, theme, setTheme } = useApp()
  const topology = useTopology(store)
  const systemPrompt = useNodeContent(store, topology.rootId)

  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(systemPrompt)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [collapsed, setCollapsed] = useState(true)

  const isLong = useMemo(() => systemPrompt.length > 260, [systemPrompt])

  function navigateBackToChat() {
    const activeId = store.getTopology().conversationId
    navigate(activeId ? `/c/${activeId}` : '/')
  }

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
    <div className="min-h-dvh bg-background text-foreground">
      <div className="mx-auto flex max-w-4xl flex-col gap-12 px-6 pb-16">
        <PageHeader
          title="Settings"
          description="Preferences for appearance, available models, and the active system prompt."
          onBack={navigateBackToChat}
        />

        <main className="flex flex-col gap-12">
          {/* Appearance */}
          <section className="grid grid-cols-1 gap-4 md:grid-cols-[220px_minmax(0,1fr)] md:gap-10">
            <div className="flex flex-col gap-1">
              <h2 className="text-sm font-semibold text-foreground">Appearance</h2>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Match your system theme or pin light or dark mode.
              </p>
            </div>

            <div className="flex items-start">
              <div
                role="radiogroup"
                aria-label="Theme"
                className="inline-flex items-center gap-1 rounded-xl bg-card p-1"
              >
                {THEME_OPTIONS.map(({ value, label, icon: Icon }) => {
                  const active = theme === value
                  return (
                    <Button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      variant={active ? 'default' : 'ghost'}
                      size="sm"
                      onClick={() => setTheme(value)}
                      className="h-8 px-3 text-sm font-normal"
                    >
                      <Icon className="size-3.5" />
                      {label}
                    </Button>
                  )
                })}
              </div>
            </div>
          </section>

          {/* Models */}
          <section className="grid grid-cols-1 gap-4 md:grid-cols-[220px_minmax(0,1fr)] md:gap-10">
            <div className="flex flex-col gap-1">
              <h2 className="text-sm font-semibold text-foreground">Models</h2>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Enabled models appear in the composer picker and run together on Send all.
              </p>
            </div>

            <div className="flex flex-col gap-3">
              {models.length === 0 ? (
                <div className="text-sm text-muted-foreground">Loading models…</div>
              ) : (
                <ul className="flex flex-col gap-1.5" aria-label="Enabled models">
                  {models.map((id) => {
                    const isDefault = id === defaultModel
                    return (
                      <li
                        key={id}
                        className="flex items-center justify-between gap-3 rounded-xl bg-card px-4 py-3"
                      >
                        <div className="flex min-w-0 flex-col gap-0.5">
                          <span className="truncate text-sm font-medium text-foreground">
                            {labels[id] || id}
                          </span>
                          <span className="truncate font-mono text-xs text-muted-foreground">
                            {id}
                          </span>
                        </div>
                        {isDefault && <Badge variant="accent">Default</Badge>}
                      </li>
                    )
                  })}
                </ul>
              )}

              {!demo && (
                <div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => navigate('/models')}
                    className="h-8 gap-1.5 text-sm font-normal"
                  >
                    Manage models
                    <ArrowUpRight className="size-3.5 text-muted-foreground" />
                  </Button>
                </div>
              )}
            </div>
          </section>

          {/* System Prompt */}
          <section className="grid grid-cols-1 gap-4 md:grid-cols-[220px_minmax(0,1fr)] md:gap-10">
            <div className="flex flex-col gap-1">
              <h2 className="text-sm font-semibold text-foreground">System prompt</h2>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {topology.conversationId
                  ? 'Applies to the current conversation and updates the default for new chats.'
                  : 'Default instructions attached to every new conversation.'}
              </p>
            </div>

            <div className="flex flex-col gap-3">
              {editing ? (
                <>
                  <Textarea
                    rows={9}
                    value={draft}
                    disabled={saving}
                    onChange={(e) => setDraft(e.target.value)}
                    className="rounded-xl bg-card p-4 text-[15px] leading-relaxed"
                  />
                  {saveError && (
                    <Alert variant="destructive">
                      <AlertCircle />
                      <AlertDescription>{saveError}</AlertDescription>
                    </Alert>
                  )}
                  <div className="flex items-center justify-end gap-2">
                    <Button
                      type="button"
                      variant="secondary"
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
                </>
              ) : (
                <>
                  <div
                    className={cn(
                      'rounded-xl bg-card p-4 whitespace-pre-wrap text-[15px] leading-relaxed text-foreground/90',
                      isLong && collapsed && 'user-content-clamped'
                    )}
                  >
                    {systemPrompt || <span className="text-muted-foreground">(empty)</span>}
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setSaveError(null)
                        setDraft(systemPrompt)
                        setEditing(true)
                      }}
                      className="h-8 text-sm font-normal"
                    >
                      Edit prompt
                    </Button>
                    {isLong && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setCollapsed((c) => !c)}
                        className="h-8 text-sm font-normal text-muted-foreground"
                      >
                        {collapsed ? 'Show full prompt' : 'Show less'}
                      </Button>
                    )}
                  </div>
                </>
              )}
            </div>
          </section>
        </main>

        <footer className="grid grid-cols-1 pt-6 md:grid-cols-[220px_minmax(0,1fr)] md:gap-10">
          <div />
          <div className="flex items-center">
            <Link
              to="/design-system"
              className="text-xs text-muted-foreground/55 transition-colors hover:text-muted-foreground"
            >
              Design system
            </Link>
          </div>
        </footer>
      </div>
    </div>
  )
}
