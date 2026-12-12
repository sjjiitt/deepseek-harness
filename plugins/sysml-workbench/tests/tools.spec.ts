import { randomUUID } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import Tools from '@deepseek-ai/dsh-tools'
import * as NativeExecutor from '@deepseek-ai/dsh-tool-executor-native'
import { executeModelToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import { provideWorkingDirectoryFixture } from '@deepseek-ai/dsh-agent-loop-testkit'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import * as Plugin from '../src/index.ts'

const ontology = {
  id: 'satellite-demo', version: '1',
  classes: [
    { id: 'Satellite', kind: 'part', requiredAttributes: ['band'] },
    { id: 'PerformanceRequirement', kind: 'requirement', requiredAttributes: [] },
  ],
  relations: [{ id: 'satisfies', sourceClasses: ['Satellite'], targetClasses: ['PerformanceRequirement'], sysml: 'satisfy' }],
  rules: [{ id: 'require-satisfier', classId: 'PerformanceRequirement', relation: 'satisfies', min: 1, direction: 'incoming' }],
}
const knowledge = {
  nodes: [{ id: 'availability', label: '链路可用性', text: '演示假设：卫星链路可用性至少99.5%。', classId: 'PerformanceRequirement', source: 'demo assumption' }],
  edges: [],
}
const model = {
  name: 'SatelliteNetwork',
  elements: [
    { id: 'sat', name: 'Satellite', kind: 'part', classId: 'Satellite', description: '演示通信卫星', attributes: { band: 'Ka' }, evidence: [] },
    { id: 'req', name: 'Availability', kind: 'requirement', classId: 'PerformanceRequirement', description: '可用性至少99.5%，演示假设', attributes: {}, evidence: ['availability'] },
  ],
  relations: [{ id: 'sat_req', type: 'satisfies', source: 'sat', target: 'req' }],
}

async function setup(workspace = true) {
  const ctx = new Context()
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(Tools)
  await ctx.plugin(NativeExecutor)
  const root = fileURLToPath(new URL(`../.test-data/tools-${randomUUID()}/`, import.meta.url))
  await mkdir(root, { recursive: true })
  provideWorkingDirectoryFixture(ctx, root)
  const plugin = ctx.plugin(Plugin, workspace ? { workspaceRoot: root } : {})
  await plugin
  return { ctx, plugin, root }
}

function call(ctx: Context, name: string, args: Record<string, unknown>) {
  return executeModelToolFixture(ctx, {
    callId: ToolCallId(randomUUID()), name, arguments: args,
    signal: new AbortController().signal,
  })
}

describe('satellite SysML tools in the DSH registry', () => {
  it('imports evidence, generates a draft and refuses export without a parser', async () => {
    const { ctx } = await setup()
    try {
      const imported = await call(ctx, 'sysml_import_context', { ontology, knowledge })
      expect(imported.isError).not.toBe(true)
      const { contextId } = z.object({ contextId: z.string() }).parse(imported.value)
      const context = await call(ctx, 'sysml_context', { contextId, query: '可用性' })
      expect(context.isError).not.toBe(true)
      expect(JSON.stringify(context.content)).toContain('99.5')
      const generated = await call(ctx, 'sysml_generate', { contextId, model })
      expect(generated.isError, JSON.stringify(generated.content)).not.toBe(true)
      const revision = z.object({ revisionId: z.string(), source: z.string(), validation: z.object({ syntax: z.object({ status: z.literal('unavailable') }) }) }).parse(generated.value)
      expect(revision.source).toContain("package 'SatelliteNetwork'")
      const rendered = generated.content.flatMap(block => block.type === 'text' ? [block.text] : []).join('\n')
      const renderedValue: unknown = JSON.parse(rendered)
      expect(renderedValue).toMatchObject({ source: revision.source })
      const read = await call(ctx, 'sysml_read', { revisionId: revision.revisionId })
      expect(read.isError).not.toBe(true)
      expect(z.object({ source: z.string() }).parse(read.value).source).toBe(revision.source)
      const validated = await call(ctx, 'sysml_validate', { revisionId: revision.revisionId })
      expect(validated.isError).not.toBe(true)
      const exported = await call(ctx, 'sysml_export', { revisionId: revision.revisionId })
      expect(exported.isError).toBe(true)
    } finally { await ctx.fiber.dispose() }
  })

  it('unregisters every tool and its guidance when the plugin is disposed', async () => {
    const { ctx, plugin } = await setup()
    try {
      expect(ctx.tools.definitions().filter(tool => tool.name.startsWith('sysml_'))).toHaveLength(6)
      expect((await ctx.systemPrompt.assemble()).sections.some(section => section.name === 'satellite-sysml:modeling')).toBe(true)
      await plugin.dispose()
      expect(ctx.tools.definitions().filter(tool => tool.name.startsWith('sysml_'))).toHaveLength(0)
      expect((await ctx.systemPrompt.assemble()).sections.some(section => section.name === 'satellite-sysml:modeling')).toBe(false)
    } finally { await ctx.fiber.dispose() }
  })

  it('requires an explicit workspace when no agent is attached', async () => {
    const { ctx } = await setup(false)
    try {
      const result = await call(ctx, 'sysml_import_context', { ontology, knowledge })
      expect(result.isError).toBe(true)
      expect(JSON.stringify(result.content)).toContain('workspace')
    } finally { await ctx.fiber.dispose() }
  })

  it('rejects excessive retrieval limits instead of silently clamping them', async () => {
    const { ctx } = await setup()
    try {
      const result = await call(ctx, 'sysml_context', { contextId: 'invalid', query: 'satellite', limit: 101 })
      expect(result.isError).toBe(true)
      expect(JSON.stringify(result.content)).toContain('limit')
    } finally { await ctx.fiber.dispose() }
  })
})
