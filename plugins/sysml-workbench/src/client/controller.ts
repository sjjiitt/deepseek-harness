/** Draft ownership and independent request lifecycles for the modeling workbench. */
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { modelSchema, type Model } from '../domain.ts'
import { uiRequestSchema, type ExecuteRequest, type ExecuteResult } from '../ui-protocol.ts'
import type { ElementPatch, ModelDraft, WorkbenchFace, WorkbenchSelection, WorkbenchState } from './types.ts'

/** Dependencies supplied by the browser plugin registration. */
export interface ControllerOptions {
  execute(request: ExecuteRequest, signal: AbortSignal): Promise<ExecuteResult>
  openDraft(prompt: string, workspace: string, signal: AbortSignal): void | Promise<void>
  failure(message: string): string
  aiPrompt(requirement: string, contextId: string, workspace: string, baseRevisionId: string, selection: string): string
}

type Lane = keyof WorkbenchState['operations']
type RevisionResult = Extract<ExecuteResult, { kind: 'revision' }>
type DocumentView = Pick<WorkbenchState, 'selection'> & Pick<WorkbenchState['view'], 'viewports'>

function documentKey(state: WorkbenchState): string {
  return state.document.context === null ? '' : state.document.context.id + '/' + (state.document.revision?.id ?? '')
}

function draftKey(draft: ModelDraft): string { return draft.contextId + '/' + (draft.baseRevisionId ?? '') }

function emptyOperation(): WorkbenchState['operations']['document'] { return { phase: 'idle', message: null } }

function initialDraft(contextId: string, revisionId: string | null, text: string): ModelDraft {
  return { contextId, baseRevisionId: revisionId, text, baselineText: text, dirty: false, editVersion: 0 }
}

/** Retains drafts per context and base revision for the lifetime of the mounted plugin. */
export class WorkbenchController {
  readonly state = createSnapshotStore<WorkbenchState>({
    document: { workspace: '', context: null, revision: null },
    draft: null, reviewBase: null, selection: { kind: 'none' },
    view: { center: 'structure', inspector: 'properties', viewports: { structure: null, trace: null } },
    catalog: { contexts: [], revisions: [], truncated: false },
    operations: { catalog: emptyOperation(), document: emptyOperation(), validation: emptyOperation(), retrieval: emptyOperation(), evidence: emptyOperation(), assistant: emptyOperation() },
    retrieval: null, evidence: null, prompt: '', exportPath: null,
  })
  private readonly lifetime = new AbortController()
  private readonly requests = new Map<Lane, AbortController>()
  private readonly pending = new Set<Promise<void>>()
  private readonly drafts = new Map<string, ModelDraft>()
  private readonly views = new Map<string, DocumentView>()
  private readonly reviewBases = new Map<string, NonNullable<WorkbenchState['reviewBase']>>()
  private documentEpoch = 0

  constructor(private readonly options: ControllerOptions) {}

