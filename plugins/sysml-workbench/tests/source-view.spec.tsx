// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { SourceView, sourceDeclarations } from '../src/client/SourceView.tsx'
import { compileModel, modelSchema, ontologySchema } from '../src/domain.ts'
import { zh } from '../src/client/locales.ts'
import modelData from '../examples/model.json'
import ontologyData from '../examples/ontology.json'

afterEach(cleanup)

describe('compiled source navigation', () => {
  it('maps exact declaration positions while ignoring declaration-like text inside multiline documentation', () => {
    const model = modelSchema.parse(modelData), ontology = ontologySchema.parse(ontologyData)
    model.elements[0]!.description = "Documentation\n  part 'LeoSatellite' {\n  satisfy 'Fake' by 'Fake';\nStill documentation"
    const source = compileModel(model, ontology), lines = source.trimEnd().split('\n')
    const declarations = sourceDeclarations(model, ontology, source)
    expect(declarations).toHaveLength(model.elements.length + model.relations.length)
    expect(declarations.find(item => item.id === 'satellite')?.line).toBeGreaterThan(lines.indexOf("  part 'LeoSatellite' {"))
    for (const item of declarations.filter(item => item.kind === 'element')) expect(lines[item.line]).toContain("'" + item.name + "' {")
    expect(declarations.some(item => lines[item.line]?.includes("'Fake'"))).toBe(false)
  })

  it('keeps repeated relation statements associated with their actual distinct ids', () => {
    const model = modelSchema.parse(modelData), ontology = ontologySchema.parse(ontologyData)
    model.relations.push({ ...model.relations[0]!, id: 'repeatedDependency' })
    const declarations = sourceDeclarations(model, ontology, compileModel(model, ontology))
    const first = declarations.find(item => item.id === 'constellationSatellite')!
    const repeated = declarations.find(item => item.id === 'repeatedDependency')!
    expect(first.line).not.toBe(repeated.line)
    expect(repeated.kind).toBe('relation')
  })

  it('highlights a selected declaration and emits exact selection from another declaration', () => {
    const model = modelSchema.parse(modelData), ontology = ontologySchema.parse(ontologyData), select = vi.fn()
    const source = compileModel(model, ontology)
    render(<SourceView model={model} ontology={ontology} source={source} selection={{ kind: 'element', id: 'spaceGroundLink' }} onSelect={select} t={key => zh[key]} />)
    expect(screen.getByRole('button', { name: '选择模型元素: SpaceGroundLink' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: '关系: availabilityCoverage' }))
    expect(select).toHaveBeenCalledWith({ kind: 'relation', id: 'availabilityCoverage' })
  })

  it('leaves unmatched stored source readable without claiming a model association', () => {
    const model = modelSchema.parse(modelData), ontology = ontologySchema.parse(ontologyData)
    const source = "// external source\npart 'LeoSatellite';\n"
    expect(sourceDeclarations(model, ontology, source)).toEqual([])
    render(<SourceView model={model} ontology={ontology} source={source} selection={{ kind: 'none' }} onSelect={vi.fn()} t={key => zh[key]} />)
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByLabelText('已编译的 SysML v2 源码').textContent).toContain('LeoSatellite')
  })
})
