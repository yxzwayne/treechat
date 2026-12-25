import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ConversationListItem, EnabledModelsDetailedResponse, ModelsResponse } from '@treechat/shared'

import { TooltipProvider } from '@/components/ui/tooltip'
import { fetchAllowedModels, listConversations } from '@/lib/api'
import { applyResolvedTheme, type ThemeMode } from '@/lib/theme'
import { ConversationStore } from './conversation-store'

export type { ThemeMode }

type AppContextValue = {
  store: ConversationStore
  theme: ThemeMode
  setTheme: React.Dispatch<React.SetStateAction<ThemeMode>>
  cycleTheme: () => void
  models: string[]
  defaultModel: string
  demo: ModelsResponse['demo']
  labels: Record<string, string>
  modelsLoading: boolean
  modelsError: string | null
  refreshModels: () => Promise<void>
  applyEnabledModelsDetailed: (payload: EnabledModelsDetailedResponse) => void
  conversations: ConversationListItem[]
  refreshConversations: () => Promise<void>
  toast: string | null
  showToast: (message: string, durationMs?: number) => void
  clearToast: () => void
}

const AppContext = createContext<AppContextValue | null>(null)

export function AppProvider({ children }: { children: React.ReactNode }) {
  const store = useMemo(() => new ConversationStore(), [])
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const raw = localStorage.getItem('treechat-theme')
      if (raw === 'light' || raw === 'auto') return raw
      return 'dark'
    } catch {
      return 'dark'
    }
  })

  const [models, setModels] = useState<string[]>([])
  const [defaultModel, setDefaultModel] = useState<string>('')
  const [demo, setDemo] = useState<ModelsResponse['demo']>()
  const [labels, setLabels] = useState<Record<string, string>>({})
  const [modelsLoading, setModelsLoading] = useState(true)
  const [modelsError, setModelsError] = useState<string | null>(null)
  const [conversations, setConversations] = useState<ConversationListItem[]>([])
  const [toast, setToast] = useState<string | null>(null)
  const toastTimer = useRef<number | null>(null)

  useEffect(() => {
    try {
      localStorage.setItem('treechat-theme', theme)
    } catch {}

    if (theme === 'auto') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)')
      applyResolvedTheme(mq.matches ? 'dark' : 'light')
      const handler = (e: MediaQueryListEvent) => applyResolvedTheme(e.matches ? 'dark' : 'light')
      mq.addEventListener('change', handler)
      return () => mq.removeEventListener('change', handler)
    }
    applyResolvedTheme(theme)
  }, [theme])

  const cycleTheme = useCallback(() => {
    setTheme((t) => (t === 'dark' ? 'light' : t === 'light' ? 'auto' : 'dark'))
  }, [])

  const clearToast = useCallback(() => {
    if (toastTimer.current !== null) {
      window.clearTimeout(toastTimer.current)
      toastTimer.current = null
    }
    setToast(null)
  }, [])

  const showToast = useCallback((message: string, durationMs = 3500) => {
    if (toastTimer.current !== null) {
      window.clearTimeout(toastTimer.current)
    }
    setToast(message)
    toastTimer.current = window.setTimeout(() => {
      toastTimer.current = null
      setToast(null)
    }, durationMs)
  }, [])

  const refreshModels = useCallback(async () => {
    setModelsLoading(true)
    setModelsError(null)
    try {
      const payload = await fetchAllowedModels()
      setModels(payload.models)
      setDefaultModel(payload.default)
      setDemo(payload.demo)
      setLabels(payload.labels || {})
    } catch (err) {
      setModelsError(err instanceof Error ? err.message : 'Failed to load models')
    } finally {
      setModelsLoading(false)
    }
  }, [])

  const applyEnabledModelsDetailed = useCallback((payload: EnabledModelsDetailedResponse) => {
    const nextModels = payload.models.map((m) => m.id)
    const nextLabels: Record<string, string> = {}
    for (const m of payload.models) {
      nextLabels[m.id] = m.name || m.id
    }
    setModels(nextModels)
    setDefaultModel(payload.default)
    setLabels(nextLabels)
    setModelsError(null)
  }, [])

  const refreshConversations = useCallback(async () => {
    try {
      const list = await listConversations()
      setConversations(list)
    } catch {
      // Keep previous list if offline.
    }
  }, [])

  useEffect(() => {
    void refreshModels()
    void refreshConversations()
    return () => {
      if (toastTimer.current !== null) {
        window.clearTimeout(toastTimer.current)
      }
    }
  }, [refreshModels, refreshConversations])

  const value = useMemo<AppContextValue>(
    () => ({
      store,
      theme,
      setTheme,
      cycleTheme,
      models,
      defaultModel,
      demo,
      labels,
      modelsLoading,
      modelsError,
      refreshModels,
      applyEnabledModelsDetailed,
      conversations,
      refreshConversations,
      toast,
      showToast,
      clearToast,
    }),
    [
      store,
      theme,
      cycleTheme,
      models,
      defaultModel,
      demo,
      labels,
      modelsLoading,
      modelsError,
      refreshModels,
      applyEnabledModelsDetailed,
      conversations,
      refreshConversations,
      toast,
      showToast,
      clearToast,
    ]
  )

  return (
    <AppContext.Provider value={value}>
      <TooltipProvider delayDuration={350} skipDelayDuration={400}>
        {children}
      </TooltipProvider>
      {toast && (
        <div
          role="status"
          onClick={clearToast}
          className="tc-toast fixed right-4 top-4 z-50 max-w-sm cursor-pointer rounded-xl bg-popover px-4 py-2.5 text-sm text-popover-foreground shadow-xl"
        >
          {toast}
        </div>
      )}
    </AppContext.Provider>
  )
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used inside AppProvider')
  return ctx
}