  /** Expose data and callbacks without passing the mutable store to React. @returns Page injection members. */
  face(): WorkbenchFace {
    return {
      hooks: { workbench: this.state },
      loadExample: () => { void this.run(() => ({ op: 'example' })) },
      refresh: () => { void this.run(() => ({ op: 'state' })) },
      selectContext: contextId => { void this.run(() => ({ op: 'openContext', contextId })) },
      selectRevision: revisionId => { void this.run(() => ({ op: 'read', revisionId })) },
      generate: () => { void this.run(() => {
        const state = this.state.getSnapshot()
        return uiRequestSchema.parse({ op: 'generate', contextId: state.document.context?.id, model: JSON.parse(state.draft?.text ?? '') })
      }) },
      validate: () => { void this.run(() => ({ op: 'read', revisionId: this.state.getSnapshot().document.revision?.id ?? '' })) },
      exportModel: () => { void this.run(() => ({ op: 'export', revisionId: this.state.getSnapshot().document.revision?.id ?? '' })) },
      search: query => { void this.run(() => ({ op: 'search', contextId: this.state.getSnapshot().document.context?.id ?? '', query })) },
      inspectEvidence: nodeIds => { this.inspectEvidence(nodeIds) },
      importContext: (ontology, knowledge) => { void this.run(() => uiRequestSchema.parse({ op: 'import', ontology: JSON.parse(ontology), knowledge: JSON.parse(knowledge) })) },
      setPrompt: prompt => { this.state.update(state => { state.prompt = prompt }) },
      setModelText: text => { this.setModelText(text) },
      editElement: (id, patch) => { this.editElement(id, patch) },
      selectElement: id => { this.select({ kind: 'element', id }) },
      selectRelation: id => { this.select({ kind: 'relation', id }) },
      clearSelection: () => { this.select({ kind: 'none' }) },
      setCenterView: center => { this.state.update(state => { state.view.center = center }) },
      setInspector: inspector => { this.state.update(state => { state.view.inspector = inspector }) },
      setViewport: (mode, viewport) => {
        this.state.update(state => { state.view.viewports[mode] = viewport })
        this.retainDocument()
      },
      askAI: () => { void this.track(this.askAI()) },
    }
  }

  /** Abort outstanding requests and await their settled callbacks before releasing the controller. */
  async dispose(): Promise<void> {
    this.lifetime.abort()
    for (const request of this.requests.values()) request.abort()
    await Promise.allSettled(this.pending)
  }

  /** Execute an action with cancellation isolated to its operation group.
   * @param request - Deferred JSON parsing and request construction.
   * @returns Completion after applying a current response or recording its failure.
   */
  run(request: () => ExecuteRequest): Promise<void> {
    return this.track(this.perform(request))
  }

  private track(operation: Promise<void>): Promise<void> {
    this.pending.add(operation)
    void operation.finally(() => { this.pending.delete(operation) })
    return operation
  }

  private async perform(request: () => ExecuteRequest): Promise<void> {
    if (this.lifetime.signal.aborted) return
    let input: ExecuteRequest
    try { input = uiRequestSchema.parse(request()) }
    catch (error) { this.report('document', error); return }
    const before = this.state.getSnapshot()
    const lane = this.laneFor(input, before)
    if (lane !== 'document' && lane !== 'catalog' && before.operations.document.phase === 'pending') return
    if (lane === 'document') {
      this.retainDocument()
      this.documentEpoch++
      for (const dependent of ['validation', 'retrieval', 'evidence', 'assistant'] as const) this.cancel(dependent)
    }
    this.cancel(lane)
    const cancellation = new AbortController()
    this.requests.set(lane, cancellation)
    const epoch = this.documentEpoch
    this.state.update(state => { state.operations[lane] = { phase: 'pending', message: null } })
    let installed = false
    try {
      const result = await this.options.execute(input, cancellation.signal)
      if (!this.isCurrent(lane, cancellation) || (lane !== 'catalog' && epoch !== this.documentEpoch)) return
      this.checkResponse(input, result)
      if (lane === 'validation') this.applyValidation(result)
      else {
        this.applyResult(input, result, before)
        installed = lane === 'document'
      }
      this.state.update(state => { state.operations[lane] = emptyOperation() })
      if (result.kind === 'state' && this.state.getSnapshot().document.context === null && epoch === this.documentEpoch) {
        const recentRevision = result.revisions[0]
        const recentContext = result.contexts[0]
        if (recentRevision) await this.run(() => ({ op: 'read', revisionId: recentRevision.id }))
        else if (recentContext) await this.run(() => ({ op: 'openContext', contextId: recentContext.id }))
      }
    } catch (error) {
      if (this.isCurrent(lane, cancellation) && (lane === 'catalog' || epoch === this.documentEpoch)) this.report(lane, error)
    } finally {
      if (this.requests.get(lane) === cancellation) this.requests.delete(lane)
    }
    if (installed && epoch === this.documentEpoch && !this.lifetime.signal.aborted) this.loadSelectionEvidence()
  }

