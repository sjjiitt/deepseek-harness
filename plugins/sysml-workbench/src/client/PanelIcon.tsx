/** Sidebar glyph; the DSH sidebar owns the label, hit target and selection. */
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { IconBranchOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'

/** Render the shared plugin icon. @param props - Sidebar icon dimensions. @returns Sized icon. */
export function PanelIcon({ size }: PropsRuntime<'sidebar.panellist'>) {
  return <IconBranchOutlineRegular size={size} />
}
