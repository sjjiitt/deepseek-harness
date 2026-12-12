/** Content-addressed workspace files; existing bytes are never replaced. */
import { createHash, randomUUID } from 'node:crypto'
import { link, lstat, mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import type { Branded } from '@deepseek-ai/dsh-brand'

/** Digest used to address immutable context and model records. */
export type SnapshotId = Branded<'SatelliteSnapshotId'>

/** Hash the exact UTF-8 bytes used for persistence. @param text - File content. @returns SHA-256 hex digest. */
export function digest(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}

/** Resolve the private storage directory and reject junctions. @param root - Existing absolute workspace. @returns Real storage path. */
export async function storageDirectory(root: string): Promise<string> {
  if (!isAbsolute(root)) throw new Error('Workspace must be an absolute path')
  const workspace = await realpath(root)
  const directory = join(workspace, '.satellite-sysml')
  try { await mkdir(directory) } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error
  }
  const stat = await lstat(directory)
  if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('Storage must be a directory, not a link')
  return directory
}

/** Read a bounded regular file without following a final link. @param path - Exact path. @param maxBytes - Byte bound. @param signal - Cancellation. @returns UTF-8 bytes decoded as text. */
export async function readBounded(path: string, maxBytes: number, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted()
  const stat = await lstat(path)
  if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('Snapshot must be a regular file, not a link')
  if (stat.size > maxBytes) throw new Error('Snapshot exceeds configured byte limit')
  const text = await readFile(path, { encoding: 'utf8', signal })
  if (Buffer.byteLength(text) > maxBytes) throw new Error('Snapshot exceeds configured byte limit')
  return text
}

/** Publish complete bytes with an exclusive hard link; retain staging files for recovery. @param path - Owned output path. @param text - Content. @param maxBytes - Byte bound. @param signal - Cancellation. */
export async function writeExclusive(path: string, text: string, maxBytes: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted()
  if (Buffer.byteLength(text) > maxBytes) throw new Error('Content exceeds configured byte limit')
  const staged = `${path}.pending-${randomUUID()}`
  await writeFile(staged, text, { flag: 'wx', signal })
  signal.throwIfAborted()
  try { await link(staged, path) } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error
    if (await readBounded(path, maxBytes, signal) !== text) throw new Error('Existing file differs; refusing overwrite')
  }
}

/** Validate a content-addressed reference before using it as a filename. @param value - Tool input. @returns Validated digest. */
export function reference(value: string): SnapshotId {
  if (!/^[a-f0-9]{64}$/.test(value)) throw new Error('Invalid snapshot reference')
  return value as SnapshotId
}

/** Read and verify an immutable JSON snapshot. @param root - Workspace. @param id - Digest. @param maxBytes - Bound. @param signal - Cancellation. @returns Untrusted decoded JSON for schema validation. */
export async function readSnapshot(root: string, id: string, maxBytes: number, signal: AbortSignal): Promise<unknown> {
  reference(id)
  const text = await readBounded(join(await storageDirectory(root), `${id}.json`), maxBytes, signal)
  if (digest(text) !== id) throw new Error('Snapshot digest mismatch; data was changed')
  return JSON.parse(text)
}

/** Persist an immutable JSON snapshot. @param root - Workspace. @param value - JSON-compatible data. @param maxBytes - Bound. @param signal - Cancellation. @returns Content digest. */
export async function saveSnapshot(root: string, value: object, maxBytes: number, signal: AbortSignal): Promise<SnapshotId> {
  signal.throwIfAborted()
  const text = JSON.stringify(value, null, 2) + '\n'
  const id = reference(digest(text))
  await writeExclusive(join(await storageDirectory(root), `${id}.json`), text, maxBytes, signal)
  return id
}
