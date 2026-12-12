import { describe, expect, it, vi } from 'vitest'
import { WorkbenchController, type ControllerOptions } from '../src/client/controller.ts'
import { modelSchema, ontologySchema } from '../src/domain.ts'
import type { ExecuteRequest, ExecuteResult } from '../src/ui-protocol.ts'
import modelInput from '../examples/model.json' with { type: 'json' }
import ontologyInput from '../examples/ontology.json' with { type: 'json' }

const revision: Extract<ExecuteResult, { kind: 'revision' }> = {
  kind: 'revision', workspace: 'D:/example', revisionId: 'a'.repeat(64), contextId: 'b'.repeat(64), sha256: 'c'.repeat(64),
  model: modelSchema.parse(modelInput), ontology: ontologySchema.parse(ontologyInput), source: 'package Example;\n',
  validation: { ontology: { status: 'passed', violations: [] }, syntax: { status: 'unavailable', engine: 'OpenSysML', diagnostics: [] } },
}
const second = { ...revision, revisionId: 'd'.repeat(64), model: { ...revision.model, name: 'SecondNetwork' } }
const otherContext = { kind: 'context' as const, workspace: revision.workspace, contextId: 'e'.repeat(64), ontology: revision.ontology }

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(settle => { resolve = settle })
  return { promise, resolve }
}

function setup(execute: ControllerOptions['execute'], options: Partial<ControllerOptions> = {}) {
  return new WorkbenchController({ execute, openDraft: () => {}, failure: message => message, aiPrompt: input => input, ...options })
}

