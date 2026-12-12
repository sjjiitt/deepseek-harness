/** Viewport-filling modeling workbench with a stable canvas and contextual tools. */
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { Button, IconBranchOutlineRegular, IconCodeOutlineRegular, IconPanelLeftOutlineRegular, IconRefreshOutlineRegular, IconSparkleRegular, IconWorkspaceTreeOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type { WorkbenchFace, WorkbenchState } from './types.ts'
import { ModelCanvas, type CanvasLabels } from './ModelCanvas.tsx'
import { ModelExplorer, type ExplorerSelection } from './ModelExplorer.tsx'
import { Inspector } from './Inspector.tsx'
import { ProblemsPanel } from './ProblemsPanel.tsx'
import { ProposalPanel } from './ProposalPanel.tsx'
import { OntologyPanel } from './OntologyPanel.tsx'
import { SourceView } from './SourceView.tsx'
import css from './WorkbenchPage.module.css'

/** The DSH shell supplies runtime seats, locale copy, and scoped controller actions. */
export type WorkbenchPageProps = PropsRuntime<'main'> & PropsLocale<'satelliteSysml'> & InjectFace<WorkbenchFace>
type CenterView = WorkbenchState['view']['center']
const centerViews: CenterView[] = ['structure', 'trace', 'source']

/** Render the workbench using injected document state and actions. @param props - Shell seats and modeling actions. @returns Full-height modeling page. */
export function WorkbenchPage(props: WorkbenchPageProps): ReactNode {
  const { t, useWorkbench, loadExample, refresh, selectRevision, selectContext, generate, validate, exportModel, search, importContext, setPrompt, setModelText, askAI, selectElement, selectRelation, clearSelection, setCenterView, setInspector, setViewport, inspectEvidence, editElement } = props
  const documentState = useWorkbench(value => value.document)
  const draft = useWorkbench(value => value.draft)
  const reviewBase = useWorkbench(value => value.reviewBase)
  const selection = useWorkbench(value => value.selection)
  const view = useWorkbench(value => value.view)
  const catalog = useWorkbench(value => value.catalog)
  const operations = useWorkbench(value => value.operations)
  const retrieval = useWorkbench(value => value.retrieval)
  const evidence = useWorkbench(value => value.evidence)
  const prompt = useWorkbench(value => value.prompt)
  const exportPath = useWorkbench(value => value.exportPath)
  const [auxiliary, setAuxiliary] = useState<'ontology' | 'proposal' | null>(null)
  const [problemsOpen, setProblemsOpen] = useState(false)
  const [width, setWidth] = useState(1152)
  const [explorerChoice, setExplorerChoice] = useState<boolean | null>(null)
  const [inspectorChoice, setInspectorChoice] = useState<boolean | null>(null)
  const pageRef = useRef<HTMLElement>(null)
  const explorerRef = useRef<HTMLElement>(null)
  const inspectorRef = useRef<HTMLElement>(null)
  const explorerButton = useRef<HTMLButtonElement>(null)
  const inspectorButton = useRef<HTMLButtonElement>(null)
  const prefix = useId()
  const explorerOpen = explorerChoice ?? width >= 1040
  const inspectorOpen = inspectorChoice ?? width >= 760
  const explorerDocked = explorerOpen && width >= 1040
  const inspectorDocked = inspectorOpen && width >= 760
  const overlay = (explorerOpen && !explorerDocked) || (inspectorOpen && !inspectorDocked)
  const revision = documentState.revision
  const context = documentState.context
  const busy = operations.document.phase === 'pending'
  const validation = revision?.validation ?? null
  const problemCount = (validation?.ontology.violations.length ?? 0) + (validation?.syntax.diagnostics.length ?? 0)
  const exportReady = validation?.ontology.status === 'passed' && validation.syntax.status === 'passed'
  useEffect(() => {
    const page = pageRef.current
    if (!page || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(entries => {
      const entry = entries[0]
      if (entry) setWidth(entry.contentRect.width)
    })
    observer.observe(page)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (!explorerOpen && explorerRef.current?.contains(document.activeElement)) explorerButton.current?.focus()
    if (!inspectorOpen && inspectorRef.current?.contains(document.activeElement)) inspectorButton.current?.focus()
  }, [explorerOpen, inspectorOpen])
  const select = useCallback((next: ExplorerSelection) => {
    if (next.kind === 'element') selectElement(next.id)
    else if (next.kind === 'relation') selectRelation(next.id)
    else clearSelection()
    const model = revision?.model
    if (!model || next.kind === 'none') return
    const requirements = new Set(model.elements.filter(item => item.kind === 'requirement').map(item => item.id))
    const traceRelations = model.relations.filter(item => requirements.has(item.source) || requirements.has(item.target))
    const traceIds = new Set([...requirements, ...traceRelations.flatMap(item => [item.source, item.target])])
    if (next.kind === 'element' && requirements.has(next.id)) setCenterView('trace')
    else if (next.kind === 'relation' && traceRelations.some(item => item.id === next.id)) setCenterView('trace')
    else if (view.center === 'trace' && (next.kind === 'element' ? !traceIds.has(next.id) : !traceRelations.some(item => item.id === next.id))) setCenterView('structure')
    setAuxiliary(null)
  }, [selectElement, selectRelation, clearSelection, revision?.model, view.center, setCenterView])
  const selectCanvas = useCallback((id: string, kind: 'element' | 'relation') => {
    select({ id, kind })
  }, [select])
  const selectSource = useCallback((next: WorkbenchState['selection']) => {
    if (next.kind === 'element') selectElement(next.id)
    else if (next.kind === 'relation') selectRelation(next.id)
    else clearSelection()
  }, [selectElement, selectRelation, clearSelection])
  const closeOverlay = () => {
    if (!explorerDocked) { setExplorerChoice(false); explorerButton.current?.focus() }
    if (!inspectorDocked) { setInspectorChoice(false); inspectorButton.current?.focus() }
  }
  const showAssistant = () => { setInspector('assistant'); setInspectorChoice(true); if (width < 1040) setExplorerChoice(false) }
  const labels: CanvasLabels = {
    diagram: t('graphLabel'), empty: t('emptyDiagram'), loading: t('diagramLoading'), layoutFailed: t('layoutFailed'),
    retry: t('retry'), fit: t('fit'), zoomIn: t('zoomIn'), zoomOut: t('zoomOut'), zoomMenu: t('zoomMenu'),
    zoomControls: t('zoomControls'), part: t('part'), requirement: t('requirement'), evidence: t('evidence'), unmapped: t('unmapped'), panHint: t('panHint'),
  }
  const selectedId = selection.kind === 'none' ? null : selection.id
  return <main ref={pageRef} className={css.page} aria-label={t('title')} onKeyDown={event => {
    if (event.key === 'Escape' && overlay) { event.preventDefault(); closeOverlay() }
  }}>
    <header className={css.documentBar}>
      <div className={css.documentIdentity}><IconBranchOutlineRegular size={18} /><div><h1>{revision?.model.name ?? t('title')}</h1><span>{context?.ontology.id ?? t('noRevision')}{revision && ' · ' + t('currentRevision')}</span></div></div>
      <div className={css.documentActions}>
        <select className={css.revisionSelect} aria-label={t('selectRevision')} value={revision?.id ?? ''} disabled={busy || catalog.revisions.length === 0} onChange={event => selectRevision(event.target.value)}>
          {!revision && <option value="">{t('selectRevision')}</option>}
          {revision && !catalog.revisions.some(item => item.id === revision.id) && <option value={revision.id}>{revision.model.name} · {revision.id.slice(0, 8)}</option>}
          {catalog.revisions.map(item => <option key={item.id} value={item.id}>{item.name} · {item.id.slice(0, 8)}</option>)}
        </select>
        <Tooltip label={t('refresh')} portal><Button size="sm" variant="toolbar" aria-label={t('refresh')} disabled={operations.catalog.phase === 'pending'} onClick={refresh}><IconRefreshOutlineRegular size={16} /></Button></Tooltip>
        <Button variant="primary" size="sm" disabled={busy || operations.validation.phase === 'pending' || !exportReady} onClick={exportModel}>{t('export')}</Button>
      </div>
    </header>
    <div className={css.viewBar}>
      <Button ref={explorerButton} size="sm" variant="toolbar" aria-pressed={explorerOpen} aria-controls={prefix + '-explorer'} onClick={() => { setExplorerChoice(!explorerOpen); if (width < 1040) setInspectorChoice(false) }}><IconPanelLeftOutlineRegular size={15} /><span>{t('openExplorer')}</span></Button>
      <div className={css.viewTabs} role="tablist" aria-label={t('viewLabel')}>{centerViews.map((mode, index) => <button type="button" key={mode} id={prefix + '-' + mode} role="tab" aria-selected={!auxiliary && view.center === mode} aria-controls={prefix + '-canvas'} tabIndex={!auxiliary && view.center === mode ? 0 : -1} className={clsx(css.viewTab, !auxiliary && view.center === mode && css.viewTabActive)} onClick={() => { setCenterView(mode); setAuxiliary(null) }} onKeyDown={event => {
        const next = event.key === 'ArrowRight' ? (index + 1) % centerViews.length : event.key === 'ArrowLeft' ? (index + centerViews.length - 1) % centerViews.length : event.key === 'Home' ? 0 : event.key === 'End' ? centerViews.length - 1 : -1
        if (next >= 0) { event.preventDefault(); const value = centerViews[next]!; setCenterView(value); setAuxiliary(null); document.getElementById(prefix + '-' + value)?.focus() }
      }}>{mode === 'structure' ? <IconBranchOutlineRegular size={15} /> : mode === 'trace' ? <IconWorkspaceTreeOutlineRegular size={15} /> : <IconCodeOutlineRegular size={15} />}{t(mode === 'source' ? 'sourceView' : mode)}</button>)}</div>
      <div className={css.secondaryTools}><Button size="sm" variant="toolbar" aria-pressed={auxiliary === 'proposal'} disabled={!draft} onClick={() => setAuxiliary(auxiliary === 'proposal' ? null : 'proposal')}>{t('proposal')}{draft?.dirty && <span className={css.dirtyDot} />}</Button><Button size="sm" variant="toolbar" aria-pressed={auxiliary === 'ontology'} onClick={() => setAuxiliary(auxiliary === 'ontology' ? null : 'ontology')}>{t('ontology')}</Button></div>
      <Button ref={inspectorButton} size="sm" variant="toolbar" aria-pressed={inspectorOpen} aria-controls={prefix + '-inspector'} onClick={() => { setInspectorChoice(!inspectorOpen); if (width < 1040) setExplorerChoice(false) }}><span>{t('openInspector')}</span></Button>
    </div>
    {(operations.document.message || operations.catalog.message || operations.validation.message || exportPath) && <div className={css.feedback} aria-live="polite">{operations.document.message && <p role="alert">{operations.document.message}</p>}{operations.catalog.message && <p role="alert">{operations.catalog.message}</p>}{operations.validation.message && <p role="alert">{operations.validation.message}</p>}{exportPath && <p>{t('exportPath')} <code>{exportPath}</code></p>}</div>}
    <div className={clsx(css.workArea, explorerDocked && css.withExplorer, inspectorDocked && css.withInspector)}>
      {overlay && <button className={css.panelBackdrop} type="button" aria-label={t('closePanel')} onClick={closeOverlay} />}
      <aside ref={explorerRef} id={prefix + '-explorer'} hidden={!explorerOpen} className={clsx(css.explorer, !explorerDocked && css.explorerOverlay)}>
        <div className={css.paneHeading}><h2>{t('explorer')}</h2>{!explorerDocked && <Button size="sm" onClick={closeOverlay}>{t('closePanel')}</Button>}</div>
        {catalog.contexts.length > 0 && <div className={css.contextSelector}><select aria-label={t('selectContext')} value={context?.id ?? ''} disabled={busy} onChange={event => selectContext(event.target.value)}>{!context && <option value="">{t('selectContext')}</option>}{context && !catalog.contexts.some(item => item.id === context.id) && <option value={context.id}>{context.ontology.id}</option>}{catalog.contexts.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</select></div>}
        <ModelExplorer model={revision?.model ?? null} ontology={context?.ontology ?? null} selection={selection} onSelect={select} onOntology={() => { setAuxiliary('ontology'); if (!explorerDocked) setExplorerChoice(false) }} t={t} />
        <div className={css.explorerFooter}><Button variant="ghost" size="sm" disabled={busy} onClick={loadExample}>{t('loadExample')}</Button></div>
      </aside>
      <section id={prefix + '-canvas'} className={css.centerPane} role="tabpanel" aria-label={auxiliary ? t(auxiliary === 'proposal' ? 'proposal' : 'ontology') : t(view.center === 'source' ? 'sourceView' : view.center)} aria-busy={busy}>
        {auxiliary && <div className={css.auxiliaryBar}><span>{t(auxiliary === 'proposal' ? 'proposal' : 'ontologyDetails')}</span><Button size="sm" variant="ghost" onClick={() => setAuxiliary(null)}>{t('closeDetails')}</Button></div>}
        {auxiliary === 'proposal' ? <ProposalPanel draft={draft} contextId={context?.id ?? null} revisionId={revision?.id ?? null} revisionModel={revision?.model ?? null} reviewBase={reviewBase} busy={busy} onText={setModelText} onCompile={generate} t={t} /> : auxiliary === 'ontology' ? <OntologyPanel ontology={context?.ontology ?? null} busy={busy} importContext={importContext} t={t} /> : view.center === 'source' ? revision && context ? <SourceView model={revision.model} ontology={context.ontology} source={revision.source} selection={selection} onSelect={selectSource} t={t} /> : <div className={css.empty}><p>{t('noSource')}</p></div> : revision && context ? <ModelCanvas model={revision.model} ontology={context.ontology} mode={view.center} selectedId={selectedId} selectedKind={selection.kind === 'none' ? null : selection.kind} onSelect={selectCanvas} viewport={view.viewports[view.center]} onViewportChange={value => setViewport(view.center === 'trace' ? 'trace' : 'structure', value)} labels={labels} /> : <div className={css.empty}><IconBranchOutlineRegular size={32} /><div><h2>{t(context ? 'contextReady' : 'emptyTitle')}</h2><p>{t(context ? 'contextReadyHint' : 'emptyBody')}</p></div><div className={css.emptyActions}><Button variant="primary" size="sm" disabled={busy} onClick={context ? showAssistant : loadExample}>{t(context ? 'askAI' : 'loadExample')}</Button><Button variant="outline" size="sm" onClick={() => setAuxiliary('ontology')}>{t(context ? 'ontologyDetails' : 'importContext')}</Button></div></div>}
        <div className={css.problemDock}><button type="button" className={css.problemToggle} aria-expanded={problemsOpen} aria-controls={prefix + '-problems'} onClick={() => setProblemsOpen(!problemsOpen)}><span>{t('problems')}</span><span className={css.counter}>{problemCount}</span><span className={css.problemStatus}>{t(validation?.ontology.status ?? 'unchecked')} · {t('ontologyStatus')}</span><span>{problemsOpen ? '−' : '+'}</span></button>{problemsOpen && <div id={prefix + '-problems'} className={css.problemsDrawer}><ProblemsPanel model={revision?.model ?? null} validation={validation} pending={operations.validation.phase === 'pending'} onSelect={select} onValidate={validate} t={t} />{operations.validation.message && <p role="alert" className={css.inlineWarning}>{operations.validation.message}</p>}</div>}</div>
      </section>
      <aside ref={inspectorRef} id={prefix + '-inspector'} hidden={!inspectorOpen} className={clsx(css.inspector, !inspectorDocked && css.inspectorOverlay)} aria-label={t('openInspector')}>
        <div className={css.inspectorTabs} role="tablist" aria-label={t('openInspector')}>{(['properties', 'evidence', 'assistant'] as const).map(mode => <button type="button" role="tab" key={mode} aria-selected={view.inspector === mode} className={clsx(css.inspectorTab, view.inspector === mode && css.inspectorTabActive)} onClick={() => setInspector(mode)}>{mode === 'assistant' && <IconSparkleRegular size={14} />}{t(mode)}</button>)}</div>
        {!inspectorDocked && <Button size="sm" className={css.overlayClose} onClick={closeOverlay}>{t('closePanel')}</Button>}
        <Inspector document={documentState} draft={draft} selection={selection} mode={view.inspector} retrieval={retrieval} evidence={evidence} operations={operations} prompt={prompt} search={search} inspectEvidence={inspectEvidence} setPrompt={setPrompt} askAI={askAI} editElement={editElement} onProposal={() => { setAuxiliary('proposal'); if (!inspectorDocked) setInspectorChoice(false) }} t={t} />
      </aside>
    </div>
    <footer className={css.statusBar}><span>{t('syntaxStatus')}: {t(validation?.syntax.status ?? 'unchecked')}</span><button type="button" onClick={() => setAuxiliary('proposal')} disabled={!draft}>{t(draft?.dirty ? 'draftDirty' : 'draftClean')}</button><Tooltip label={t('exampleNote')} openOnClick portal><button type="button">{t('exampleAssumptions')}</button></Tooltip><span className={css.statusRevision}>{revision?.id.slice(0, 8) ?? t('newModel')}</span></footer>
  </main>
}