  private laneFor(input: ExecuteRequest, state: WorkbenchState): Lane {
    switch (input.op) {
      case 'state': return 'catalog'
      case 'search': return 'retrieval'
      case 'evidence': return 'evidence'
      case 'export': return 'validation'
      case 'read': return input.revisionId === state.document.revision?.id ? 'validation' : 'document'
      case 'example': case 'import': case 'openContext': case 'generate': return 'document'
      default: { const unreachable: never = input; throw new Error('Unexpected operation: ' + String(unreachable)) }
    }
  }

  private cancel(lane: Lane): void {
    this.requests.get(lane)?.abort()
    this.requests.delete(lane)
    this.state.update(state => { state.operations[lane] = emptyOperation() })
  }

  private isCurrent(lane: Lane, cancellation: AbortController): boolean {
    return !this.lifetime.signal.aborted && !cancellation.signal.aborted && this.requests.get(lane) === cancellation
  }

  private report(lane: Lane, error: unknown): void {
    this.state.update(state => { state.operations[lane] = { phase: 'error', message: this.options.failure(error instanceof Error ? error.message : String(error)) } })
  }

  private checkResponse(input: ExecuteRequest, result: ExecuteResult): void {
    let matches: boolean
    switch (input.op) {
      case 'state': matches = result.kind === 'state'; break
      case 'example': matches = result.kind === 'revision'; break
      case 'import': matches = result.kind === 'context'; break
      case 'openContext': matches = result.kind === 'context' && result.contextId === input.contextId; break
      case 'generate': matches = result.kind === 'revision' && result.contextId === input.contextId; break
      case 'read': matches = result.kind === 'revision' && result.revisionId === input.revisionId; break
      case 'export': matches = result.kind === 'export' && result.revisionId === input.revisionId; break
      case 'search': matches = result.kind === 'search' && result.contextId === input.contextId; break
      case 'evidence': matches = result.kind === 'evidence' && result.contextId === input.contextId; break
      default: { const unreachable: never = input; throw new Error('Unexpected operation: ' + String(unreachable)) }
    }
    if (!matches) throw new Error('Host returned a response for a different workbench operation')
  }

  private retainDocument(): void {
    const state = this.state.getSnapshot()
    if (state.draft !== null) this.drafts.set(draftKey(state.draft), state.draft)
    const key = documentKey(state)
    if (key) this.views.set(key, { selection: state.selection, viewports: state.view.viewports })
  }

  private applyResult(input: ExecuteRequest, result: ExecuteResult, before: WorkbenchState): void {
    if (result.kind === 'revision') {
      this.installRevision(result, input.op === 'generate' && before.draft?.contextId === result.contextId ? before.draft : null)
      return
    }
    if (result.kind === 'context') {
      this.retainDocument()
      const key = result.contextId + '/'
      const draft = this.drafts.get(key) ?? initialDraft(result.contextId, null, '')
      const view = this.views.get(key)
      this.state.update(state => {
        state.document = { workspace: result.workspace, context: { id: result.contextId, ontology: result.ontology }, revision: null }
        state.draft = draft
        state.reviewBase = this.reviewBases.get(result.contextId) ?? null
        state.selection = view?.selection ?? { kind: 'none' }
        state.view.viewports = view?.viewports ?? { structure: null, trace: null }
        state.retrieval = null; state.evidence = null; state.exportPath = null
        state.catalog.contexts = [{ id: result.contextId, name: result.ontology.id + ' · ' + result.ontology.version }, ...state.catalog.contexts.filter(item => item.id !== result.contextId)]
      })
      return
    }
    this.state.update(state => {
      switch (result.kind) {
        case 'state':
          if (state.document.context === null) state.document.workspace = result.workspace
          state.catalog = { contexts: result.contexts, revisions: result.revisions, truncated: result.truncated }
          if (state.document.context !== null && !state.catalog.contexts.some(item => item.id === state.document.context?.id)) {
            const context = state.document.context
            state.catalog.contexts.unshift({ id: context.id, name: context.ontology.id + ' · ' + context.ontology.version })
          }
          if (state.document.revision !== null && !state.catalog.revisions.some(item => item.id === state.document.revision?.id)) {
            state.catalog.revisions.unshift({ id: state.document.revision.id, name: state.document.revision.model.name })
          }
          break
        case 'search':
          if (input.op === 'search') state.retrieval = { contextId: result.contextId, query: input.query, result: result.retrieval }
          break
        case 'evidence':
          state.evidence = { contextId: result.contextId, requested: result.requested, nodes: result.nodes, edges: result.edges, missing: result.missing }
          break
        case 'export':
          state.exportPath = result.path
          if (state.document.revision?.id === result.revisionId) state.document.revision.validation = result.validation
          break
        default: { const unreachable: never = result; throw new Error('Unexpected response: ' + String(unreachable)) }
      }
    })
  }