describe('workbench document and draft ownership', () => {
  it('revalidates a selected revision without replacing its uncompiled edits', async () => {
    const controller = setup(async () => revision)
    await controller.run(() => ({ op: 'example' }))
    controller.face().setModelText('user draft')
    await controller.run(() => ({ op: 'read', revisionId: revision.revisionId }))
    expect(controller.state.getSnapshot().draft).toMatchObject({ text: 'user draft', dirty: true, baseRevisionId: revision.revisionId })
    expect(controller.state.getSnapshot().document.revision?.validation).toEqual(revision.validation)
  })

  it('restores independent drafts for each context and base revision', async () => {
    const controller = setup(async input => input.op === 'openContext' ? otherContext
      : input.op === 'read' && input.revisionId === second.revisionId ? second : revision)
    await controller.run(() => ({ op: 'example' }))
    controller.face().setModelText('first revision draft')
    await controller.run(() => ({ op: 'read', revisionId: second.revisionId }))
    controller.face().setModelText('second revision draft')
    await controller.run(() => ({ op: 'openContext', contextId: otherContext.contextId }))
    controller.face().setModelText('ontology-only draft')
    await controller.run(() => ({ op: 'read', revisionId: revision.revisionId }))
    expect(controller.state.getSnapshot().draft?.text).toBe('first revision draft')
    await controller.run(() => ({ op: 'read', revisionId: second.revisionId }))
    expect(controller.state.getSnapshot().draft?.text).toBe('second revision draft')
    await controller.run(() => ({ op: 'openContext', contextId: otherContext.contextId }))
    expect(controller.state.getSnapshot().draft).toMatchObject({ text: 'ontology-only draft', contextId: otherContext.contextId, baseRevisionId: null })
  })

  it('rebases edits made during compilation onto the newly stored revision', async () => {
    const compilation = deferred<ExecuteResult>()
    const controller = setup(async input => input.op === 'generate' ? compilation.promise : revision)
    await controller.run(() => ({ op: 'example' }))
    controller.face().setModelText(JSON.stringify(second.model))
    const operation = controller.run(() => ({ op: 'generate', contextId: revision.contextId, model: second.model }))
    controller.face().setModelText('newer input, still being edited')
    compilation.resolve(second)
    await operation
    expect(controller.state.getSnapshot().draft).toMatchObject({
      text: 'newer input, still being edited', baselineText: JSON.stringify(second.model, null, 2),
      baseRevisionId: second.revisionId, dirty: true,
    })
    expect(controller.state.getSnapshot().document.revision?.model).toEqual(second.model)
  })

  it('marks the compiled draft clean when no subsequent edit was made', async () => {
    const controller = setup(async input => input.op === 'generate' ? second : revision)
    await controller.run(() => ({ op: 'example' }))
    controller.face().setModelText(JSON.stringify(second.model))
    await controller.run(() => ({ op: 'generate', contextId: revision.contextId, model: second.model }))
    expect(controller.state.getSnapshot().draft).toMatchObject({ baseRevisionId: second.revisionId, dirty: false, text: JSON.stringify(second.model, null, 2) })
  })

  it('retains the stored model and editable input when the Host rejects an export', async () => {
    const controller = setup(async input => { if (input.op === 'export') throw new Error('parser unavailable'); return revision })
    await controller.run(() => ({ op: 'example' }))
    controller.face().setModelText('draft')
    await controller.run(() => ({ op: 'export', revisionId: revision.revisionId }))
    expect(controller.state.getSnapshot()).toMatchObject({
      document: { revision: { source: revision.source } }, draft: { text: 'draft' },
      operations: { validation: { phase: 'error', message: 'parser unavailable' }, document: { phase: 'idle' } },
    })
  })

  it('edits structured properties without changing element identity or evidence', async () => {
    const controller = setup(async () => revision)
    await controller.run(() => ({ op: 'example' }))
    const original = revision.model.elements[0]!
    controller.face().editElement(original.id, { description: 'Updated satellite role', attributes: { ...original.attributes, quantity: 12 } })
    const updated = modelSchema.parse(JSON.parse(controller.state.getSnapshot().draft!.text)).elements[0]!
    expect(updated).toEqual({ ...original, description: 'Updated satellite role', attributes: { ...original.attributes, quantity: 12 } })
    const validText = controller.state.getSnapshot().draft!.text
    controller.face().editElement(original.id, { name: 'invalid identifier with spaces' })
    expect(controller.state.getSnapshot().draft!.text).toBe(validText)
    expect(controller.state.getSnapshot().operations.document.phase).toBe('error')
    expect(revision.model.elements[0]).toEqual(original)
  })

  it('restores viewports per document and mode while retaining them across source view', async () => {
    const controller = setup(async input => input.op === 'read' && input.revisionId === second.revisionId ? second : revision)
    await controller.run(() => ({ op: 'example' }))
    controller.face().setViewport('structure', { x: 10, y: 20, scale: 1.5 })
    controller.face().setViewport('trace', { x: 30, y: 40, scale: 2 })
    controller.face().setCenterView('source')
    controller.face().setCenterView('structure')
    expect(controller.state.getSnapshot().view.viewports.structure?.scale).toBe(1.5)
    await controller.run(() => ({ op: 'read', revisionId: second.revisionId }))
    expect(controller.state.getSnapshot().view.viewports).toEqual({ structure: null, trace: null })
    controller.face().setViewport('structure', { x: -5, y: 0, scale: 0.5 })
    await controller.run(() => ({ op: 'read', revisionId: revision.revisionId }))
    expect(controller.state.getSnapshot().view.viewports).toEqual({ structure: { x: 10, y: 20, scale: 1.5 }, trace: { x: 30, y: 40, scale: 2 } })
  })

  it('keeps diagram selection and cited evidence bound to the displayed compiled revision', async () => {
    const execute = vi.fn(async (input: ExecuteRequest): Promise<ExecuteResult> => input.op === 'evidence'
      ? { kind: 'evidence', workspace: revision.workspace, contextId: input.contextId, requested: input.nodeIds, nodes: [], edges: [], missing: input.nodeIds }
      : revision)
    const controller = setup(execute)
    await controller.run(() => ({ op: 'example' }))
    const original = revision.model.elements[0]!
    controller.face().selectElement(original.id)
    await vi.waitFor(() => expect(controller.state.getSnapshot().evidence?.requested).toEqual(original.evidence))
    const edited = structuredClone(revision.model)
    edited.elements[0]!.evidence = ['need-latency']
    controller.face().setModelText(JSON.stringify(edited))
    expect(controller.state.getSnapshot().evidence?.requested).toEqual(original.evidence)
    expect(execute).toHaveBeenCalledTimes(2)
    edited.elements = edited.elements.filter(element => element.id !== original.id)
    controller.face().setModelText(JSON.stringify(edited))
    expect(controller.state.getSnapshot().selection).toEqual({ kind: 'element', id: original.id })
    expect(controller.state.getSnapshot().document.revision?.model.elements).toContainEqual(original)
    await controller.dispose()
  })
})

