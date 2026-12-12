/** Compact model navigation; the selected semantic identity is shared with the canvas. */
import { useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { IconBranchOutlineRegular, IconChecklistOutlineRegular, IconLinkOutlineRegular, Input } from '@deepseek-ai/dsh-client-ui-primitives'
import type { Model, Ontology } from '../domain.ts'
import type { WorkbenchTranslate } from './locales.ts'
import css from './WorkbenchPage.module.css'

/** Explorer selection identifies the kind as well as its model-local ID. */
export type ExplorerSelection = { kind: 'none' } | { kind: 'element' | 'relation'; id: string }

/** Model navigation and ontology entry actions. */
export interface ModelExplorerProps {
  model: Model | null
  ontology: Ontology | null
  selection: ExplorerSelection
  onSelect(selection: ExplorerSelection): void
  onOntology(): void
  t: WorkbenchTranslate
}

/** Render searchable model objects and relations. @param props - Selected document and shared selection callbacks. @returns Model navigator. */
export function ModelExplorer({ model, ontology, selection, onSelect, onOntology, t }: ModelExplorerProps): ReactNode {
  const [query, setQuery] = useState('')
  const match = (text: string) => text.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())
  return <nav className={css.explorerContent} aria-label={t('explorer')}>
    <div className={css.explorerSearch}><Input aria-label={t('modelObjects')} value={query} placeholder={t('modelObjects')} onChange={event => setQuery(event.target.value)} /></div>
    <div className={css.explorerGroups}>
      {(['part', 'requirement'] as const).map(kind => <details key={kind} open className={css.treeGroup}>
        <summary><span>{t(kind === 'part' ? 'modelParts' : 'modelRequirements')}</span><span className={css.counter}>{model?.elements.filter(item => item.kind === kind).length ?? 0}</span></summary>
        <div className={css.treeRows}>{model?.elements.filter(item => item.kind === kind && match(`${item.name} ${item.id} ${item.classId}`)).map(item => <button type="button" key={item.id}
          className={clsx(css.treeRow, selection.kind === 'element' && selection.id === item.id && css.treeSelected)}
          aria-pressed={selection.kind === 'element' && selection.id === item.id} aria-label={`${t('selectElement')}: ${item.name}`}
          onClick={() => onSelect({ kind: 'element', id: item.id })}>
          {kind === 'part' ? <IconBranchOutlineRegular size={15} /> : <IconChecklistOutlineRegular size={15} />}<span>{item.name}</span>
        </button>)}</div>
      </details>)}
      <details className={css.treeGroup}>
        <summary><span>{t('relations')}</span><span className={css.counter}>{model?.relations.length ?? 0}</span></summary>
        <div className={css.treeRows}>{model?.relations.filter(item => match(`${item.type} ${item.id} ${item.source} ${item.target}`)).map(item => <button type="button" key={item.id}
          className={clsx(css.treeRow, selection.kind === 'relation' && selection.id === item.id && css.treeSelected)}
          aria-pressed={selection.kind === 'relation' && selection.id === item.id} aria-label={`${t('relation')}: ${item.id}`}
          onClick={() => onSelect({ kind: 'relation', id: item.id })}>
          <IconLinkOutlineRegular size={15} /><span>{item.id}</span>
        </button>)}</div>
      </details>
    </div>
    <button type="button" className={css.ontologyEntry} onClick={onOntology}><span className={css.sectionLabel}>{t('ontology')}</span><span>{ontology?.id ?? t('noOntology')}</span>{ontology && <small>{ontology.classes.length} {t('classes')} · {ontology.rules.length} {t('rules')}</small>}</button>
  </nav>
}
