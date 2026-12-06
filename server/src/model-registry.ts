import type {
  CatalogModel,
  CatalogSearchResponse,
  EnabledModelsDetailedResponse,
  ModelsResponse,
} from '@treechat/shared'

import { DEFAULT_CATALOG_TTL_MS, modelConfigPath, openrouterCatalogPath } from './config.js'
import { HttpError } from './errors.js'
import { defaultEnabledModels, defaultModelId, fallbackModelLabels } from './models.js'
import { atomicWriteJson, readJsonIfExists } from './storage/fs-utils.js'
import { Mutex } from './storage/mutex.js'

const OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models'
const CATALOG_FETCH_TIMEOUT_MS = 15_000
const REFRESH_COOLDOWN_MS = 30_000

export type EnabledModelConfig = {
  enabledIds: string[]
  defaultId: string
  updatedAt: number
}

type StoredConfig = {
  schemaVersion: 1
  enabledIds: string[]
  defaultId: string
  updatedAtMs: number
}

type StoredCatalog = {
  schemaVersion: 1
  fetchedAtMs: number
  models: CatalogModel[]
}

export type CatalogFetcher = () => Promise<CatalogModel[]>

function providerFromId(id: string): string {
  return id.split('/')[0] || 'unknown'
}

function stripProviderPrefix(name: string): string {
  const trimmed = (name || '').trim()
  if (!trimmed) return ''
  const match = trimmed.match(/^([A-Za-z0-9][A-Za-z0-9 .&+/_-]{0,40})\s*:\s+(.+)$/)
  if (!match) return trimmed
  return match[2]?.trim() || trimmed
}

function dedupePreserveOrder(ids: readonly string[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of ids) {
    const id = String(raw || '').trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    out.push(id)
  }
  return out
}

function normalizeConfig(
  enabledIds: readonly string[],
  requestedDefault: string
): { enabledIds: string[]; defaultId: string } {
  const deduped = dedupePreserveOrder(enabledIds)
  const safeEnabled = deduped.length > 0 ? deduped : [...defaultEnabledModels]
  const defaultId = safeEnabled.includes(requestedDefault) ? requestedDefault : safeEnabled[0]
  return { enabledIds: safeEnabled, defaultId }
}

function toSafeNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const num = Number(value)
    if (Number.isFinite(num)) return num
  }
  return fallback
}

function normalizeCatalogModel(raw: unknown): CatalogModel | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const id = typeof r.id === 'string' ? r.id.trim() : ''
  if (!id) return null
  const canonicalSlug =
    typeof r.canonical_slug === 'string' && r.canonical_slug.trim() ? r.canonical_slug.trim() : id
  const rawName = typeof r.name === 'string' && r.name.trim() ? r.name.trim() : canonicalSlug
  const topProvider =
    r.top_provider && typeof r.top_provider === 'object'
      ? (r.top_provider as Record<string, unknown>)
      : undefined
  return {
    id,
    canonical_slug: canonicalSlug,
    name: stripProviderPrefix(rawName) || rawName,
    created: Math.floor(toSafeNumber(r.created, 0)),
    description: typeof r.description === 'string' ? r.description : '',
    context_length: Math.floor(
      toSafeNumber(r.context_length, toSafeNumber(topProvider?.context_length, 0))
    ),
    provider: providerFromId(id),
  }
}

async function defaultFetchOpenRouterCatalog(): Promise<CatalogModel[]> {
  const response = await fetch(OPENROUTER_MODELS_URL, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(CATALOG_FETCH_TIMEOUT_MS),
  })
  if (!response.ok) {
    throw new Error(`OpenRouter catalog request failed (${response.status})`)
  }
  const payload = (await response.json()) as { data?: unknown[] }
  const list = Array.isArray(payload?.data) ? payload.data : []
  const byId = new Map<string, CatalogModel>()
  for (const item of list) {
    const normalized = normalizeCatalogModel(item)
    if (normalized) byId.set(normalized.id, normalized)
  }
  const models = [...byId.values()]
  if (models.length === 0) throw new Error('OpenRouter catalog returned no models')
  return models
}