describe('workbench asynchronous response isolation', () => {
  it('ignores an older navigation response even when its transport disregards cancellation', async () => {
    const oldRead = deferred<ExecuteResult>()
    let oldSignal: AbortSignal | undefined
    const controller = setup(async (input, signal) => {
      if (input.op === 'read') { oldSignal = signal; return oldRead.promise }
      return input.op === 'openContext' ? otherContext : revision
    })
    await controller.run(() => ({ op: 'example' }))
    controller.face().setModelText('retained original draft')
    const navigation = controller.run(() => ({ op: 'read', revisionId: second.revisionId }))
    await controller.run(() => ({ op: 'openContext', contextId: otherContext.contextId }))
    oldRead.resolve(second)
    await navigation
    expect(oldSignal?.aborted).toBe(true)
    expect(controller.state.getSnapshot()).toMatchObject({ document: { context: { id: otherContext.contextId }, revision: null }, draft: { text: '' }, operations: { document: { phase: 'idle' } } })
  })

  it('ignores old search and validation responses after a context change', async () => {
    const oldSearch = deferred<ExecuteResult>()
    const oldValidation = deferred<ExecuteResult>()
    const controller = setup(async input => {
      if (input.op === 'search') return oldSearch.promise
      if (input.op === 'read') return oldValidation.promise
      return input.op === 'openContext' ? otherContext : revision
    })
    await controller.run(() => ({ op: 'example' }))
    const search = controller.run(() => ({ op: 'search', contextId: revision.contextId, query: 'link' }))
    const validation = controller.run(() => ({ op: 'read', revisionId: revision.revisionId }))
    await controller.run(() => ({ op: 'openContext', contextId: otherContext.contextId }))
    oldSearch.resolve({ kind: 'search', workspace: revision.workspace, contextId: revision.contextId, retrieval: { seeds: [], nodes: [], edges: [] } })
    oldValidation.resolve(revision)
    await Promise.all([search, validation])
    expect(controller.state.getSnapshot()).toMatchObject({ document: { context: { id: otherContext.contextId }, revision: null }, retrieval: null })
  })

  it('refreshes the catalog without replacing the selected document, draft or new revision entry', async () => {
    const history = deferred<ExecuteResult>()
    const controller = setup(async input => input.op === 'state' ? history.promise : input.op === 'read' ? second : revision)
    await controller.run(() => ({ op: 'example' }))
    const refresh = controller.run(() => ({ op: 'state' }))
    await controller.run(() => ({ op: 'read', revisionId: second.revisionId }))
    controller.face().setModelText('second draft')
    history.resolve({ kind: 'state', workspace: revision.workspace, contexts: [], revisions: [{ id: revision.revisionId, name: revision.model.name }], truncated: true })
    await refresh
    expect(controller.state.getSnapshot()).toMatchObject({ document: { revision: { id: second.revisionId } }, draft: { text: 'second draft' }, catalog: { truncated: true } })
    expect(controller.state.getSnapshot().catalog.revisions.map(item => item.id)).toContain(second.revisionId)
  })

  it('does not publish a response after disposal and awaits pending work', async () => {
    const delayed = deferred<ExecuteResult>()
    const controller = setup(async () => delayed.promise)
    const operation = controller.run(() => ({ op: 'example' }))
    const disposed = controller.dispose()
    delayed.resolve(revision)
    await Promise.all([operation, disposed])
    expect(controller.state.getSnapshot().document.revision).toBeNull()
  })

  it('restores an imported context before a model has been generated', async () => {
    const execute = vi.fn<ControllerOptions['execute']>(async (input: ExecuteRequest) => input.op === 'state'
      ? { kind: 'state', workspace: revision.workspace, contexts: [{ id: otherContext.contextId, name: 'Imported ontology' }], revisions: [], truncated: false }
      : otherContext)
    const controller = setup(execute)
    await controller.run(() => ({ op: 'state' }))
    expect(execute).toHaveBeenCalledTimes(2)
    expect(controller.state.getSnapshot()).toMatchObject({ document: { context: { id: otherContext.contextId, ontology: revision.ontology }, revision: null }, draft: { baseRevisionId: null }, operations: { document: { phase: 'idle' } } })
  })

  it('restores the most recent stored model on an initially empty workbench', async () => {
    const execute = vi.fn<ControllerOptions['execute']>(async (input: ExecuteRequest) => input.op === 'state'
      ? { kind: 'state', workspace: revision.workspace, contexts: [{ id: revision.contextId, name: 'Ontology' }], revisions: [{ id: revision.revisionId, name: revision.model.name }], truncated: false }
      : revision)
    const controller = setup(execute)
    await controller.run(() => ({ op: 'state' }))
    expect(execute.mock.calls[1]?.[0]).toEqual({ op: 'read', revisionId: revision.revisionId })
    expect(controller.state.getSnapshot().document.revision?.id).toBe(revision.revisionId)
  })

  it('does not let initial history restoration replace a manually selected revision', async () => {
    const history = deferred<ExecuteResult>()
    const execute = vi.fn<ControllerOptions['execute']>(async (input: ExecuteRequest) => input.op === 'state' ? history.promise : second)
    const controller = setup(execute)
    const refresh = controller.run(() => ({ op: 'state' }))
    await controller.run(() => ({ op: 'read', revisionId: second.revisionId }))
    controller.face().setModelText('manual draft')
    history.resolve({ kind: 'state', workspace: revision.workspace, contexts: [{ id: revision.contextId, name: 'Ontology' }], revisions: [{ id: revision.revisionId, name: revision.model.name }], truncated: false })
    await refresh
    expect(execute).toHaveBeenCalledTimes(2)
    expect(controller.state.getSnapshot()).toMatchObject({ document: { revision: { id: second.revisionId } }, draft: { text: 'manual draft' } })
  })
})

