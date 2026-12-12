/** Validated model documents, project ontology rules, SysML emission and graph retrieval. */
import { z } from 'zod'

const nonempty = z.string().trim().min(1)
const identifier = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/, 'Use an ASCII SysML identifier')
const kind = z.enum(['part', 'requirement'])
const scalar = z.union([z.string(), z.number().finite(), z.boolean()])

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

function assertNever(value: never): never {
  throw new Error(`Unsupported SysML relation mapping: ${String(value)}`)
}

function uniqueIds(rows: readonly { id: string }[], ctx: z.RefinementCtx, field: string): void {
  const seen = new Set<string>()
  rows.forEach((row, index) => {
    if (seen.has(row.id)) ctx.addIssue({ code: 'custom', path: [field, index, 'id'], message: `Duplicate id: ${row.id}` })
    seen.add(row.id)
  })
}

/** Project-specific classes and relation cardinalities; not a full OWL or SHACL processor. */
export const ontologySchema = z.strictObject({
  id: nonempty,
  version: nonempty,
  classes: z.array(z.strictObject({ id: nonempty, kind, requiredAttributes: z.array(identifier) })).min(1),
  relations: z.array(z.strictObject({
    id: nonempty, sourceClasses: z.array(nonempty).min(1), targetClasses: z.array(nonempty).min(1),
    sysml: z.enum(['satisfy', 'dependency']),
  })),
  rules: z.array(z.strictObject({
    id: nonempty, classId: nonempty, relation: nonempty, min: z.number().int().nonnegative(),
    direction: z.enum(['incoming', 'outgoing']),
  })),
}).superRefine((value, ctx) => {
  uniqueIds(value.classes, ctx, 'classes')
  uniqueIds(value.relations, ctx, 'relations')
  uniqueIds(value.rules, ctx, 'rules')
  const classes = new Set(value.classes.map(item => item.id))
  const relations = new Set(value.relations.map(item => item.id))
  value.relations.forEach((relation, index) => {
    for (const field of ['sourceClasses', 'targetClasses'] as const) {
      relation[field].forEach((classId, endpoint) => {
        if (!classes.has(classId)) ctx.addIssue({ code: 'custom', path: ['relations', index, field, endpoint], message: `Unknown class: ${classId}` })
      })
    }
  })
  value.rules.forEach((rule, index) => {
    if (!classes.has(rule.classId)) ctx.addIssue({ code: 'custom', path: ['rules', index, 'classId'], message: `Unknown class: ${rule.classId}` })
    if (!relations.has(rule.relation)) ctx.addIssue({ code: 'custom', path: ['rules', index, 'relation'], message: `Unknown relation: ${rule.relation}` })
  })
})

/** Source-labelled knowledge graph with unique identities and resolved edge endpoints. */
export const knowledgeSchema = z.strictObject({
  nodes: z.array(z.strictObject({ id: nonempty, label: nonempty, text: nonempty, classId: nonempty, source: nonempty })),
  edges: z.array(z.strictObject({ id: nonempty, source: nonempty, target: nonempty, type: nonempty })),
}).superRefine((value, ctx) => {
  uniqueIds(value.nodes, ctx, 'nodes')
  uniqueIds(value.edges, ctx, 'edges')
  const ids = new Set(value.nodes.map(node => node.id))
  value.edges.forEach((edge, index) => {
    for (const field of ['source', 'target'] as const) {
      if (!ids.has(edge[field])) ctx.addIssue({ code: 'custom', path: ['edges', index, field], message: `Unknown node: ${edge[field]}` })
    }
  })
})

/** AI-authored editable model representation; ids identify elements and names become SysML names. */
export const modelSchema = z.strictObject({
  name: identifier,
  elements: z.array(z.strictObject({
    id: identifier, name: identifier, kind, classId: nonempty, description: nonempty,
    attributes: z.record(identifier, scalar), evidence: z.array(nonempty),
  })).min(1),
  relations: z.array(z.strictObject({ id: identifier, type: nonempty, source: identifier, target: identifier })),
}).superRefine((value, ctx) => {
  uniqueIds(value.elements, ctx, 'elements')
  uniqueIds(value.relations, ctx, 'relations')
  const ids = new Set(value.elements.map(element => element.id))
  const names = new Set<string>()
  value.elements.forEach((element, index) => {
    if (names.has(element.name)) ctx.addIssue({ code: 'custom', path: ['elements', index, 'name'], message: `Duplicate SysML name: ${element.name}` })
    names.add(element.name)
  })
  value.relations.forEach((relation, index) => {
    for (const field of ['source', 'target'] as const) {
      if (!ids.has(relation[field])) ctx.addIssue({ code: 'custom', path: ['relations', index, field], message: `Unknown element: ${relation[field]}` })
    }
  })
})

