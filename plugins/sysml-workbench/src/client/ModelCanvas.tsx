/** Interactive SysML projections with orthogonal ELK routes and an independently owned viewport. */
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import Panzoom, { type PanzoomObject } from '@panzoom/panzoom'
import { Button, IconRefreshOutlineRegular, ZoomControls } from '@deepseek-ai/dsh-client-ui-primitives'
import type { Model, Ontology } from '../domain.ts'
import { diagramPath, layoutModel, type ModelDiagram, type ModelDiagramMode } from './model-layout.ts'
import css from './ModelCanvas.module.css'

/** Panzoom translations use model-space pixels around the root SVG's center; scale is independent of selection. */
export interface CanvasViewport { x: number; y: number; scale: number }

/** Locale-owned labels supplied by the workbench. */
export interface CanvasLabels {
  diagram: string
  empty: string
  loading: string
  layoutFailed: string
  retry: string
  fit: string
  zoomIn: string
  zoomOut: string
  zoomMenu: string
  zoomControls: string
  part: string
  requirement: string
  evidence: string
  unmapped: string
  panHint: string
}

/** The parent keeps selection and each view's viewport across tab switches and remounts. */
export interface ModelCanvasProps {
  model: Model
  ontology: Ontology
  mode: ModelDiagramMode
  selectedId: string | null
  /** Omitted: match either entity kind by id. Null: no selection. Otherwise disambiguate equal element and relation ids. */
  selectedKind?: 'element' | 'relation' | null
  onSelect: (id: string, kind: 'element' | 'relation') => void
  viewport: CanvasViewport | null
  onViewportChange: (viewport: CanvasViewport) => void
  labels: CanvasLabels
}

interface LayoutState {
  diagram: ModelDiagram | null
  model: Model | null
  ontology: Ontology | null
  mode: ModelDiagramMode
  status: 'loading' | 'ready' | 'error'
}

const ignoreActivity = (): void => {}

function selectByKeyboard(event: KeyboardEvent<SVGGElement>, select: () => void): void {
  if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); select() }
}

function fitViewport(container: HTMLElement, diagram: ModelDiagram, readable: boolean): CanvasViewport {
  const width = Math.max(1, container.clientWidth)
  const height = Math.max(1, container.clientHeight - 48)
  const scale = Math.min(1, Math.max(readable ? 0.875 : 0.25, Math.min((width - 32) / diagram.width, (height - 32) / diagram.height)))
  // Panzoom treats a root SVG as HTML, including its center transform origin and focal-zoom math.
  return {
    scale,
    x: (Math.max(16, (width - diagram.width * scale) / 2) - diagram.width * (1 - scale) / 2) / scale,
    y: (Math.max(16, (height - diagram.height * scale) / 2) - diagram.height * (1 - scale) / 2) / scale,
  }
}

/**
 * Render a model projection; retain the last successful graph while a replacement is loading or fails.
 * @param props - Validated model, ontology, selected entity, locale labels and persisted view callbacks.
 * @returns A keyboard-selectable, pannable SVG canvas with visible layout failures.
 */
