// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { WorkbenchPage, type WorkbenchPageProps } from '../src/client/WorkbenchPage.tsx'
import { zh, type WorkbenchLocaleKey } from '../src/client/locales.ts'
import type { ElementPatch, WorkbenchState } from '../src/client/types.ts'
import { compileModel, modelSchema, ontologySchema } from '../src/domain.ts'
import modelData from '../examples/model.json'
import ontologyData from '../examples/ontology.json'

vi.mock('@panzoom/panzoom', () => ({
  default: (_element: SVGElement, options: { startScale: number; startX: number; startY: number }) => ({
    getScale: () => options.startScale, getPan: () => ({ x: options.startX, y: options.startY }),
    zoom: vi.fn(), pan: vi.fn(), zoomIn: vi.fn(), zoomOut: vi.fn(), zoomWithWheel: vi.fn(), destroy: vi.fn(), resetStyle: vi.fn(),
  }),
}))

afterEach(() => { cleanup(); vi.restoreAllMocks() })

function fixture(configure: (state: WorkbenchState) => void = () => {}) {
  const idle = () => ({ phase: 'idle' as const, message: null })
  const model = modelSchema.parse(modelData), ontology = ontologySchema.parse(ontologyData)
  const state: WorkbenchState = {
    document: {
      workspace: 'D:/models/satellite', context: { id: 'a'.repeat(64), ontology },
      revision: { id: 'b'.repeat(64), contextId: 'a'.repeat(64), sha256: 'c'.repeat(64), model, source: "package 'SatelliteInternetDemo' {}",
        validation: { ontology: { status: 'passed', violations: [] }, syntax: { status: 'passed', engine: 'OpenSysML', diagnostics: [] } } },
    },
    draft: { contextId: 'a'.repeat(64), baseRevisionId: 'b'.repeat(64), text: JSON.stringify(model), baselineText: JSON.stringify(model), editVersion: 0, dirty: false },
    reviewBase: null, selection: { kind: 'none' }, view: { center: 'structure', inspector: 'properties', viewports: { structure: null, trace: null } },
    catalog: { contexts: [{ id: 'a'.repeat(64), name: ontology.id }], revisions: [{ id: 'b'.repeat(64), name: model.name }], truncated: false },
    operations: { catalog: idle(), document: idle(), validation: idle(), retrieval: idle(), evidence: idle(), assistant: idle() },
    retrieval: null, evidence: null, prompt: '构建星地链路模型', exportPath: null,
  }
  configure(state)
  let repaint = () => {}
  const unused = (): never => { throw new Error('This fixture does not expose unrelated shell state') }
  const actions = {
    loadExample: vi.fn(), refresh: vi.fn(), selectRevision: vi.fn(), selectContext: vi.fn(), generate: vi.fn(), validate: vi.fn(), exportModel: vi.fn(),
    search: vi.fn(), importContext: vi.fn(), inspectEvidence: vi.fn(), askAI: vi.fn(),
    setPrompt: vi.fn((prompt: string) => { state.prompt = prompt; repaint() }),
    setModelText: vi.fn((text: string) => { if (state.draft) { state.draft = { ...state.draft, text, dirty: text !== state.draft.baselineText, editVersion: state.draft.editVersion + 1 }; repaint() } }),
    editElement: vi.fn((_id: string, _patch: ElementPatch) => {}),
    selectElement: vi.fn((id: string) => { state.selection = { kind: 'element', id }; repaint() }),
    selectRelation: vi.fn((id: string) => { state.selection = { kind: 'relation', id }; repaint() }),
    clearSelection: vi.fn(() => { state.selection = { kind: 'none' }; repaint() }),
    setCenterView: vi.fn((center: WorkbenchState['view']['center']) => { state.view = { ...state.view, center }; repaint() }),
    setInspector: vi.fn((inspector: WorkbenchState['view']['inspector']) => { state.view = { ...state.view, inspector }; repaint() }),
    setViewport: vi.fn(),
  }
  const props: WorkbenchPageProps = {
    ...actions, useWorkbench: selector => selector(state), t: key => zh[key as WorkbenchLocaleKey] ?? key,
    usePanelInfo: unused, useWorkspaces: unused, useWorkspaceAccess: unused, useSessions: unused,
    useSessionStatus: unused, useSessionRetainInfo: unused, useSessionAccess: unused, useRemoteAccess: unused, useContextMenu: unused,
  }
  const page = render(<WorkbenchPage {...props} />)
  repaint = () => page.rerender(<WorkbenchPage {...props} />)
  return { actions, state, page }
}

