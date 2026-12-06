import fsp from 'node:fs/promises'
import path from 'node:path'
import type { CatalogModel, SessionEntry } from '@treechat/shared'

import { modelConfigPath, modelsDir, openrouterCatalogPath, sessionFilePath, sessionsDir } from './config.js'
import { appendJsonlLines, atomicWriteJson, mkdirp } from './storage/fs-utils.js'

export const FIXTURE_IDS = {
  showcase: '00000000-0000-4000-8000-000000000001',
  longTypography: '00000000-0000-4000-8000-000000000002',
  emptyPersisted: '00000000-0000-4000-8000-000000000003',
  untitled: '00000000-0000-4000-8000-000000000004',
  deepBranches: '00000000-0000-4000-8000-000000000005',
} as const

const MOCK_CATALOG: CatalogModel[] = [
  {
    id: 'openai/gpt-5.2-chat',
    canonical_slug: 'openai/gpt-5.2-chat',
    name: 'GPT-5.2 Chat',
    created: 1759000000,
    description: 'General-purpose flagship conversational model tuned for low latency and clear reasoning.',
    context_length: 256000,
    provider: 'openai',
  },
  {
    id: 'anthropic/claude-sonnet-4.5',
    canonical_slug: 'anthropic/claude-sonnet-4.5',
    name: 'Claude 4.5 Sonnet',
    created: 1758000000,
    description: 'Balanced Anthropic model strong in software architecture, synthesis, and writing.',
    context_length: 200000,
    provider: 'anthropic',
  },
  {
    id: 'google/gemini-3-flash-preview',
    canonical_slug: 'google/gemini-3-flash-preview',
    name: 'Gemini 3 Flash Preview',
    created: 1760000000,
    description: 'High-speed multimodal model with a 1M context window for rapid iteration.',
    context_length: 1048576,
    provider: 'google',
  },
  {
    id: 'openai/o3-mini',
    canonical_slug: 'openai/o3-mini',
    name: 'o3 Mini',
    created: 1750000000,
    description: 'Compact reasoning model optimized for STEM and algorithmic analysis.',
    context_length: 200000,
    provider: 'openai',
  },
  {
    id: 'anthropic/claude-opus-4.1',
    canonical_slug: 'anthropic/claude-opus-4.1',
    name: 'Claude 4.1 Opus',
    created: 1755000000,
    description: 'Deep reasoning model for long-horizon planning and complex analysis.',
    context_length: 200000,
    provider: 'anthropic',
  },
  {
    id: 'google/gemini-2.5-pro',
    canonical_slug: 'google/gemini-2.5-pro',
    name: 'Gemini 2.5 Pro',
    created: 1754000000,
    description: 'High-capability reasoning and coding model with large context support.',
    context_length: 1048576,
    provider: 'google',
  },
  {
    id: 'deepseek/deepseek-r1',
    canonical_slug: 'deepseek/deepseek-r1',
    name: 'DeepSeek R1',
    created: 1748000000,
    description: 'Open-weights reasoning model with strong mathematical and coding benchmarks.',
    context_length: 128000,
    provider: 'deepseek',
  },
  {
    id: 'deepseek/deepseek-chat-v3',
    canonical_slug: 'deepseek/deepseek-chat-v3',
    name: 'DeepSeek V3',
    created: 1749000000,
    description: 'Fast general-purpose MoE model with competitive coding quality.',
    context_length: 128000,
    provider: 'deepseek',
  },
  {
    id: 'meta-llama/llama-4-maverick',
    canonical_slug: 'meta-llama/llama-4-maverick',
    name: 'Llama 4 Maverick',
    created: 1756000000,
    description: 'Open-weights multimodal mixture-of-experts model.',
    context_length: 512000,
    provider: 'meta-llama',
  },
  {
    id: 'mistralai/mistral-large-2411',
    canonical_slug: 'mistralai/mistral-large-2411',
    name: 'Mistral Large',
    created: 1745000000,
    description: 'Multilingual flagship model from Mistral AI.',
    context_length: 128000,
    provider: 'mistralai',
  },
  {
    id: 'x-ai/grok-3',
    canonical_slug: 'x-ai/grok-3',
    name: 'Grok 3',
    created: 1757000000,
    description: 'Conversational and analytical model from xAI.',
    context_length: 131072,
    provider: 'x-ai',
  },
  {
    id: 'qwen/qwen-2.5-coder-32b-instruct',
    canonical_slug: 'qwen/qwen-2.5-coder-32b-instruct',
    name: 'Qwen 2.5 Coder 32B',
    created: 1746000000,
    description: 'Code-specialized open model for refactoring and debugging.',
    context_length: 131072,
    provider: 'qwen',
  },
]

