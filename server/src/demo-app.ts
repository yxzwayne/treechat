import { AsyncLocalStorage } from 'node:async_hooks'
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { cp, mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import type { ChatMessage, CatalogModel } from '@treechat/shared'
import express, { type Express, type Request, type Response } from 'express'

import { createApp } from './app.js'
import { createOpenAIChatProvider, type ChatProvider } from './chat-provider.js'
import { modelConfigPath, openrouterCatalogPath, sessionsDir, type ServerConfig } from './config.js'
import { DemoBudget, type DemoVisitor } from './demo-budget.js'
import { HttpError } from './errors.js'
import { ModelRegistry } from './model-registry.js'
import { SessionStore } from './storage/session-store.js'
import { atomicWriteJson } from './storage/fs-utils.js'
import { TurnEngine } from './turn-engine.js'

const COOKIE = 'treechat_demo'
const DAY_MS = 86_400_000
const MAX_WORKSPACES = 256
const MAX_WRITES = 24
const CONVERSATIONS_PATH = /^\/api\/conversations(?:\/|$)/i
const TURN_PATH = /^\/api\/conversations\/[^/]+\/turns\/?$/i
const ABORT_PATH = /^\/api\/conversations\/[^/]+\/streams\/[^/]+\/abort\/?$/i
const SHOWCASE_URL = '/c/00000000-0000-4000-8000-000000000101'

const FREE_MODELS = [
  { id: 'nvidia/nemotron-3.5-lightning:free', name: 'Nemotron 3.5 Lightning (free)', provider: 'nvidia' },
  { id: 'google/gemma-4-26b-a4b-it:free', name: 'Gemma 4 26B (free)', provider: 'google' },
] as const

type Workspace = {
  ready: Promise<{ app: Express; turnEngine: TurnEngine }>
  expires: number
  dataDir: string
  writes: number
  turnInProgress: boolean
}

type DemoOptions = {
  config: ServerConfig
  demoDir: string
  fixturesDir: string
  secureCookie?: boolean
  trustProxy?: boolean
}

export async function createDemoApp({ config, demoDir, fixturesDir, secureCookie, trustProxy }: DemoOptions) {
  const cookieSecret = randomBytes(32)
  const visitors = new AsyncLocalStorage<DemoVisitor>()
  const budget = new DemoBudget()
  const workspaces = new Map<string, Workspace>()
  const modelIds = FREE_MODELS.map(model => model.id)
  const catalog: CatalogModel[] = FREE_MODELS.map(model => ({
    ...model, canonical_slug: model.id, context_length: 0, created: 0, description: '',
  }))

  const registryDir = path.join(demoDir, 'catalog')
  const time = Date.now()
  await atomicWriteJson(modelConfigPath(registryDir), {
    schemaVersion: 1, enabledIds: modelIds, defaultId: modelIds[0], updatedAtMs: time,
  })
  await atomicWriteJson(openrouterCatalogPath(registryDir), { schemaVersion: 1, fetchedAtMs: time, models: catalog })
  const modelRegistry = new ModelRegistry({ dataDir: registryDir, fetcher: async () => catalog })
  await modelRegistry.init()

  const chatProvider = createOpenAIChatProvider({ ...config, apiKey: config.apiKey || 'disabled' }, {
    maxTokens: 800,
    timeoutMs: 45_000,
    freeOnly: true,
    beforeAttempt: (model: string, messages: readonly ChatMessage[]) => {
      const visitor = visitors.getStore()
      if (!visitor || !FREE_MODELS.some(entry => entry.id === model)) {
        throw new HttpError(403, 'The public demo can only use its listed free models.')
      }
      if (messages.reduce((length, message) => length + message.content.length, 0) > 24_000) {
        throw new HttpError(400, 'This branch is too long for a live demo reply. Start a shorter branch.')
      }
      budget.take(visitor)
    },
  })

  async function makeWorkspace(dataDir: string, provider: ChatProvider, serveClient = false) {
    await mkdir(dataDir, { recursive: true })
    await cp(fixturesDir, sessionsDir(dataDir), { recursive: true })
    const sessionStore = new SessionStore(dataDir)
    await sessionStore.init()
    const turnEngine = new TurnEngine({
      sessionStore, modelRegistry, chatProvider: provider,
      beforeTurn: (models) => {
        const visitor = visitors.getStore()
        if (!visitor) throw new HttpError(403, 'Open the TreeChat demo in your browser before sending a reply.')
        budget.check(visitor, models.length)
      },
    })
    const app = createApp({
      sessionStore, modelRegistry, turnEngine, serveClient,
      allowCrossOrigin: false, jsonLimit: '16kb', staticDir: config.staticDir,
      demo: { liveReplies: Boolean(config.apiKey) },
    })
    return { app, turnEngine }
  }

  const examples = await makeWorkspace(path.join(demoDir, 'examples'), chatProvider, true)
  const app = express()
  if (trustProxy) app.set('trust proxy', 1)

  const sign = (value: string) => createHmac('sha256', cookieSecret).update(value).digest('hex')

  function readSession(req: Request): { id: string; expires: number } | undefined {
    const cookie = req.headers.cookie?.split(';').map(part => part.trim()).find(part => part.startsWith(`${COOKIE}=`))
    const match = cookie?.slice(COOKIE.length + 1).match(/^([0-9a-f-]{36})\.(\d{13})\.([0-9a-f]{64})$/)
    if (!match) return
    const [, id, expiry, signature] = match
    const expires = Number(expiry)
    if (expires <= Date.now() || !timingSafeEqual(Buffer.from(signature), Buffer.from(sign(`${id}.${expiry}`)))) return
    return { id, expires }
  }

  function issueSession(res: Response): void {
    const value = `${randomUUID()}.${Date.now() + DAY_MS}`
    res.cookie(COOKIE, `${value}.${sign(value)}`, {
      httpOnly: true, maxAge: DAY_MS, sameSite: 'lax', secure: secureCookie, path: '/',
    })
  }

  const prune = setInterval(() => {
    for (const [id, workspace] of workspaces) {
      if (workspace.expires > Date.now() || workspace.turnInProgress) continue
      workspaces.delete(id)
      void workspace.ready.finally(() => rm(workspace.dataDir, { recursive: true, force: true })).catch(console.error)
    }
  }, 10 * 60_000).unref()

  function openWorkspace(session: { id: string; expires: number }): Workspace {
    const existing = workspaces.get(session.id)
    if (existing) return existing
    if (workspaces.size >= MAX_WORKSPACES) {
      throw new HttpError(429, 'The demo is full. You can still browse the example chats.')
    }
    const dataDir = path.join(demoDir, 'visitors', session.id)
    const workspace: Workspace = {
      expires: session.expires, dataDir, writes: 0, turnInProgress: false,
      ready: makeWorkspace(dataDir, chatProvider).catch(async error => {
        workspaces.delete(session.id)
        await rm(dataDir, { recursive: true, force: true })
        throw error
      }),
    }
    workspaces.set(session.id, workspace)
    return workspace
  }

  app.use(async (req, res, next) => {
    const readOnly = req.method === 'GET' || req.method === 'HEAD'
    const conversationRoute = CONVERSATIONS_PATH.test(req.path)
    if (/^\/api(?:\/|$)/i.test(req.path)) res.setHeader('Cache-Control', 'no-store')
    if (!readOnly && !conversationRoute) {
      res.status(405).json({ error: 'The public demo’s model settings are fixed.' })
      return
    }

    const session = readSession(req)
    if (readOnly) {
      const isDocument = req.path === '/' || req.path.startsWith('/c/') || req.headers['sec-fetch-mode'] === 'navigate'
      if (req.method === 'GET' && isDocument) {
        res.setHeader('Cache-Control', 'no-store')
        if (!session) issueSession(res)
        if (req.path === '/') {
          res.redirect(SHOWCASE_URL)
          return
        }
      }
      try {
        const workspace = conversationRoute && session ? workspaces.get(session.id) : undefined
        const { app: target } = workspace ? await workspace.ready : examples
        target(req, res, next)
      } catch (error) { next(error) }
      return
    }

    const origin = req.headers.origin
    const scheme = secureCookie ? 'https' : req.protocol
    if ((origin && origin !== `${scheme}://${req.get('host')}`) || !session) {
      res.status(403).json({ error: 'Open the TreeChat demo in your browser before editing or sending a reply.' })
      return
    }

    const isTurn = req.method === 'POST' && TURN_PATH.test(req.path)
    const isAbort = req.method === 'POST' && ABORT_PATH.test(req.path)
    const visitor = { id: session.id, address: req.ip ?? req.socket.remoteAddress ?? 'unknown' }

    try {
      if (isTurn) {
        if (!config.apiKey) throw new HttpError(503, 'Live demo replies are unavailable. The example chats are still available.')
        budget.check(visitor)
      }
      const workspace = isAbort ? workspaces.get(session.id) : openWorkspace(session)
      if (!workspace) {
        res.json({ ok: true, aborted: false })
        return
      }
      if (!isAbort) {
        if (workspace.writes >= MAX_WRITES) throw new HttpError(429, 'You have reached the editing limit for this demo session.')
        if (workspace.turnInProgress) throw new HttpError(429, 'Wait for the current reply or stop it before continuing.')
        workspace.writes++
      }
      if (isTurn) {
        workspace.turnInProgress = true
        res.once('close', () => { workspace.turnInProgress = false })
      }
      const { app: target } = await workspace.ready
      visitors.run(visitor, () => target(req, res, next))
    } catch (error) {
      if (error instanceof HttpError) res.status(error.status).json({ error: error.message })
      else next(error)
    }
  })

  return {
    app,
    async close() {
      clearInterval(prune)
      await Promise.allSettled([...workspaces.values()].map(async workspace => {
        const { turnEngine } = await workspace.ready
        turnEngine.abortAll()
      }))
    },
  }
}
