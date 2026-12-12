import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as processes from 'node:child_process'
import { PassThrough } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseValidationReport, validateSyntax } from '../src/parser.ts'

vi.mock('node:child_process', async (importOriginal: () => Promise<typeof import('node:child_process')>) => {
  const actual = await importOriginal()
  return { ...actual, spawn: vi.fn(actual.spawn) }
})

const validReport = { status: 'holds', exit: 0, checks: null, diagnostics: null, errors: null, output: ['no errors'] }

async function processFixture(timeoutMs: number, maxBytes = 1000) {
  const base = fileURLToPath(new URL('../.test-data/', import.meta.url))
  await mkdir(base, { recursive: true })
  const directory = await mkdtemp(join(base, 'parser-process-'))
  const path = join(directory, 'model.sysml')
  await writeFile(path, 'package Demo {}', { flag: 'wx' })
  const child = Object.assign(new processes.ChildProcess(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() })
  const started = Promise.withResolvers<void>()
  const killed = Promise.withResolvers<void>()
  const spawn = vi.mocked(processes.spawn).mockImplementationOnce(() => { started.resolve(); return child })
  const kill = vi.spyOn(child, 'kill').mockImplementation(() => { killed.resolve(); return true })
  const controller = new AbortController()
  const result = validateSyntax(path, { cli: process.execPath, timeoutMs, maxBytes }, controller.signal)
  await started.promise
  return { child, spawn, kill, controller, result, killed: killed.promise }
}

afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks() })

describe('OpenSysML validation reports', () => {
  it('accepts a clean report and retains stderr notices', () => {
    expect(parseValidationReport(JSON.stringify(validReport), 'engine notice', 0)).toEqual({
      status: 'passed', engine: 'OpenSysML', diagnostics: ['stderr: engine notice'],
    })
  })

  it('reports syntax and unresolved-reference diagnostics as model failures', () => {
    const report = { ...validReport, status: 'unresolved', exit: 2, errors: ['model did not analyse cleanly'], diagnostics: [{ severity: 'error', message: 'unresolved reference: Missing', file: '<stdin>', line: 3, column: 7, pass: 'name-resolution', code: 'unresolved' }] }
    expect(parseValidationReport(JSON.stringify(report), '', 2)).toEqual({
      status: 'failed', engine: 'OpenSysML', diagnostics: ['<stdin>:3:7: error: unresolved reference: Missing', 'model did not analyse cleanly'],
    })
  })

  it('never accepts invalid JSON, missing fields or a contradictory exit status', () => {
    for (const text of ['not JSON', '{}', JSON.stringify({ ...validReport, diagnostics: 'invalid' })]) {
      expect(parseValidationReport(text, 'engine failure', 0).status).toBe('error')
      expect(parseValidationReport(text, 'engine failure', 0).diagnostics.join('\n')).toContain('engine failure')
    }
    expect(parseValidationReport(JSON.stringify(validReport), '', 2).status).toBe('error')
    expect(parseValidationReport(JSON.stringify(validReport), '', null).status).toBe('error')
    expect(parseValidationReport(JSON.stringify({ ...validReport, status: 'unresolved', exit: 2, errors: ['cannot load library'] }), '', 2).status).toBe('error')
    expect(parseValidationReport(JSON.stringify({ ...validReport, errors: ['unexpected failure'] }), '', 0).status).toBe('error')
  })

  it('retains negative check verdicts and warning diagnostics', () => {
    expect(parseValidationReport(JSON.stringify({ ...validReport, status: 'fails', exit: 1 }), '', 1).status).toBe('failed')
    const result = parseValidationReport(JSON.stringify({ ...validReport, diagnostics: [{ severity: 'warning', message: 'unused declaration', file: '<stdin>', line: 2, column: 1, pass: 'validation', code: 'unused' }] }), '', 0)
    expect(result.status).toBe('passed')
    expect(result.diagnostics).toContain('<stdin>:2:1: warning: unused declaration')
  })
})