/** Validated project ontology document. */
export type Ontology = z.infer<typeof ontologySchema>
/** Validated source-labelled knowledge document. */
export type Knowledge = z.infer<typeof knowledgeSchema>
/** Validated model document accepted from model or durable JSON. */
export type Model = z.infer<typeof modelSchema>
/** A violated project rule, located at a model element or relation id. */
export interface Violation { ruleId: string; elementId: string; message: string }
/** Project rule outcome, independent of parser acceptance and engineering verification. */
export interface Validation { status: 'passed' | 'failed'; violations: Violation[] }

/**
 * Check model classes, attributes, evidence references, relation ends and distinct-neighbour cardinality.
 * @param model - Validated candidate document.
 * @param ontology - Validated rules selected for this candidate.
 * @param knowledge - Validated graph whose nodes may be cited as evidence.
 * @returns Located project-rule violations; a pass is not proof that requirements are satisfied.
 */
export function validateModel(model: Model, ontology: Ontology, knowledge: Knowledge): Validation {
  const violations: Violation[] = []
  const add = (ruleId: string, elementId: string, message: string): void => { violations.push({ ruleId, elementId, message }) }
  const classes = new Map(ontology.classes.map(item => [item.id, item]))
  const relationTypes = new Map(ontology.relations.map(item => [item.id, item]))
  const elements = new Map(model.elements.map(element => [element.id, element]))
  const evidence = new Set(knowledge.nodes.map(node => node.id))
  for (const element of model.elements) {
    const declared = classes.get(element.classId)
    if (!declared) add('unknown-class', element.id, `Unknown ontology class: ${element.classId}`)
    else {
      if (declared.kind !== element.kind) add('class-kind', element.id, `Class ${element.classId} requires kind ${declared.kind}`)
      for (const attribute of declared.requiredAttributes) {
        if (!Object.hasOwn(element.attributes, attribute)) add('required-attribute', element.id, `Missing required attribute: ${attribute}`)
      }
    }
    if (element.kind === 'requirement' && element.evidence.length === 0) add('requirement-evidence', element.id, 'A requirement needs at least one source evidence node')
    for (const nodeId of element.evidence) {
      if (!evidence.has(nodeId)) add('unknown-evidence', element.id, `Unknown evidence node: ${nodeId}`)
    }
  }
  for (const relation of model.relations) {
    const declared = relationTypes.get(relation.type)
    if (!declared) { add('unknown-relation', relation.id, `Unknown ontology relation: ${relation.type}`); continue }
    const source = elements.get(relation.source)
    const target = elements.get(relation.target)
    if (!source || !target) throw new Error(`Model relation ${relation.id} has an unresolved endpoint`)
    if (!declared.sourceClasses.includes(source.classId)) add('relation-source', relation.id, `Relation ${relation.type} does not accept source class ${source.classId}`)
    if (!declared.targetClasses.includes(target.classId)) add('relation-target', relation.id, `Relation ${relation.type} does not accept target class ${target.classId}`)
    if (declared.sysml === 'satisfy' && (source.kind !== 'part' || target.kind !== 'requirement')) add('satisfy-direction', relation.id, 'Satisfaction must point from a part to a requirement')
  }
  for (const rule of ontology.rules) {
    for (const element of model.elements.filter(item => item.classId === rule.classId)) {
      const neighbours = new Set(model.relations
        .filter(relation => relation.type === rule.relation && (rule.direction === 'incoming' ? relation.target : relation.source) === element.id)
        .map(relation => rule.direction === 'incoming' ? relation.source : relation.target))
      if (neighbours.size < rule.min) add(rule.id, element.id, `Expected at least ${rule.min} distinct ${rule.direction} ${rule.relation} neighbour(s), found ${neighbours.size}`)
    }
  }
  return { status: violations.length === 0 ? 'passed' : 'failed', violations }
}

/**
 * Emit a deterministic SysML subset without evaluating requirements or inventing expressions.
 * @param model - Validated model; element names map relation ids to emitted names.
 * @param ontology - Declares each relation's SysML notation.
 * @returns SysML textual notation with one trailing newline; unknown relations throw.
 */
