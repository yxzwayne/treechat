import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { loadConfig } from './config.js'
import { createDemoApp } from './demo-app.js'

async function main() {
  const config = {
    ...loadConfig(),
    apiKey: process.env.OPENROUTER_DEMO_API_KEY?.trim() ?? '',
    baseUrl: 'https://openrouter.ai/api/v1',
    siteUrl: 'https://treechat.yxzwayne.com',
    appName: 'TreeChat Public Demo',
  }
  const demoDir = await mkdtemp(path.join(tmpdir(), 'treechat-demo-'))
  const fixturesDir = fileURLToPath(new URL('../../demo-data/sessions/', import.meta.url))
  const { app, close } = await createDemoApp({
    config, demoDir, fixturesDir,
    secureCookie: process.env.RENDER === 'true',
    trustProxy: process.env.RENDER === 'true',
  })
  const server = app.listen(config.port, '0.0.0.0', () => {
    console.log(`[demo] listening on port ${config.port}. Live replies: ${config.apiKey ? 'enabled' : 'unavailable'}`)
  })

  async function shutdown() {
    await close()
    server.close(() => {
      void rm(demoDir, { recursive: true, force: true }).finally(() => process.exit(0))
    })
  }
  process.once('SIGINT', shutdown)
  process.once('SIGTERM', shutdown)
}

void main().catch(error => {
  console.error('[demo] startup failed:', error)
  process.exit(1)
})
