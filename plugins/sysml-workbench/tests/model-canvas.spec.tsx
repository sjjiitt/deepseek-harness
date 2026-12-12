// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, act } from '@testing-library/react'
import { ModelCanvas, type CanvasLabels, type ModelCanvasProps } from '../src/client/ModelCanvas.tsx'
import { modelSchema, ontologySchema } from '../src/domain.ts'
import type { ModelDiagram } from '../src/client/model-layout.ts'
import modelData from '../examples/model.json'
import ontologyData from '../examples/ontology.json'
import expandedModelData from './fixtures/expanded-satellite-model.json'

const mocks = vi.hoisted(() => ({ layout: vi.fn(), panzoom: vi.fn() }))
vi.mock('../src/client/model-layout.ts', async () => ({
  ...await vi.importActual<typeof import('../src/client/model-layout.ts')>('../src/client/model-layout.ts'), layoutModel: mocks.layout,
}))
vi.mock('@panzoom/panzoom', () => ({ default: mocks.panzoom }))

const labels: CanvasLabels = {
  diagram: '模型图', empty: '没有图元', loading: '正在布局', layoutFailed: '布局失败，保留上次视图', retry: '重试',
  fit: '适应画布', zoomIn: '放大', zoomOut: '缩小', zoomMenu: '缩放比例', zoomControls: '画布缩放',
  part: '部件', requirement: '需求', evidence: '证据', unmapped: '未映射', panHint: '拖动画布移动，滚轮缩放',
}
const model = modelSchema.parse(modelData), ontology = ontologySchema.parse(ontologyData)
const graph: ModelDiagram = {
  width: 600, height: 300,
  nodes: [
    { element: model.elements[0]!, nameLines: [model.elements[0]!.name], x: 20, y: 20, width: 244, height: 80 },
    { element: model.elements[1]!, nameLines: [model.elements[1]!.name], x: 300, y: 140, width: 244, height: 80 },
  ],
  edges: [{ relation: model.relations[0]!, mapping: 'dependency', paths: [[{ x: 142, y: 100 }, { x: 142, y: 120 }, { x: 422, y: 120 }, { x: 422, y: 140 }]], label: { x: 220, y: 100, width: 104, height: 34 } }],
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: Error) => void
  const promise = new Promise<T>((accept, fail) => { resolve = accept; reject = fail })
  return { promise, resolve, reject }
}

function props(overrides: Partial<ModelCanvasProps> = {}): ModelCanvasProps {
  return { model, ontology, mode: 'structure', selectedId: null, onSelect: vi.fn(), viewport: { x: 10, y: 20, scale: 1 }, onViewportChange: vi.fn(), labels, ...overrides }
}