  private installRevision(result: RevisionResult, submitted: ModelDraft | null): void {
    this.retainDocument()
    const current = this.state.getSnapshot()
    const key = result.contextId + '/' + result.revisionId
    const baseline = JSON.stringify(result.model, null, 2)
    let draft = this.drafts.get(key) ?? initialDraft(result.contextId, result.revisionId, baseline)
    if (submitted !== null) {
      const edited = current.draft !== null && draftKey(current.draft) === draftKey(submitted) && current.draft.editVersion !== submitted.editVersion
      draft = initialDraft(result.contextId, result.revisionId, baseline)
      if (edited && current.draft !== null) draft = { ...draft, text: current.draft.text, dirty: current.draft.text !== baseline, editVersion: current.draft.editVersion }
    }
    const view = this.views.get(key)
    const selection = submitted !== null ? current.selection : view?.selection ?? { kind: 'none' }
    this.state.update(state => {
      state.document = {
        workspace: result.workspace, context: { id: result.contextId, ontology: result.ontology },
        revision: { id: result.revisionId, contextId: result.contextId, sha256: result.sha256, source: result.source, model: result.model, validation: result.validation },
      }
      state.draft = draft
      state.reviewBase = this.reviewBases.get(result.contextId) ?? null
      state.selection = selection
      state.view.viewports = view?.viewports ?? { structure: null, trace: null }
      state.retrieval = null; state.evidence = null; state.exportPath = null
      state.catalog.revisions = [{ id: result.revisionId, name: result.model.name }, ...state.catalog.revisions.filter(item => item.id !== result.revisionId)]
      state.catalog.contexts = [{ id: result.contextId, name: result.ontology.id + ' · ' + result.ontology.version }, ...state.catalog.contexts.filter(item => item.id !== result.contextId)]
    })
    this.reconcileSelection()
    this.retainDocument()
  }

  private applyValidation(result: ExecuteResult): void {
    if (result.kind !== 'revision' && result.kind !== 'export') throw new Error('Expected a revision validation response')
    this.state.update(state => {
      if (state.document.revision?.id !== result.revisionId) return
      state.document.revision.validation = result.validation
      if (result.kind === 'export') state.exportPath = result.path
    })
  }

  private setModelText(text: string): void {
    if (this.lifetime.signal.aborted || this.state.getSnapshot().draft === null) return
    const evidenceBefore = this.selectionEvidence()
    this.state.update(state => {
      if (state.draft === null || state.draft.text === text) return
      state.draft.text = text
      state.draft.dirty = text !== state.draft.baselineText
      state.draft.editVersion++
      if (state.operations.document.phase === 'error') state.operations.document = emptyOperation()
    })
    this.reconcileSelection()
    this.retainDocument()
    if (JSON.stringify(evidenceBefore) !== JSON.stringify(this.selectionEvidence())) this.loadSelectionEvidence()
  }

