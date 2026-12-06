import 'dotenv/config'

import { createApp } from './app.js'
import { createMockChatProvider, createOpenAIChatProvider } from './chat-provider.js'
import { loadConfig } from './config.js'
import { ModelRegistry } from './model-registry.js'
import { SessionStore } from './storage/session-store.js'
import { TurnEngine } from './turn-engine.js'

async function main(): Promise<void> {
  const config = loadConfig()
  const sessionStore = new SessionStore(config.dataDir)
  await sessionStore.init()

  const modelRegistry = new ModelRegistry({
    dataDir: config.dataDir,
    catalogTtlMs: config.catalogTtlMs,
  })
  await modelRegistry.init()

  const chatProvider = config.useMock
    ? createMockChatProvider()
    : createOpenAIChatProvider(config)

  if (config.useMock) {
    console.log('[server] running in mock mode (set OPENROUTER_API_KEY or OPENAI_API_KEY to use live models)')
  }

  const turnEngine = new TurnEngine({ sessionStore, modelRegistry, chatProvider })
  const app = createApp({
    sessionStore,
    modelRegistry,
    turnEngine,
    serveClient: config.serveClient,
    staticDir: config.staticDir,
  })

  const server = app.listen(config.port, () => {
    console.log(`[server] listening on http://localhost:${config.port} (data: ${config.dataDir})`)
  })

  const refreshCatalog = () => {
    void modelRegistry.refreshCatalog().catch((err) => {
      console.warn('[server] OpenRouter model catalog refresh failed:', err)
    })
  }
  const catalogRefreshTimer = setInterval(refreshCatalog, config.catalogTtlMs).unref()
  refreshCatalog()

  const shutdown = () => {
    clearInterval(catalogRefreshTimer)
    turnEngine.abortAll()
    server.close(() => process.exit(0))
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}

main().catch((err) => {
  console.error('[server] startup failed:', err)
  process.exit(1)
})
