/** Authenticated DSH Remote operations for the satellite modeling page. */
import { isAbsolute } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import ontologyExample from '../examples/ontology.json' with { type: 'json' }
import knowledgeExample from '../examples/knowledge.json' with { type: 'json' }
import modelExample from '../examples/model.json' with { type: 'json' }
import { uiRequestSchema, type ExecuteResult } from './ui-protocol.ts'
import { Workbench, type WorkbenchOptions } from './workbench.ts'

/** Server-owned workspace and bounds; no request may override them. */
export interface UiServiceOptions extends WorkbenchOptions {
  workspaceRoot: string
  retrievalLimit: number
  retrievalHops: number
  uiHistoryLimit: number
  uiScanLimit: number
}

/** Owner-only UI operations share the compiler, validators, and snapshots with conversation tools. */
export class SatelliteSysmlService extends TypertRemoteService {
  private readonly workbench: Workbench

  constructor(ctx: Context, private readonly options: UiServiceOptions) {
    super(ctx, 'satelliteSysml')
    this.workbench = new Workbench(options)
  }

  /** Execute one bounded operation in the configured local workspace.
   * @param request - Untrusted JSON decoded by the Remote transport.
   * @param signal - Cancellation for filesystem and parser work.
   * @returns A discriminated response containing actual stored data and fresh checks.
   */
  @Remote
  async execute(request: unknown, signal: AbortSignal): Promise<ExecuteResult> {
    signal.throwIfAborted()
    const invocation = this.ctx.invocation
    if (invocation !== undefined && invocation.peer.principal.kind !== 'owner') throw new Error('Only the Host owner may access the configured modeling workspace')
    const workspace = this.options.workspaceRoot
    if (!workspace || !isAbsolute(workspace)) throw new Error('Configure an absolute workspaceRoot before opening the modeling workbench')
    const serialized = JSON.stringify(request)
    if (serialized === undefined || Buffer.byteLength(serialized) > this.options.maxBytes) throw new Error('Workbench request exceeds the configured byte limit')
    const operation = uiRequestSchema.parse(request)
    switch (operation.op) {
      case 'state':
        return { kind: 'state', workspace, ...await this.workbench.history(workspace, this.options.uiHistoryLimit, this.options.uiScanLimit, signal) }
      case 'example': {
        const context = await this.workbench.importContext(workspace, ontologyExample, knowledgeExample, signal)
        const revision = await this.workbench.generate(workspace, context.contextId, modelExample, signal)
        return { kind: 'revision', workspace, ...await this.workbench.inspect(workspace, revision.revisionId, signal, revision) }
      }
      case 'import': {
        const result = await this.workbench.importContext(workspace, operation.ontology, operation.knowledge, signal)
        return { kind: 'context', workspace, contextId: result.contextId, ontology: operation.ontology }
      }
      case 'openContext':
        return { kind: 'context', workspace, ...await this.workbench.inspectContext(workspace, operation.contextId, signal) }
      case 'generate': {
        const revision = await this.workbench.generate(workspace, operation.contextId, operation.model, signal)
        return { kind: 'revision', workspace, ...await this.workbench.inspect(workspace, revision.revisionId, signal, revision) }
      }
      case 'read':
        return { kind: 'revision', workspace, ...await this.workbench.inspect(workspace, operation.revisionId, signal) }
      case 'search': {
        const result = await this.workbench.context(workspace, operation.contextId, operation.query, this.options.retrievalLimit, this.options.retrievalHops, signal)
        return { kind: 'search', workspace, contextId: operation.contextId, retrieval: result.retrieval }
      }
      case 'evidence':
        return { kind: 'evidence', workspace, ...await this.workbench.evidence(workspace, operation.contextId, operation.nodeIds, this.options.retrievalLimit, signal) }
      case 'export':
        return { kind: 'export', workspace, ...await this.workbench.export(workspace, operation.revisionId, signal) }
    }
  }
}
