import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { loadConfig } from '../src/config.js'
import { createDemoApp } from '../src/demo-app.js'
import { DemoBudget } from '../src/demo-budget.js'

const SHOWCASE = '/c/00000000-0000-4000-8000-000000000101'
const CONVERSATION = `/api/conversations/${SHOWCASE.split('/').at(-1)}`
const TURN = `${CONVERSATION}/turns`
const fixturesDir = fileURLToPath(new URL('../../demo-data/sessions/', import.meta.url))

async function listen(server: Server): Promise<string> {
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Expected a TCP listener')
  return `http://127.0.0.1:${address.port}`
}

describe('public demo', () => {
  let dataDir: string
  let servers: Server[]
  let stopDemo: (() => Promise<void>) | undefined

  beforeEach(async () => {
    dataDir = await mkdtemp(path.join(tmpdir(), 'treechat-demo-test-'))
    servers = []
    stopDemo = undefined
  })

  afterEach(async () => {
    await stopDemo?.()
    await Promise.all(servers.map(server => new Promise<void>(resolve => server.close(() => resolve()))))
    await rm(dataDir, { recursive: true, force: true })
  })

  async function startDemo(upstream?: string) {
    const { app, close } = await createDemoApp({
      config: loadConfig(upstream ? { OPENROUTER_API_KEY: 'test-key', OPENROUTER_BASE_URL: upstream } : {}),
      demoDir: dataDir, fixturesDir,
    })
    stopDemo = close
    const server = createServer(app)
    servers.push(server)
    return listen(server)
  }

  async function newVisitor(url: string) {
    const res = await fetch(url, { redirect: 'manual' })
    expect(res.headers.get('location')).toBe(SHOWCASE)
    expect(res.headers.get('set-cookie')).toContain('HttpOnly')
    return res.headers.get('set-cookie')!.split(';')[0]
  }

  function sendTurn(url: string, cookie: string, models: string[]) {
    return fetch(url + TURN, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json', origin: url },
      body: JSON.stringify({ mode: 'send', parentId: 'demo-reading-questioning', content: 'A private follow-up', models }),
    })
  }

  it('serves read-only examples and clearly reports when live replies are unavailable', async () => {
    const url = await startDemo()
    const cookie = await newVisitor(url)
    const models = await (await fetch(url + '/api/models')).json()
    expect(models.demo).toEqual({ liveReplies: false })
    expect(models.models).toHaveLength(2)
    expect(models.models.every((id: string) => id.endsWith(':free'))).toBe(true)
    expect((await (await fetch(url + '/api/conversations')).json())).toHaveLength(3)
    expect((await sendTurn(url, cookie, models.models)).status).toBe(503)
    expect((await fetch(url + '/api/models/default', { method: 'PUT', headers: { cookie } })).status).toBe(405)
    expect((await fetch(url + CONVERSATION, {
      method: 'DELETE', headers: { origin: 'https://elsewhere.example', cookie },
    })).status).toBe(403)
    expect((await fetch(url + CONVERSATION)).status).toBe(200)
  })

  it('isolates visitor copies and applies the model allowlist and quota to retries and comparisons', async () => {
    const upstreamRequests: Array<{ model: string; provider: unknown }> = []
    const upstream = createServer(async (req, res) => {
      let body = ''
      for await (const chunk of req) body += String(chunk)
      upstreamRequests.push(JSON.parse(body))
      if (upstreamRequests.length === 1) {
        res.writeHead(503, { 'content-type': 'application/json' })
        res.end('{"error":{"message":"Temporary test failure"}}')
        return
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.end('data: {"choices":[{"delta":{"content":"Demo model reply"}}]}\n\ndata: [DONE]\n\n')
    })
    servers.push(upstream)
    const url = await startDemo(await listen(upstream))
    const visitor = await newVisitor(url)
    const otherVisitor = await newVisitor(url)
    const { models, demo } = await (await fetch(url + '/api/models')).json()
    expect(demo.liveReplies).toBe(true)

    expect((await sendTurn(url, visitor, ['openai/paid-model'])).status).toBe(409)
    expect((await sendTurn(url, visitor.slice(0, -1) + 'z', models)).status).toBe(403)
    expect(upstreamRequests).toHaveLength(0)
    const first = await sendTurn(url, visitor, [models[0]])
    expect(first.status).toBe(200)
    expect(await first.text()).toContain('Demo model reply')
    expect(upstreamRequests.map(request => request.model)).toEqual([models[0], models[0]])

    const comparison = await sendTurn(url, visitor, models)
    expect(comparison.status).toBe(200)
    const comparisonOutput = await comparison.text()
    expect(comparisonOutput.match(/event: assistant_done/g)).toHaveLength(2)
    expect(upstreamRequests.slice(2).map(request => request.model).sort()).toEqual([...models].sort())
    expect(upstreamRequests.every(request => JSON.stringify(request.provider) ===
      JSON.stringify({ max_price: { prompt: 0, completion: 0, request: 0 } }))).toBe(true)
    expect((await sendTurn(url, visitor, [models[0]])).status).toBe(429)

    const own = await (await fetch(url + CONVERSATION, { headers: { cookie: visitor } })).text()
    const other = await (await fetch(url + CONVERSATION, { headers: { cookie: otherVisitor } })).text()
    const original = await readFile(path.join(fixturesDir, SHOWCASE.split('/').at(-1) + '.jsonl'), 'utf8')
    expect(own).toContain('A private follow-up')
    expect(other).not.toContain('A private follow-up')
    expect(original).not.toContain('A private follow-up')
  })

  it('enforces both a shared burst limit and a shared daily limit', () => {
    const budget = new DemoBudget()
    const now = new Date('2026-01-01T00:00:00Z').getTime()
    const originalNow = Date.now
    let clock = now
    Date.now = () => clock
    try {
      const visitor = (i: number) => ({ id: String(i), address: String(i) })
      for (let i = 0; i < 16; i++) budget.take(visitor(i))
      expect(() => budget.take(visitor(16))).toThrow('busy')
      clock += 60_000
      for (let i = 16; i < 32; i++) budget.take(visitor(i))
      clock += 60_000
      for (let i = 32; i < 40; i++) budget.take(visitor(i))
      expect(() => budget.take(visitor(40))).toThrow('used its live replies for today')
      clock = now + 86_400_000
      expect(() => budget.take(visitor(40))).not.toThrow()
    } finally {
      Date.now = originalNow
    }
  })
})
