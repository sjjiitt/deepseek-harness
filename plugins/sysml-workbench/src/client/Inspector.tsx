/** Selection-driven properties, exact evidence and contextual AI drafting. */
import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Button, Input, Tag } from '@deepseek-ai/dsh-client-ui-primitives'
import type { Model } from '../domain.ts'
import type { ElementPatch, WorkbenchFace, WorkbenchState } from './types.ts'
import type { WorkbenchTranslate } from './locales.ts'
import { readDraftModel } from './revision-diff.ts'
import css from './WorkbenchPage.module.css'

/** Independent inspector inputs prevent unrelated operation state from becoming view state. */
export interface InspectorProps extends Pick<WorkbenchFace, 'search' | 'inspectEvidence' | 'setPrompt' | 'askAI' | 'editElement'> {
  document: WorkbenchState['document']
  draft: WorkbenchState['draft']
  selection: WorkbenchState['selection']
  mode: WorkbenchState['view']['inspector']
  retrieval: WorkbenchState['retrieval']
  evidence: WorkbenchState['evidence']
  operations: WorkbenchState['operations']
  prompt: string
  onProposal(): void
  t: WorkbenchTranslate
}

function PropertyEditor({ element, save, t }: { element: Model['elements'][number]; save(patch: ElementPatch): void; t: WorkbenchTranslate }): ReactNode {
  const prefix = useId()
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const attributes: Model['elements'][number]['attributes'] = {}
    for (const [key, value] of Object.entries(element.attributes)) {
      const text = String(fields.get(`attribute:${key}`) ?? '')
      attributes[key] = typeof value === 'number' ? Number(text) : typeof value === 'boolean' ? text === 'true' : text
    }
    save({ name: String(fields.get('name')), description: String(fields.get('description')), attributes })
  }
  return <form className={css.propertyForm} onSubmit={submit}>
    <label htmlFor={`${prefix}-name`}>{t('objectName')}</label><Input id={`${prefix}-name`} name="name" required pattern="[A-Za-z_][A-Za-z0-9_]*" defaultValue={element.name} />
    <label htmlFor={`${prefix}-description`}>{t('description')}</label><textarea id={`${prefix}-description`} name="description" required rows={3} defaultValue={element.description} />
    {Object.entries(element.attributes).map(([key, value]) => <label className={css.attributeEditor} key={key}><span>{key}</span>{typeof value === 'boolean' ? <select name={`attribute:${key}`} defaultValue={String(value)}><option value="true">true</option><option value="false">false</option></select> : <Input name={`attribute:${key}`} type={typeof value === 'number' ? 'number' : 'text'} step="any" required defaultValue={String(value)} />}</label>)}
    <p className={css.panelHint}>{t('attributeHint')}</p><Button type="submit" variant="outline" size="sm">{t('saveProperties')}</Button>
  </form>
}

