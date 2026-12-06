export class Mutex {
  private locked = false
  private waiters: Array<() => void> = []

  async runExclusive<T>(fn: () => Promise<T>): Promise<T> {
    await this.lock()
    try {
      return await fn()
    } finally {
      this.unlock()
    }
  }

  private lock(): Promise<void> {
    if (!this.locked) {
      this.locked = true
      return Promise.resolve()
    }
    return new Promise((resolve) => {
      this.waiters.push(resolve)
    })
  }

  private unlock(): void {
    const next = this.waiters.shift()
    if (next) {
      next()
      return
    }
    this.locked = false
  }
}

type KeyedEntry = {
  mutex: Mutex
  refs: number
}

/**
 * Per-key mutex map that removes entries as soon as no callers are waiting,
 * preventing unbounded memory growth over the server's lifetime.
 */
export class MutexMap<Key> {
  private readonly map = new Map<Key, KeyedEntry>()

  async runExclusive<T>(key: Key, fn: () => Promise<T>): Promise<T> {
    let entry = this.map.get(key)
    if (!entry) {
      entry = { mutex: new Mutex(), refs: 0 }
      this.map.set(key, entry)
    }
    entry.refs++
    try {
      return await entry.mutex.runExclusive(fn)
    } finally {
      entry.refs--
      if (entry.refs === 0 && this.map.get(key) === entry) {
        this.map.delete(key)
      }
    }
  }

  get size(): number {
    return this.map.size
  }
}
