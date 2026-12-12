import { describe, expect, it } from 'vitest'
import { modelSchema, ontologySchema } from '../src/domain.ts'
import { diagramPath, layoutModel, projectDiagram } from '../src/client/model-layout.ts'
import modelData from '../examples/model.json'
import ontologyData from '../examples/ontology.json'

const model = modelSchema.parse(modelData)
const ontology = ontologySchema.parse(ontologyData)

describe('semantic model projections', () => {
  it('shows parts and their actual relationships without invented containment', () => {
    const projection = projectDiagram(model, 'structure')
    expect(projection.elements).toHaveLength(6)
    expect(projection.elements.every(element => element.kind === 'part')).toBe(true)
    expect(projection.relations.map(relation => relation.id)).toEqual(['constellationSatellite', 'linkProvider', 'linkTermination', 'groundGateway', 'terminalLink'])
    expect(projection.relations.every(relation => model.relations.includes(relation))).toBe(true)
  })

  it('includes unlinked requirements and only their directly connected parts in trace', () => {
    const isolated = { ...model.elements[6]!, id: 'isolated', name: 'IsolatedRequirement' }
    const projection = projectDiagram({ ...model, elements: [...model.elements, isolated] }, 'trace')
    expect(projection.elements.map(element => element.id)).toEqual(['spaceGroundLink', 'availabilityRequirement', 'latencyRequirement', 'isolated'])
    expect(projection.relations.map(relation => relation.id)).toEqual(['availabilityCoverage', 'latencyCoverage'])
  })
})

describe('ELK diagram layout', () => {
  it('routes the sample as nonoverlapping cards with labeled orthogonal arrows', async () => {
    const layout = await layoutModel(model, ontology, 'structure')
    expect(layout.width).toBeGreaterThan(0)
    expect(layout.height).toBeGreaterThan(0)
    // The sample fits the workbench's 650 x 550 canvas with 14px metadata remaining above 12px.
    expect(Math.min(1, 618 / layout.width, 470 / layout.height)).toBeGreaterThanOrEqual(0.875)
    for (const node of layout.nodes) {
      expect(node.nameLines.join('')).toBe(node.element.name)
      expect(node.x).toBeGreaterThanOrEqual(0)
      expect(node.y).toBeGreaterThanOrEqual(0)
      for (const other of layout.nodes.filter(other => other !== node)) {
        expect(node.x + node.width <= other.x || other.x + other.width <= node.x || node.y + node.height <= other.y || other.y + other.height <= node.y).toBe(true)
      }
    }
    for (const edge of layout.edges) {
      expect(edge.mapping).toBe('dependency')
      expect(edge.label.width).toBeGreaterThan(0)
      expect(edge.paths.length).toBeGreaterThan(0)
      for (const node of layout.nodes) {
        expect(edge.label.x + edge.label.width <= node.x || node.x + node.width <= edge.label.x || edge.label.y + edge.label.height <= node.y || node.y + node.height <= edge.label.y).toBe(true)
      }
      for (const points of edge.paths) {
        for (let index = 1; index < points.length; index++) {
          const prior = points[index - 1]!, next = points[index]!
          expect(prior.x === next.x || prior.y === next.y).toBe(true)
        }
      }
    }
  })

  it('resolves SysML semantics using ontology relation ids, independently of instance ids', async () => {
    const layout = await layoutModel(model, ontology, 'trace')
    expect(layout.edges.map(edge => ({ id: edge.relation.id, type: edge.relation.type, mapping: edge.mapping }))).toEqual([
      { id: 'availabilityCoverage', type: 'satisfies', mapping: 'satisfy' },
      { id: 'latencyCoverage', type: 'satisfies', mapping: 'satisfy' },
    ])
    const unmapped = await layoutModel(model, { ...ontology, relations: [] }, 'trace')
    expect(unmapped.edges.every(edge => edge.mapping === null)).toBe(true)
  })

  it('returns an empty trace without inventing requirement nodes', async () => {
    const parts = projectDiagram(model, 'structure')
    expect(await layoutModel({ name: model.name, elements: parts.elements, relations: parts.relations }, ontology, 'trace')).toEqual({ nodes: [], edges: [], width: 0, height: 0 })
  })

  it('preserves the exact ELK route in SVG path data', () => {
    expect(diagramPath([{ x: 10, y: 20 }, { x: 10, y: 50 }, { x: 30, y: 50 }])).toBe('M10,20 L10,50 L30,50')
  })
})
