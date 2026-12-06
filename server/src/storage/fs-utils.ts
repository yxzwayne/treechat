import crypto from 'node:crypto'
import fsp from 'node:fs/promises'
import path from 'node:path'

export async function mkdirp(dirPath: string): Promise<void> {
  await fsp.mkdir(dirPath, { recursive: true })
}

export async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await fsp.stat(targetPath)
    return true
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return false
    throw err
  }
}

export async function readJsonIfExists<T>(filePath: string): Promise<T | null> {
  try {
    const raw = await fsp.readFile(filePath, 'utf8')
    return JSON.parse(raw) as T
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return null
    throw err
  }
}

export async function atomicWriteJson(filePath: string, value: unknown): Promise<void> {
  const dir = path.dirname(filePath)
  await mkdirp(dir)
  const base = path.basename(filePath)
  const tmp = path.join(dir, `.${base}.tmp.${process.pid}.${crypto.randomBytes(6).toString('hex')}`)
  const payload = JSON.stringify(value, null, 2) + '\n'
  await fsp.writeFile(tmp, payload, 'utf8')
  await fsp.rename(tmp, filePath)
}

export async function appendJsonlLines(filePath: string, records: readonly unknown[]): Promise<void> {
  if (records.length === 0) return
  const payload = records.map((r) => JSON.stringify(r)).join('\n') + '\n'
  await fsp.appendFile(filePath, payload, 'utf8')
}
