/** Deferred ESM initialization for ELK, shipped in the client artifact and computed on the main thread. */
import ELK from 'elkjs/lib/elk.bundled.js'
import type { ElkNode } from 'elkjs/lib/elk-api.js'

/**
 * Compute one diagram using an isolated ELK instance.
 * @param graph - Measured nodes, labeled edges and layout options.
 * @returns Node positions and routed edge sections.
 */
export function runElkLayout(graph: ElkNode): Promise<ElkNode> {
  return new ELK().layout(graph)
}