/**
 * Disk-backed, in-memory cached registry of enabled models and the OpenRouter
 * model catalog. All reads hit memory; writes persist atomically and update
 * memory immediately.
 */
export class ModelRegistry {
  private readonly dataDir: string
  private readonly catalogTtlMs: number
  private readonly fetcher: CatalogFetcher
  private readonly lock = new Mutex()

  private configCache: EnabledModelConfig | null = null
  private catalogCache: { fetchedAtMs: number; models: CatalogModel[]; byId: Map<string, CatalogModel> } | null = null
  private refreshPromise: Promise<void> | null = null
  private lastRefreshAttemptAt = 0

  constructor(opts: { dataDir: string; catalogTtlMs?: number; fetcher?: CatalogFetcher }) {
    this.dataDir = opts.dataDir
    this.catalogTtlMs = opts.catalogTtlMs ?? DEFAULT_CATALOG_TTL_MS
    this.fetcher = opts.fetcher ?? defaultFetchOpenRouterCatalog
  }

  async init(): Promise<void> {
    await this.lock.runExclusive(async () => {
      await this.loadConfigUnlocked()
      await this.loadCatalogFromDiskUnlocked()
    })
  }

  refreshCatalog(): Promise<void> {
    if (this.refreshPromise) return this.refreshPromise
    this.lastRefreshAttemptAt = Date.now()

    this.refreshPromise = (async () => {
      const models = await this.fetcher()
      const fetchedAtMs = Date.now()
      const payload: StoredCatalog = {
        schemaVersion: 1,
        fetchedAtMs,
        models,
      }
      await atomicWriteJson(openrouterCatalogPath(this.dataDir), payload)
      this.setCatalogMemory(models, fetchedAtMs)
    })().finally(() => {
      this.refreshPromise = null
    })

    return this.refreshPromise
  }

  async getEnabledPayload(): Promise<ModelsResponse> {
    const config = await this.getConfig()
    // Best-effort background refresh if catalog is empty or stale.
    await this.ensureCatalogAvailable().catch(() => {})
    const byId = this.catalogCache?.byId
    const labels: Record<string, string> = {}
    for (const id of config.enabledIds) {
      const hit = byId?.get(id)
      labels[id] = hit?.name || fallbackModelLabels[id] || id
    }
    return {
      models: [...config.enabledIds],
      default: config.defaultId,
      labels,
      updatedAt: config.updatedAt,
    }
  }

  async listEnabledDetailed(): Promise<EnabledModelsDetailedResponse> {
    const config = await this.getConfig()
    const meta = await this.ensureCatalogAvailable().catch(() => ({
      stale: true,
      fetchedAt: this.catalogCache?.fetchedAtMs ?? 0,
    }))
    const byId = this.catalogCache?.byId
    const models: CatalogModel[] = config.enabledIds.map((id) => {
      const hit = byId?.get(id)
      if (hit) return hit
      return {
        id,
        canonical_slug: id,
        name: fallbackModelLabels[id] || id,
        created: 0,
        description: '',
        context_length: 0,
        provider: providerFromId(id),
      }
    })
    return {
      models,
      default: config.defaultId,
      updatedAt: config.updatedAt,
      stale: meta.stale,
      fetchedAt: meta.fetchedAt,
    }
  }

