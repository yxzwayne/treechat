import path from 'node:path'
import { createApp } from './app.js'
import { createMockChatProvider } from './chat-provider.js'
import { ModelRegistry } from './model-registry.js'
import { FIXTURE_IDS, seedMockData } from './seed-mock-data.js'
import { SessionStore } from './storage/session-store.js'
import { TurnEngine } from './turn-engine.js'

async function main(): Promise<void> {
  const port = process.env.PORT ? Number(process.env.PORT) : 8788
  const dataDir = process.env.TREECHAT_DATA_DIR
    ? path.resolve(process.env.TREECHAT_DATA_DIR)
    : path.resolve(process.cwd(), '../.test-instance-data')

  await seedMockData(dataDir)

  const sessionStore = new SessionStore(dataDir)
  await sessionStore.init()

  const modelRegistry = new ModelRegistry({
    dataDir,
    catalogTtlMs: 365 * 24 * 60 * 60 * 1000,
    fetcher: async () => [],
  })
  await modelRegistry.init()

  const chatProvider = createMockChatProvider(
    process.env.MOCK_STREAM_DELAY_MS ? Number(process.env.MOCK_STREAM_DELAY_MS) : 25
  )
  const turnEngine = new TurnEngine({ sessionStore, modelRegistry, chatProvider })
  const app = createApp({
    sessionStore,
    modelRegistry,
    turnEngine,
    serveClient: process.env.SERVE_CLIENT !== '0',
    staticDir: process.env.STATIC_DIR ? path.resolve(process.env.STATIC_DIR) : '',
  })

  const server = app.listen(port, () => {
    const base = `http://localhost:${port}`
    console.log(`[test-instance] listening on ${base} (data: ${dataDir})`)
    console.log(`[test-instance] fixture routes:`)
    console.log(`  - Draft / New Chat:      ${base}/`)
    console.log(`  - Multi-Branch Showcase: ${base}/c/${FIXTURE_IDS.showcase}`)
    console.log(`  - Long Prompt & Code:    ${base}/c/${FIXTURE_IDS.longTypography}`)
    console.log(`  - Empty Persisted Chat:  ${base}/c/${FIXTURE_IDS.emptyPersisted}`)
    console.log(`  - Untitled Chat:         ${base}/c/${FIXTURE_IDS.untitled}`)
    console.log(`  - Deep 4-Col Branches:   ${base}/c/${FIXTURE_IDS.deepBranches}`)
    console.log(`  - Models Manager:        ${base}/models`)
    console.log(`  - Design System Gallery: ${base}/design-system`)
  })

  const shutdown = () => {
    turnEngine.abortAll()
    server.close(() => process.exit(0))
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}

main().catch((err) => {
  console.error('[test-instance] failed to start:', err)
  process.exit(1)
})
