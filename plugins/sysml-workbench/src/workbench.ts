/** Workspace-scoped modeling operations shared by DSH tools and acceptance checks. */
import { join } from 'node:path'
import { lstat, opendir } from 'node:fs/promises'
import { z } from 'zod'
import { compileModel, knowledgeSchema, modelSchema, ontologySchema, retrieve, validateModel } from './domain.ts'
import { validateSyntax } from './parser.ts'
import { digest, readSnapshot, reference, saveSnapshot, storageDirectory, writeExclusive } from './storage.ts'

/** All acquisition and process bounds are supplied by plugin configuration. */
export interface WorkbenchOptions {
  parserCli: string
  parserTimeoutMs: number
  maxBytes: number
  maxNodes: number
  maxEdges: number
  maxElements: number
}

const contextSchema = z.strictObject({ format: z.literal(1), kind: z.literal('context'), ontology: ontologySchema, knowledge: knowledgeSchema })
const revisionSchema = z.strictObject({ format: z.literal(1), kind: z.literal('revision'), contextId: z.string(), model: modelSchema, source: z.string(), sha256: z.string() })
const snapshotSchema = z.discriminatedUnion('kind', [contextSchema, revisionSchema])

/** Owns no global active model; every operation identifies its immutable context or revision. */
export class Workbench {
  constructor(private readonly options: WorkbenchOptions) {}

  /** Import a selected ontology and graph. @param root - Workspace. @param ontology - Untrusted ontology JSON. @param knowledge - Untrusted graph JSON. @param signal - Cancellation. @returns Immutable context reference. */
  async importContext(root: string, ontology: unknown, knowledge: unknown, signal: AbortSignal) {
    signal.throwIfAborted()
    const context = contextSchema.parse({ format: 1, kind: 'context', ontology, knowledge })
    this.checkGraphBounds(context)
    const contextId = await saveSnapshot(root, context, this.options.maxBytes, signal)
    return { contextId, ontologyId: context.ontology.id, ontologyVersion: context.ontology.version, nodeCount: context.knowledge.nodes.length, edgeCount: context.knowledge.edges.length }
  }

  /** Retrieve evidence and generation instructions. @param root - Workspace. @param contextId - Context digest. @param query - Natural language query. @param limit - Total result nodes. @param hops - Expansion depth. @param signal - Cancellation. @returns Ontology, input schema and graph paths. */
  async context(root: string, contextId: string, query: string, limit: number, hops: number, signal: AbortSignal) {
    const context = await this.loadContext(root, contextId, signal)
    return { contextId, ontology: context.ontology, modelSchema: z.json().parse(z.toJSONSchema(modelSchema)), retrieval: { ...retrieve(context.knowledge, query, { limit, hops }) } }
  }

  /** Read exact evidence references from their immutable context without text search.
   * @param root - Configured workspace.
   * @param contextId - Context digest containing the cited nodes.
   * @param nodeIds - Requested node identifiers; duplicates count toward the acquisition limit.
   * @param limit - Maximum requested identifiers, supplied by configuration.
   * @param signal - Cancellation.
   * @returns Nodes in request order, connecting edges, and identifiers absent from this context.
   */
  async evidence(root: string, contextId: string, nodeIds: string[], limit: number, signal: AbortSignal) {
    signal.throwIfAborted()
    if (!Number.isSafeInteger(limit) || limit < 1 || nodeIds.length > limit) throw new Error('Evidence request exceeds the configured retrievalLimit')
    const context = await this.loadContext(root, contextId, signal)
    const requested = [...new Set(nodeIds)]
    const lookup = new Map(context.knowledge.nodes.map(node => [node.id, node]))
    const nodes = requested.flatMap(id => { const node = lookup.get(id); return node ? [node] : [] })
    const found = new Set(nodes.map(node => node.id))
    const edges = context.knowledge.edges.filter(edge => found.has(edge.source) && found.has(edge.target))
    return { contextId, requested, nodes, edges, missing: requested.filter(id => !lookup.has(id)) }
  }

  /** Restore an imported context before any model revision exists.
   * @param root - Configured workspace.
   * @param contextId - Immutable context digest.
   * @param signal - Cancellation.
   * @returns The verified context reference and its ontology.
   */
  async inspectContext(root: string, contextId: string, signal: AbortSignal) {
    const context = await this.loadContext(root, contextId, signal)
    return { contextId, ontology: context.ontology }
  }

  /** Compile and retain a model proposed by the conversation model. @param root - Workspace. @param contextId - Selected evidence snapshot. @param input - Proposed model JSON. @param signal - Cancellation. @returns Draft text and separate validation reports. */
  async generate(root: string, contextId: string, input: unknown, signal: AbortSignal) {
    const context = await this.loadContext(root, contextId, signal)
    const model = modelSchema.parse(input)
    if (model.elements.length > this.options.maxElements || model.relations.length > this.options.maxEdges) throw new Error('Model exceeds configured element or relation limit')
    const source = compileModel(model, context.ontology)
    const revision = { format: 1, kind: 'revision', contextId, model, source, sha256: digest(source) }
    const revisionId = await saveSnapshot(root, revision, this.options.maxBytes, signal)
    return this.validate(root, revisionId, signal)
  }

  /** Read and revalidate the exact stored revision. @param root - Workspace. @param revisionId - Revision digest. @param signal - Cancellation. @returns Current parser and ontology findings. */
  async read(root: string, revisionId: string, signal: AbortSignal) {
    return this.validate(root, revisionId, signal)
  }

