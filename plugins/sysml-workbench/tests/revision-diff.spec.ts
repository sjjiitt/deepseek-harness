import { describe, expect, it } from 'vitest'
import { compareModels, readDraftModel } from '../src/client/revision-diff.ts'
import { modelSchema } from '../src/domain.ts'
import modelData from '../examples/model.json'

describe('model draft review', () => {
  it('ignores serialization and array order while retaining real object identities', () => {
    const baseline = modelSchema.parse(modelData)
    const candidate = { ...baseline, elements: [...baseline.elements].reverse().map(element => ({ ...element, attributes: Object.fromEntries(Object.entries(element.attributes).reverse()), evidence: [...element.evidence].reverse() })), relations: [...baseline.relations].reverse() }
    expect(compareModels(baseline, candidate)).toEqual({ renamed: false, changes: [] })
  })

  it('locates renamed, replaced, and changed objects and relation endpoints by id', () => {
    const baseline = modelSchema.parse(modelData), candidate = modelSchema.parse(modelData)
    candidate.name = 'Candidate'
    candidate.elements[0]!.name = 'UpdatedConstellation'
    candidate.elements[0]!.attributes.satelliteCount = 64
    candidate.elements[1]!.id = 'replacementSatellite'
    candidate.relations[0]!.target = 'replacementSatellite'
    const diff = compareModels(baseline, candidate)
    expect(diff.renamed).toBe(true)
    expect(diff.changes).toEqual([
      { entity: 'element', kind: 'changed', id: 'constellation', label: 'UpdatedConstellation', fields: ['name', 'attributes'] },
      { entity: 'element', kind: 'added', id: 'replacementSatellite', label: 'LeoSatellite', fields: [] },
      { entity: 'element', kind: 'removed', id: 'satellite', label: 'LeoSatellite', fields: [] },
      { entity: 'relation', kind: 'changed', id: 'constellationSatellite', label: 'dependsOn', fields: ['target'] },
    ])
  })

  it('keeps relation and element ids distinct and reports relation removal', () => {
    const baseline = modelSchema.parse(modelData), candidate = modelSchema.parse(modelData)
    candidate.relations[0]!.id = candidate.elements[0]!.id
    const diff = compareModels(baseline, candidate)
    expect(diff.changes.map(change => [change.entity, change.kind, change.id])).toEqual([
      ['relation', 'added', 'constellation'], ['relation', 'removed', 'constellationSatellite'],
    ])
  })

  it('does not manufacture a preview for incomplete or invalid JSON', () => {
    expect(readDraftModel('{')).toBeNull()
    expect(readDraftModel('{"name":"Incomplete"}')).toBeNull()
    expect(readDraftModel(JSON.stringify(modelData))?.elements).toHaveLength(8)
    expect(compareModels(null, modelSchema.parse(modelData)).changes).toHaveLength(15)
  })
})
