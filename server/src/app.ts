import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { ModelsResponse, TurnStreamEvent } from '@treechat/shared'
import cors from 'cors'
import express, { type Express, type Request, type Response } from 'express'
import rateLimit from 'express-rate-limit'

import { isHttpError } from './errors.js'
import type { ModelRegistry } from './model-registry.js'
import type { SessionStore } from './storage/session-store.js'
import type { TurnEngine } from './turn-engine.js'

export type AppDeps = {
  sessionStore: SessionStore
  modelRegistry: ModelRegistry
  turnEngine: TurnEngine
  serveClient?: boolean
  staticDir?: string
  allowCrossOrigin?: boolean
  jsonLimit?: string
  demo?: ModelsResponse['demo']
}

function sendError(res: Response, err: unknown, fallback: string): void {
  if (isHttpError(err)) {
    res.status(err.status).json({ error: err.message })
    return
  }
  const message = err instanceof Error ? err.message : fallback
  res.status(500).json({ error: message || fallback })
}

function writeSseEvent(res: Response, event: TurnStreamEvent): void {
  if (res.writableEnded || res.destroyed) return
  res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
}

export function createApp(deps: AppDeps): Express {
  const { sessionStore, modelRegistry, turnEngine } = deps
  const app = express()

  if (deps.allowCrossOrigin !== false) app.use(cors())
  app.use(express.json({ limit: deps.jsonLimit ?? '2mb' }))

  app.get('/health', async (_req: Request, res: Response) => {
    try {
      await sessionStore.checkHealth()
      res.json({ ok: true })
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'storage error' })
    }
  })

  // --- Models ---

  app.get('/api/models', async (_req: Request, res: Response) => {
    try {
      const payload = await modelRegistry.getEnabledPayload()
      res.json(deps.demo ? { ...payload, demo: deps.demo } : payload)
    } catch (err) {
      sendError(res, err, 'Failed to load models')
    }
  })

  app.get('/api/models/enabled', async (_req: Request, res: Response) => {
    try {
      const payload = await modelRegistry.listEnabledDetailed()
      res.json(payload)
    } catch (err) {
      sendError(res, err, 'Failed to load enabled models')
    }
  })

  app.post('/api/models/enabled', async (req: Request, res: Response) => {
    try {
      const id = String((req.body as { id?: unknown } | undefined)?.id ?? '')
      const payload = await modelRegistry.addEnabled(id)
      res.json(payload)
    } catch (err) {
      sendError(res, err, 'Failed to add enabled model')
    }
  })

  app.delete('/api/models/enabled/:id', async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id ?? '')
      const payload = await modelRegistry.removeEnabled(id)
      res.json(payload)
    } catch (err) {
      sendError(res, err, 'Failed to remove enabled model')
    }
  })

  app.put('/api/models/default', async (req: Request, res: Response) => {
    try {
      const id = String((req.body as { id?: unknown } | undefined)?.id ?? '')
      const payload = await modelRegistry.setDefault(id)
      res.json(payload)
    } catch (err) {
      sendError(res, err, 'Failed to set default model')
    }
  })

  app.get('/api/openrouter/models', async (req: Request, res: Response) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : ''
      const provider = typeof req.query.provider === 'string' ? req.query.provider : ''
      const limit = Number(typeof req.query.limit === 'string' ? req.query.limit : 25)
      const offset = Number(typeof req.query.offset === 'string' ? req.query.offset : 0)
      const randomRaw = typeof req.query.random === 'string' ? req.query.random : ''
      const random = randomRaw === '1' || randomRaw.toLowerCase() === 'true'
      const result = await modelRegistry.searchCatalog({ q, provider, limit, offset, random })
      res.json(result)
    } catch (err) {
      sendError(res, err, 'Failed to search model catalog')
    }
  })

  // --- Conversations ---

  app.get('/api/conversations', async (_req: Request, res: Response) => {
    try {
      const list = await sessionStore.listConversations()
      res.json(list)
    } catch (err) {
      sendError(res, err, 'Failed to list conversations')
    }
  })

  app.post('/api/conversations', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as { systemPrompt?: unknown }
      const systemPrompt = typeof body.systemPrompt === 'string' ? body.systemPrompt : ''
      const tree = await sessionStore.createConversation(systemPrompt)
      res.status(201).json(tree)
    } catch (err) {
      sendError(res, err, 'Failed to create conversation')
    }
  })

  app.get('/api/conversations/:id', async (req: Request, res: Response) => {
    try {
      const tree = await sessionStore.loadConversation(String(req.params.id))
      res.json(tree)
    } catch (err) {
      sendError(res, err, 'Failed to load conversation')
    }
  })

  app.patch('/api/conversations/:id', async (req: Request, res: Response) => {
    try {
      const convId = String(req.params.id)
      const body = (req.body ?? {}) as { summary?: unknown; systemPrompt?: unknown }
      const result: { id: string; summary?: string | null; preview?: string; systemPrompt?: string } = {
        id: convId,
      }

      if ('summary' in body) {
        const rawSummary = body.summary == null ? null : String(body.summary)
        const updated = await sessionStore.updateSummary(convId, rawSummary)
        result.summary = updated.summary
        result.preview = updated.preview
      }

      if ('systemPrompt' in body) {
        const prompt = typeof body.systemPrompt === 'string' ? body.systemPrompt : String(body.systemPrompt ?? '')
        const updated = await sessionStore.updateSystemPrompt(convId, prompt)
        result.systemPrompt = updated.content
      }

      res.json(result)
    } catch (err) {
      sendError(res, err, 'Failed to update conversation')
    }
  })

  app.delete('/api/conversations/:id', async (req: Request, res: Response) => {
    try {
      const convId = String(req.params.id)
      turnEngine.abortConversation(convId)
      await sessionStore.deleteConversation(convId)
      res.json({ ok: true })
    } catch (err) {
      sendError(res, err, 'Failed to delete conversation')
    }
  })

  app.delete('/api/conversations/:id/nodes/:nodeId', async (req: Request, res: Response) => {
    try {
      const convId = String(req.params.id)
      const nodeId = String(req.params.nodeId)
      const removedIds = await sessionStore.deleteNodeSubtree(convId, nodeId)
      turnEngine.abortStreams(removedIds)
      res.json({ ok: true, removedIds: [...removedIds] })
    } catch (err) {
      sendError(res, err, 'Failed to delete node subtree')
    }
  })

  app.post('/api/conversations/:id/streams/:nodeId/abort', (req: Request, res: Response) => {
    const aborted = turnEngine.abortStream(String(req.params.nodeId), String(req.params.id))
    res.json({ ok: true, aborted })
  })

  // --- Atomic Streaming Turns (SSE) ---

  app.post('/api/conversations/:id/turns', async (req: Request, res: Response) => {
    let prepared
    try {
      prepared = await turnEngine.prepareTurn(String(req.params.id), req.body)
    } catch (err) {
      sendError(res, err, 'Failed to start turn')
      return
    }

    res.status(200)
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
    res.setHeader('Cache-Control', 'no-cache, no-transform')
    res.setHeader('Connection', 'keep-alive')
    res.setHeader('X-Accel-Buffering', 'no')
    res.flushHeaders()

    const requestAbort = new AbortController()
    const onDisconnect = () => {
      if (!res.writableEnded) {
        requestAbort.abort()
      }
    }
    res.on('close', onDisconnect)

    try {
      await turnEngine.streamPreparedTurn(
        prepared,
        (event) => writeSseEvent(res, event),
        requestAbort.signal
      )
    } finally {
      res.off('close', onDisconnect)
      if (!res.writableEnded) {
        res.end()
      }
    }
  })

  // --- Optional Single-Process Web Hosting ---

  if (deps.serveClient) {
    const here = path.dirname(fileURLToPath(import.meta.url))
    const candidates = [
      deps.staticDir || '',
      path.resolve(here, '../../client/dist'),
      path.resolve(process.cwd(), 'client/dist'),
      path.resolve(process.cwd(), '../client/dist'),
    ].filter(Boolean)

    const resolvedDir = candidates.find((dir) => fs.existsSync(path.join(dir, 'index.html')))
    if (!resolvedDir) {
      console.warn(
        `[server] SERVE_CLIENT=1 but client/dist/index.html was not found. Checked: ${candidates.join(', ')}`
      )
    } else {
      const indexPath = path.join(resolvedDir, 'index.html')
      const clientFallbackLimiter = rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 600,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
      })
      app.use(express.static(resolvedDir))
      app.get('*', clientFallbackLimiter, (req: Request, res: Response) => {
        if (req.path.startsWith('/api') || req.path.startsWith('/health')) {
          res.status(404).json({ error: 'Not found' })
          return
        }
        res.sendFile(indexPath)
      })
    }
  }

  return app
}