function buildFixtureSessions(baseTs: number): Array<{ id: string; entries: SessionEntry[] }> {
  const longSystemPrompt = [
    'You are a staff-level systems architect assisting with TreeChat design reviews.',
    '',
    'Guidelines:',
    '- Prefer concrete tradeoffs over generic advice.',
    '- Keep examples minimal, typed, and reproducible.',
    '- When comparing architectures, call out failure modes, write amplification, and operational complexity explicitly.',
    '- Format code blocks with accurate language tags so reviewers can scan them quickly.',
  ].join('\n')

  // 1. Multi-branch architecture showcase covering:
  //    - 3 parallel assistant sibling columns
  //    - Rich Markdown (headings, lists, code, blockquote, links, hr)
  //    - Edited sibling user messages
  //    - Complete, aborted ("Stopped"), and error assistant states
  //    - Non-leaf assistant node with lazy branch reply button
  //    - A tombstoned deleted subtree (invisible in UI and backend)
  const showcaseEntries: SessionEntry[] = [
    { v: 2, type: 'session', id: FIXTURE_IDS.showcase, createdAt: baseTs },
    { type: 'system', id: 'sys-1', parentId: null, content: longSystemPrompt, ts: baseTs + 1 },
    {
      type: 'summary',
      summary: 'Storage format: JSONL tree vs SQLite WAL',
      ts: baseTs + 2,
    },
    {
      type: 'message',
      id: 'u-1',
      parentId: 'sys-1',
      role: 'user',
      content: 'Should a local-first branching chat store sessions as append-only JSONL files or SQLite?',
      ts: baseTs + 100,
    },
    {
      type: 'message',
      id: 'a-1-gpt',
      parentId: 'u-1',
      role: 'assistant',
      model: 'openai/gpt-5.2-chat',
      status: 'complete',
      content: [
        '### Choose append-only JSONL for single-user session trees',
        '',
        'One `.jsonl` file per conversation gives you crash-safe appends, zero native binary dependencies, and human-inspectable history.',
        '',
        '```json',
        '{"type":"message","id":"m2","parentId":"m1","role":"assistant","content":"..."}',
        '{"type":"delete","targetId":"m2","ts":1760000010000}',
        '```',
        '',
        '> Every mutation is a single line append; tree materialization is a pure function.',
        '',
        'See [JSON Lines spec](https://jsonlines.org/) for conventions.',
      ].join('\n'),
      ts: baseTs + 200,
    },
    {
      type: 'message',
      id: 'a-1-claude',
      parentId: 'u-1',
      role: 'assistant',
      model: 'anthropic/claude-sonnet-4.5',
      status: 'complete',
      content: [
        '### Both work, depending on query patterns',
        '',
        '1. **Append-only JSONL** wins on simplicity, portability, git-friendliness, and zero schema migrations.',
        '2. **SQLite WAL** wins once you need full-text search across 10,000+ conversations or multi-user concurrent writes.',
        '',
        '---',
        '',
        'Starting with JSONL plus an in-memory sidebar index keeps the persistence seam tiny while preserving an easy upgrade path.',
      ].join('\n'),
      ts: baseTs + 210,
    },
    {
      type: 'message',
      id: 'a-1-gemini',
      parentId: 'u-1',
      role: 'assistant',
      model: 'google/gemini-3-flash-preview',
      status: 'complete',
      content:
        'Use **one JSONL file per session** for the authoritative tree and treat any index as disposable derived state. That way backup is literally copying a folder.',
      ts: baseTs + 220,
    },
    // Follow-up under Branch 1, with an edited sibling user prompt showing Complete + Aborted states.
    {
      type: 'message',
      id: 'u-2a',
      parentId: 'a-1-gpt',
      role: 'user',
      content: 'How should subtree deletion work without rewriting the whole file?',
      ts: baseTs + 300,
    },
    {
      type: 'message',
      id: 'a-2a',
      parentId: 'u-2a',
      role: 'assistant',
      model: 'openai/gpt-5.2-chat',
      status: 'complete',
      content:
        'Append a `{ "type": "delete", "targetId": "<id>" }` tombstone line. During `materializeTree`, traverse from the root and stop whenever a node ID is in the tombstone set, hiding the node and all of its descendants.',
      ts: baseTs + 350,
    },
    {
      type: 'message',
      id: 'u-2b',
      parentId: 'a-1-gpt',
      role: 'user',
      content: 'What happens if a client clicks Stop halfway through a long streamed reply?',
      ts: baseTs + 360,
    },
    {
      type: 'message',
      id: 'a-2b-aborted',
      parentId: 'u-2b',
      role: 'assistant',
      model: 'anthropic/claude-sonnet-4.5',
      status: 'aborted',
      content:
        'When the client aborts, the server triggers the per-stream `AbortController`, cancels the upstream provider request, and persists the partial text with `status: "aborted"`—',
      ts: baseTs + 380,
    },
    // Follow-up under Branch 2 showing an error assistant node.
    {
      type: 'message',
      id: 'u-3',
      parentId: 'a-1-claude',
      role: 'user',
      content: 'Show me how an upstream provider error renders inside a branch.',
      ts: baseTs + 400,
    },
    {
      type: 'message',
      id: 'a-3-err',
      parentId: 'u-3',
      role: 'assistant',
      model: 'anthropic/claude-sonnet-4.5',
      status: 'error',
      error:
        'No allowed providers are available for the selected model.\nAvailable providers: Anthropic, AWS Bedrock\nTip: your OpenRouter API key provider allowlist may exclude all providers for this model.',
      content: 'Starting comparison before upstream failure...',
      ts: baseTs + 420,
    },
    // Tombstoned subtree (must remain invisible to both backend and UI).
    {
      type: 'message',
      id: 'u-deleted',
      parentId: 'a-1-gemini',
      role: 'user',
      content: 'TOMBSTONED_SECRET_PROMPT_MUST_NOT_APPEAR',
      ts: baseTs + 450,
    },
    {
      type: 'message',
      id: 'a-deleted',
      parentId: 'u-deleted',
      role: 'assistant',
      model: 'google/gemini-3-flash-preview',
      status: 'complete',
      content: 'TOMBSTONED_SECRET_REPLY_MUST_NOT_APPEAR',
      ts: baseTs + 460,
    },
    {
      type: 'delete',
      targetId: 'u-deleted',
      ts: baseTs + 470,
    },
  ]

  // 2. Long prompt + typography / overflow stress test.
  const veryLongPrompt = [
    'Review this production incident log and identify the top three contributing factors before proposing a minimal mitigation plan:',
    '',
    '1. At 09:14:02 UTC, worker pool utilization crossed 95% after a deploy removed the connection pool ceiling on read replicas.',
    '2. At 09:14:19 UTC, retry storms amplified request volume by 4.3x because the client SDK retried HTTP 503 responses with zero jitter.',
    '3. At 09:14:41 UTC, the SSE gateway buffered outbound chunks in memory when downstream proxies stalled, exhausting RSS.',
    '4. At 09:15:03 UTC, health checks timed out because the health route awaited the same mutex used by heavy write paths.',
    '5. At 09:15:30 UTC, automated failover promoted a lagging replica, dropping 11 seconds of unacknowledged writes.',
    '',
    'Reference trace URL for overflow wrapping test: https://observability.internal.example.com/traces/01J9X7Q2W4E6R8T0Y2U4I6O8P0A2S4D6F8G0H2J4K6L8Z0X2C4V6B8N0M2/spans/root',
    '',
    'Constraints for your answer:',
    '- Keep recommendations ordered by blast-radius reduction.',
    '- Separate immediate hotfixes (under 15 minutes) from structural refactors.',
    '- Provide concrete TypeScript or configuration snippets where relevant.',
    '- Avoid introducing new infrastructure dependencies.',
    '- Include a verification checklist we can run in staging.',
    '- Keep total length readable in one column without horizontal clipping.',
  ].join('\n')

  const longTypographyEntries: SessionEntry[] = [
    { v: 2, type: 'session', id: FIXTURE_IDS.longTypography, createdAt: baseTs - 10_000 },
    { type: 'system', id: 'sys-2', parentId: null, content: 'Be direct and structured.', ts: baseTs - 9_999 },
    { type: 'summary', summary: 'Long prompt collapse & code block stress test', ts: baseTs - 9_998 },
    { type: 'message', id: 'u-long', parentId: 'sys-2', role: 'user', content: veryLongPrompt, ts: baseTs - 9_900 },
    {
      type: 'message',
      id: 'a-long',
      parentId: 'u-long',
      role: 'assistant',
      model: 'openai/gpt-5.2-chat',
      status: 'complete',
      content: [
        '### Immediate Mitigations (0–15 min)',
        '',
        '1. **Cap retries with full jitter** so transient 503 spikes do not multiply load.',
        '2. **Decouple `/health` from write locks** so orchestrators never kill healthy processes during traffic bursts.',
        '3. **Wire `res.on("close")` to an `AbortController`** so disconnected SSE clients release upstream streams immediately.',
        '',
        '```ts',
        'const controller = new AbortController()',
        'res.on("close", () => {',
        '  if (!res.writableEnded) controller.abort()',
        '})',
        'await provider.stream({ model, messages, signal: controller.signal })',
        '```',
        '',
        'Inline tokens like `TREECHAT_DATA_DIR`, `AbortController`, and `res.flushHeaders()` should stay legible without pushing the card wider than `--col-w`.',
      ].join('\n'),
      ts: baseTs - 9_800,
    },
  ]

  // 3. Empty persisted conversation (tests persisted-empty callout).
  const emptyPersistedEntries: SessionEntry[] = [
    { v: 2, type: 'session', id: FIXTURE_IDS.emptyPersisted, createdAt: baseTs - 20_000 },
    { type: 'system', id: 'sys-3', parentId: null, content: 'You are a helpful assistant.', ts: baseTs - 19_999 },
    { type: 'summary', summary: 'Empty persisted session state', ts: baseTs - 19_998 },
  ]

  // 4. Untitled conversation (null summary, tests "Untitled" fallback and rename UX).
  const untitledEntries: SessionEntry[] = [
    { v: 2, type: 'session', id: FIXTURE_IDS.untitled, createdAt: baseTs - 30_000 },
    { type: 'system', id: 'sys-4', parentId: null, content: '', ts: baseTs - 29_999 },
    { type: 'message', id: 'u-4', parentId: 'sys-4', role: 'user', content: 'Quick untitled scratchpad note.', ts: baseTs - 29_900 },
    {
      type: 'message',
      id: 'a-4',
      parentId: 'u-4',
      role: 'assistant',
      model: 'google/gemini-3-flash-preview',
      status: 'complete',
      content: 'Ready whenever you want to rename this conversation in the left sidebar.',
      ts: baseTs - 29_800,
    },
  ]

  // 5. Deep multi-level branching tree (tests horizontal scroll and nested --extra-cols packing).
  const deepEntries: SessionEntry[] = [
    { v: 2, type: 'session', id: FIXTURE_IDS.deepBranches, createdAt: baseTs - 40_000 },
    { type: 'system', id: 'sys-5', parentId: null, content: 'Compare approaches concisely.', ts: baseTs - 39_999 },
    { type: 'summary', summary: 'Deep 4-column branch layout test', ts: baseTs - 39_998 },
    { type: 'message', id: 'd-u1', parentId: 'sys-5', role: 'user', content: 'Pick a state strategy for streaming chat.', ts: baseTs - 39_900 },
    { type: 'message', id: 'd-a1', parentId: 'd-u1', role: 'assistant', model: 'openai/gpt-5.2-chat', status: 'complete', content: 'Option A: Split topology store and rAF-batched content map.', ts: baseTs - 39_800 },
    { type: 'message', id: 'd-a2', parentId: 'd-u1', role: 'assistant', model: 'anthropic/claude-sonnet-4.5', status: 'complete', content: 'Option B: Normalized entity store with selector hooks.', ts: baseTs - 39_790 },
    { type: 'message', id: 'd-u2', parentId: 'd-a1', role: 'user', content: 'Compare rAF batching vs 50ms throttle.', ts: baseTs - 39_700 },
    { type: 'message', id: 'd-a3', parentId: 'd-u2', role: 'assistant', model: 'openai/gpt-5.2-chat', status: 'complete', content: 'rAF aligns directly with display vsync and avoids wasted intermediate renders.', ts: baseTs - 39_600 },
    { type: 'message', id: 'd-a4', parentId: 'd-u2', role: 'assistant', model: 'google/gemini-3-flash-preview', status: 'complete', content: 'A 50ms throttle reduces Markdown re-parsing CPU on very long responses.', ts: baseTs - 39_590 },
    { type: 'message', id: 'd-u3', parentId: 'd-a2', role: 'user', content: 'Does Option B avoid re-computing column spans?', ts: baseTs - 39_500 },
    { type: 'message', id: 'd-a5', parentId: 'd-u3', role: 'assistant', model: 'anthropic/claude-sonnet-4.5', status: 'complete', content: 'Yes, as long as span calculation only subscribes to structural parent/child edges.', ts: baseTs - 39_400 },
  ]

  return [
    { id: FIXTURE_IDS.showcase, entries: showcaseEntries },
    { id: FIXTURE_IDS.longTypography, entries: longTypographyEntries },
    { id: FIXTURE_IDS.emptyPersisted, entries: emptyPersistedEntries },
    { id: FIXTURE_IDS.untitled, entries: untitledEntries },
    { id: FIXTURE_IDS.deepBranches, entries: deepEntries },
  ]
}

