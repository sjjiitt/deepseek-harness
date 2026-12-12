/** Draft editing and semantic change review remain separate from the compiled model. */
import { useMemo, useState, type ReactNode } from 'react'
import { Button, Tag } from '@deepseek-ai/dsh-client-ui-primitives'
import type { Model } from '../domain.ts'
import { compareModels, readDraftModel, type RevisionChange } from './revision-diff.ts'
import type { WorkbenchTranslate } from './locales.ts'
import css from './WorkbenchPage.module.css'

function fieldValue(model: Model | null, change: RevisionChange, field: string): string {
  if (!model) return ''
  if (change.entity === 'element') {
    const element = model.elements.find(item => item.id === change.id)
    if (!element) return ''
    switch (field) {
      case 'name': return element.name
      case 'kind': return element.kind
      case 'classId': return element.classId
      case 'description': return element.description
      case 'attributes': return JSON.stringify(element.attributes, null, 2)
      case 'evidence': return JSON.stringify(element.evidence, null, 2)
    }
  } else {
    const relation = model.relations.find(item => item.id === change.id)
    if (!relation) return ''
    switch (field) {
      case 'type': return relation.type
      case 'source': return relation.source
      case 'target': return relation.target
    }
  }
  return ''
}

function ChangeDetails({ change, before, after, t }: { change: RevisionChange; before: Model | null; after: Model; t: WorkbenchTranslate }): ReactNode {
  if (change.fields.length === 0) return null
  return <details className={css.changeDetails}><summary>{t('fieldChanges')} · {change.fields.length}</summary>{change.fields.map(field => <div className={css.fieldComparison} key={field}><code>{field}</code><div><span>{t('beforeChange')}</span><pre>{fieldValue(before, change, field)}</pre></div><div><span>{t('afterChange')}</span><pre>{fieldValue(after, change, field)}</pre></div></div>)}</details>
}

/** Draft identity and source text are supplied by the controller. */
export interface ProposalPanelProps {
  draft: { contextId: string; baseRevisionId: string | null; text: string; baselineText: string } | null
  contextId: string | null
  revisionId: string | null
  revisionModel: Model | null
  reviewBase: { contextId: string; revisionId: string; model: Model } | null
  busy: boolean
  onText(value: string): void
  onCompile(): void
  t: WorkbenchTranslate
}

/** Show ID-based draft changes and the secondary JSON editor. @param props - Draft and compile actions. @returns Draft review panel. */
export function ProposalPanel({ draft, contextId, revisionId, revisionModel, reviewBase, busy, onText, onCompile, t }: ProposalPanelProps): ReactNode {
  const [editing, setEditing] = useState(false)
  const candidate = useMemo(() => readDraftModel(draft?.text ?? ''), [draft?.text])
  const baseline = useMemo(() => readDraftModel(draft?.baselineText ?? ''), [draft?.baselineText])
  const diff = useMemo(() => candidate ? compareModels(baseline, candidate) : null, [baseline, candidate])
  const revisionDiff = useMemo(() => revisionModel && reviewBase && reviewBase.contextId === contextId && reviewBase.revisionId !== revisionId ? compareModels(reviewBase.model, revisionModel) : null, [revisionModel, reviewBase, contextId, revisionId])
  if (!draft) return <div className={css.empty}><p>{t('draftUnavailable')}</p></div>
  const dirty = draft.text !== draft.baselineText
  const matchingContext = draft.contextId === contextId
  return <section className={css.proposalPanel} aria-label={t('proposal')}>
    <div className={css.proposalHeader}><div><h2>{t('proposal')}</h2><p>{t('proposalHint')}</p></div><Button variant="primary" disabled={busy || !matchingContext || !draft.text.trim()} onClick={onCompile}>{t('compile')}</Button></div>
    <div className={css.draftMeta}><Tag tone={dirty ? 'info' : 'neutral'}>{t(dirty ? 'draftDirty' : 'draftClean')}</Tag><span>{t('draftBase')} <code>{draft.baseRevisionId?.slice(0, 10) ?? t('newModel')}</code></span></div>
    {!matchingContext && <p className={css.inlineWarning} role="alert">{t('draftMismatch')}</p>}
    {draft.baseRevisionId !== revisionId && <p className={css.inlineWarning}>{t('draftBaseMismatch')}</p>}
    {revisionDiff && <section className={css.revisionComparison} aria-label={t('candidateReview')}><h3>{t('candidateReview')}</h3><p className={css.panelHint}>{t('candidateReviewHint')}</p><div className={css.draftMeta}><code>{reviewBase?.revisionId.slice(0, 10)}</code><span>→</span><code>{revisionId?.slice(0, 10)}</code></div>{revisionDiff.renamed && <p>{t('nameChanged')}</p>}{revisionDiff.changes.map(change => <div className={css.changeRow} key={change.entity + ':' + change.id}><Tag tone={change.kind === 'removed' ? 'danger' : change.kind === 'added' ? 'success' : 'info'}>{t(change.kind)}</Tag><div><span>{change.label}</span><code>{change.id}</code>{revisionModel && <ChangeDetails change={change} before={reviewBase?.model ?? null} after={revisionModel} t={t} />}</div></div>)}{!revisionDiff.renamed && !revisionDiff.changes.length && <p className={css.panelHint}>{t('noChanges')}</p>}</section>}
    <div className={css.subTabs}><button type="button" aria-pressed={!editing} className={!editing ? css.subTabActive : undefined} onClick={() => setEditing(false)}>{t('reviewChanges')}</button><button type="button" aria-pressed={editing} className={editing ? css.subTabActive : undefined} onClick={() => setEditing(true)}>{t('advancedJSON')}</button></div>
    {editing ? <label className={css.draftEditor}>{t('modelJSON')}<textarea spellCheck={false} value={draft.text} onChange={event => onText(event.target.value)} /></label> : <div className={css.changeList}>
      {!diff && <p className={css.inlineWarning}>{t('draftInvalid')}</p>}
      {diff?.renamed && <div className={css.changeRow}><Tag tone="info">{t('changed')}</Tag><span>{t('nameChanged')}</span><code>{candidate?.name}</code></div>}
      {diff?.changes.map(change => <div className={css.changeRow} key={`${change.entity}:${change.id}`}><Tag tone={change.kind === 'added' ? 'success' : change.kind === 'removed' ? 'danger' : 'info'}>{t(change.kind)}</Tag><div><span>{change.label}</span><code>{change.id}</code>{candidate && <ChangeDetails change={change} before={baseline} after={candidate} t={t} />}</div><span className={css.muted}>{t(change.entity === 'element' ? 'element' : 'relation')}</span></div>)}
      {diff && !diff.renamed && diff.changes.length === 0 && <p className={css.panelHint}>{t('noChanges')}</p>}
    </div>}
  </section>
}
