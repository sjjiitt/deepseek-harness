import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import type { PeerId, Principal, RemoteInvocation } from '@deepseek-ai/dsh-typert-protocol'
import { describe, expect, it } from 'vitest'
import { SatelliteSysmlService, type UiServiceOptions } from '../src/ui-service.ts'
import { uiResultSchema, type ExecuteResult } from '../src/ui-protocol.ts'
import ontologyExample from '../examples/ontology.json' with { type: 'json' }
import knowledgeExample from '../examples/knowledge.json' with { type: 'json' }

const signal = new AbortController().signal
const base = fileURLToPath(new URL('../.test-data/', import.meta.url))
const settings = {
  parserCli: '', parserTimeoutMs: 30_000, maxBytes: 1_000_000,
  maxNodes: 1000, maxEdges: 5000, maxElements: 1000,
  retrievalLimit: 20, retrievalHops: 2, uiHistoryLimit: 50, uiScanLimit: 5000,
}

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface PrincipalMap {
    'satellite-ui-test-guest': { readonly kind: 'satellite-ui-test-guest' }
  }
}

function invocation(ctx: Context, principal: Principal): RemoteInvocation {
  return {
    request: { namespace: 'satelliteSysml', method: 'execute', args: { request: { op: 'state' } } },
    service: 'satelliteSysml', signal,
    peer: { id: 'satellite-ui-test' as PeerId, ctx, principal, signal, interactions: 'none', dispose: async () => { await ctx.fiber.dispose() } },
    async *uplink<In>(): AsyncIterable<In> {},
  }
}

async function setup(overrides: Partial<UiServiceOptions> = {}) {
  await mkdir(base, { recursive: true })
  const workspaceRoot = await mkdtemp(join(base, 'ui-service-'))
  const ctx = new Context()
  const options = { ...settings, workspaceRoot, ...overrides }
  const service = new SatelliteSysmlService(ctx, options)
  return { ctx, options, service, workspaceRoot }
}

function revision(result: ExecuteResult) {
  if (result.kind !== 'revision') throw new Error('Expected a revision response')
  return result
}