  /** Read editable model data with its original ontology and freshly validated text.
   * @param root - Configured workspace.
   * @param revisionId - Revision digest.
   * @param signal - Cancellation.
   * @param checked - Validation produced by the immediately preceding generation operation.
   * @returns Model data and the exact revision's validation result.
   */
  async inspect(root: string, revisionId: string, signal: AbortSignal, checked?: Awaited<ReturnType<Workbench['validate']>>) {
    const revision = revisionSchema.parse(await readSnapshot(root, revisionId, this.options.maxBytes, signal))
    const context = await this.loadContext(root, revision.contextId, signal)
    if (checked !== undefined && checked.revisionId !== revisionId) throw new Error('Validation belongs to a different revision')
    const result = checked ?? await this.validate(root, revisionId, signal)
    return { ...result, model: revision.model, ontology: context.ontology }
  }

  /** List recent immutable records without starting parser processes.
   * @param root - Configured workspace.
   * @param limit - Maximum contexts and revisions returned separately.
   * @param scanLimit - Maximum directory entries examined, including retained staging files.
   * @param signal - Cancellation.
   * @returns Recent record summaries and whether either list was truncated.
   */
  async history(root: string, limit: number, scanLimit: number, signal: AbortSignal) {
    if (!Number.isSafeInteger(limit) || limit < 1 || !Number.isSafeInteger(scanLimit) || scanLimit < limit) throw new Error('History bounds must be positive and scanLimit must cover limit')
    const directory = await storageDirectory(root)
    const contexts: Array<{ id: string; name: string; modified: number }> = []
    const revisions: Array<{ id: string; name: string; modified: number }> = []
    let scanned = 0
    for await (const entry of await opendir(directory)) {
      signal.throwIfAborted()
      if (++scanned > scanLimit) throw new Error('History scan exceeds the configured uiScanLimit; increase it to inspect this workspace')
      if (!/^[a-f0-9]{64}\.json$/.test(entry.name)) continue
      const id = entry.name.slice(0, -5)
      const record = snapshotSchema.parse(await readSnapshot(root, id, this.options.maxBytes, signal))
      const modified = (await lstat(join(directory, entry.name))).mtimeMs
      if (record.kind === 'context') {
        this.checkGraphBounds(record)
        contexts.push({ id, name: `${record.ontology.id} · ${record.ontology.version}`, modified })
      } else {
        reference(record.contextId)
        reference(record.sha256)
        const context = await this.loadContext(root, record.contextId, signal)
        if (compileModel(record.model, context.ontology) !== record.source || digest(record.source) !== record.sha256) throw new Error(`Revision source digest mismatch: ${id}`)
        revisions.push({ id, name: record.model.name, modified })
      }
    }
    const latest = (items: typeof revisions) => items.sort((a, b) => b.modified - a.modified || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).slice(0, limit).map(({ id, name }) => ({ id, name }))
    return { contexts: latest(contexts), revisions: latest(revisions), truncated: contexts.length > limit || revisions.length > limit }
  }

  /** Recompute checks; stored pass flags are never trusted. @param root - Workspace. @param revisionId - Revision digest. @param signal - Cancellation. @returns Source and fresh validation. */
  async validate(root: string, revisionId: string, signal: AbortSignal) {
    const revision = revisionSchema.parse(await readSnapshot(root, revisionId, this.options.maxBytes, signal))
    const context = await this.loadContext(root, revision.contextId, signal)
    const source = compileModel(revision.model, context.ontology)
    if (source !== revision.source || digest(source) !== revision.sha256) throw new Error('Revision source digest does not match its model')
    const path = join(await storageDirectory(root), `${revision.sha256}.sysml`)
    await writeExclusive(path, source, this.options.maxBytes, signal)
    const ontology = validateModel(revision.model, context.ontology, context.knowledge)
    const syntax = await validateSyntax(path, { cli: this.options.parserCli, timeoutMs: this.options.parserTimeoutMs, maxBytes: this.options.maxBytes, expectedSha256: revision.sha256 }, signal)
    return { revisionId, contextId: revision.contextId, sha256: revision.sha256, source, validation: { ontology, syntax } }
  }

  /** Export only a freshly validated model without replacing existing files. @param root - Workspace. @param revisionId - Revision digest. @param signal - Cancellation. @returns Export path, digest and checks. */
  async export(root: string, revisionId: string, signal: AbortSignal) {
    reference(revisionId)
    const result = await this.validate(root, revisionId, signal)
    if (result.validation.ontology.status !== 'passed' || result.validation.syntax.status !== 'passed') throw new Error('Export blocked by validation; resolve ontology and parser diagnostics before retrying')
    const path = join(await storageDirectory(root), `export-${revisionId}.sysml`)
    await writeExclusive(path, result.source, this.options.maxBytes, signal)
    return { revisionId, path, sha256: result.sha256, validation: result.validation }
  }

  private async loadContext(root: string, contextId: string, signal: AbortSignal) {
    const context = contextSchema.parse(await readSnapshot(root, contextId, this.options.maxBytes, signal))
    this.checkGraphBounds(context)
    return context
  }

  private checkGraphBounds(context: z.infer<typeof contextSchema>) {
    if (context.knowledge.nodes.length > this.options.maxNodes || context.knowledge.edges.length > this.options.maxEdges) throw new Error('Graph exceeds configured node or edge limit')
  }
}
