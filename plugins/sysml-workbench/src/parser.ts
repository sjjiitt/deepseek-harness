/** Bounded OpenSysML subprocess validation; an unavailable engine never produces a pass. */
import { spawn } from 'node:child_process'
import { z } from 'zod'
import { digest, readBounded } from './storage.ts'

/** The configured executable and limits used for a single validation. */
export interface ParserOptions {
  cli: string
  timeoutMs: number
  maxBytes: number
  /** When supplied, reject bytes that differ from the selected model revision; absent validates the file as read. */
  expectedSha256?: string
}

/** Model findings remain distinct from unavailable or malfunctioning validation infrastructure. */
export interface SyntaxValidation {
  status: 'passed' | 'failed' | 'unavailable' | 'error'
  engine: string
  diagnostics: string[]
}

const reportSchema = z.object({
  status: z.enum(['holds', 'fails', 'unresolved']),
  exit: z.number().int().min(0).max(3),
  diagnostics: z.array(z.object({
    severity: z.enum(['error', 'warning', 'info']),
    message: z.string(),
    file: z.string(),
    line: z.number().int().nonnegative(),
    column: z.number().int().nonnegative(),
    pass: z.string(),
    code: z.string(),
  })).nullable(),
  errors: z.array(z.string()).nullable(),
})

/** Decode the process report, retaining stderr and refusing contradictory success claims.
 * @param stdout - Complete bounded JSON output.
 * @param stderr - Complete bounded diagnostic stream.
 * @param exitCode - Observed process exit; null means it was signalled.
 * @returns Separate model and infrastructure outcomes.
 */
export function parseValidationReport(stdout: string, stderr: string, exitCode: number | null): SyntaxValidation {
  const diagnostics = stderr.trim() ? [`stderr: ${stderr.trim()}`] : []
  let value: unknown
  try { value = JSON.parse(stdout) } catch (error) {
    return { status: 'error', engine: 'OpenSysML', diagnostics: [...diagnostics, `Engine returned invalid JSON: ${error instanceof Error ? error.message : String(error)}`, stdout] }
  }
  const parsed = reportSchema.safeParse(value)
  if (!parsed.success) return { status: 'error', engine: 'OpenSysML', diagnostics: [...diagnostics, `Invalid engine report: ${parsed.error.message}`] }
  const report = parsed.data
  const findings = report.diagnostics ?? []
  diagnostics.push(...findings.map(item => `${item.file}:${item.line}:${item.column}: ${item.severity}: ${item.message}`), ...(report.errors ?? []))
  if (exitCode === null || exitCode !== report.exit) {
    return { status: 'error', engine: 'OpenSysML', diagnostics: [...diagnostics, `Engine exit ${String(exitCode)} differs from report exit ${report.exit}`] }
  }
  if (findings.some(item => item.severity === 'error') || report.status === 'fails') {
    if (diagnostics.length === 0) diagnostics.push(`Model check reported ${report.status} (exit ${exitCode})`)
    return { status: 'failed', engine: 'OpenSysML', diagnostics }
  }
  if (exitCode !== 0 || report.status !== 'holds' || (report.errors?.length ?? 0) > 0) {
    return { status: 'error', engine: 'OpenSysML', diagnostics: [...diagnostics, `Validation did not complete: ${report.status} (exit ${exitCode})`] }
  }
  return { status: 'passed', engine: 'OpenSysML', diagnostics }
}

/** Validate one bounded regular file through stdin without shell interpretation or source writes.
 * Empty cli returns unavailable. Caller cancellation throws after child close; timeouts, output
 * overflow and executable failures return error. Child output is bounded across both streams.
 * @param path - Source file retained by the workbench.
 * @param options - Executable, deadline and source/output byte limit.
 * @param signal - Caller cancellation, including cancellation before launch.
 * @returns A fresh validation outcome, never a cached pass.
 */
export async function validateSyntax(path: string, options: ParserOptions, signal: AbortSignal): Promise<SyntaxValidation> {
  signal.throwIfAborted()
  if (!options.cli.trim()) return { status: 'unavailable', engine: 'OpenSysML', diagnostics: ['Configure parserCli with an OpenSysML executable to validate syntax and references'] }
  const source = await readBounded(path, options.maxBytes, signal)
  if (options.expectedSha256 !== undefined && digest(source) !== options.expectedSha256) {
    return { status: 'error', engine: 'OpenSysML', diagnostics: ['Source digest changed before validation; reread the selected revision'] }
  }
  signal.throwIfAborted()
  return new Promise<SyntaxValidation>((resolve, reject) => {
    const child = spawn(options.cli, ['-json', '-validate', '-'], { windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'] })
    const stdout: Buffer[] = []
    const stderr: Buffer[] = []
    const failures: string[] = []
    let bytes = 0
    let exceeded = false
    let timedOut = false
    const stop = () => { child.kill('SIGKILL') }
    const abort = () => { stop() }
    const timer = setTimeout(() => { timedOut = true; stop() }, options.timeoutMs)
    signal.addEventListener('abort', abort, { once: true })
    const capture = (target: Buffer[], chunk: Buffer) => {
      bytes += chunk.length
      if (bytes > options.maxBytes) {
        if (!exceeded) { exceeded = true; stop() }
      } else target.push(chunk)
    }
    child.stdout.on('data', (chunk: Buffer) => { capture(stdout, chunk) })
    child.stderr.on('data', (chunk: Buffer) => { capture(stderr, chunk) })
    child.on('error', error => { failures.push(`Unable to run engine: ${error.message}`) })
    child.stdin.on('error', error => { failures.push(`Unable to send source to engine: ${error.message}`) })
    child.once('close', code => {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      if (signal.aborted) { reject(signal.reason); return }
      if (timedOut) failures.push(`Engine exceeded configured timeout (${options.timeoutMs} ms)`)
      if (exceeded) failures.push(`Engine output exceeded configured byte limit (${options.maxBytes})`)
      const out = Buffer.concat(stdout).toString('utf8')
      const err = Buffer.concat(stderr).toString('utf8')
      if (failures.length > 0) {
        if (err.trim()) failures.push(`stderr: ${err.trim()}`)
        resolve({ status: 'error', engine: 'OpenSysML', diagnostics: failures })
        return
      }
      resolve(parseValidationReport(out, err, code))
    })
    if (signal.aborted) abort()
    else child.stdin.end(source)
  })
}
