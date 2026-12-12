/** Revision-bound diagnostics with direct navigation to the affected model identity. */
import type { ReactNode } from 'react'
import { Button, Tag } from '@deepseek-ai/dsh-client-ui-primitives'
import type { Model, Validation } from '../domain.ts'
import type { SyntaxValidation } from '../parser.ts'
import type { ExplorerSelection } from './ModelExplorer.tsx'
import type { WorkbenchTranslate } from './locales.ts'
import css from './WorkbenchPage.module.css'

/** Validation belongs to the selected compiled revision, not the editable draft. */
export interface ProblemsPanelProps {
  model: Model | null
  validation: { ontology: Validation; syntax: SyntaxValidation } | null
  pending: boolean
  onSelect(selection: ExplorerSelection): void
  onValidate(): void
  t: WorkbenchTranslate
}

/** Render rule failures and parser diagnostics. @param props - Selected revision diagnostics and navigation actions. @returns Scrollable problem list. */
export function ProblemsPanel({ model, validation, pending, onSelect, onValidate, t }: ProblemsPanelProps): ReactNode {
  return <section className={css.problemContent} aria-label={t('problems')}>
    <div className={css.problemSummary}><span>{t('ontologyStatus')} <Tag tone={validation?.ontology.status === 'passed' ? 'success' : validation ? 'danger' : 'neutral'}>{t(validation?.ontology.status ?? 'unchecked')}</Tag></span><span>{t('syntaxStatus')} <Tag tone={validation?.syntax.status === 'passed' ? 'success' : validation?.syntax.status === 'failed' || validation?.syntax.status === 'error' ? 'danger' : 'neutral'}>{t(validation?.syntax.status ?? 'unchecked')}</Tag></span><Button variant="ghost" disabled={pending || !model} onClick={onValidate}>{t('validate')}</Button></div>
    {pending && <p role="status">{t('checkPending')}</p>}
    {!validation && <p className={css.panelHint}>{t('checksNotRun')}</p>}
    {validation && validation.ontology.violations.length === 0 && <p className={css.panelHint}>{t('noProblems')}</p>}
    {validation?.ontology.violations.map(violation => <button type="button" className={css.problemRow} key={`${violation.ruleId}:${violation.elementId}:${violation.message}`} onClick={() => onSelect({ kind: model?.relations.some(relation => relation.id === violation.elementId) ? 'relation' : 'element', id: violation.elementId })}>
      <code>{violation.elementId}</code><code className={css.muted}>{violation.ruleId}</code><span>{violation.message}</span>
    </button>)}
    {validation?.syntax.diagnostics.map(diagnostic => <div className={css.syntaxDiagnostic} key={diagnostic}><span>{validation.syntax.engine}</span><p>{diagnostic}</p></div>)}
    <p className={css.validationNote}>{t('validationNote')}</p>
  </section>
}