beforeEach(() => {
  mocks.layout.mockReset().mockResolvedValue(graph)
  mocks.panzoom.mockReset().mockImplementation((_element: SVGElement, options: { startScale: number; startX: number; startY: number }) => {
    let scale = options.startScale, x = options.startX, y = options.startY
    return {
      getScale: () => scale, getPan: () => ({ x, y }),
      zoom: vi.fn((next: number) => { scale = next }), pan: vi.fn((nextX: number, nextY: number) => { x = nextX; y = nextY }),
      zoomIn: vi.fn(), zoomOut: vi.fn(), zoomWithWheel: vi.fn(), destroy: vi.fn(), resetStyle: vi.fn(),
    }
  })
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(650)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(550)
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('model canvas interactions', () => {
  it('selects exact model and relation ids with keyboard without recalculating layout', async () => {
    const input = props(), page = render(<ModelCanvas {...input} />)
    const node = await screen.findByRole('button', { name: '部件: LeoConstellation' })
    fireEvent.keyDown(node, { key: 'Enter' })
    expect(input.onSelect).toHaveBeenLastCalledWith('constellation', 'element')
    fireEvent.keyDown(screen.getByRole('button', { name: 'constellation → dependsOn → satellite' }), { key: ' ' })
    expect(input.onSelect).toHaveBeenLastCalledWith('constellationSatellite', 'relation')
    page.rerender(<ModelCanvas {...input} selectedId="constellation" />)
    expect(node.getAttribute('aria-pressed')).toBe('true')
    expect(mocks.layout).toHaveBeenCalledTimes(1)
    expect(mocks.panzoom).toHaveBeenCalledTimes(1)
  })

  it('restores saved viewport, persists gestures, reveals offscreen selections and disposes the controller', async () => {
    const input = props({ viewport: { x: -1500, y: 30, scale: 1.25 } }), page = render(<ModelCanvas {...input} />)
    await screen.findByRole('button', { name: '部件: LeoConstellation' })
    expect(mocks.panzoom.mock.calls[0]![1]).toMatchObject({ startX: -1500, startY: 30, startScale: 1.25 })
    const instance = mocks.panzoom.mock.results[0]!.value
    page.rerender(<ModelCanvas {...input} selectedId="constellation" />)
    expect(instance.pan).toHaveBeenCalledOnce()
    expect(instance.zoom).not.toHaveBeenCalled()
    const positioned = instance.getPan(), node = graph.nodes[0]!
    expect(graph.width * (1 - 1.25) / 2 + (node.x + node.width / 2 + positioned.x) * 1.25).toBeCloseTo(325)
    expect(graph.height * (1 - 1.25) / 2 + (node.y + node.height / 2 + positioned.y) * 1.25).toBeCloseTo(251)
    fireEvent(page.container.querySelector('svg')!, new Event('panzoomchange'))
    expect(input.onViewportChange).toHaveBeenLastCalledWith({ ...instance.getPan(), scale: 1.25 })
    page.unmount()
    expect(instance.destroy).toHaveBeenCalledOnce()
    expect(instance.resetStyle).toHaveBeenCalledOnce()
  })

  it('fits every node of the expanded AI model using the real Panzoom root-SVG transform origin', async () => {
    const realLayout = await vi.importActual<typeof import('../src/client/model-layout.ts')>('../src/client/model-layout.ts')
    // Exercise the browser ESM entry used by the client bundle, rather than its UMD Node entry.
    const realPanzoom = await vi.importActual<typeof import('@panzoom/panzoom')>('@panzoom/panzoom/dist/panzoom.es.js')
    expect(typeof realPanzoom.default).toBe('function')
    expect(vi.isMockFunction(realPanzoom.default)).toBe(false)
    const expandedModel = modelSchema.parse(expandedModelData)
    expect(expandedModel.elements).toHaveLength(11)
    expect(expandedModel.relations).toHaveLength(15)
    const arranged = await realLayout.layoutModel(expandedModel, ontology, 'structure')
    expect(arranged.nodes).toHaveLength(8)
    expect(arranged.edges).toHaveLength(8)
    mocks.layout.mockResolvedValueOnce(arranged)
    mocks.panzoom.mockImplementationOnce(realPanzoom.default)
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(700)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(595.5)
    const page = render(<ModelCanvas {...props({ model: expandedModel, viewport: null })} />)
    await screen.findByRole('button', { name: '部件: GroundStationBeta' })
    expect(mocks.panzoom).toHaveBeenCalledOnce()
    const svg = page.container.querySelector('svg')!
    await waitFor(() => expect(svg.style.transform).toContain('translate'))
    fireEvent.click(screen.getByRole('button', { name: labels.fit }))
    const instance = mocks.panzoom.mock.results[0]!.value as ReturnType<typeof realPanzoom.default>
    const fitScale = instance.getScale(), fitPan = instance.getPan()
    await waitFor(() => expect(svg.style.transform).toBe(`scale(${fitScale}) translate(${fitPan.x}px, ${fitPan.y}px)`))
    expect(svg.style.transformOrigin).toBe('50% 50%')
    expect(fitScale).toBeCloseTo(0.7274047, 5)
    // Apply CSS's center-origin transformation to the actual ELK bounds, independently of the fit implementation.
    const screenX = (x: number): number => arranged.width / 2 + (x - arranged.width / 2 + fitPan.x) * fitScale
    const screenY = (y: number): number => arranged.height / 2 + (y - arranged.height / 2 + fitPan.y) * fitScale
    expect(screenX(0)).toBeCloseTo(16)
    expect(screenX(arranged.width)).toBeCloseTo(684)
    for (const node of arranged.nodes) {
      expect(screenX(node.x)).toBeGreaterThanOrEqual(16)
      expect(screenX(node.x + node.width)).toBeLessThanOrEqual(684)
      expect(screenY(node.y)).toBeGreaterThanOrEqual(16)
      expect(screenY(node.y + node.height)).toBeLessThanOrEqual(595.5 - 48 - 16)
    }
    act(() => { instance.pan(160, 120); instance.zoom(1.3) })
    fireEvent.click(screen.getByRole('button', { name: labels.fit }))
    expect(instance.getScale()).toBe(fitScale)
    expect(instance.getPan()).toEqual(fitPan)
  })

  it('disambiguates an element and relationship that share a valid model id', async () => {
    mocks.layout.mockResolvedValueOnce({ ...graph, edges: [{ ...graph.edges[0]!, relation: { ...graph.edges[0]!.relation, id: 'constellation' } }] })
    render(<ModelCanvas {...props({ selectedId: 'constellation', selectedKind: 'relation' })} />)
    const element = await screen.findByRole('button', { name: '部件: LeoConstellation' })
    expect(element.getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByRole('button', { name: 'constellation → dependsOn → satellite' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('keeps the last graph visible but unselectable on failure, then allows retry', async () => {
    const input = props(), page = render(<ModelCanvas {...input} />)
    const node = await screen.findByRole('button', { name: '部件: LeoConstellation' })
    mocks.layout.mockRejectedValueOnce(new Error('ELK unavailable'))
    page.rerender(<ModelCanvas {...input} model={{ ...model, name: 'Changed' }} />)
    await screen.findByRole('alert')
    expect(node.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(node)
    expect(input.onSelect).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await waitFor(() => expect(node.getAttribute('aria-disabled')).toBe('false'))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('disables the retained graph while another view loads without overwriting its saved viewport', async () => {
    const input = props(), page = render(<ModelCanvas {...input} />)
    await screen.findByRole('button', { name: '部件: LeoConstellation' })
    const originalController = mocks.panzoom.mock.results[0]!.value
    const pending = deferred<ModelDiagram>(), changedViewport = vi.fn()
    mocks.layout.mockReturnValueOnce(pending.promise)
    const traceViewport = { x: 90, y: 40, scale: 1.5 }
    page.rerender(<ModelCanvas {...input} mode="trace" viewport={traceViewport} onViewportChange={changedViewport} />)
    const retainedCanvas = screen.getByRole('group', { name: labels.panHint })
    fireEvent.wheel(retainedCanvas, { deltaY: -100 })
    fireEvent.keyDown(retainedCanvas, { key: '0' })
    fireEvent.keyDown(retainedCanvas, { key: '+' })
    fireEvent(page.container.querySelector('svg')!, new Event('panzoomchange'))
    expect(screen.queryByRole('button', { name: labels.fit })).toBeNull()
    expect(screen.queryByRole('toolbar', { name: labels.zoomControls })).toBeNull()
    expect(originalController.destroy).toHaveBeenCalledOnce()
    expect(originalController.zoomWithWheel).not.toHaveBeenCalled()
    expect(originalController.zoom).not.toHaveBeenCalled()
    expect(originalController.pan).not.toHaveBeenCalled()
    expect(originalController.zoomIn).not.toHaveBeenCalled()
    expect(changedViewport).not.toHaveBeenCalled()
    await act(async () => { pending.resolve({ ...graph, nodes: [graph.nodes[1]!] }); await pending.promise })
    expect(mocks.panzoom.mock.calls[1]![1]).toMatchObject({ startX: 90, startY: 40, startScale: 1.5 })
    expect(screen.getByRole('button', { name: labels.fit })).toBeTruthy()
  })

  it('ignores stale layout results after a view switch and after unmount', async () => {
    const first = deferred<ModelDiagram>(), second = deferred<ModelDiagram>()
    mocks.layout.mockReset().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const input = props(), page = render(<ModelCanvas {...input} />)
    page.rerender(<ModelCanvas {...input} mode="trace" />)
    await act(async () => { second.resolve({ ...graph, nodes: [graph.nodes[1]!] }); await second.promise })
    await act(async () => { first.resolve(graph); await first.promise })
    expect(screen.queryByRole('button', { name: '部件: LeoConstellation' })).toBeNull()
    expect(screen.getByRole('button', { name: '部件: LeoSatellite' })).toBeTruthy()
    const last = deferred<ModelDiagram>()
    mocks.layout.mockReturnValueOnce(last.promise)
    page.rerender(<ModelCanvas {...input} mode="structure" />)
    page.unmount()
    await act(async () => { last.resolve(graph); await last.promise })
    expect(mocks.panzoom).toHaveBeenCalledTimes(1)
  })
})