describe('parser invocation', () => {
  it('rejects source bytes that changed after the revision was selected', async () => {
    const base = fileURLToPath(new URL('../.test-data/', import.meta.url))
    await mkdir(base, { recursive: true })
    const directory = await mkdtemp(join(base, 'parser-digest-'))
    const path = join(directory, 'model.sysml')
    await writeFile(path, 'package Changed {}', { flag: 'wx' })
    const result = await validateSyntax(path, { cli: process.execPath, timeoutMs: 1000, maxBytes: 1000, expectedSha256: '0'.repeat(64) }, new AbortController().signal)
    expect(result.status).toBe('error')
    expect(result.diagnostics.join(' ')).toContain('digest changed')
    expect(processes.spawn).not.toHaveBeenCalled()
  })

  it('passes source on stdin, disables shells and waits for the exit report', async () => {
    const fixture = await processFixture(10_000)
    expect(fixture.spawn).toHaveBeenCalledWith(process.execPath, ['-json', '-validate', '-'], { windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'] })
    expect(fixture.child.stdin.read().toString()).toBe('package Demo {}')
    fixture.child.stdout.write(JSON.stringify(validReport))
    fixture.child.emit('close', 0)
    expect((await fixture.result).status).toBe('passed')
  })

  it('terminates on output overflow and waits for child close', async () => {
    const fixture = await processFixture(10_000, 32)
    let settled = false
    void fixture.result.then(() => { settled = true })
    fixture.child.stdout.write('x'.repeat(33))
    expect(fixture.kill).toHaveBeenCalledWith('SIGKILL')
    await Promise.resolve()
    expect(settled).toBe(false)
    fixture.child.emit('close', 0)
    expect(await fixture.result).toMatchObject({ status: 'error', diagnostics: [expect.stringContaining('byte limit')] })
  })

  it('reports timeout even if the killed process reports a zero exit', async () => {
    const fixture = await processFixture(20)
    fixture.child.stdout.write(JSON.stringify(validReport))
    await fixture.killed
    fixture.child.emit('close', 0)
    expect(await fixture.result).toMatchObject({ status: 'error', diagnostics: [expect.stringContaining('timeout')] })
  })

  it('propagates cancellation only after its owned child closes', async () => {
    const fixture = await processFixture(10_000)
    let settled = false
    const observed = fixture.result.catch(error => { settled = true; throw error })
    const assertion = expect(observed).rejects.toThrow('cancelled running parser')
    fixture.controller.abort(new Error('cancelled running parser'))
    expect(fixture.kill).toHaveBeenCalledWith('SIGKILL')
    await Promise.resolve()
    expect(settled).toBe(false)
    fixture.child.emit('close', null)
    await assertion
  })

  it('reports an unconfigured engine without pretending validation passed', async () => {
    expect(await validateSyntax('not-read.sysml', { cli: '', timeoutMs: 1000, maxBytes: 1000 }, new AbortController().signal)).toMatchObject({ status: 'unavailable' })
  })

  it('checks source bounds before launching and propagates pre-cancellation', async () => {
    const base = resolve('plugins/sysml-workbench/.test-data')
    await mkdir(base, { recursive: true })
    const directory = await mkdtemp(join(base, 'parser-'))
    const path = join(directory, 'model.sysml')
    await writeFile(path, 'package Demo {}', { flag: 'wx' })
    await expect(validateSyntax(path, { cli: process.execPath, timeoutMs: 1000, maxBytes: 2 }, new AbortController().signal)).rejects.toThrow(/limit/)
    const controller = new AbortController()
    controller.abort(new Error('cancelled before parsing'))
    await expect(validateSyntax(path, { cli: '', timeoutMs: 1000, maxBytes: 1000 }, controller.signal)).rejects.toThrow('cancelled before parsing')
  })

  it('reports an unavailable executable as an engine error', async () => {
    const base = resolve('plugins/sysml-workbench/.test-data')
    await mkdir(base, { recursive: true })
    const directory = await mkdtemp(join(base, 'parser-'))
    const path = join(directory, 'model.sysml')
    await writeFile(path, 'package Demo {}', { flag: 'wx' })
    const result = await validateSyntax(path, { cli: join(directory, 'missing-engine'), timeoutMs: 1000, maxBytes: 1000 }, new AbortController().signal)
    expect(result.status).toBe('error')
    expect(result.diagnostics.join('\n')).toContain('ENOENT')
  })
})