export function compileModel(model: Model, ontology: Ontology): string {
  const lines = [`package '${model.name}' {`]
  const names = new Map(model.elements.map(element => [element.id, element.name]))
  for (const element of model.elements) {
    lines.push(`  ${element.kind} '${element.name}' {`, `    doc /* ${element.description.replaceAll('*/', '* /')} */`)
    for (const [name, value] of Object.entries(element.attributes).sort(([left], [right]) => compareText(left, right))) {
      lines.push(`    attribute '${name}' = ${JSON.stringify(value)};`)
    }
    lines.push('  }')
  }
  for (const relation of model.relations) {
    const declared = ontology.relations.find(item => item.id === relation.type)
    if (!declared) throw new Error(`Unknown ontology relation: ${relation.type}`)
    const source = names.get(relation.source)
    const target = names.get(relation.target)
    if (!source || !target) throw new Error(`Model relation ${relation.id} has an unresolved endpoint`)
    switch (declared.sysml) {
      case 'satisfy': lines.push(`  satisfy '${target}' by '${source}';`); break
      case 'dependency': lines.push(`  dependency from '${source}' to '${target}';`); break
      default: assertNever(declared.sysml)
    }
  }
  lines.push('}')
  return `${lines.join('\n')}\n`
}

/** Graph result retaining source text and the traversed edge ids for each returned node. */
export interface Retrieval {
  seeds: string[]
  nodes: Array<Knowledge['nodes'][number] & { score: number; path: string[] }>
  edges: Knowledge['edges']
}

function termsOf(query: string): string[] {
  const segments = query.toLowerCase().match(/[a-z0-9_]+|[\p{Script=Han}]+/gu) ?? []
  const terms = new Set(segments)
  for (const segment of segments) {
    if (/\p{Script=Han}/u.test(segment)) {
      for (let index = 0; index < segment.length - 1; index++) terms.add(segment.slice(index, index + 2))
    }
  }
  return [...terms]
}

/**
 * Rank text seeds and expand their typed graph relationships in either direction.
 * @param knowledge - Validated graph; no graph changes occur during retrieval.
 * @param query - Chinese or Latin text; empty and unmatched queries return no evidence.
 * @param options - Maximum total nodes and number of edge hops from any seed.
 * @returns Bounded evidence with source-labelled nodes and explicit traversal paths.
 */
export function retrieve(knowledge: Knowledge, query: string, options: { limit: number; hops: number }): Retrieval {
  if (!Number.isInteger(options.limit) || options.limit < 1 || !Number.isInteger(options.hops) || options.hops < 0) throw new Error('Retrieval limit must be positive and hops nonnegative integers')
  const terms = termsOf(query.trim())
  const ranked = knowledge.nodes.map(node => ({
    ...node,
    score: terms.reduce((sum, term) => sum + (node.label.toLowerCase().includes(term) ? 2 : 0) + (node.text.toLowerCase().includes(term) ? 1 : 0), 0),
    path: [] as string[],
  })).filter(node => node.score > 0).sort((left, right) => right.score - left.score || compareText(left.id, right.id))
  const nodes: Retrieval['nodes'] = ranked.slice(0, options.limit)
  const seeds = nodes.map(node => node.id)
  const seen = new Set(seeds)
  const byId = new Map(knowledge.nodes.map(node => [node.id, node]))
  const adjacency = new Map<string, Array<{ edge: Knowledge['edges'][number]; neighbour: string }>>()
  for (const edge of knowledge.edges) {
    for (const [id, neighbour] of [[edge.source, edge.target], [edge.target, edge.source]]) {
      if (id === undefined || neighbour === undefined) throw new Error('Graph edge has no endpoint')
      const neighbours = adjacency.get(id) ?? []
      neighbours.push({ edge, neighbour })
      adjacency.set(id, neighbours)
    }
  }
  for (let cursor = 0; cursor < nodes.length && nodes.length < options.limit; cursor++) {
    const current = nodes[cursor]!
    if (current.path.length >= options.hops) continue
    for (const { edge, neighbour } of adjacency.get(current.id) ?? []) {
      if (seen.has(neighbour)) continue
      const node = byId.get(neighbour)
      if (!node) throw new Error(`Graph edge ${edge.id} has an unresolved endpoint`)
      seen.add(neighbour)
      nodes.push({ ...node, score: current.score / 2, path: [...current.path, edge.id] })
      if (nodes.length === options.limit) break
    }
  }
  return { seeds, nodes, edges: knowledge.edges.filter(edge => seen.has(edge.source) && seen.has(edge.target)) }
}
