import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { compileModel, knowledgeSchema, modelSchema, ontologySchema, retrieve, validateModel } from '../src/domain.ts'
import type { Knowledge, Model, Ontology } from '../src/domain.ts'

const ontology: Ontology = {
  id: 'systems-engineering-demo', version: '1.0',
  classes: [
    { id: 'Component', kind: 'part', requiredAttributes: ['availability'] },
    { id: 'Requirement', kind: 'requirement', requiredAttributes: ['priority'] },
  ],
  relations: [
    { id: 'satisfies', sourceClasses: ['Component'], targetClasses: ['Requirement'], sysml: 'satisfy' },
    { id: 'dependsOn', sourceClasses: ['Component'], targetClasses: ['Component'], sysml: 'dependency' },
  ],
  rules: [{ id: 'requirement-coverage', classId: 'Requirement', relation: 'satisfies', min: 1, direction: 'incoming' }],
}
const knowledge: Knowledge = {
  nodes: [
    { id: 'need', label: '可靠供电', text: '电源系统需要在运行期间连续供电。', classId: 'Need', source: 'demo:stakeholder-need' },
    { id: 'design', label: '双路架构', text: '独立通道支持失效隔离。', classId: 'Design', source: 'demo:design-note' },
    { id: 'unrelated', label: 'Paint', text: 'The housing is blue.', classId: 'Note', source: 'demo:finish' },
  ],
  edges: [{ id: 'supports', source: 'design', target: 'need', type: 'addresses' }],
}
const model: Model = {
  name: 'PowerSystem',
  elements: [
    { id: 'controller', name: 'PowerController', kind: 'part', classId: 'Component', description: '双路电源控制器', attributes: { availability: 0.999 }, evidence: ['design'] },
    { id: 'continuity', name: 'ContinuousPower', kind: 'requirement', classId: 'Requirement', description: '运行期间应连续供电。', attributes: { priority: 'high' }, evidence: ['need'] },
  ],
  relations: [{ id: 'coverage', type: 'satisfies', source: 'controller', target: 'continuity' }],
}

describe('model and ontology inputs', () => {
  it('accepts the complete model and rejects missing or unknown fields', () => {
    expect(modelSchema.parse(model)).toEqual(model)
    expect(modelSchema.safeParse({ ...model, extra: true }).success).toBe(false)
    expect(modelSchema.safeParse({ name: model.name, elements: model.elements }).success).toBe(false)
  })

  it('rejects ambiguous identities, invalid identifiers, and dangling edges', () => {
    expect(modelSchema.safeParse({ ...model, elements: [...model.elements, model.elements[0]] }).success).toBe(false)
    expect(modelSchema.safeParse({ ...model, name: 'Bad; package Escape {}' }).success).toBe(false)
    expect(modelSchema.safeParse({ ...model, relations: [{ id: 'bad', type: 'satisfies', source: 'missing', target: 'continuity' }] }).success).toBe(false)
    expect(knowledgeSchema.safeParse({ ...knowledge, edges: [{ id: 'bad', source: 'missing', target: 'need', type: 'x' }] }).success).toBe(false)
  })

  it('rejects unresolved ontology classes and rules', () => {
    expect(ontologySchema.parse(ontology)).toEqual(ontology)
    expect(ontologySchema.safeParse({ ...ontology, rules: [{ id: 'bad', classId: 'Absent', relation: 'satisfies', min: 1, direction: 'incoming' }] }).success).toBe(false)
    expect(ontologySchema.safeParse({ ...ontology, relations: [{ id: 'bad', sourceClasses: ['Absent'], targetClasses: ['Requirement'], sysml: 'satisfy' }] }).success).toBe(false)
  })

  it('rejects duplicate emitted names and nonfinite numeric values', () => {
    const candidate = structuredClone(model)
    candidate.elements[1]!.name = candidate.elements[0]!.name
    expect(modelSchema.safeParse(candidate).success).toBe(false)
    candidate.elements[1]!.name = 'UniqueRequirement'
    candidate.elements[0]!.attributes.availability = Number.POSITIVE_INFINITY
    expect(modelSchema.safeParse(candidate).success).toBe(false)
  })
})

describe('ontology validation', () => {
  it('accepts a traced candidate without claiming engineering verification', () => {
    expect(validateModel(model, ontology, knowledge)).toEqual({ status: 'passed', violations: [] })
  })

  it('reports missing evidence, attributes, and satisfaction coverage', () => {
    const candidate = structuredClone(model)
    candidate.elements[1]!.attributes = {}
    candidate.elements[1]!.evidence = []
    candidate.relations = []
    const result = validateModel(candidate, ontology, knowledge)
    expect(result.status).toBe('failed')
    expect(result.violations.map(item => item.ruleId)).toEqual(expect.arrayContaining(['required-attribute', 'requirement-evidence', 'requirement-coverage']))
    expect(result.violations.every(item => item.elementId === 'continuity')).toBe(true)
  })

  it('reports unknown classes, evidence, relation types and prohibited endpoints', () => {
    const candidate = structuredClone(model)
    candidate.elements[0]!.classId = 'Unknown'
    candidate.elements[0]!.evidence = ['invented']
    candidate.relations.push({ id: 'unknown', type: 'invented', source: 'controller', target: 'continuity' })
    const rules = validateModel(candidate, ontology, knowledge).violations.map(item => item.ruleId)
    expect(rules).toEqual(expect.arrayContaining(['unknown-class', 'unknown-evidence', 'unknown-relation', 'relation-source']))
  })

  it('rejects satisfy direction even if the supplied ontology permits it', () => {
    const reversed = structuredClone(ontology)
    reversed.relations[0]!.sourceClasses = ['Requirement']
    reversed.relations[0]!.targetClasses = ['Component']
    const candidate = structuredClone(model)
    candidate.relations[0] = { id: 'coverage', type: 'satisfies', source: 'continuity', target: 'controller' }
    expect(validateModel(candidate, reversed, knowledge).violations.map(item => item.ruleId)).toContain('satisfy-direction')
  })

  it('checks class kind and relation target classes', () => {
    const candidate = structuredClone(model)
    candidate.elements[1]!.classId = 'Component'
    const rules = validateModel(candidate, ontology, knowledge).violations.map(item => item.ruleId)
    expect(rules).toEqual(expect.arrayContaining(['class-kind', 'relation-target']))
  })

  it('counts distinct neighbours rather than duplicate relationship assertions', () => {
    const candidate = structuredClone(model)
    candidate.relations.push({ ...candidate.relations[0]!, id: 'secondAssertion' })
    const rules = structuredClone(ontology)
    rules.rules[0]!.min = 2
    expect(validateModel(candidate, rules, knowledge).violations.map(item => item.ruleId)).toContain('requirement-coverage')
  })
})

