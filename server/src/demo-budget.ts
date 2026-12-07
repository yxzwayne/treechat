import { HttpError } from './errors.js'

const DAY_MS = 86_400_000
const MINUTE_MS = 60_000

const VISITOR_DAILY_LIMIT = 4
const ADDRESS_DAILY_LIMIT = 12
const DEMO_DAILY_LIMIT = 40
const DEMO_MINUTE_LIMIT = 16

export type DemoVisitor = { id: string; address: string }

export class DemoBudget {
  private day = -1
  private dailyAttempts = 0
  private readonly visitors = new Map<string, number>()
  private readonly addresses = new Map<string, number>()
  private recentAttempts: number[] = []

  check(visitor: DemoVisitor, attempts = 1, now = Date.now()): void {
    const day = Math.floor(now / DAY_MS)
    if (day !== this.day) {
      this.day = day
      this.dailyAttempts = 0
      this.visitors.clear()
      this.addresses.clear()
    }
    this.recentAttempts = this.recentAttempts.filter(at => at > now - MINUTE_MS)

    if (this.dailyAttempts + attempts > DEMO_DAILY_LIMIT) {
      throw new HttpError(429, 'The demo has used its live replies for today. The example chats are still available.')
    }
    if ((this.visitors.get(visitor.id) ?? 0) + attempts > VISITOR_DAILY_LIMIT ||
        (this.addresses.get(visitor.address) ?? 0) + attempts > ADDRESS_DAILY_LIMIT) {
      throw new HttpError(429, 'You have reached the demo’s daily live-reply limit. You can still explore the examples.')
    }
    if (this.recentAttempts.length + attempts > DEMO_MINUTE_LIMIT) {
      throw new HttpError(429, 'The demo is busy. Try another live reply in a minute.')
    }
  }

  take(visitor: DemoVisitor): void {
    const now = Date.now()
    this.check(visitor, 1, now)
    this.dailyAttempts++
    this.visitors.set(visitor.id, (this.visitors.get(visitor.id) ?? 0) + 1)
    this.addresses.set(visitor.address, (this.addresses.get(visitor.address) ?? 0) + 1)
    this.recentAttempts.push(now)
  }
}
