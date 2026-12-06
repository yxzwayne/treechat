import { HttpError } from '../errors.js'

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/
const NODE_ID_RE = /^[A-Za-z0-9_-]{1,128}$/

export function assertUuid(id: unknown, label: string): string {
  const value = String(id ?? '').trim()
  if (!UUID_RE.test(value)) {
    throw new HttpError(400, `${label} must be a UUID`)
  }
  return value
}

export function assertNodeId(id: unknown, label: string): string {
  const value = String(id ?? '').trim()
  if (!NODE_ID_RE.test(value) && !UUID_RE.test(value)) {
    throw new HttpError(400, `${label} is invalid`)
  }
  return value
}
