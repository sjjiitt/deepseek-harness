/** Artifact smoke: run the plugin build first. Host peers deliberately use the Vitest source plane. */
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import Tools from '@deepseek-ai/dsh-tools'
import * as NativeExecutor from '@deepseek-ai/dsh-tool-executor-native'
import { executeModelToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import { provideWorkingDirectoryFixture } from '@deepseek-ai/dsh-agent-loop-testkit'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

const artifact = new URL('../lib/index.js', import.meta.url)
const parserCli = process.env.SYSML_PARSER_CLI

async function example(name: string): Promise<unknown> {
  return JSON.parse(await readFile(new URL(`../examples/${name}.json`, import.meta.url), 'utf8'))
}

async function loadArtifact(cli: string) {
  await expect(readFile(artifact, 'utf8'), 'Build the satellite SysML plugin before running its artifact tests').resolves.toContain('sysml_generate')
  const ctx = new Context()
  const root = fileURLToPath(new URL(`../.test-data/built-${randomUUID()}/`, import.meta.url))
  await mkdir(root, { recursive: true })
  try {
    ctx.baseUrl = new URL('../', import.meta.url).href
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(Tools)
    await ctx.plugin(NativeExecutor)
    provideWorkingDirectoryFixture(ctx, root)
    await ctx.plugin(Loader)
    await ctx.loader.create({ name: artifact.href, config: { workspaceRoot: root, parserCli: cli } })
    await ctx.loader.await()
    expect(ctx.tools.definitions().filter(tool => tool.name.startsWith('sysml_'))).toHaveLength(6)
    return { ctx, root }
  } catch (error) {
    await ctx.fiber.dispose()
    throw error
  }
}

async function call(ctx: Context, name: string, args: Record<string, unknown>) {
  const result = await executeModelToolFixture(ctx, {
    callId: ToolCallId(randomUUID()), name, arguments: args, signal: new AbortController().signal,
  })
  expect(result.isError, JSON.stringify(result.content)).not.toBe(true)
  return result.value
}

describe('built satellite SysML plugin through Loader', () => {
  it('loads the published artifact and retrieves evidence from the shipped examples', async () => {
    const { ctx } = await loadArtifact('')
    try {
      const imported = await call(ctx, 'sysml_import_context', { ontology: await example('ontology'), knowledge: await example('knowledge') })
      const { contextId } = z.object({ contextId: z.string() }).parse(imported)
      const result = await call(ctx, 'sysml_context', { contextId, query: '星地链路', limit: 20, hops: 2 })
      const context = z.object({ retrieval: z.object({ nodes: z.array(z.object({ id: z.string(), source: z.string() })), edges: z.array(z.object({ type: z.string() })) }) }).parse(result)
      expect(context.retrieval.nodes.length).toBeGreaterThan(1)
      expect(context.retrieval.edges.length).toBeGreaterThan(0)
    } finally { await ctx.fiber.dispose() }
  })

  it.skipIf(parserCli === undefined || parserCli === '')('exports the shipped model after a real OpenSysML pass (requires SYSML_PARSER_CLI)', async () => {
    if (parserCli === undefined) throw new Error('SYSML_PARSER_CLI is required for the native parser acceptance test')
    const { ctx } = await loadArtifact(parserCli)
    try {
      const imported = await call(ctx, 'sysml_import_context', { ontology: await example('ontology'), knowledge: await example('knowledge') })
      const { contextId } = z.object({ contextId: z.string() }).parse(imported)
      await call(ctx, 'sysml_context', { contextId, query: '可用性 时延', limit: 20, hops: 2 })
      const generated = await call(ctx, 'sysml_generate', { contextId, model: await example('model') })
      const revision = z.object({ revisionId: z.string(), source: z.string(), sha256: z.string(), validation: z.object({
        ontology: z.object({ status: z.literal('passed') }), syntax: z.object({ status: z.literal('passed'), engine: z.literal('OpenSysML') }),
      }) }).parse(generated)
      const exported = z.object({ path: z.string(), sha256: z.string() }).parse(await call(ctx, 'sysml_export', { revisionId: revision.revisionId }))
      const bytes = await readFile(exported.path)
      expect(bytes.toString('utf8')).toBe(revision.source)
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(revision.sha256)
      expect(exported.sha256).toBe(revision.sha256)
    } finally { await ctx.fiber.dispose() }
  })
})