describe('satellite modeling workbench', () => {
  it('links a keyboard-selected diagram object to the tree and inspector', async () => {
    const { actions } = fixture()
    const node = await screen.findByRole('button', { name: '部件: SpaceGroundLink' })
    fireEvent.keyDown(node, { key: 'Enter' })
    expect(actions.selectElement).toHaveBeenLastCalledWith('spaceGroundLink')
    const details = screen.getByRole('region', { name: '元素详情' })
    expect(within(details).getByText('availabilityTarget', { selector: 'dt' })).toBeTruthy()
    expect(within(details).getByText('0.995')).toBeTruthy()
    expect(screen.getByRole('button', { name: '选择模型元素: SpaceGroundLink' }).getAttribute('aria-pressed')).toBe('true')
    expect(node.getAttribute('aria-pressed')).toBe('true')
    expect({
      views: within(screen.getByRole('tablist', { name: '工作台视图' })).getAllByRole('tab').map(tab => tab.textContent),
      selectedObject: within(details).getByRole('heading').textContent,
      selectedTree: screen.getByRole('button', { name: '选择模型元素: SpaceGroundLink' }).getAttribute('aria-pressed'),
      inspector: screen.getByRole('tab', { name: '属性' }).getAttribute('aria-selected'),
    }).toMatchSnapshot()
  })

  it('navigates requirements and relationships to the projection that contains them', async () => {
    const { actions, state } = fixture()
    fireEvent.click(screen.getByRole('button', { name: '选择模型元素: LinkAvailabilityRequirement' }))
    expect(state.view.center).toBe('trace')
    await screen.findByRole('button', { name: '需求: LinkAvailabilityRequirement' })
    fireEvent.click(screen.getByRole('button', { name: 'spaceGroundLink → satisfies → availabilityRequirement' }))
    expect(actions.selectRelation).toHaveBeenLastCalledWith('availabilityCoverage')
    const details = screen.getByRole('region', { name: '关系属性' })
    expect(within(details).getByText('SpaceGroundLink')).toBeTruthy()
    expect(within(details).getByText('LinkAvailabilityRequirement')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '选择模型元素: LeoConstellation' }))
    expect(state.view.center).toBe('structure')
    await screen.findByRole('button', { name: '部件: LeoConstellation' })
  })

  it('retains the compiled diagram on failure and exposes diagnostics beside it', async () => {
    fixture(state => {
      state.operations.validation = { phase: 'error', message: '请修复模型中的必需属性' }
      state.document.revision!.validation.ontology = { status: 'failed', violations: [{ ruleId: 'required-attribute', elementId: 'spaceGroundLink', message: 'Missing latencyBudgetMs' }] }
    })
    expect(screen.getByRole('alert').textContent).toContain('请修复')
    await screen.findByRole('button', { name: '部件: SpaceGroundLink' })
    expect(screen.getByRole('button', { name: '导出 SysML' }).hasAttribute('disabled')).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: /问题/ }))
    fireEvent.click(screen.getByRole('button', { name: /Missing latencyBudgetMs/ }))
    expect(screen.getByRole('region', { name: '元素详情' })).toBeTruthy()
  })

  it('sends property edits to the draft without modifying the compiled diagram', async () => {
    const { actions, state } = fixture()
    fireEvent.click(screen.getByRole('button', { name: '选择模型元素: SpaceGroundLink' }))
    fireEvent.click(screen.getByText('修改草稿属性'))
    fireEvent.change(screen.getByLabelText('latencyBudgetMs'), { target: { value: '65' } })
    fireEvent.click(screen.getByRole('button', { name: '写入草稿' }))
    expect(actions.editElement).toHaveBeenLastCalledWith('spaceGroundLink', expect.objectContaining({ attributes: { availabilityTarget: 0.995, latencyBudgetMs: 65 } }))
    expect(state.document.revision?.model.elements.find(item => item.id === 'spaceGroundLink')?.attributes.latencyBudgetMs).toBe(80)
    await screen.findByRole('button', { name: '部件: SpaceGroundLink' })
  })

  it('keeps exact citations separate from query retrieval and graph paths', () => {
    const { actions } = fixture(state => {
      state.selection = { kind: 'element', id: 'spaceGroundLink' }
      state.evidence = { contextId: 'a'.repeat(64), requested: ['need-availability', 'need-latency'], nodes: [{ id: 'need-availability', classId: 'Requirement', label: '可用性原始需要', text: '未批准的需要', source: '用户需要记录' }], edges: [], missing: ['need-latency'] }
      state.retrieval = { contextId: 'a'.repeat(64), query: '轨道', result: { seeds: ['design-orbit'], nodes: [{ id: 'design-orbit', classId: 'Satellite', label: '轨道候选', text: '550 km 为假设', source: '候选方案 A', score: .5, path: ['supports-latency'] }], edges: [] } }
    })
    fireEvent.click(screen.getByRole('tab', { name: '证据节点' }))
    const exact = screen.getByRole('region', { name: '引用的证据' })
    expect(within(exact).getByText('用户需要记录')).toBeTruthy()
    expect(within(exact).queryByText('候选方案 A')).toBeNull()
    fireEvent.click(within(exact).getByRole('button', { name: '读取引用证据' }))
    expect(actions.inspectEvidence).toHaveBeenLastCalledWith(['need-availability', 'need-latency'])
    const retrieval = screen.getByRole('region', { name: '知识图谱检索' })
    expect(within(retrieval).getByText('supports-latency')).toBeTruthy()
    fireEvent.change(within(retrieval).getByLabelText('检索知识与证据'), { target: { value: '时延' } })
    fireEvent.click(within(retrieval).getByRole('button', { name: '检索' }))
    expect(actions.search).toHaveBeenCalledWith('时延')
    const panel = screen.getByRole('tabpanel', { name: '证据节点' })
    panel.scrollTop = 400
    fireEvent.click(screen.getByRole('button', { name: '选择模型元素: LeoConstellation' }))
    expect(panel.scrollTop).toBe(0)
    expect(screen.getByLabelText('检索知识与证据').getAttribute('value')).toBe('时延')
  })

  it('hands AI prompting to DSH and reviews a returned candidate against the captured baseline', () => {
    const { actions } = fixture(state => {
      state.reviewBase = { contextId: 'a'.repeat(64), revisionId: 'd'.repeat(64), model: modelSchema.parse(modelData) }
      state.document.revision!.model.elements[0]!.attributes.satelliteCount = 64
    })
    fireEvent.click(screen.getByRole('tab', { name: 'AI 助手' }))
    fireEvent.change(screen.getByRole('textbox', { name: '描述建模需求' }), { target: { value: '添加网关' } })
    fireEvent.click(screen.getByRole('button', { name: '在 DSH 中继续' }))
    expect(actions.askAI).toHaveBeenCalledOnce()
    expect(actions.setPrompt).toHaveBeenCalledWith('添加网关')
    fireEvent.click(screen.getAllByRole('button', { name: '草稿审阅' })[0]!)
    const comparison = screen.getByRole('region', { name: '候选修订变更' })
    expect(within(comparison).getByText('constellation')).toBeTruthy()
    expect(within(comparison).getByText('修改')).toBeTruthy()
    fireEvent.click(within(comparison).getByText(/字段变更/))
    expect(within(comparison).getByText(/"satelliteCount": 48/)).toBeTruthy()
    expect(within(comparison).getByText(/"satelliteCount": 64/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '编辑 JSON' }))
    fireEvent.change(screen.getByLabelText('模型 JSON 草稿'), { target: { value: '{"name":"Edited"}' } })
    expect(actions.setModelText).toHaveBeenCalledWith('{"name":"Edited"}')
    fireEvent.click(screen.getByRole('button', { name: '编译并校验' }))
    expect(actions.generate).toHaveBeenCalledOnce()
  })

  it('supports ontology-only work and gives discoverable entry actions', () => {
    const { actions } = fixture(state => {
      state.document.revision = null
      state.catalog.revisions = []
      state.draft = { contextId: 'a'.repeat(64), baseRevisionId: null, text: '', baselineText: '', dirty: false, editVersion: 0 }
    })
    expect(screen.getByRole('heading', { name: '项目本体已就绪' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '在 DSH 中继续' }))
    expect(screen.getByRole('textbox', { name: '描述建模需求' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '项目本体' }))
    expect(screen.getByRole('heading', { name: '本体定义' })).toBeTruthy()
    expect(actions.loadExample).not.toHaveBeenCalled()
  })

  it('retains source access through keyboard tab navigation and prevents concurrent export', () => {
    const { state } = fixture(value => { value.operations.validation.phase = 'pending' })
    fireEvent.keyDown(screen.getByRole('tab', { name: '结构' }), { key: 'End' })
    expect(state.view.center).toBe('source')
    expect(screen.getByLabelText('已编译的 SysML v2 源码').textContent).toContain('SatelliteInternetDemo')
    expect(screen.getByRole('button', { name: '导出 SysML' }).hasAttribute('disabled')).toBe(true)
  })

  it('selects a source declaration without leaving the source view', () => {
    const { state, actions } = fixture(value => { value.document.revision!.source = compileModel(value.document.revision!.model, value.document.context!.ontology) })
    fireEvent.click(screen.getByRole('tab', { name: 'SysML' }))
    fireEvent.click(within(screen.getByLabelText('已编译的 SysML v2 源码')).getByRole('button', { name: '选择模型元素: LinkAvailabilityRequirement' }))
    expect(state.view.center).toBe('source')
    expect(actions.selectElement).toHaveBeenCalledWith('availabilityRequirement')
    expect(screen.getByRole('region', { name: '元素详情' }).textContent).toContain('LinkAvailabilityRequirement')
  })
})