  private editElement(id: string, patch: ElementPatch): void {
    const draft = this.state.getSnapshot().draft
    if (draft === null) return
    try {
      const model = modelSchema.parse(JSON.parse(draft.text))
      const element = model.elements.find(item => item.id === id)
      if (!element) throw new Error('The selected element is absent from this draft')
      Object.assign(element, patch)
      this.setModelText(JSON.stringify(modelSchema.parse(model), null, 2))
    } catch (error) { this.report('document', error) }
  }

  private editableModel(): Model | null {
    const state = this.state.getSnapshot()
    if (state.draft !== null) {
      try { return modelSchema.parse(JSON.parse(state.draft.text)) }
      catch (error) {
        // Incomplete JSON stays editable; the stored model remains available for selection.
        if (!(error instanceof Error)) throw error
      }
    }
    return state.document.revision?.model ?? null
  }

  private reconcileSelection(): void {
    const selection = this.state.getSnapshot().selection
    const model = this.state.getSnapshot().document.revision?.model
    if ((selection.kind === 'element' && !model?.elements.some(item => item.id === selection.id))
      || (selection.kind === 'relation' && !model?.relations.some(item => item.id === selection.id))) {
      this.state.update(state => { state.selection = { kind: 'none' } })
    }
  }

  private select(selection: WorkbenchSelection): void {
    if (this.lifetime.signal.aborted) return
    this.state.update(state => { state.selection = selection })
    this.reconcileSelection()
    this.retainDocument()
    this.loadSelectionEvidence()
  }

  private selectionEvidence(): string[] {
    const selection = this.state.getSnapshot().selection
    const model = this.state.getSnapshot().document.revision?.model
    if (!model || selection.kind === 'none') return []
    if (selection.kind === 'element') return model.elements.find(item => item.id === selection.id)?.evidence ?? []
    const relation = model.relations.find(item => item.id === selection.id)
    return relation ? [...new Set(model.elements.filter(item => item.id === relation.source || item.id === relation.target).flatMap(item => item.evidence))] : []
  }

  private inspectEvidence(nodeIds: string[]): void {
    this.cancel('evidence')
    this.state.update(state => { state.evidence = null })
    const contextId = this.state.getSnapshot().document.context?.id
    if (contextId === undefined || nodeIds.length === 0) return
    void this.run(() => ({ op: 'evidence', contextId, nodeIds }))
  }

  private loadSelectionEvidence(): void { this.inspectEvidence(this.selectionEvidence()) }

  private async askAI(): Promise<void> {
    const state = this.state.getSnapshot()
    if (this.lifetime.signal.aborted || state.document.context === null || state.prompt.trim() === ''
      || state.operations.document.phase === 'pending' || state.operations.assistant.phase === 'pending') return
    const cancellation = new AbortController()
    this.requests.set('assistant', cancellation)
    this.state.update(draft => { draft.operations.assistant = { phase: 'pending', message: null } })
    const model = this.editableModel()
    const selection = state.selection
    const selected = selection.kind === 'element' ? model?.elements.find(item => item.id === selection.id)
      : selection.kind === 'relation' ? model?.relations.find(item => item.id === selection.id) : undefined
    try {
      const prompt = this.options.aiPrompt(state.prompt, state.document.context.id, state.document.workspace,
        state.draft?.baseRevisionId ?? '', JSON.stringify({ selection, object: selected }))
      await this.options.openDraft(prompt, state.document.workspace, cancellation.signal)
      if (this.isCurrent('assistant', cancellation)) {
        const revision = state.document.revision
        const reviewBase = revision === null ? null : { contextId: revision.contextId, revisionId: revision.id, model: revision.model }
        if (reviewBase === null) this.reviewBases.delete(state.document.context.id)
        else this.reviewBases.set(reviewBase.contextId, reviewBase)
        this.state.update(draft => { draft.operations.assistant = emptyOperation(); draft.reviewBase = reviewBase })
      }
    } catch (error) {
      if (this.isCurrent('assistant', cancellation)) this.report('assistant', error)
    } finally {
      if (this.requests.get('assistant') === cancellation) this.requests.delete('assistant')
    }
  }
}
