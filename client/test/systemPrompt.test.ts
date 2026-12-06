import { describe, expect, it } from 'vitest'

import { systemPromptForNewConversation } from '../src/systemPrompt'

class MemoryStorage implements Storage {
  private data = new Map<string, string>()
  get length() {
    return this.data.size
  }
  key(index: number) {
    return [...this.data.keys()][index] ?? null
  }
  getItem(key: string) {
    return this.data.has(key) ? this.data.get(key)! : null
  }
  setItem(key: string, value: string) {
    this.data.set(key, String(value))
  }
  removeItem(key: string) {
    this.data.delete(key)
  }
  clear() {
    this.data.clear()
  }
}

describe('system prompt defaults', () => {
  it('uses saved default system prompt even when empty', () => {
    const storage = new MemoryStorage()
    storage.setItem('treechat-default-system-prompt', '')
    expect(systemPromptForNewConversation(storage)).toBe('')
  })
})