/** Render the selected object's properties, evidence or AI context. @param props - Selected data and narrow modeling actions. @returns Inspector body. */
export function Inspector({ document, draft, selection, mode, retrieval, evidence, operations, prompt, search, inspectEvidence, setPrompt, askAI, editElement, onProposal, t }: InspectorProps): ReactNode {
  const [query, setQuery] = useState('')
  const panelRef = useRef<HTMLDivElement>(null)
  const prefix = useId()
  const selectedId = selection.kind === 'none' ? null : selection.id
  useEffect(() => { if (panelRef.current) panelRef.current.scrollTop = 0 }, [selection.kind, selectedId, mode])
  const revision = document.revision
  const model = revision?.model
  const element = selection.kind === 'element' ? model?.elements.find(item => item.id === selection.id) : undefined
  const relation = selection.kind === 'relation' ? model?.relations.find(item => item.id === selection.id) : undefined
  const draftModel = useMemo(() => readDraftModel(draft?.text ?? ''), [draft?.text])
  const draftElement = element ? draftModel?.elements.find(item => item.id === element.id) : undefined
  const evidenceIds = element?.evidence ?? (relation ? [...new Set(model?.elements.filter(item => item.id === relation.source || item.id === relation.target).flatMap(item => item.evidence))] : [])
  const matchingDraft = draft?.contextId === document.context?.id
  return <div ref={panelRef} className={css.inspectorContent} role="tabpanel" aria-label={t(mode)}>
    {mode === 'properties' && <>
      {element ? <section className={css.inspectorSection} aria-label={t('elementDetails')}><div className={css.objectHeading}><Tag tone={element.kind === 'requirement' ? 'info' : 'neutral'}>{t(element.kind)}</Tag><h2>{element.name}</h2><code>{element.id}</code></div>
        <dl className={css.propertyList}><dt>{t('classId')}</dt><dd>{element.classId}</dd><dt>{t('description')}</dt><dd>{element.description}</dd></dl>
        <div className={css.sectionLabel}>{t('attributes')}</div><dl className={css.attributeList}>{Object.entries(element.attributes).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{String(value)}</dd></div>)}</dl>
        {!Object.keys(element.attributes).length && <p className={css.panelHint}>{t('noAttributes')}</p>}
        <details className={css.inspectorDisclosure}><summary>{t('editProperties')}</summary>{draftElement && matchingDraft ? <PropertyEditor key={`${draft?.contextId}:${draftElement.id}:${draft?.editVersion}`} element={draftElement} save={patch => editElement(draftElement.id, patch)} t={t} /> : <p className={css.inlineWarning}>{t('draftEditBlocked')}</p>}</details>
      </section> : relation ? <section className={css.inspectorSection} aria-label={t('relationDetails')}><div className={css.objectHeading}><Tag>{t('relation')}</Tag><h2>{relation.type}</h2><code>{relation.id}</code></div><dl className={css.propertyList}><dt>{t('from')}</dt><dd>{model?.elements.find(item => item.id === relation.source)?.name ?? relation.source}<code>{relation.source}</code></dd><dt>{t('to')}</dt><dd>{model?.elements.find(item => item.id === relation.target)?.name ?? relation.target}<code>{relation.target}</code></dd><dt>{t('sysmlMapping')}</dt><dd>{document.context?.ontology.relations.find(item => item.id === relation.type)?.sysml ?? t('unmapped')}</dd></dl></section> : <section className={css.inspectorSection}><div className={css.objectHeading}><Tag>{t('modelFile')}</Tag><h2>{model?.name ?? document.context?.ontology.id ?? t('newModel')}</h2></div><p className={css.panelHint}>{t('selectionHint')}</p></section>}
      <section className={css.inspectorSection}><div className={css.sectionLabel}>{t('currentRevision')}</div><div className={css.revisionStatus}><code>{revision?.id.slice(0, 10) ?? t('noRevision')}</code><Tag tone={draft?.dirty ? 'info' : 'neutral'}>{t(draft?.dirty ? 'draftDirty' : 'draftClean')}</Tag></div><Button variant="outline" size="sm" disabled={!draft} onClick={onProposal}>{t('proposal')}</Button></section>
      <details className={css.inspectorDisclosure}><summary>{t('detailsHeading')}</summary><dl className={css.propertyList}><dt>{t('workspace')}</dt><dd>{document.workspace || t('noWorkspace')}</dd><dt>{t('contextId')}</dt><dd><code>{document.context?.id ?? t('noOntology')}</code></dd><dt>{t('revisionId')}</dt><dd><code>{revision?.id ?? t('noRevision')}</code></dd></dl></details>
    </>}
    {mode === 'evidence' && <>
      <section className={css.inspectorSection} aria-label={t('exactEvidence')}><div className={css.sectionLabel}>{t('exactEvidence')}</div><p className={css.panelHint}>{t('evidenceHint')}</p><div className={css.evidenceIds}>{evidenceIds.map(id => <code key={id}>{id}</code>)}</div>{!evidenceIds.length && <p className={css.panelHint}>{t('noEvidence')}</p>}<Button size="sm" variant="outline" disabled={!document.context || evidenceIds.length === 0 || operations.evidence.phase === 'pending'} onClick={() => inspectEvidence(evidenceIds)}>{t('readEvidence')}</Button>
        {operations.evidence.message && <p className={css.inlineWarning} role="alert">{operations.evidence.message}</p>}
        {evidence?.nodes.map(node => <article className={css.evidenceItem} key={node.id}><h3>{node.label}</h3><p>{node.text}</p><dl className={css.propertyList}><dt>{t('source')}</dt><dd>{node.source}</dd></dl><code>{node.id}</code></article>)}
        {evidence?.missing.map(id => <p className={css.inlineWarning} key={id}>{t('missingEvidence')}: <code>{id}</code></p>)}
      </section>
      <section className={css.inspectorSection} aria-label={t('graphSearch')}><div className={css.sectionLabel}>{t('graphSearch')}</div><form className={css.searchForm} onSubmit={event => { event.preventDefault(); search(query) }}><Input aria-label={t('searchLabel')} value={query} placeholder={t('searchPlaceholder')} onChange={event => setQuery(event.target.value)} /><Button type="submit" variant="outline" size="sm" disabled={!document.context || !query.trim() || operations.retrieval.phase === 'pending'}>{t('search')}</Button></form><p className={css.panelHint}>{t('searchHint')}</p>
        {operations.retrieval.message && <p className={css.inlineWarning} role="alert">{operations.retrieval.message}</p>}
        {retrieval?.result.nodes.map(node => <article key={node.id} className={css.evidenceItem}><h3>{node.label}</h3><p>{node.text}</p><dl className={css.propertyList}><dt>{t('source')}</dt><dd>{node.source}</dd><dt>{t('path')}</dt><dd>{node.path.length ? node.path.join(' → ') : t('seed')}</dd></dl><code>{node.id}</code></article>)}
        {retrieval && retrieval.result.nodes.length === 0 && <p className={css.panelHint}>{t('noResults')}</p>}
        {!!retrieval?.result.edges.length && <details className={css.inspectorDisclosure}><summary>{t('resultRelations')} · {retrieval.result.edges.length}</summary>{retrieval.result.edges.map(edge => <div key={edge.id} className={css.evidenceItem}><code>{edge.source} → {edge.type} → {edge.target}</code></div>)}</details>}
      </section>
    </>}
    {mode === 'assistant' && <section className={css.inspectorSection} aria-label={t('assistant')}><div className={css.assistantLead}><div className={css.sectionLabel}>{t('promptLabel')}</div><p>{t('workflowHint')}</p></div><dl className={css.aiContext}><dt>{t('selectedObject')}</dt><dd>{element?.name ?? relation?.id ?? t('noSelection')}</dd><dt>{t('currentRevision')}</dt><dd><code>{revision?.id.slice(0, 10) ?? t('newModel')}</code></dd><dt>{t('ontology')}</dt><dd>{document.context?.ontology.id ?? t('noOntology')}</dd></dl><label className={css.promptLabel} htmlFor={`${prefix}-prompt`}>{t('promptLabel')}</label><textarea id={`${prefix}-prompt`} rows={6} className={css.promptEditor} value={prompt} placeholder={t('promptPlaceholder')} onChange={event => setPrompt(event.target.value)} /><Button variant="primary" disabled={!document.context || !prompt.trim() || operations.document.phase === 'pending' || operations.assistant.phase === 'pending'} onClick={askAI}>{t('askAI')}</Button><p className={css.panelHint}>{t('aiHint')}</p>{operations.assistant.message && <p className={css.inlineWarning} role="alert">{operations.assistant.message}</p>}<Button variant="ghost" size="sm" disabled={!draft} onClick={onProposal}>{t('proposal')}</Button></section>}
  </div>
}
