/** Semantic diagram projections and ELK routes; layout never changes the source model. */
import type { ElkNode } from 'elkjs/lib/elk-api.js'
import type { Model, Ontology } from '../domain.ts'

/** Supported projections retain only relationships present in the model. */
export type ModelDiagramMode = 'structure' | 'trace'

/** Diagram position in model-space pixels. */
export interface DiagramPoint { x: number; y: number }

/** A model element and the geometry of its readable SVG card. */
export interface DiagramNode extends DiagramPoint {
  element: Model['elements'][number]
  width: number
  height: number
  nameLines: string[]
}

/** An original relationship, its ontology mapping, and its routed SVG geometry. */
export interface DiagramEdge {
  relation: Model['relations'][number]
  mapping: Ontology['relations'][number]['sysml'] | null
  paths: DiagramPoint[][]
  label: DiagramPoint & { width: number; height: number }
}

/** A completed projection; node data belongs to the model that produced this layout. */
export interface ModelDiagram {
  nodes: DiagramNode[]
  edges: DiagramEdge[]
  width: number
  height: number
}

/** Model subset selected for a diagram, without synthetic containment or relationships. */
export interface DiagramProjection {
  elements: Model['elements']
  relations: Model['relations']
}

/**
 * Select parts for structure or requirements and their directly connected elements for trace.
 * @param model - Validated model document.
 * @param mode - Structure excludes requirements; trace excludes relationships unrelated to a requirement.
 * @returns Original elements and relationships without modifying the model.
 */
export function projectDiagram(model: Model, mode: ModelDiagramMode): DiagramProjection {
  const requirements = new Set(model.elements.filter(element => element.kind === 'requirement').map(element => element.id))
  const relations = model.relations.filter(relation => mode === 'structure'
    ? !requirements.has(relation.source) && !requirements.has(relation.target)
    : requirements.has(relation.source) || requirements.has(relation.target))
  const traceIds = new Set([...requirements, ...relations.flatMap(relation => [relation.source, relation.target])])
  return {
    elements: model.elements.filter(element => mode === 'structure' ? element.kind === 'part' : traceIds.has(element.id)),
    relations,
  }
}

function nameLines(name: string): string[] {
  const words = name.split(/(?<=[a-z0-9_])(?=[A-Z])|(?<=_)/)
  const lines: string[] = []
  let line = ''
  for (const word of words) {
    if (line && `${line}${word}`.length > 24) { lines.push(line); line = '' }
    for (let offset = 0; offset < word.length; offset += 24) {
      const segment = word.slice(offset, offset + 24)
      if (offset > 0 && line) { lines.push(line); line = '' }
      line = `${line}${segment}`
    }
  }
  if (line) lines.push(line)
  return lines
}

/**
 * Compute layered orthogonal routes with ontology-aware relationship labels.
 * @param model - Validated model whose identifiers remain the selection identifiers.
 * @param ontology - Relation ids match model relation types; `sysml` supplies their notation.
 * @param mode - Semantic projection to arrange.
 * @returns Layout geometry; rejects when ELK cannot produce complete geometry.
 */
export async function layoutModel(model: Model, ontology: Ontology, mode: ModelDiagramMode): Promise<ModelDiagram> {
  const projection = projectDiagram(model, mode)
  if (projection.elements.length === 0) return { nodes: [], edges: [], width: 0, height: 0 }
  const nodes = projection.elements.map(element => {
    const lines = nameLines(element.name)
    return { element, nameLines: lines, x: 0, y: 0, width: Math.max(244, element.classId.length * 8 + 32), height: 58 + lines.length * 22 }
  })
  const mappings = new Map(ontology.relations.map(relation => [relation.id, relation.sysml]))
  const graph: ElkNode = {
    id: 'model',
    layoutOptions: {
      'elk.algorithm': 'layered', 'elk.direction': mode === 'structure' ? 'DOWN' : 'RIGHT',
      'elk.edgeRouting': 'ORTHOGONAL', 'elk.padding': '[top=16,left=16,bottom=16,right=16]',
      'elk.spacing.nodeNode': '36', 'elk.spacing.edgeNode': '16',
      'elk.layered.spacing.nodeNodeBetweenLayers': '10',
      'elk.layered.spacing.edgeNodeBetweenLayers': '10',
      'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
      'elk.layered.crossingMinimization.forceNodeModelOrder': 'true',
      'elk.separateConnectedComponents': 'true',
    },
    children: nodes.map(node => ({ id: node.element.id, width: node.width, height: node.height })),
    edges: projection.relations.map(relation => ({
      id: relation.id, sources: [relation.source], targets: [relation.target],
      labels: [{ id: `${relation.id}:label`, text: relation.type, width: Math.max(104, relation.type.length * 7.5 + 20), height: 34 }],
    })),
  }
  // The single client artifact includes ELK; this ESM entry defers initialization, and computation runs on the main thread.
  const { runElkLayout } = await import('./elk-engine.ts')
  const result = await runElkLayout(graph)
  const positions = new Map(result.children?.map(node => [node.id, node]))
  const routes = new Map(result.edges?.map(edge => [edge.id, edge]))
  return {
    width: result.width ?? 0,
    height: result.height ?? 0,
    nodes: nodes.map(node => {
      const position = positions.get(node.element.id)
      if (position?.x === undefined || position.y === undefined) throw new Error(`Layout omitted node ${node.element.id}`)
      return { ...node, x: position.x, y: position.y }
    }),
    edges: projection.relations.map(relation => {
      const route = routes.get(relation.id)
      const label = route?.labels?.[0]
      if (!route?.sections?.length || label?.x === undefined || label.y === undefined) throw new Error(`Layout omitted relation ${relation.id}`)
      return {
        relation, mapping: mappings.get(relation.type) ?? null,
        paths: route.sections.map(section => [section.startPoint, ...(section.bendPoints ?? []), section.endPoint]),
        label: { x: label.x, y: label.y, width: label.width ?? 0, height: label.height ?? 0 },
      }
    }),
  }
}

/**
 * Convert an ELK section into a polyline path without changing its orthogonal route.
 * @param points - Ordered section endpoints and bends.
 * @returns SVG path data.
 */
export function diagramPath(points: readonly DiagramPoint[]): string {
  return points.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x},${point.y}`).join(' ')
}
