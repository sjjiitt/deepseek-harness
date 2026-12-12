/** Keyless model-response fixture through the production loop; no live model or shipped-profile claim. */
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import { createUserMessage, type GenerateOptions } from '@deepseek-ai/dsh-llm'
import { Session, SessionId, foldRequestHeader } from '@deepseek-ai/dsh-session'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { MockAdapter, textResponse, toolCallResponse } from '../../../packages/core/agent-loop/tests/mock-adapter.ts'
import * as Plugin from '../src/index.ts'
import { modelSchema, ontologySchema, knowledgeSchema } from '../src/domain.ts'

const fixtureSchema = z.strictObject({
  user: z.string(), query: z.string(), calls: z.array(z.string()), final: z.string(),
  expected: z.strictObject({ requestCount: z.number(), ontologyStatus: z.string(), syntaxStatus: z.string(), toolErrors: z.array(z.boolean()) }),
})

async function jsonFile(relative: string): Promise<unknown> {
  return JSON.parse(await readFile(new URL(relative, import.meta.url), 'utf8'))
}

function previousResult(options: GenerateOptions): unknown {
  const message = options.messages.findLast(item => item.role === 'tool')
  if (message === undefined) throw new Error('The fixture requires a preceding logged tool result')
  return JSON.parse(message.content.flatMap(block => block.type === 'text' ? [block.text] : []).join('\n'))
}

describe('satellite modeling in a native DSH conversation', () => {
  it('replays graph retrieval and draft generation with reconstructable model requests', async () => {
    const fixture = fixtureSchema.parse(await jsonFile('./fixtures/workflow.json'))
    const ontology = ontologySchema.parse(await jsonFile('../examples/ontology.json'))
    const knowledge = knowledgeSchema.parse(await jsonFile('../examples/knowledge.json'))
    const model = modelSchema.parse(await jsonFile('../examples/model.json'))
    const base = fileURLToPath(new URL('../.test-data/', import.meta.url))
    await mkdir(base, { recursive: true })
    const root = await mkdtemp(join(base, 'conversation-'))
    const adapter = new MockAdapter([
      toolCallResponse('import', 'sysml_import_context', { ontology, knowledge }),
      options => {
        const { contextId } = z.object({ contextId: z.string() }).parse(previousResult(options))
        return toolCallResponse('retrieve', 'sysml_context', { contextId, query: fixture.query, limit: 20, hops: 2 })
      },
      options => {
        const context = z.object({ contextId: z.string(), ontology: ontologySchema, retrieval: z.object({ nodes: z.array(z.object({ source: z.string(), path: z.array(z.string()) })) }) }).parse(previousResult(options))
        expect(context.retrieval.nodes.some(node => node.path.length > 0)).toBe(true)
        expect(context.retrieval.nodes.every(node => node.source.length > 0)).toBe(true)
        return toolCallResponse('generate', 'sysml_generate', { contextId: context.contextId, model })
      },
      options => {
        const { revisionId } = z.object({ revisionId: z.string() }).parse(previousResult(options))
        return toolCallResponse('validate', 'sysml_validate', { revisionId })
      },
      options => {
        const { revisionId } = z.object({ revisionId: z.string() }).parse(previousResult(options))
        return toolCallResponse('export', 'sysml_export', { revisionId })
      },
      textResponse(fixture.final),
    ])
    const ctx = new Context()
    try {
      await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
      await ctx.plugin(Plugin, { workspaceRoot: root })
      ctx.llm.registerAdapter(['fixture'], adapter)
      const harness = await mountAgentLoopTestHarness(ctx)
      const agent = await harness.create(SessionId(randomUUID()), { provider: 'fixture', model: 'satellite-replay' }, { cwd: root })
      const idle = new Promise<void>(resolve => {
        const dispose = ctx.on('agent/status', ({ agent: subject, status }) => {
          if (subject === agent && status === 'idle') { dispose(); resolve() }
        })
      })
      agent.followup(createUserMessage({ content: [{ type: 'text', text: fixture.user }], source: { kind: 'user' } }))
      await idle

      const events = agent.session.snapshotEvents()
      const calls = events.filter(event => event.type === 'tool/call').map(event => event.data.name)
      const results = events.filter(event => event.type === 'tool/result').map(event => event.data.message)
      expect(calls).toEqual(fixture.calls)
      expect(results.map(result => result.isError === true)).toEqual(fixture.expected.toolErrors)
      expect(adapter.requests).toHaveLength(fixture.expected.requestCount)

      const generatedMessage = results[2]
      if (generatedMessage === undefined) throw new Error('Generation did not produce a recorded tool result')
      const generated = z.object({ revisionId: z.string(), sha256: z.string(), source: z.string(), validation: z.object({ ontology: z.object({ status: z.string() }), syntax: z.object({ status: z.string() }) }) }).parse(JSON.parse(generatedMessage.content.flatMap(block => block.type === 'text' ? [block.text] : []).join('\n')))
      expect(generated.validation.ontology.status).toBe(fixture.expected.ontologyStatus)
      expect(generated.validation.syntax.status).toBe(fixture.expected.syntaxStatus)
      expect(await readFile(join(root, '.satellite-sysml', `${generated.sha256}.sysml`), 'utf8')).toBe(generated.source)
      expect(JSON.stringify(adapter.requests[3]?.messages)).toContain('unapproved-demo-assumption')
      expect(JSON.stringify(adapter.requests[2]?.messages)).toContain('need-availability')

      const starts = events.filter(event => event.type === 'step/start')
      for (const [index, request] of adapter.requests.entries()) {
        const start = starts[index]
        if (start === undefined) throw new Error('Request has no recorded step')
        const settlement = events.find(event => (event.type === 'assistant/message' || event.type === 'assistant/attempt') && event.data.turn === start.data.turn && event.data.step === start.data.step)
        if (settlement === undefined) throw new Error('Request has no recorded settlement')
        const prefix = events.slice(0, settlement.seq)
        const reconstructed = Session.create(SessionId(`reconstructed-${index}`), structuredClone(prefix))
        expect(structuredClone(request.messages)).toEqual(reconstructed.deriveMessages())
        expect(structuredClone(request.tools)).toEqual(structuredClone(foldRequestHeader(prefix)?.tools))
      }
      expect(agent.session.deriveMessages().at(-1)?.content).toEqual([{ type: 'text', text: fixture.final }])
    } finally { await ctx.fiber.dispose() }
  })
})