export async function seedMockData(targetDataDir: string): Promise<void> {
  const resolved = path.resolve(targetDataDir)
  await fsp.rm(resolved, { recursive: true, force: true })
  await mkdirp(sessionsDir(resolved))
  await mkdirp(modelsDir(resolved))

  const now = Date.now()
  const sessions = buildFixtureSessions(now)
  for (const session of sessions) {
    await appendJsonlLines(sessionFilePath(resolved, session.id), session.entries)
  }

  await atomicWriteJson(modelConfigPath(resolved), {
    schemaVersion: 1,
    enabledIds: [
      'openai/gpt-5.2-chat',
      'anthropic/claude-sonnet-4.5',
      'google/gemini-3-flash-preview',
    ],
    defaultId: 'openai/gpt-5.2-chat',
    updatedAtMs: now,
  })

  await atomicWriteJson(openrouterCatalogPath(resolved), {
    schemaVersion: 1,
    fetchedAtMs: now,
    models: MOCK_CATALOG,
  })
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]).endsWith(path.join('seed-mock-data.ts')) ||
  (process.argv[1] && path.resolve(process.argv[1]).endsWith(path.join('seed-mock-data.js')))

if (isMain) {
  const targetDir = process.env.TREECHAT_DATA_DIR || path.resolve(process.cwd(), '.test-instance-data')
  seedMockData(targetDir)
    .then(() => {
      console.log(`[seed] populated curated test fixtures in ${path.resolve(targetDir)}`)
    })
    .catch((err) => {
      console.error('[seed] failed:', err)
      process.exit(1)
    })
}
