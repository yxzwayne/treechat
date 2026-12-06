import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { CatalogModel } from '@treechat/shared'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ModelRegistry } from '../src/model-registry.js'

const SAMPLE_CATALOG: CatalogModel[] = [
  {
    id: 'openai/gpt-5.2-chat',
    canonical_slug: 'openai/gpt-5.2-chat',
    name: 'GPT-5.2 Chat',
    created: 1700000000,
    description: 'OpenAI chat model',
    context_length: 128000,
    provider: 'openai',
  },
  {
    id: 'anthropic/claude-sonnet-4.5',
    canonical_slug: 'anthropic/claude-sonnet-4.5',
    name: 'Claude 4.5 Sonnet',
    created: 1700000100,
    description: 'Anthropic Sonnet',
    context_length: 200000,
    provider: 'anthropic',
  },
  {
    id: 'google/gemini-3-flash-preview',
    canonical_slug: 'google/gemini-3-flash-preview',
    name: 'Gemini 3 Flash Preview',
    created: 1700000200,
    description: 'Google Gemini',
    context_length: 1000000,
    provider: 'google',
  },
  {
    id: 'deepseek/deepseek-r1',
    canonical_slug: 'deepseek/deepseek-r1',
    name: 'DeepSeek R1',
    created: 1700000300,
    description: 'Reasoning model',
    context_length: 64000,
    provider: 'deepseek',
  },
]

describe('ModelRegistry', () => {
  let tmpDir: string

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'treechat-models-'))
  })

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true })
  })

  it('caches catalog in memory and manages enabled/default models', async () => {
    const fetcher = vi.fn(async () => SAMPLE_CATALOG)
    const registry = new ModelRegistry({ dataDir: tmpDir, fetcher })
    await registry.init()

    const search1 = await registry.searchCatalog({ q: 'deepseek' })
    expect(search1.models).toHaveLength(1)
    expect(search1.models[0].id).toBe('deepseek/deepseek-r1')
    expect(fetcher).toHaveBeenCalledTimes(1)

    // Subsequent search serves from memory without refetching.
    const search2 = await registry.searchCatalog({ provider: 'openai' })
    expect(search2.models).toHaveLength(1)
    expect(fetcher).toHaveBeenCalledTimes(1)

    await registry.addEnabled('deepseek/deepseek-r1')
    await registry.setDefault('deepseek/deepseek-r1')
    const payload = await registry.getEnabledPayload()
    expect(payload.models).toContain('deepseek/deepseek-r1')
    expect(payload.default).toBe('deepseek/deepseek-r1')

    await expect(registry.resolveModelsStrict(['unknown/model'])).rejects.toThrow(/Model not enabled/)
  })
})