describe('satellite workbench Remote operations', () => {
  it('reads exact cited IDs in request order and reports absent IDs without text search', async () => {
    const { ctx, service } = await setup()
    try {
      const knowledge = structuredClone(knowledgeExample)
      knowledge.nodes[0]!.id = 'opaque-evidence-id'
      knowledge.edges = []
      const imported = await service.execute({ op: 'import', ontology: ontologyExample, knowledge }, signal)
      if (imported.kind !== 'context') throw new Error('Expected context response')
      const requested = [knowledge.nodes[1]!.id, 'opaque-evidence-id', 'absent-reference', 'opaque-evidence-id']
      const result = await service.execute({ op: 'evidence', contextId: imported.contextId, nodeIds: requested }, signal)
      expect(uiResultSchema.parse(result)).toEqual(result)
      expect(result).toMatchObject({ kind: 'evidence', contextId: imported.contextId, requested: requested.slice(0, 3), missing: ['absent-reference'], edges: [] })
      if (result.kind !== 'evidence') throw new Error('Expected evidence response')
      expect(result.nodes).toEqual([knowledge.nodes[1], knowledge.nodes[0]])
      expect(result.nodes[1]!.text).not.toContain('opaque-evidence-id')
    } finally { await ctx.fiber.dispose() }
  })

  it('bounds exact evidence requests before context acquisition and keeps contexts distinct', async () => {
    const { ctx, service } = await setup({ retrievalLimit: 2 })
    try {
      await expect(service.execute({ op: 'evidence', contextId: 'a'.repeat(64), nodeIds: ['same', 'same', 'same'] }, signal)).rejects.toThrow(/retrievalLimit/)
      await expect(service.execute({ op: 'evidence', contextId: 'a'.repeat(64), nodeIds: [] }, signal)).rejects.toThrow()
      await expect(service.execute({ op: 'evidence', contextId: '../outside', nodeIds: ['a'] }, signal)).rejects.toThrow()
      const imported = await service.execute({ op: 'import', ontology: ontologyExample, knowledge: knowledgeExample }, signal)
      const empty = await service.execute({ op: 'import', ontology: ontologyExample, knowledge: { nodes: [], edges: [] } }, signal)
      if (imported.kind !== 'context' || empty.kind !== 'context') throw new Error('Expected context responses')
      const id = knowledgeExample.nodes[0]!.id
      const found = await service.execute({ op: 'evidence', contextId: imported.contextId, nodeIds: [id] }, signal)
      const missing = await service.execute({ op: 'evidence', contextId: empty.contextId, nodeIds: [id] }, signal)
      expect(found.kind === 'evidence' && found.nodes[0]?.id).toBe(id)
      expect(missing).toMatchObject({ kind: 'evidence', nodes: [], missing: [id], contextId: empty.contextId })
    } finally { await ctx.fiber.dispose() }
  })

  it('returns only graph edges between the requested evidence nodes', async () => {
    const { ctx, service } = await setup()
    try {
      const imported = await service.execute({ op: 'import', ontology: ontologyExample, knowledge: knowledgeExample }, signal)
      if (imported.kind !== 'context') throw new Error('Expected context response')
      const edge = knowledgeExample.edges[0]!
      const result = await service.execute({ op: 'evidence', contextId: imported.contextId, nodeIds: [edge.source, edge.target] }, signal)
      if (result.kind !== 'evidence') throw new Error('Expected evidence response')
      expect(result.nodes.map(node => node.id)).toEqual([edge.source, edge.target])
      expect(result.edges).toContainEqual(edge)
      expect(result.edges.every(item => [edge.source, edge.target].includes(item.source) && [edge.source, edge.target].includes(item.target))).toBe(true)
      expect(result.missing).toEqual([])
    } finally { await ctx.fiber.dispose() }
  })

  it('recovers an imported context without requiring a generated model', async () => {
    const { ctx, options, service } = await setup()
    const recoveredRoot = new Context()
    try {
      const imported = await service.execute({ op: 'import', ontology: ontologyExample, knowledge: knowledgeExample }, signal)
      if (imported.kind !== 'context') throw new Error('Expected context response')
      const recovered = new SatelliteSysmlService(recoveredRoot, options)
      const state = await recovered.execute({ op: 'state' }, signal)
      expect(state).toMatchObject({ kind: 'state', revisions: [], contexts: [{ id: imported.contextId }] })
      const restored = await recovered.execute({ op: 'openContext', contextId: imported.contextId }, signal)
      expect(uiResultSchema.parse(restored)).toEqual(imported)
      const searched = await recovered.execute({ op: 'search', contextId: imported.contextId, query: '链路' }, signal)
      expect(searched.kind === 'search' && searched.retrieval.nodes.length).toBeGreaterThan(0)
      await expect(recovered.execute({ op: 'openContext', contextId: '../outside' }, signal)).rejects.toThrow()
    } finally { await ctx.fiber.dispose(); await recoveredRoot.fiber.dispose() }
  })

  it('uses the invocation principal and denies non-owner calls even to a fixed workspace', async () => {
    const { ctx, options } = await setup()
    const guestRoot = new Context()
    const ownerRoot = new Context()
    try {
      const guest = new SatelliteSysmlService(guestRoot.extend({ invocation: invocation(guestRoot, { kind: 'satellite-ui-test-guest' }) }), options)
      await expect(guest.execute({ op: 'state' }, signal)).rejects.toThrow(/Host owner/)
      const owner = new SatelliteSysmlService(ownerRoot.extend({ invocation: invocation(ownerRoot, { kind: 'owner' }) }), options)
      expect(await owner.execute({ op: 'state' }, signal)).toMatchObject({ kind: 'state', revisions: [] })
    } finally { await ctx.fiber.dispose(); await guestRoot.fiber.dispose(); await ownerRoot.fiber.dispose() }
  })

  it('loads a real example, recovers its revision after remount, and retrieves source-labelled evidence', async () => {
    const { service, options, ctx } = await setup()
    try {
      const original = revision(await service.execute({ op: 'example' }, signal))
      expect(uiResultSchema.parse(original)).toEqual(original)
      expect(original.model.elements).toHaveLength(8)
      expect(original.validation.ontology.status).toBe('passed')
      expect(original.validation.syntax.status).toBe('unavailable')
      const remounted = new SatelliteSysmlService(new Context(), options)
      const state = await remounted.execute({ op: 'state' }, signal)
      expect(state).toMatchObject({ kind: 'state', revisions: [{ id: original.revisionId, name: original.model.name }], truncated: false })
      const read = revision(await remounted.execute({ op: 'read', revisionId: original.revisionId }, signal))
      expect(read.source).toBe(original.source)
      expect(read.model).toEqual(original.model)
      const searched = await service.execute({ op: 'search', contextId: original.contextId, query: '链路' }, signal)
      expect(uiResultSchema.parse(searched)).toEqual(searched)
      if (searched.kind !== 'search') throw new Error('Expected search result')
      expect(searched.retrieval.nodes.length).toBeGreaterThan(0)
      expect(searched.retrieval.nodes.every(node => node.source.length > 0)).toBe(true)
    } finally { await ctx.fiber.dispose() }
  })

  it('rejects arbitrary workspace overrides, malformed references, oversized requests and missing configuration', async () => {
    const { service, ctx } = await setup()
    try {
      await expect(service.execute({ op: 'state', workspaceRoot: 'C:/' }, signal)).rejects.toThrow()
      await expect(service.execute({ op: 'read', revisionId: '../outside' }, signal)).rejects.toThrow()
      await expect(service.execute({ op: 'state', text: 'a'.repeat(settings.maxBytes) }, signal)).rejects.toThrow(/byte limit/)
      const unconfigured = new SatelliteSysmlService(new Context(), { ...settings, workspaceRoot: '' })
      await expect(unconfigured.execute({ op: 'state' }, signal)).rejects.toThrow(/workspaceRoot/)
      const cancelled = new AbortController()
      cancelled.abort()
      await expect(service.execute({ op: 'example' }, cancelled.signal)).rejects.toThrow()
    } finally { await ctx.fiber.dispose() }
  })

  it('retains earlier revisions when editing a model and blocks invalid exports', async () => {
    const { service, ctx } = await setup()
    try {
      const original = revision(await service.execute({ op: 'example' }, signal))
      const model = structuredClone(original.model)
      const requirement = model.elements.find(element => element.kind === 'requirement')!
      requirement.evidence = []
      const changed = revision(await service.execute({ op: 'generate', contextId: original.contextId, model }, signal))
      expect(changed.revisionId).not.toBe(original.revisionId)
      expect(changed.validation.ontology).toMatchObject({ status: 'failed', violations: expect.arrayContaining([expect.objectContaining({ ruleId: 'requirement-evidence' })]) })
      await expect(service.execute({ op: 'export', revisionId: changed.revisionId }, signal)).rejects.toThrow(/validation/)
      await expect(service.execute({ op: 'export', revisionId: original.revisionId }, signal)).rejects.toThrow(/validation/)
      expect(revision(await service.execute({ op: 'read', revisionId: original.revisionId }, signal)).model).toEqual(original.model)
      const state = await service.execute({ op: 'state' }, signal)
      expect(state.kind === 'state' && state.revisions.length).toBe(2)
    } finally { await ctx.fiber.dispose() }
  })

  it('reports corrupted immutable records instead of silently omitting them', async () => {
    const { service, workspaceRoot, ctx } = await setup()
    try {
      const original = revision(await service.execute({ op: 'example' }, signal))
      await writeFile(join(workspaceRoot, '.satellite-sysml', `${original.revisionId}.json`), '{}')
      await expect(service.execute({ op: 'state' }, signal)).rejects.toThrow(/digest/)
      await expect(service.execute({ op: 'read', revisionId: original.revisionId }, signal)).rejects.toThrow(/digest/)
    } finally { await ctx.fiber.dispose() }
  })

  it('bounds history results and directory work while retaining staging files', async () => {
    const { service, ctx, options } = await setup({ uiHistoryLimit: 1 })
    try {
      const original = revision(await service.execute({ op: 'example' }, signal))
      const model = { ...original.model, name: 'AnotherSatelliteNetwork' }
      await service.execute({ op: 'generate', contextId: original.contextId, model }, signal)
      const state = await service.execute({ op: 'state' }, signal)
      expect(state).toMatchObject({ kind: 'state', truncated: true, revisions: [expect.any(Object)] })
      const bounded = new SatelliteSysmlService(new Context(), { ...options, uiScanLimit: 1 })
      await expect(bounded.execute({ op: 'state' }, signal)).rejects.toThrow(/uiScanLimit/)
    } finally { await ctx.fiber.dispose() }
  })
})
