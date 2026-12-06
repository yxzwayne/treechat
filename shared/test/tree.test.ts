import { describe, expect, it } from 'vitest'
import {
  buildContextPath,
  collectSubtreeIds,
  computeSubtreeSpans,
  materializeTree,
  parseJsonlEntries,
  type SessionEntry,
} from '../src/index.js'

function makeSampleEntries(): SessionEntry[] {
  return [
    { v: 2, type: 'session', id: 'conv-1', createdAt: 1000 },
    { type: 'system', id: 'sys', parentId: null, content: 'Be concise.', ts: 1001 },
    { type: 'message', id: 'u1', parentId: 'sys', role: 'user', content: 'Hello', ts: 1002 },
    { type: 'message', id: 'a1', parentId: 'u1', role: 'assistant', content: 'Hi A', model: 'm1', status: 'complete', ts: 1003 },
    { type: 'message', id: 'a2', parentId: 'u1', role: 'assistant', content: 'Hi B', model: 'm2', status: 'complete', ts: 1004 },
    { type: 'message', id: 'u2', parentId: 'a1', role: 'user', content: 'Follow up', ts: 1005 },
    { type: 'message', id: 'a3', parentId: 'u2', role: 'assistant', content: 'Answer 2', model: 'm1', status: 'complete', ts: 1006 },
  ]
}

describe('materializeTree', () => {
  it('builds a branched tree from append-only entries', () => {
    const tree = materializeTree(makeSampleEntries())
    expect(tree.id).toBe('conv-1')
    expect(tree.rootId).toBe('sys')
    expect(tree.nodes.sys.children).toEqual(['u1'])
    expect(tree.nodes.u1.children).toEqual(['a1', 'a2'])
    expect(tree.nodes.a1.children).toEqual(['u2'])
    expect(tree.nodes.u2.children).toEqual(['a3'])
  })

  it('hides tombstoned nodes and all descendants from both nodes and parent children', () => {
    const entries: SessionEntry[] = [
      ...makeSampleEntries(),
      { type: 'delete', targetId: 'a1', ts: 2000 },
    ]
    const tree = materializeTree(entries)
    expect(tree.nodes.a1).toBeUndefined()
    expect(tree.nodes.u2).toBeUndefined()
    expect(tree.nodes.a3).toBeUndefined()
    expect(tree.nodes.u1.children).toEqual(['a2'])
    expect(tree.updatedAt).toBe(2000)
  })

  it('ignores delete tombstones targeting the root system node', () => {
    const entries: SessionEntry[] = [
      ...makeSampleEntries(),
      { type: 'delete', targetId: 'sys', ts: 2000 },
    ]
    const tree = materializeTree(entries)
    expect(tree.nodes.sys).toBeDefined()
    expect(tree.nodes.u1).toBeDefined()
  })

  it('applies system_update and summary without bumping updatedAt on summary', () => {
    const entries: SessionEntry[] = [
      ...makeSampleEntries(),
      { type: 'system_update', targetId: 'sys', content: 'Updated prompt', ts: 1500 },
      { type: 'summary', summary: 'My chat', ts: 9999 },
    ]
    const tree = materializeTree(entries)
    expect(tree.nodes.sys.content).toBe('Updated prompt')
    expect(tree.summary).toBe('My chat')
    expect(tree.updatedAt).toBe(1500)
  })
})

describe('buildContextPath', () => {
  it('returns the exact root-to-node message chain', () => {
    const tree = materializeTree(makeSampleEntries())
    expect(buildContextPath(tree.nodes, 'u2')).toEqual([
      { role: 'system', content: 'Be concise.' },
      { role: 'user', content: 'Hello' },
      { role: 'assistant', content: 'Hi A' },
      { role: 'user', content: 'Follow up' },
    ])
  })

  it('omits an empty system prompt from the LLM context', () => {
    const entries: SessionEntry[] = [
      { v: 2, type: 'session', id: 'conv-2', createdAt: 1000 },
      { type: 'system', id: 'sys', parentId: null, content: '', ts: 1001 },
      { type: 'message', id: 'u1', parentId: 'sys', role: 'user', content: 'Hi', ts: 1002 },
    ]
    const tree = materializeTree(entries)
    expect(buildContextPath(tree.nodes, 'u1')).toEqual([{ role: 'user', content: 'Hi' }])
  })

  it('throws when asked to build context from a tombstoned node', () => {
    const entries: SessionEntry[] = [
      ...makeSampleEntries(),
      { type: 'delete', targetId: 'a1', ts: 2000 },
    ]
    const tree = materializeTree(entries)
    expect(() => buildContextPath(tree.nodes, 'a3')).toThrow()
  })
})

describe('tree helpers & JSONL parsing', () => {
  it('computes subtree column spans accurately', () => {
    const tree = materializeTree(makeSampleEntries())
    const spans = computeSubtreeSpans(tree.nodes, tree.rootId)
    expect(spans.get('sys')).toBe(2)
    expect(spans.get('u1')).toBe(2)
    expect(spans.get('a1')).toBe(1)
    expect(spans.get('a2')).toBe(1)
  })

  it('collects subtree ids', () => {
    const tree = materializeTree(makeSampleEntries())
    expect([...collectSubtreeIds(tree.nodes, 'a1')].sort()).toEqual(['a1', 'a3', 'u2'])
  })

  it('skips malformed JSONL lines while preserving valid entries', () => {
    const raw = [
      JSON.stringify({ v: 2, type: 'session', id: 'c1', createdAt: 1 }),
      '{truncated json',
      JSON.stringify({ type: 'unknown', foo: 'bar' }),
      JSON.stringify({ type: 'system', id: 'sys', parentId: null, content: 'hi', ts: 2 }),
    ].join('\n')
    const { entries, malformedLines } = parseJsonlEntries(raw)
    expect(entries).toHaveLength(2)
    expect(malformedLines).toBe(2)
  })
})
