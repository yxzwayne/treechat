import os from 'node:os'
import path from 'node:path'

export const DEFAULT_CATALOG_TTL_MS = 60_000
const MAX_TIMER_DELAY_MS = 2_147_483_647

export type ServerConfig = {
  port: number
  dataDir: string
  useMock: boolean
  apiKey: string
  baseUrl: string
  siteUrl: string
  appName: string
  serveClient: boolean
  staticDir: string
  catalogTtlMs: number
}

export function resolveDataDir(override = process.env.TREECHAT_DATA_DIR): string {
  if (override && override.trim()) return path.resolve(override)
  return path.join(os.homedir(), '.treechat', 'data')
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const apiKey = (env.OPENROUTER_API_KEY || env.OPENAI_API_KEY || '').trim()
  const hasApiKey = Boolean(apiKey)
  const useMock = env.USE_MOCK === '1' || (!env.USE_MOCK && !hasApiKey)
  const port = env.PORT ? Number(env.PORT) : 8787
  const catalogTtlMs = Number(env.OPENROUTER_MODELS_TTL_MS)
  const validCatalogTtl = Number.isInteger(catalogTtlMs) && catalogTtlMs > 0 && catalogTtlMs <= MAX_TIMER_DELAY_MS

  return {
    port: Number.isFinite(port) && port > 0 ? port : 8787,
    dataDir: resolveDataDir(env.TREECHAT_DATA_DIR),
    useMock,
    apiKey,
    baseUrl: (env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').trim(),
    siteUrl: (env.OPENROUTER_SITE_URL || 'http://localhost:5173').trim(),
    appName: (env.OPENROUTER_APP_NAME || 'TreeChat').trim(),
    serveClient: env.SERVE_CLIENT === '1',
    staticDir: env.STATIC_DIR ? path.resolve(env.STATIC_DIR) : '',
    catalogTtlMs: validCatalogTtl ? catalogTtlMs : DEFAULT_CATALOG_TTL_MS,
  }
}

export function sessionsDir(dataDir: string): string {
  return path.join(dataDir, 'sessions')
}

export function sessionFilePath(dataDir: string, conversationId: string): string {
  return path.join(sessionsDir(dataDir), `${conversationId}.jsonl`)
}

export function modelsDir(dataDir: string): string {
  return path.join(dataDir, 'models')
}

export function modelConfigPath(dataDir: string): string {
  return path.join(modelsDir(dataDir), 'config.json')
}

export function openrouterCatalogPath(dataDir: string): string {
  return path.join(modelsDir(dataDir), 'openrouter_catalog.json')
}