  async searchCatalog(params: {
    q?: string
    provider?: string
    limit?: number
    offset?: number
    random?: boolean
  }): Promise<CatalogSearchResponse> {
    const { stale, fetchedAt } = await this.ensureCatalogAvailable()
    const all = this.catalogCache?.models ?? []

    const q = (params.q || '').trim().toLowerCase()
    const provider = (params.provider || '').trim().toLowerCase()
    const limit = Math.min(100, Math.max(1, Math.floor(params.limit || 25)))
    const offset = Math.max(0, Math.floor(params.offset || 0))
    const random = Boolean(params.random)

    let rows = all
    if (provider) {
      rows = rows.filter((m) => m.provider.toLowerCase() === provider)
    }
    if (q) {
      rows = rows.filter((m) => {
        return (
          m.name.toLowerCase().includes(q) ||
          m.id.toLowerCase().includes(q) ||
          m.canonical_slug.toLowerCase().includes(q)
        )
      })
    }

    const providerSet = new Set<string>()
    for (const m of all) providerSet.add(m.provider.toLowerCase())
    const providers = [...providerSet].sort()

    const total = rows.length
    if (random) {
      const shuffled = [...rows]
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
      }
      rows = shuffled.slice(0, limit)
    } else {
      rows = [...rows]
        .sort((a, b) => {
          const d = a.provider.toLowerCase().localeCompare(b.provider.toLowerCase())
          return d !== 0 ? d : a.name.localeCompare(b.name)
        })
        .slice(offset, offset + limit)
    }

