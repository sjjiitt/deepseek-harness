/** Identity-based model changes used to review a structured draft. */
import { modelSchema, type Model } from '../domain.ts'

/** A change refers to a stable model element or relation identity. */
export interface RevisionChange {
  kind: 'added' | 'changed' | 'removed'
  entity: 'element' | 'relation'
  id: string
  label: string
  fields: string[]
}

/** A draft comparison includes model naming separately from object changes. */
export interface RevisionDiff { renamed: boolean; changes: RevisionChange[] }

function elementFields(before: Model['elements'][number], after: Model['elements'][number]): string[] {
  const fields = (['name', 'kind', 'classId', 'description'] as const).filter(field => before[field] !== after[field]) as string[]
  const keys = new Set([...Object.keys(before.attributes), ...Object.keys(after.attributes)])
  if ([...keys].some(key => before.attributes[key] !== after.attributes[key])) fields.push('attributes')
  if (JSON.stringify([...before.evidence].sort()) !== JSON.stringify([...after.evidence].sort())) fields.push('evidence')
  return fields
}

/** Compare valid model documents without treating array order as a model edit. @param before - Selected baseline, or null for a new model. @param after - Proposed model. @returns Changes located by real element and relation IDs. */
export function compareModels(before: Model | null, after: Model): RevisionDiff {
  const changes: RevisionChange[] = []
  const previousElements = new Map(before?.elements.map(item => [item.id, item]) ?? [])
  for (const item of after.elements) {
    const previous = previousElements.get(item.id)
    if (!previous) changes.push({ kind: 'added', entity: 'element', id: item.id, label: item.name, fields: [] })
    else {
      const fields = elementFields(previous, item)
      if (fields.length) changes.push({ kind: 'changed', entity: 'element', id: item.id, label: item.name, fields })
      previousElements.delete(item.id)
    }
  }
  for (const item of previousElements.values()) changes.push({ kind: 'removed', entity: 'element', id: item.id, label: item.name, fields: [] })
  const previousRelations = new Map(before?.relations.map(item => [item.id, item]) ?? [])
  for (const item of after.relations) {
    const previous = previousRelations.get(item.id)
    if (!previous) changes.push({ kind: 'added', entity: 'relation', id: item.id, label: item.type, fields: [] })
    else {
      const fields = (['type', 'source', 'target'] as const).filter(field => previous[field] !== item[field])
      if (fields.length) changes.push({ kind: 'changed', entity: 'relation', id: item.id, label: item.type, fields })
      previousRelations.delete(item.id)
    }
  }
  for (const item of previousRelations.values()) changes.push({ kind: 'removed', entity: 'relation', id: item.id, label: item.type, fields: [] })
  return { renamed: before !== null && before.name !== after.name, changes }
}

/** Parse an editable JSON draft for preview; invalid content stays editable. @param text - Draft JSON. @returns Valid model or null while the draft is incomplete. */
export function readDraftModel(text: string): Model | null {
  try {
    const result = modelSchema.safeParse(JSON.parse(text))
    return result.success ? result.data : null
  } catch (error) {
    // Incomplete JSON is expected while typing; compilation reports its diagnostic.
    if (error instanceof SyntaxError) return null
    throw error
  }
}
