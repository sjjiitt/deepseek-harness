/** DSH-native navigation and validated Remote wiring for the satellite workbench. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-api-workspace-controller/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import type { RemoteResult, TypertRemoteNamespace } from '@deepseek-ai/dsh-typert-protocol'
import { uiRequestSchema, uiResultSchema, type ExecuteRequest, type ExecuteResult } from '../ui-protocol.ts'
import { WorkbenchController } from './controller.ts'
import { WorkbenchPage } from './WorkbenchPage.tsx'
import { PanelIcon } from './PanelIcon.tsx'
import { en, zh } from './locales.ts'

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface TypertRemoteMap {
    'satelliteSysml/execute': (request: ExecuteRequest, signal?: AbortSignal) => Promise<RemoteResult<ExecuteResult>>
  }
  interface TypertRemoteNamespaceMap {
    satelliteSysml: TypertRemoteNamespace<'satelliteSysml'>
  }
}

/** Services used by the workbench's navigation, translations and Host calls. */
export const inject = ['slots', 'locale', 'remote', 'layout', 'uiWorkspace', 'workspaces']

/** Mount the page and sidebar row with the lifetime of this plugin. @param ctx - Browser plugin context. */
export async function apply(ctx: Context): Promise<void> {
  await ctx.remote.$mount({
    package: 'dsh-satellite-sysml',
    descriptors: [{
      id: 'dsh-satellite-sysml#satelliteSysml/execute', service: 'satelliteSysml', namespace: 'satelliteSysml', method: 'execute',
      invocation: { kind: 'direct' },
      parameters: [{ name: 'request', wire: 'request', source: 'json', codec: { mode: 'strict', typeSymbol: 'dsh-satellite-sysml#ExecuteRequest', create: () => uiRequestSchema } }],
      cancellation: { parameter: 'signal' },
      result: { mode: 'strict', typeSymbol: 'dsh-satellite-sysml#ExecuteResult', create: () => uiResultSchema },
    }],
  })
  ctx.inject(['remote.satelliteSysml'], installWorkbench)
}

function installWorkbench(ctx: Context): void {
  ctx.effect(() => ctx.locale.register('satelliteSysml', { en, zh }))
  const t = ctx.locale.bind('satelliteSysml')
  const controller = new WorkbenchController({
    execute: async (request, signal) => {
      const result = await ctx.remote.satelliteSysml.execute(request, signal)
      if (!result.ok) throw new Error(result.error.message)
      return result.value
    },
    openDraft: async (prompt, workspace, signal) => {
      signal.throwIfAborted()
      const registered = await ctx.workspaces.create({ path: workspace })
      signal.throwIfAborted()
      ctx.uiWorkspace.startSession(registered.workspaceId, { prompt, whenDraftExists: 'append' })
    },
    failure: message => t('operationFailed', { message }),
    aiPrompt: (requirement, contextId, workspace, baseRevisionId, selection) => t('aiPrompt', { requirement, contextId, workspace, baseRevisionId, selection }),
  })
  ctx.effect(() => () => controller.dispose())
  const panelId = 'satellite-sysml' as MainPanelId
  const face = controller.face()
  ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: panelId, locale: 'satelliteSysml', inject: () => face }, WorkbenchPage))
  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: panelId, order: 10, label: () => t('panel'), locale: 'satelliteSysml' }, PanelIcon))
  face.refresh()
}
