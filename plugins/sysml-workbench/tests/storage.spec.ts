import * as fs from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, expect, it, vi } from 'vitest'
import { writeExclusive } from '../src/storage.ts'

vi.mock('node:fs/promises', async (original: () => Promise<typeof import('node:fs/promises')>) => {
  const actual = await original()
  return { ...actual, writeFile: vi.fn(actual.writeFile) }
})
afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks() })

it('keeps an interrupted staging write from poisoning the final content address', async () => {
  const base = fileURLToPath(new URL('../.test-data/', import.meta.url))
  await fs.mkdir(base, { recursive: true })
  const directory = await fs.mkdtemp(join(base, 'atomic-'))
  const path = join(directory, 'snapshot.json')
  const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
  vi.mocked(fs.writeFile).mockImplementationOnce(async (target: Parameters<typeof fs.writeFile>[0]) => {
    await actual.writeFile(target, 'partial', { flag: 'wx' })
    throw new Error('simulated write interruption')
  })
  const signal = new AbortController().signal
  await expect(writeExclusive(path, 'complete', 100, signal)).rejects.toThrow('interruption')
  await expect(fs.stat(path)).rejects.toMatchObject({ code: 'ENOENT' })
  await writeExclusive(path, 'complete', 100, signal)
  expect(await fs.readFile(path, 'utf8')).toBe('complete')
  await Promise.all([writeExclusive(path, 'complete', 100, signal), writeExclusive(path, 'complete', 100, signal)])
  await expect(writeExclusive(path, 'different', 100, signal)).rejects.toThrow('refusing overwrite')
  expect(await fs.readFile(path, 'utf8')).toBe('complete')
})
