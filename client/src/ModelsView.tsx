import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { CatalogModel, EnabledModelsDetailedResponse } from '@treechat/shared'
import { AlertCircle } from 'lucide-react'

import PageHeader from '@/components/PageHeader'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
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
  const { store, applyEnabledModelsDetailed, showToast } = useApp()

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

  function navigateBackToChat() {
    const activeId = store.getTopology().conversationId
    navigate(activeId ? `/c/${activeId}` : '/')
  }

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
    <div className="min-h-dvh bg-background text-foreground">
      <div className="mx-auto flex max-w-6xl flex-col gap-8 px-6 pb-16">
        <PageHeader
          title="Models"
          backLabel="Back to settings"
          onBack={() => navigate('/settings')}
          actions={
            <Button type="button" variant="secondary" size="sm" onClick={navigateBackToChat}>
              Back to chat
            </Button>
          }
        />

        <main className="flex flex-col gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Add model</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_220px]">
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search models…"
                aria-label="Search models"
              />
              <Select
                value={provider || ALL_PROVIDERS_VALUE}
                onValueChange={(val) => setProvider(val === ALL_PROVIDERS_VALUE ? '' : val)}
              >
                <SelectTrigger aria-label="Filter models by provider">
                  <SelectValue placeholder="All providers" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value={ALL_PROVIDERS_VALUE}>All providers</SelectItem>
                    {providers.map((entry) => (
                      <SelectItem key={entry} value={entry}>
                        {entry}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>

            <div className="h-4 text-xs text-muted-foreground tabular-nums">
              {searchLoading
                ? 'Loading models…'
                : `Showing ${searchRows.length} of ${searchTotal} models`}
            </div>
            {searchError && (
              <Alert variant="destructive">
                <AlertCircle />
                <AlertDescription>{searchError}</AlertDescription>
              </Alert>
            )}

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
                  const canEnable = !alreadyEnabled && mutatingModelId !== row.id
                  const handleEnable = () =>
                    void runMutation(
                      row.id,
                      () => enableModel(row.id),
                      'Failed to enable model'
                    )
                  return (
                    <TableRow
                      key={row.id}
                      onClick={canEnable ? handleEnable : undefined}
                      className={canEnable ? 'cursor-pointer' : undefined}
                    >
                      <TableCell className="font-mono text-xs">{row.id}</TableCell>
                      <TableCell className="font-medium">{row.name}</TableCell>
                      <TableCell className="text-muted-foreground">{row.provider}</TableCell>
                      <TableCell className="tabular-nums text-muted-foreground">
                        {formatContextLength(row.context_length)}
                      </TableCell>
                      <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                        <Button
                          type="button"
                          variant={alreadyEnabled ? 'secondary' : 'default'}
                          size="sm"
                          onClick={handleEnable}
                          disabled={!canEnable}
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
          </CardHeader>
          <CardContent>
            {enabledLoading ? (
              <Skeleton className="h-32 w-full rounded-xl" />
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
                  {enabledRows.map((row) => {
                    const isDefault = defaultId === row.id
                    const canSetDefault = !isDefault && mutatingModelId !== row.id
                    const handleSetDefault = () =>
                      void runMutation(
                        row.id,
                        () => setDefaultModel(row.id),
                        'Failed to set default model'
                      )
                    return (
                      <TableRow
                        key={row.id}
                        onClick={canSetDefault ? handleSetDefault : undefined}
                        className={canSetDefault ? 'cursor-pointer' : undefined}
                      >
                        <TableCell className="font-mono text-xs">{row.id}</TableCell>
                        <TableCell className="font-medium">{row.name}</TableCell>
                        <TableCell className="tabular-nums text-muted-foreground">
                          {formatCreated(row.created)}
                        </TableCell>
                        <TableCell
                          className="max-w-[320px] truncate text-muted-foreground"
                          title={row.description || ''}
                        >
                          {row.description || '-'}
                        </TableCell>
                        <TableCell className="tabular-nums text-muted-foreground">
                          {formatContextLength(row.context_length)}
                        </TableCell>
                        <TableCell onClick={(e) => e.stopPropagation()}>
                          <input
                            type="radio"
                            name="default-model"
                            checked={isDefault}
                            onChange={handleSetDefault}
                            disabled={mutatingModelId === row.id}
                            aria-label={`Set ${row.id} as default model`}
                            className="size-4 accent-[var(--primary)] cursor-pointer"
                          />
                        </TableCell>
                        <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                          <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            onClick={() =>
                              void runMutation(
                                row.id,
                                () => disableModel(row.id),
                                'Failed to remove model'
                              )
                            }
                            disabled={enabledRows.length <= 1 || mutatingModelId === row.id}
                          >
                            Remove
                          </Button>
                        </TableCell>
                      </TableRow>
                    )
                  })}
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
    </div>
  )
}
