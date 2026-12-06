import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { CatalogModel, EnabledModelsDetailedResponse } from '@treechat/shared'
import { ArrowLeft, Monitor, Moon, Sun } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  disableModel,
  enableModel,
  fetchEnabledModelsDetailed,
  searchCatalogModels,
  setDefaultModel,
} from '@/lib/api'
import { useApp } from '@/store/app-context'

function formatCreated(created: number): string {
  if (!created) return '-'
  return new Date(created * 1000).toLocaleDateString()
}

function formatContextLength(value: number): string {
  if (!value) return '-'
  return new Intl.NumberFormat().format(value)
}

const ALL_PROVIDERS_VALUE = '__all__'

export default function ModelsView() {
  const navigate = useNavigate()
  const { applyEnabledModelsDetailed, showToast, theme, cycleTheme } = useApp()

  const [query, setQuery] = useState('')
  const [provider, setProvider] = useState('')
  const [providers, setProviders] = useState<string[]>([])
  const [searchRows, setSearchRows] = useState<CatalogModel[]>([])
  const [searchTotal, setSearchTotal] = useState(0)
  const [searchLoading, setSearchLoading] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)

  const [enabledRows, setEnabledRows] = useState<CatalogModel[]>([])
  const [defaultId, setDefaultId] = useState('')
  const [enabledLoading, setEnabledLoading] = useState(true)
  const [mutatingModelId, setMutatingModelId] = useState<string | null>(null)
  const staleNoticeShown = useRef(false)

  const enabledSet = useMemo(() => new Set(enabledRows.map((row) => row.id)), [enabledRows])

  function applyEnabledPayload(payload: EnabledModelsDetailedResponse) {
    setEnabledRows(payload.models || [])
    setDefaultId(payload.default || '')
    applyEnabledModelsDetailed(payload)
    if (payload.stale && !staleNoticeShown.current) {
      staleNoticeShown.current = true
      showToast('OpenRouter is unavailable. Showing cached model data.')
    }
  }

  useEffect(() => {
    let active = true
    ;(async () => {
      setEnabledLoading(true)
      try {
        const payload = await fetchEnabledModelsDetailed()
        if (!active) return
        applyEnabledPayload(payload)
      } catch (err) {
        if (!active) return
        showToast(err instanceof Error ? err.message : 'Failed to load enabled models')
      } finally {
        if (active) setEnabledLoading(false)
      }
    })()
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    let active = true
    const handle = window.setTimeout(async () => {
      setSearchLoading(true)
      setSearchError(null)
      try {
        const payload = await searchCatalogModels({
          q: query.trim(),
          provider,
          limit: 15,
          offset: 0,
          random: !query.trim() && !provider,
        })
        if (!active) return
        setSearchRows(payload.models || [])
        setSearchTotal(payload.total || 0)
        setProviders(payload.providers || [])
        if (payload.stale && !staleNoticeShown.current) {
          staleNoticeShown.current = true
          showToast('OpenRouter is unavailable. Showing cached model data.')
        }
      } catch (err) {
        if (!active) return
        const msg = err instanceof Error ? err.message : 'Failed to search models'
        setSearchRows([])
        setSearchTotal(0)
        setSearchError(msg)
        showToast(msg)
      } finally {
        if (active) setSearchLoading(false)
      }
    }, 180)

    return () => {
      active = false
      window.clearTimeout(handle)
    }
  }, [query, provider, showToast])

  async function runMutation(
    id: string,
    fn: () => Promise<EnabledModelsDetailedResponse>,
    fallbackError: string
  ) {
    if (mutatingModelId) return
    setMutatingModelId(id)
    try {
      applyEnabledPayload(await fn())
    } catch (err) {
      showToast(err instanceof Error ? err.message : fallbackError)
    } finally {
      setMutatingModelId(null)
    }
  }

  return (
    <div className="min-h-full bg-background text-foreground">
      <header className="sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3">
          <div className="flex items-center gap-3">
            <Button type="button" variant="ghost" size="sm" onClick={() => navigate('/')}>
              <ArrowLeft className="size-4" />
              Back to chat
            </Button>
            <span className="text-base font-semibold tracking-tight">Models</span>
          </div>
          <Button type="button" variant="ghost" size="icon" onClick={cycleTheme} aria-label="Toggle theme">
            {theme === 'dark' ? (
              <Sun className="size-4" />
            ) : theme === 'light' ? (
              <Monitor className="size-4" />
            ) : (
              <Moon className="size-4" />
            )}
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 p-6">
        <Card>
          <CardHeader>
            <CardTitle>Add model</CardTitle>
            <CardDescription>Search the cached OpenRouter catalog by name, ID, or provider.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_220px]">
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search model by name or slug…"
                aria-label="Search model by name or slug"
              />
              <Select
                value={provider || ALL_PROVIDERS_VALUE}
                onValueChange={(val) => setProvider(val === ALL_PROVIDERS_VALUE ? '' : val)}
              >
                <SelectTrigger aria-label="Filter models by provider">
                  <SelectValue placeholder="All providers" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_PROVIDERS_VALUE}>All providers</SelectItem>
                  {providers.map((entry) => (
                    <SelectItem key={entry} value={entry}>
                      {entry}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="text-xs text-muted-foreground">
              {searchLoading
                ? 'Loading models…'
                : `Showing ${searchRows.length} of ${searchTotal} models`}
            </div>
            {searchError && <div className="text-xs text-destructive">{searchError}</div>}

            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>ID</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Provider</TableHead>
                  <TableHead>Context</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {searchRows.map((row) => {
                  const alreadyEnabled = enabledSet.has(row.id)
                  return (
                    <TableRow key={row.id}>
                      <TableCell className="font-mono text-xs">{row.id}</TableCell>
                      <TableCell className="font-medium">{row.name}</TableCell>
                      <TableCell>
                        <Badge variant="muted">{row.provider}</Badge>
                      </TableCell>
                      <TableCell className="tabular-nums text-muted-foreground">
                        {formatContextLength(row.context_length)}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          type="button"
                          variant={alreadyEnabled ? 'secondary' : 'default'}
                          size="sm"
                          onClick={() =>
                            void runMutation(row.id, () => enableModel(row.id), 'Failed to enable model')
                          }
                          disabled={alreadyEnabled || mutatingModelId === row.id}
                        >
                          {alreadyEnabled ? 'Enabled' : 'Enable'}
                        </Button>
                      </TableCell>
                    </TableRow>
                  )
                })}
                {searchRows.length === 0 && !searchLoading && (
                  <TableRow>
                    <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                      No matching models.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Enabled models</CardTitle>
            <CardDescription>
              Enabled models appear in the composer selector and run in parallel when using Send all.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {enabledLoading ? (
              <div className="text-sm text-muted-foreground">Loading enabled models…</div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>ID</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Created</TableHead>
                    <TableHead>Description</TableHead>
                    <TableHead>Context</TableHead>
                    <TableHead>Default</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {enabledRows.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell className="font-mono text-xs">{row.id}</TableCell>
                      <TableCell className="font-medium">{row.name}</TableCell>
                      <TableCell className="text-muted-foreground">{formatCreated(row.created)}</TableCell>
                      <TableCell
                        className="max-w-[320px] truncate text-muted-foreground"
                        title={row.description || ''}
                      >
                        {row.description || '-'}
                      </TableCell>
                      <TableCell className="tabular-nums text-muted-foreground">
                        {formatContextLength(row.context_length)}
                      </TableCell>
                      <TableCell>
                        <input
                          type="radio"
                          name="default-model"
                          checked={defaultId === row.id}
                          onChange={() =>
                            void runMutation(
                              row.id,
                              () => setDefaultModel(row.id),
                              'Failed to set default model'
                            )
                          }
                          disabled={mutatingModelId === row.id}
                          aria-label={`Set ${row.id} as default model`}
                          className="size-4 accent-[var(--primary)] cursor-pointer"
                        />
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          onClick={() =>
                            void runMutation(row.id, () => disableModel(row.id), 'Failed to remove model')
                          }
                          disabled={enabledRows.length <= 1 || mutatingModelId === row.id}
                        >
                          Remove
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                  {enabledRows.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={7} className="py-8 text-center text-muted-foreground">
                        No enabled models.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </main>
    </div>
  )
}