export function ModelCanvas({ model, ontology, mode, selectedId, selectedKind, onSelect, viewport, onViewportChange, labels }: ModelCanvasProps): ReactNode {
  const [layout, setLayout] = useState<LayoutState>({ diagram: null, model: null, ontology: null, mode, status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [zoom, setZoom] = useState(viewport?.scale ?? 1)
  const viewportElement = useRef<HTMLDivElement>(null)
  const svgElement = useRef<SVGSVGElement>(null)
  const controller = useRef<PanzoomObject | null>(null)
  const viewportCallback = useRef(onViewportChange)
  const savedViewport = useRef(viewport)
  viewportCallback.current = onViewportChange
  savedViewport.current = viewport
  const markerId = useId().replaceAll(':', '')
  const current = layout.model === model && layout.ontology === ontology && layout.mode === mode && layout.status === 'ready'
  const diagram = layout.diagram
  const interactiveDiagram = useRef<ModelDiagram | null>(null)
  interactiveDiagram.current = current ? diagram : null
  const selected = (id: string, kind: 'element' | 'relation'): boolean => selectedId === id && (selectedKind === undefined || selectedKind === kind)

  useEffect(() => {
    let disposed = false
    setLayout(previous => ({ ...previous, status: 'loading' }))
    void layoutModel(model, ontology, mode).then(result => {
      if (!disposed) setLayout({ diagram: result, model, ontology, mode, status: 'ready' })
    }, () => {
      if (!disposed) setLayout(previous => ({ ...previous, status: 'error' }))
    })
    return () => { disposed = true }
  }, [model, ontology, mode, attempt])

  useEffect(() => {
    const container = viewportElement.current
    const svg = svgElement.current
    if (!container || !svg || !diagram || !current || diagram.nodes.length === 0) return
    const initial = savedViewport.current ?? fitViewport(container, diagram, true)
    const panzoom = Panzoom(svg, {
      canvas: true, animate: false, minScale: 0.25, maxScale: 4, pinchAndPan: true,
      origin: '50% 50%',
      startScale: initial.scale, startX: initial.x, startY: initial.y,
      excludeClass: css.interactive!,
    })
    controller.current = panzoom
    setZoom(initial.scale)
    const changed = (): void => {
      if (interactiveDiagram.current !== diagram) return
      const next = { ...panzoom.getPan(), scale: panzoom.getScale() }
      setZoom(next.scale)
      viewportCallback.current(next)
    }
    const wheel = (event: WheelEvent): void => { if (interactiveDiagram.current === diagram) panzoom.zoomWithWheel(event) }
    svg.addEventListener('panzoomchange', changed)
    container.addEventListener('wheel', wheel, { passive: false })
    return () => {
      svg.removeEventListener('panzoomchange', changed)
      container.removeEventListener('wheel', wheel)
      panzoom.destroy()
      panzoom.resetStyle()
      if (controller.current === panzoom) controller.current = null
    }
  }, [diagram, current])

  useEffect(() => {
    const panzoom = controller.current
    const container = viewportElement.current
    if (!panzoom || !container || !diagram || !current || !selectedId || selectedKind === null) return
    const node = selectedKind === 'relation' ? undefined : diagram.nodes.find(item => item.element.id === selectedId)
    const edge = selectedKind === 'element' ? undefined : diagram.edges.find(item => item.relation.id === selectedId)
    const bounds = node ?? edge?.label
    if (!bounds) return
    const scale = panzoom.getScale(), position = panzoom.getPan()
    const originX = diagram.width * (1 - scale) / 2, originY = diagram.height * (1 - scale) / 2
    const left = originX + (bounds.x + position.x) * scale, top = originY + (bounds.y + position.y) * scale
    if (left + bounds.width * scale >= 16 && left <= container.clientWidth - 16 && top + bounds.height * scale >= 16 && top <= container.clientHeight - 48) return
    panzoom.pan((container.clientWidth / 2 - originX) / scale - bounds.x - bounds.width / 2,
      ((container.clientHeight - 48) / 2 - originY) / scale - bounds.y - bounds.height / 2, { animate: false })
  }, [selectedId, selectedKind, diagram, current])

  const fit = (): void => {
    if (!controller.current || !viewportElement.current || !diagram || !current) return
    const next = fitViewport(viewportElement.current, diagram, false)
    controller.current.zoom(next.scale, { animate: false })
    controller.current.pan(next.x, next.y, { animate: false })
  }
  const canvasKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    const panzoom = controller.current
    if (!panzoom || !current || event.target !== event.currentTarget || event.altKey || event.ctrlKey || event.metaKey) return
    const directions: Record<string, [number, number]> = { ArrowLeft: [48, 0], ArrowRight: [-48, 0], ArrowUp: [0, 48], ArrowDown: [0, -48] }
    const delta = directions[event.key]
    if (delta) {
      const position = panzoom.getPan()
      panzoom.pan(position.x + delta[0] / panzoom.getScale(), position.y + delta[1] / panzoom.getScale())
    } else if (event.key === '+' || event.key === '=') panzoom.zoomIn()
    else if (event.key === '-') panzoom.zoomOut()
    else if (event.key === '0') fit()
    else return
    event.preventDefault()
  }

  return <section className={css.canvas} aria-label={labels.diagram} aria-busy={layout.status === 'loading'} data-model-canvas data-mode={mode}>
    <div className={css.viewport} ref={viewportElement} tabIndex={current ? 0 : -1} role="group" aria-disabled={!current} aria-label={labels.panHint} onKeyDown={canvasKey}>
      {diagram && diagram.nodes.length > 0 && <svg ref={svgElement} className={css.graph} width={diagram.width} height={diagram.height}
        role="group" aria-label={labels.diagram} data-layout-width={diagram.width} data-layout-height={diagram.height}>
        <defs><marker id={markerId} markerWidth="10" markerHeight="10" refX="9" refY="5" orient="auto" markerUnits="userSpaceOnUse">
          <path d="M1 1 L9 5 L1 9" className={css.arrow} />
        </marker></defs>
        {diagram.edges.map(edge => <g key={edge.relation.id} className={`${css.edge} ${css.interactive}`} data-selected={selected(edge.relation.id, 'relation')}
          data-mapping={edge.mapping ?? 'unmapped'} role="button" tabIndex={current ? 0 : -1} aria-disabled={!current}
          aria-pressed={selected(edge.relation.id, 'relation')} aria-label={`${edge.relation.source} → ${edge.relation.type} → ${edge.relation.target}`}
          onClick={() => { if (current) onSelect(edge.relation.id, 'relation') }} onKeyDown={event => { if (current) selectByKeyboard(event, () => onSelect(edge.relation.id, 'relation')) }}>
          <title>{`${edge.relation.id}: ${edge.relation.source} → ${edge.relation.type} → ${edge.relation.target}`}</title>
          {edge.paths.map((points, index) => <g key={`${edge.relation.id}:section:${index}`}>
            <path d={diagramPath(points)} className={css.edgeHit} />
            <path d={diagramPath(points)} className={css.edgeLine} markerEnd={`url(#${markerId})`} />
          </g>)}
          <g transform={`translate(${edge.label.x},${edge.label.y})`} className={css.edgeCaption}>
            <rect width={edge.label.width} height={edge.label.height} rx="5" />
            <text x={edge.label.width / 2} y="12" className={css.mapping}>{edge.mapping ? `«${edge.mapping}»` : labels.unmapped}</text>
            <text x={edge.label.width / 2} y="29" className={css.relationType}>{edge.relation.type}</text>
          </g>
        </g>)}
        {diagram.nodes.map(node => <g key={node.element.id} transform={`translate(${node.x},${node.y})`}
          className={`${css.node} ${css.interactive}`} data-kind={node.element.kind} data-selected={selected(node.element.id, 'element')}
          role="button" tabIndex={current ? 0 : -1} aria-disabled={!current} aria-pressed={selected(node.element.id, 'element')}
          aria-label={`${labels[node.element.kind]}: ${node.element.name}`}
          onClick={() => { if (current) onSelect(node.element.id, 'element') }} onKeyDown={event => { if (current) selectByKeyboard(event, () => onSelect(node.element.id, 'element')) }}>
          <title>{`${node.element.name}\n${node.element.description}\n${labels.evidence}: ${node.element.evidence.join(', ')}`}</title>
          <rect className={css.nodeBody} width={node.width} height={node.height} rx="8" />
          <path className={css.nodeAccent} d={`M1 8 Q1 1 8 1 H${node.width - 8} Q${node.width - 1} 1 ${node.width - 1} 8 V29 H1 Z`} />
          <text className={css.stereotype} x="16" y="20">{`«${node.element.kind}»`}</text>
          {node.nameLines.map((line, index) => <text key={`${node.element.id}:name:${index}`} className={css.nodeName} x="16" y={50 + index * 22}>{line}</text>)}
          <text className={css.nodeClass} x="16" y={node.height - 12}>{node.element.classId}</text>
        </g>)}
      </svg>}
    </div>
    {layout.status === 'loading' && <div className={diagram ? css.pending : css.empty} role="status">{labels.loading}</div>}
    {layout.status === 'error' && <div className={css.notice} role="alert"><span>{labels.layoutFailed}</span>
      <Button size="sm" onClick={() => setAttempt(value => value + 1)}><IconRefreshOutlineRegular size={14} />{labels.retry}</Button>
    </div>}
    {current && diagram?.nodes.length === 0 && <div className={css.empty}>{labels.empty}</div>}
    {current && diagram && diagram.nodes.length > 0 && <>
      <div className={css.hint} aria-hidden="true">{labels.panHint}</div>
      <div className={css.fit}><Button size="sm" onClick={fit}>{labels.fit}</Button></div>
      <ZoomControls zoom={zoom} visible onZoom={value => controller.current?.zoom(value)} onActiveChange={ignoreActivity}
        fit={{ label: labels.fit, selected: false, onSelect: fit }}
        labels={{ controls: labels.zoomControls, menu: labels.zoomMenu, into: labels.zoomIn, out: labels.zoomOut, value: percent => `${percent}%` }} />
    </>}
  </section>
}