describe('selection, evidence and AI handoff', () => {
  it('loads exact selected evidence and suppresses an older selection response', async () => {
    const older = deferred<ExecuteResult>()
    const newer = deferred<ExecuteResult>()
    let evidenceCalls = 0
    const execute = vi.fn<ControllerOptions['execute']>(async (input: ExecuteRequest) => {
      if (input.op === 'evidence') return ++evidenceCalls === 1 ? older.promise : newer.promise
      return revision
    })
    const controller = setup(execute)
    await controller.run(() => ({ op: 'example' }))
    const elements = revision.model.elements.filter(element => element.evidence.length > 0)
    const first = elements[0]!
    const last = elements[1]!
    controller.face().selectElement(first.id)
    controller.face().selectElement(last.id)
    expect(execute.mock.calls.at(-1)?.[0]).toEqual({ op: 'evidence', contextId: revision.contextId, nodeIds: last.evidence })
    newer.resolve({ kind: 'evidence', workspace: revision.workspace, contextId: revision.contextId, requested: last.evidence, nodes: [], edges: [], missing: last.evidence })
    await vi.waitFor(() => expect(controller.state.getSnapshot().evidence?.requested).toEqual(last.evidence))
    older.resolve({ kind: 'evidence', workspace: revision.workspace, contextId: revision.contextId, requested: first.evidence, nodes: [], edges: [], missing: first.evidence })
    await controller.dispose()
    expect(controller.state.getSnapshot().selection).toEqual({ kind: 'element', id: last.id })
    expect(controller.state.getSnapshot().evidence?.missing).toEqual(last.evidence)
  })

  it('selects a relation consistently and requests the exact union of endpoint evidence', async () => {
    const execute = vi.fn<ControllerOptions['execute']>(async (input: ExecuteRequest) => input.op === 'evidence'
      ? { kind: 'evidence', workspace: revision.workspace, contextId: revision.contextId, requested: input.nodeIds, nodes: [], edges: [], missing: input.nodeIds }
      : revision)
    const controller = setup(execute)
    await controller.run(() => ({ op: 'example' }))
    const relation = revision.model.relations[0]!
    controller.face().selectRelation(relation.id)
    expect(controller.state.getSnapshot().selection).toEqual({ kind: 'relation', id: relation.id })
    const ids = [...new Set(revision.model.elements.filter(element => element.id === relation.source || element.id === relation.target).flatMap(element => element.evidence))]
    expect(execute.mock.calls.at(-1)?.[0]).toEqual({ op: 'evidence', contextId: revision.contextId, nodeIds: ids })
    controller.face().clearSelection()
    expect(controller.state.getSnapshot().evidence).toBeNull()
    expect(controller.state.getSnapshot().selection).toEqual({ kind: 'none' })
    await controller.dispose()
  })

  it('prepares an AI draft with workspace, base revision and selected object without generating a model', async () => {
    const openDraft = vi.fn<ControllerOptions['openDraft']>()
    const aiPrompt = vi.fn<ControllerOptions['aiPrompt']>((...args: Parameters<ControllerOptions['aiPrompt']>) => JSON.stringify(args))
    const execute = vi.fn<ControllerOptions['execute']>(async (input: ExecuteRequest) => input.op === 'evidence'
      ? { kind: 'evidence', workspace: revision.workspace, contextId: revision.contextId, requested: input.nodeIds, nodes: [], edges: [], missing: input.nodeIds }
      : revision)
    const controller = setup(execute, { openDraft, aiPrompt })
    await controller.run(() => ({ op: 'example' }))
    const element = revision.model.elements[0]!
    controller.face().selectElement(element.id)
    controller.face().setPrompt('Improve network coverage')
    controller.face().askAI()
    await vi.waitFor(() => expect(controller.state.getSnapshot().operations.assistant.phase).toBe('idle'))
    expect(aiPrompt).toHaveBeenCalledWith('Improve network coverage', revision.contextId, revision.workspace, revision.revisionId, JSON.stringify({ selection: { kind: 'element', id: element.id }, object: element }))
    expect(openDraft).toHaveBeenCalledWith(expect.any(String), revision.workspace, expect.any(AbortSignal))
    expect(execute.mock.calls.some(([input]: [ExecuteRequest, AbortSignal]) => input.op === 'generate')).toBe(false)
    await controller.dispose()
  })

  it('contains failed AI draft preparation in its own operation state', async () => {
    const controller = setup(async () => revision, { openDraft: async () => { throw new Error('Workspace registration unavailable') } })
    await controller.run(() => ({ op: 'example' }))
    controller.face().setPrompt('Update the model')
    controller.face().askAI()
    await vi.waitFor(() => expect(controller.state.getSnapshot().operations.assistant).toEqual({ phase: 'error', message: 'Workspace registration unavailable' }))
    expect(controller.state.getSnapshot().document.revision?.id).toBe(revision.revisionId)
    expect(controller.state.getSnapshot().operations.document.phase).toBe('idle')
  })

  it('retains the AI review baseline when opening a returned candidate revision', async () => {
    const controller = setup(async input => input.op === 'openContext' ? otherContext : input.op === 'read' ? second : revision)
    await controller.run(() => ({ op: 'example' }))
    controller.face().setPrompt('Improve coverage')
    controller.face().askAI()
    await vi.waitFor(() => expect(controller.state.getSnapshot().reviewBase?.revisionId).toBe(revision.revisionId))
    await controller.run(() => ({ op: 'read', revisionId: second.revisionId }))
    expect(controller.state.getSnapshot().reviewBase).toEqual({ contextId: revision.contextId, revisionId: revision.revisionId, model: revision.model })
    expect(controller.state.getSnapshot().document.revision?.model).toEqual(second.model)
    await controller.run(() => ({ op: 'openContext', contextId: otherContext.contextId }))
    expect(controller.state.getSnapshot().reviewBase).toBeNull()
    await controller.run(() => ({ op: 'read', revisionId: second.revisionId }))
    expect(controller.state.getSnapshot().reviewBase?.revisionId).toBe(revision.revisionId)
  })

  it('does not duplicate AI preparation and cancels its pending navigation when the document changes', async () => {
    const ready = deferred<void>()
    const opened: string[] = []
    const openDraft = vi.fn<ControllerOptions['openDraft']>(async (prompt: string, _workspace: string, signal: AbortSignal) => {
      await ready.promise
      signal.throwIfAborted()
      opened.push(prompt)
    })
    const controller = setup(async input => input.op === 'openContext' ? otherContext : revision, { openDraft })
    await controller.run(() => ({ op: 'example' }))
    controller.face().setPrompt('Improve the model')
    controller.face().askAI()
    controller.face().askAI()
    expect(openDraft).toHaveBeenCalledTimes(1)
    await controller.run(() => ({ op: 'openContext', contextId: otherContext.contextId }))
    ready.resolve()
    await controller.dispose()
    expect(opened).toEqual([])
    expect(controller.state.getSnapshot().reviewBase).toBeNull()
    expect(controller.state.getSnapshot().operations.assistant).toEqual({ phase: 'idle', message: null })
  })
})
