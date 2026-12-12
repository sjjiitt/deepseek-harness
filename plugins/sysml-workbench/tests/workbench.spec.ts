import { readFile, mkdtemp, writeFile, mkdir, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { Workbench } from '../src/workbench.ts'

const signal = new AbortController().signal
const base = fileURLToPath(new URL('../.test-data/', import.meta.url))
const options = { parserCli: '', parserTimeoutMs: 30_000, maxBytes: 1_000_000, maxNodes: 1000, maxEdges: 5000, maxElements: 1000 }
async function setup() {
  await mkdir(base, { recursive: true })
  const root = await mkdtemp(join(base, 'workbench-'))
  const load = async (name: string): Promise<unknown> => JSON.parse(await readFile(new URL(`../examples/${name}`, import.meta.url), 'utf8'))
  return { root, workbench: new Workbench(options), ontology: await load('ontology.json'), knowledge: await load('knowledge.json'), model: await load('model.json') }
}

describe('immutable modeling workflow', () => {
  it('retains graph evidence and a draft, and refuses export without a real parser', async () => {
    const { root, workbench, ontology, knowledge, model } = await setup()
    const context = await workbench.importContext(root, ontology, knowledge, signal)
    const retrieved = await workbench.context(root, context.contextId, '链路', 20, 2, signal)
    expect(retrieved.retrieval.nodes.length).toBeGreaterThan(0)
    const draft = await workbench.generate(root, context.contextId, model, signal)
    expect(draft.validation.ontology.status).toBe('passed')
    expect(draft.validation.syntax.status).toBe('unavailable')
    expect((await workbench.read(root, draft.revisionId, signal)).source).toBe(draft.source)
    await expect(workbench.export(root, draft.revisionId, signal)).rejects.toThrow(/validation/i)
  })

  it('rejects changed snapshots and traversal references', async () => {
    const { root, workbench, ontology, knowledge } = await setup()
    const context = await workbench.importContext(root, ontology, knowledge, signal)
    await writeFile(join(root, '.satellite-sysml', `${context.contextId}.json`), '{}')
    await expect(workbench.context(root, context.contextId, 'link', 10, 1, signal)).rejects.toThrow(/digest/i)
    await expect(workbench.read(root, '../outside', signal)).rejects.toThrow(/reference/i)
  })

  it('refuses a linked storage directory and pre-cancelled writes', async () => {
    const { root, workbench, ontology, knowledge } = await setup()
    const other = await mkdtemp(join(base, 'outside-'))
    await symlink(other, join(root, '.satellite-sysml'), 'junction')
    await expect(workbench.importContext(root, ontology, knowledge, signal)).rejects.toThrow(/link/i)
    const controller = new AbortController()
    controller.abort()
    await expect(workbench.importContext(other, ontology, knowledge, controller.signal)).rejects.toThrow()
  })

  it('enforces configured acquisition bounds before persistence', async () => {
    const { root, ontology, knowledge } = await setup()
    const workbench = new Workbench({ ...options, maxNodes: 1 })
    await expect(workbench.importContext(root, ontology, knowledge, signal)).rejects.toThrow(/limit/i)
  })
})
