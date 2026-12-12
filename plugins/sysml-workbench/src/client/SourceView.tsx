/** Read-only generated source with exact model-to-declaration navigation. */
import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import clsx from 'clsx'
import { compileModel, type Model, type Ontology } from '../domain.ts'
import type { WorkbenchSelection } from './types.ts'
import type { WorkbenchTranslate } from './locales.ts'
import css from './WorkbenchPage.module.css'

/** A generated declaration is identified by its immutable source line and semantic ID. */
export interface SourceDeclaration { line: number; kind: 'element' | 'relation'; id: string; name: string }

/** Locate generated declarations only when source bytes match this compiler's output. @param model - Compiled revision model. @param ontology - Revision ontology mapping. @param source - Stored source. @returns Zero-based declaration lines; different compiler output remains read-only and unlinked. */
export function sourceDeclarations(model: Model, ontology: Ontology, source: string): SourceDeclaration[] {
  if (compileModel(model, ontology) !== source) return []
  const declarations: SourceDeclaration[] = []
  let line = 1
  for (const element of model.elements) {
    declarations.push({ line, kind: 'element', id: element.id, name: element.name })
    line += 2 + element.description.split('\n').length + Object.keys(element.attributes).length
  }
  for (const relation of model.relations) {
    declarations.push({ line, kind: 'relation', id: relation.id, name: relation.id })
    line++
  }
  return declarations
}

function highlight(line: string): ReactNode {
  let offset = 0
  return line.split(/('(?:[^']*)'|"(?:\\.|[^"\\])*"|\b(?:package|part|requirement|attribute|satisfy|by|dependency|from|to|true|false)\b|\b\d+(?:\.\d+)?\b)/g).filter(Boolean).map(token => {
    const start = offset
    offset += token.length
    const tone = /^['"]/.test(token) ? css.sourceString : /^\d/.test(token) ? css.sourceNumber : /^(package|part|requirement|attribute|satisfy|by|dependency|from|to|true|false)$/.test(token) ? css.sourceKeyword : undefined
    return <span className={tone} key={start}>{token}</span>
  })
}

/** Immutable source and selected identity; a source click does not switch projections. */
export interface SourceViewProps {
  model: Model
  ontology: Ontology
  source: string
  selection: WorkbenchSelection
  onSelect(selection: WorkbenchSelection): void
  t: WorkbenchTranslate
}

/** Render source lines and reveal the selected declaration. @param props - Compiled revision and selection actions. @returns Navigable read-only source. */
export function SourceView({ model, ontology, source, selection, onSelect, t }: SourceViewProps): ReactNode {
  const selectedLine = useRef<HTMLButtonElement>(null)
  const declarations = useMemo(() => new Map(sourceDeclarations(model, ontology, source).map(item => [item.line, item])), [model, ontology, source])
  const selectionId = selection.kind === 'none' ? null : selection.id
  useEffect(() => { selectedLine.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }) }, [selection.kind, selectionId, source])
  const lines = source.trimEnd().split('\n')
  let comment = false
  return <div className={css.sourcePane}><div className={css.sourceHeading}><span>{model.name + '.sysml'}</span><span>{t('sourceCompiled')}</span></div><div className={css.sourceLines} aria-label={t('sourceLabel')}>
    {lines.map((line, index) => {
      const declaration = declarations.get(index)
      const selected = declaration && selection.kind === declaration.kind && selectionId === declaration.id
      const isComment = comment || line.trimStart().startsWith('doc /*')
      if (isComment) comment = !line.includes('*/')
      const content = <><span className={css.lineNumber} aria-hidden="true">{index + 1}</span><code className={isComment ? css.sourceComment : undefined}>{isComment ? line : highlight(line)}</code></>
      // The line index identifies an immutable source position, not an editable list item.
      return declaration ? <button type="button" key={index} ref={selected ? selectedLine : undefined} className={clsx(css.sourceLine, css.sourceDeclaration, selected && css.sourceSelected)} aria-pressed={Boolean(selected)} aria-label={(declaration.kind === 'element' ? t('selectElement') : t('relation')) + ': ' + declaration.name} onClick={() => onSelect({ kind: declaration.kind, id: declaration.id })}>{content}</button> : <div className={css.sourceLine} key={index}>{content}</div>
    })}
  </div></div>
}
