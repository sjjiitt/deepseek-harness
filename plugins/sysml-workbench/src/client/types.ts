/** Browser state and actions for the satellite modeling workbench. */
import type { HostObservable } from '@deepseek-ai/dsh-client-ui-slots'
import type { Knowledge, Model, Ontology, Retrieval, Validation } from '../domain.ts'
import type { SyntaxValidation } from '../parser.ts'

/** Shared selection used by the explorer, canvas, inspector and problems. */
export type WorkbenchSelection = { kind: 'none' } | { kind: 'element'; id: string } | { kind: 'relation'; id: string }

/** Canvas transform retained separately for each document and view. */
export interface Viewport { x: number; y: number; scale: number }

/** Independent request status; an error does not discard the last successful data. */
export interface OperationState { phase: 'idle' | 'pending' | 'error'; message: string | null }

/** Editable input associated with the immutable revision it was created from. */
export interface ModelDraft {
  contextId: string
  baseRevisionId: string | null
  text: string
  baselineText: string
  dirty: boolean
  editVersion: number
}

/** Stored data remains separate from edits and UI-only selections. */
export interface WorkbenchState {
  document: {
    workspace: string
    context: { id: string; ontology: Ontology } | null
    revision: {
      id: string
      contextId: string
      sha256: string
      source: string
      model: Model
      validation: { ontology: Validation; syntax: SyntaxValidation }
    } | null
  }
  draft: ModelDraft | null
  reviewBase: { contextId: string; revisionId: string; model: Model } | null
  selection: WorkbenchSelection
  view: {
    center: 'structure' | 'trace' | 'source'
    inspector: 'properties' | 'evidence' | 'assistant'
    viewports: { structure: Viewport | null; trace: Viewport | null }
  }
  catalog: {
    contexts: { id: string; name: string }[]
    revisions: { id: string; name: string }[]
    truncated: boolean
  }
  operations: {
    catalog: OperationState
    document: OperationState
    validation: OperationState
    retrieval: OperationState
    evidence: OperationState
    assistant: OperationState
  }
  retrieval: { contextId: string; query: string; result: Retrieval } | null
  evidence: { contextId: string; requested: string[]; nodes: Knowledge['nodes']; edges: Knowledge['edges']; missing: string[] } | null
  prompt: string
  exportPath: string | null
}

/** Inspector edits preserve element identity, class and evidence references. */
export interface ElementPatch {
  name?: string
  description?: string
  attributes?: Record<string, string | number | boolean>
}

/** Page callbacks; the controller owns draft retention and asynchronous responses. */
export interface WorkbenchFace {
  hooks: { workbench: HostObservable<WorkbenchState> }
  loadExample(): void
  refresh(): void
  selectContext(id: string): void
  selectRevision(id: string): void
  generate(): void
  validate(): void
  exportModel(): void
  search(query: string): void
  inspectEvidence(nodeIds: string[]): void
  importContext(ontologyText: string, knowledgeText: string): void
  setPrompt(value: string): void
  setModelText(value: string): void
  editElement(id: string, patch: ElementPatch): void
  selectElement(id: string): void
  selectRelation(id: string): void
  clearSelection(): void
  setCenterView(value: WorkbenchState['view']['center']): void
  setInspector(value: WorkbenchState['view']['inspector']): void
  setViewport(mode: 'structure' | 'trace', value: Viewport): void
  askAI(): void
}
