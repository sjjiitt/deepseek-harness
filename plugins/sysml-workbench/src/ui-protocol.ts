/** Validated JSON messages shared by the satellite workbench and its Host service. */
import { z } from 'zod'
import { knowledgeSchema, modelSchema, ontologySchema } from './domain.ts'

const referenceSchema = z.string().regex(/^[a-f0-9]{64}$/)
const validationSchema = z.strictObject({
  ontology: z.strictObject({
    status: z.enum(['passed', 'failed']),
    violations: z.array(z.strictObject({ ruleId: z.string(), elementId: z.string(), message: z.string() })),
  }),
  syntax: z.strictObject({
    status: z.enum(['passed', 'failed', 'unavailable', 'error']),
    engine: z.string(), diagnostics: z.array(z.string()),
  }),
})
const retrievalSchema = z.strictObject({
  seeds: z.array(z.string()),
  nodes: z.array(knowledgeSchema.shape.nodes.element.extend({ score: z.number(), path: z.array(z.string()) })),
  edges: knowledgeSchema.shape.edges,
})
const summarySchema = z.strictObject({ id: referenceSchema, name: z.string() })

/** UI operations cannot select a filesystem root or supply parser settings. */
export const uiRequestSchema = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('state') }),
  z.strictObject({ op: z.literal('example') }),
  z.strictObject({ op: z.literal('import'), ontology: ontologySchema, knowledge: knowledgeSchema }),
  z.strictObject({ op: z.literal('openContext'), contextId: referenceSchema }),
  z.strictObject({ op: z.literal('generate'), contextId: referenceSchema, model: modelSchema }),
  z.strictObject({ op: z.literal('read'), revisionId: referenceSchema }),
  z.strictObject({ op: z.literal('search'), contextId: referenceSchema, query: z.string() }),
  z.strictObject({ op: z.literal('evidence'), contextId: referenceSchema, nodeIds: z.array(z.string().min(1)).min(1) }),
  z.strictObject({ op: z.literal('export'), revisionId: referenceSchema }),
])

/** Complete UI responses; ontology validity and parser availability remain independent. */
export const uiResultSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('state'), workspace: z.string(),
    contexts: z.array(summarySchema), revisions: z.array(summarySchema), truncated: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal('revision'), workspace: z.string(), revisionId: referenceSchema, contextId: referenceSchema,
    sha256: referenceSchema, source: z.string(), model: modelSchema, ontology: ontologySchema, validation: validationSchema,
  }),
  z.strictObject({ kind: z.literal('context'), workspace: z.string(), contextId: referenceSchema, ontology: ontologySchema }),
  z.strictObject({ kind: z.literal('search'), workspace: z.string(), contextId: referenceSchema, retrieval: retrievalSchema }),
  z.strictObject({
    kind: z.literal('evidence'), workspace: z.string(), contextId: referenceSchema,
    requested: z.array(z.string()), nodes: knowledgeSchema.shape.nodes, edges: knowledgeSchema.shape.edges, missing: z.array(z.string()),
  }),
  z.strictObject({ kind: z.literal('export'), workspace: z.string(), revisionId: referenceSchema, path: z.string(), sha256: referenceSchema, validation: validationSchema }),
])

/** Validated operation sent through DSH's authenticated Remote transport. */
export type ExecuteRequest = z.infer<typeof uiRequestSchema>
/** JSON response from the selected workspace's immutable snapshots. */
export type ExecuteResult = z.infer<typeof uiResultSchema>
