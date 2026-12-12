/** Project ontology inspection and append-only context import. */
import { useId, useState, type ReactNode } from 'react'
import { Button, Tag } from '@deepseek-ai/dsh-client-ui-primitives'
import type { Ontology } from '../domain.ts'
import type { WorkbenchTranslate } from './locales.ts'
import css from './WorkbenchPage.module.css'

/** Read-only ontology plus a separately edited import payload. */
export interface OntologyPanelProps { ontology: Ontology | null; busy: boolean; importContext(ontology: string, knowledge: string): void; t: WorkbenchTranslate }

/** Inspect domain classes and rules, or import a new immutable context. @param props - Ontology and import action. @returns Project context panel. */
export function OntologyPanel({ ontology, busy, importContext, t }: OntologyPanelProps): ReactNode {
  const [ontologyText, setOntologyText] = useState('')
  const [knowledgeText, setKnowledgeText] = useState('')
  const prefix = useId()
  return <section className={css.ontologyPanel} aria-label={t('ontologyDetails')}>
    <div className={css.panelTitle}><h2>{ontology?.id ?? t('ontology')}</h2>{ontology && <Tag>{ontology.version}</Tag>}</div>
    {!ontology && <p className={css.panelHint}>{t('noOntology')}</p>}
    {ontology && <><section className={css.ontologySection}><h3>{t('classDefinitions')}</h3>{ontology.classes.map(item => <div className={css.definitionRow} key={item.id}><div><strong>{item.id}</strong><Tag>{t(item.kind)}</Tag></div><span>{t('requiredAttributes')}</span><code>{item.requiredAttributes.join(', ') || t('noAttributes')}</code></div>)}</section>
      <details className={css.ontologySection}><summary>{t('relationDefinitions')} · {ontology.relations.length}</summary>{ontology.relations.map(item => <div className={css.definitionRow} key={item.id}><div><strong>{item.id}</strong><Tag>{item.sysml}</Tag></div><code>{item.sourceClasses.join(', ')} → {item.targetClasses.join(', ')}</code></div>)}</details>
      <details className={css.ontologySection}><summary>{t('constraintRules')} · {ontology.rules.length}</summary>{ontology.rules.map(rule => <div className={css.definitionRow} key={rule.id}><strong>{rule.id}</strong><code>{rule.classId} · {rule.relation}</code><span>{t(rule.direction)} · {t('minimum')}: {rule.min}</span></div>)}</details></>}
    <details className={css.ontologySection} open={!ontology}><summary>{t('importHeading')}</summary><p className={css.panelHint}>{t('importHint')}</p><div className={css.importEditors}><label htmlFor={`${prefix}-ontology`}>{t('ontologyJSON')}<textarea id={`${prefix}-ontology`} rows={7} spellCheck={false} value={ontologyText} onChange={event => setOntologyText(event.target.value)} /></label><label htmlFor={`${prefix}-knowledge`}>{t('knowledgeJSON')}<textarea id={`${prefix}-knowledge`} rows={7} spellCheck={false} value={knowledgeText} onChange={event => setKnowledgeText(event.target.value)} /></label></div><Button variant="primary" size="sm" disabled={busy || !ontologyText.trim() || !knowledgeText.trim()} onClick={() => importContext(ontologyText, knowledgeText)}>{t('importContext')}</Button></details>
  </section>
}