    return { models: rows, total, providers, stale, fetchedAt }
  }

  async addEnabled(modelIdRaw: string): Promise<EnabledModelsDetailedResponse> {
    const id = modelIdRaw.trim()
    if (!id) throw new HttpError(400, 'Model id is required')

    await this.ensureCatalogAvailable()
    if (!this.catalogCache?.byId.has(id)) {
      throw new HttpError(404, `Model not found in OpenRouter catalog: ${id}`)
    }

    await this.lock.runExclusive(async () => {
      const current = await this.loadConfigUnlocked()
      if (current.enabledIds.includes(id)) return
      await this.saveConfigUnlocked([...current.enabledIds, id], current.defaultId)
    })

    return this.listEnabledDetailed()
  }

  async removeEnabled(modelIdRaw: string): Promise<EnabledModelsDetailedResponse> {
    const id = modelIdRaw.trim()
    if (!id) throw new HttpError(400, 'Model id is required')

    await this.lock.runExclusive(async () => {
      const current = await this.loadConfigUnlocked()
      if (!current.enabledIds.includes(id)) return
      if (current.enabledIds.length <= 1) {
        throw new HttpError(409, 'At least one model must remain enabled')
      }
      const nextEnabled = current.enabledIds.filter((value) => value !== id)
      const nextDefault = current.defaultId === id ? nextEnabled[0] : current.defaultId
      await this.saveConfigUnlocked(nextEnabled, nextDefault)
    })

    return this.listEnabledDetailed()
  }

  async setDefault(modelIdRaw: string): Promise<EnabledModelsDetailedResponse> {
    const id = modelIdRaw.trim()
    if (!id) throw new HttpError(400, 'Model id is required')

    await this.lock.runExclusive(async () => {
      const current = await this.loadConfigUnlocked()
      if (!current.enabledIds.includes(id)) {
        throw new HttpError(400, 'Default model must be enabled first')
      }
      if (current.defaultId === id) return
      await this.saveConfigUnlocked(current.enabledIds, id)
    })

    return this.listEnabledDetailed()
  }

  async resolveModelsStrict(requestedIds: readonly string[]): Promise<string[]> {
    const config = await this.getConfig()
    const deduped = dedupePreserveOrder(requestedIds)
    if (deduped.length === 0) {
      return [config.defaultId]
    }
    for (const id of deduped) {
      if (!config.enabledIds.includes(id)) {
        throw new HttpError(409, `Model not enabled: ${id}`)
      }
    }
    return deduped
  }

  private async getConfig(): Promise<EnabledModelConfig> {
    if (this.configCache) return this.configCache
    return this.lock.runExclusive(() => this.loadConfigUnlocked())
  }

  private async loadConfigUnlocked(): Promise<EnabledModelConfig> {
    if (this.configCache) return this.configCache
    const filePath = modelConfigPath(this.dataDir)
    const stored = await readJsonIfExists<StoredConfig>(filePath)
    if (stored && stored.schemaVersion === 1 && Array.isArray(stored.enabledIds)) {
      const normalized = normalizeConfig(stored.enabledIds, stored.defaultId || defaultModelId)
      const changed =
        stored.defaultId !== normalized.defaultId ||
        stored.enabledIds.length !== normalized.enabledIds.length ||
        stored.enabledIds.some((v, i) => v !== normalized.enabledIds[i])
      if (changed) {
        return this.saveConfigUnlocked(normalized.enabledIds, normalized.defaultId)
      }
      this.configCache = {
        enabledIds: normalized.enabledIds,
        defaultId: normalized.defaultId,
        updatedAt: toSafeNumber(stored.updatedAtMs, Date.now()),
      }
      return this.configCache
    }

    return this.saveConfigUnlocked([...defaultEnabledModels], defaultModelId)
  }

  private async saveConfigUnlocked(
    enabledIds: readonly string[],
    requestedDefault: string
  ): Promise<EnabledModelConfig> {
    const normalized = normalizeConfig(enabledIds, requestedDefault)
    const updatedAtMs = Date.now()
    const payload: StoredConfig = {
      schemaVersion: 1,
      enabledIds: normalized.enabledIds,
      defaultId: normalized.defaultId,
      updatedAtMs,
    }
    await atomicWriteJson(modelConfigPath(this.dataDir), payload)
    this.configCache = {
      enabledIds: normalized.enabledIds,
      defaultId: normalized.defaultId,
      updatedAt: updatedAtMs,
    }
    return this.configCache
  }

  private async loadCatalogFromDiskUnlocked(): Promise<void> {
    if (this.catalogCache) return
    const stored = await readJsonIfExists<StoredCatalog>(openrouterCatalogPath(this.dataDir))
    if (!stored || !Array.isArray(stored.models)) return
    this.setCatalogMemory(stored.models, toSafeNumber(stored.fetchedAtMs, 0))
  }

  private setCatalogMemory(models: CatalogModel[], fetchedAtMs: number): void {
    const normalized: CatalogModel[] = []
    const byId = new Map<string, CatalogModel>()
    for (const raw of models) {
      const item: CatalogModel = {
        ...raw,
        name: stripProviderPrefix(raw.name) || raw.name,
        provider: raw.provider || providerFromId(raw.id),
      }
      normalized.push(item)
      byId.set(item.id, item)
    }
    this.catalogCache = { fetchedAtMs, models: normalized, byId }
  }

  private isCatalogStale(): boolean {
    if (!this.catalogCache || !this.catalogCache.fetchedAtMs) return true
    return Date.now() - this.catalogCache.fetchedAtMs > this.catalogTtlMs
  }

  private async ensureCatalogAvailable(): Promise<{ stale: boolean; fetchedAt: number }> {
    if (!this.catalogCache) {
      await this.lock.runExclusive(() => this.loadCatalogFromDiskUnlocked())
    }

    if (!this.isCatalogStale()) {
      return { stale: false, fetchedAt: this.catalogCache?.fetchedAtMs ?? 0 }
    }

    const hasCached = (this.catalogCache?.models.length ?? 0) > 0
    const canRetry = Date.now() - this.lastRefreshAttemptAt >= REFRESH_COOLDOWN_MS
    const refresh = !hasCached || canRetry ? this.refreshCatalog() : this.refreshPromise

    if (!hasCached) {
      if (refresh) {
        try {
          await refresh
        } catch {
          throw new HttpError(503, 'OpenRouter model catalog is unavailable')
        }
      }
    } else if (refresh) {
      refresh.catch(() => {
        // Keep serving cached models when background refresh fails.
      })
    }

    if (!this.catalogCache || this.catalogCache.models.length === 0) {
      throw new HttpError(503, 'OpenRouter model catalog is unavailable')
    }

    return {
      stale: this.isCatalogStale(),
      fetchedAt: this.catalogCache.fetchedAtMs,
    }
  }
}