describe('SysML compilation', () => {
  it('renders parts, requirements, values and satisfaction in the correct direction', () => {
    const text = compileModel(model, ontology)
    expect(text).toContain("package 'PowerSystem'")
    expect(text).toContain("part 'PowerController'")
    expect(text).toContain("requirement 'ContinuousPower'")
    expect(text).toContain("attribute 'availability' = 0.999;")
    expect(text).toContain("satisfy 'ContinuousPower' by 'PowerController';")
    expect(text.endsWith('\n')).toBe(true)
  })

  it('escapes documentation and string literals without creating extra syntax', () => {
    const candidate = structuredClone(model)
    candidate.elements[0]!.description = 'comment */ part injected; /*'
    candidate.elements[0]!.attributes.note = 'quote " and newline\n'
    const text = compileModel(candidate, ontology)
    expect(text).toContain('comment * / part injected; /*')
    expect(text).toContain('"quote \\" and newline\\n"')
  })

  it('refuses to silently drop unknown relationship semantics', () => {
    const candidate = structuredClone(model)
    candidate.relations[0]!.type = 'unknown'
    expect(() => compileModel(candidate, ontology)).toThrow(/unknown/i)
  })

  it('emits dependency mappings without reversing their ends', () => {
    const candidate = structuredClone(model)
    candidate.elements.push({ ...candidate.elements[0]!, id: 'backup', name: 'BackupController' })
    candidate.relations.push({ id: 'fallback', type: 'dependsOn', source: 'controller', target: 'backup' })
    expect(compileModel(candidate, ontology)).toContain("dependency from 'PowerController' to 'BackupController';")
  })
})

describe('graph-enhanced retrieval', () => {
  it('expands from a Chinese seed to a nonmatching neighbour with a source and edge path', () => {
    const result = retrieve(knowledge, '供电', { limit: 3, hops: 1 })
    expect(result.seeds).toEqual(['need'])
    expect(result.nodes.map(node => node.id)).toEqual(['need', 'design'])
    expect(result.nodes[1]).toMatchObject({ source: 'demo:design-note', path: ['supports'] })
    expect(result.edges).toEqual(knowledge.edges)
  })

  it('honours traversal depth and total result bounds and terminates on cycles', () => {
    const cyclic = structuredClone(knowledge)
    cyclic.edges.push({ id: 'cycle', source: 'need', target: 'design', type: 'informs' })
    expect(retrieve(cyclic, '供电', { limit: 1, hops: 3 }).nodes).toHaveLength(1)
    expect(retrieve(cyclic, '供电', { limit: 3, hops: 0 }).nodes.map(node => node.id)).toEqual(['need'])
    expect(retrieve(cyclic, '供电', { limit: 3, hops: 3 }).nodes).toHaveLength(2)
  })

  it('returns no evidence for an unmatched query rather than the entire graph', () => {
    expect(retrieve(knowledge, 'unfindable', { limit: 3, hops: 2 })).toEqual({ seeds: [], nodes: [], edges: [] })
    expect(retrieve(knowledge, '  ', { limit: 3, hops: 2 }).nodes).toEqual([])
  })

  it('matches Chinese compound queries and retains Latin case-insensitive search', () => {
    expect(retrieve(knowledge, '供电可靠性', { limit: 3, hops: 0 }).seeds).toEqual(['need'])
    expect(retrieve(knowledge, 'PAINT', { limit: 3, hops: 0 }).seeds).toEqual(['unrelated'])
  })
})

describe('satellite internet examples', () => {
  it('validates the supplied data and follows availability evidence to a design option', () => {
    const readExample = (name: string): unknown => JSON.parse(readFileSync(new URL(`../examples/${name}.json`, import.meta.url), 'utf8'))
    const exampleOntology = ontologySchema.parse(readExample('ontology'))
    const exampleKnowledge = knowledgeSchema.parse(readExample('knowledge'))
    const exampleModel = modelSchema.parse(readExample('model'))
    expect(validateModel(exampleModel, exampleOntology, exampleKnowledge)).toEqual({ status: 'passed', violations: [] })
    expect(compileModel(exampleModel, exampleOntology)).toContain("satisfy 'LinkAvailabilityRequirement' by 'SpaceGroundLink';")
    const evidence = retrieve(exampleKnowledge, '可用性', { limit: 5, hops: 1 })
    expect(evidence.nodes.find(node => node.id === 'design-diversity')?.path).toEqual(['availability-diversity'])
    expect(evidence.nodes.find(node => node.id === 'need-availability')?.text).toContain('并非行业标准阈值或验证结果')
  })
})
