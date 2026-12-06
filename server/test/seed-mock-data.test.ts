import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { ModelRegistry } from '../src/model-registry.js'
import { FIXTURE_IDS, seedMockData } from '../src/seed-mock-data.js'
import { SessionStore } from '../src/storage/session-store.js'

describe('seedMockData', () => {
  let tmpDir: string

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'treechat-seed-'))
  })

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true })
  })

  it('seeds all 5 curated fixture conversations, hides tombstoned subtrees, and populates offline catalog', async () => {
    await seedMockData(tmpDir)

    const store = new SessionStore(tmpDir)
    await store.init()
    const list = await store.listConversations()
    expect(list).toHaveLength(5)

    const showcase = await store.loadConversation(FIXTURE_IDS.showcase)
    expect(showcase.nodes['u-1'].children).toEqual(['a-1-gpt', 'a-1-claude', 'a-1-gemini'])
    expect(showcase.nodes['a-2b-aborted'].status).toBe('aborted')
    expect(showcase.nodes['a-3-err'].status).toBe('error')
    // Tombstoned nodes must be completely invisible.
    expect(showcase.nodes['u-deleted']).toBeUndefined()
    expect(showcase.nodes['a-deleted']).toBeUndefined()
    expect(showcase.nodes['a-1-gemini'].children).toEqual([])

    const registry = new ModelRegistry({ dataDir: tmpDir, fetcher: async () => [] })
    await registry.init()
    const search = await registry.searchCatalog({ q: 'deepseek' })
    expect(search.models.length).toBeGreaterThanOrEqual(2)
  })
})
