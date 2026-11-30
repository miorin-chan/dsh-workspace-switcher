/**
 * Workspace menu target shared by the workspace tree and the chooser. The tree
 * owns the browser-row frame, ellipsis, quick actions, and open-state check;
 * the chooser only binds the gesture to its flat rows.
 */

import type { WorkspaceId } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { ContextMenuTarget } from '@deepseek-ai/dsh-client-ui-context-menu/client'

/** Capture one Workspace as the native row menu target. */
export function workspaceMenuTarget(
  workspace: { readonly id: WorkspaceId; readonly path: string; readonly title: string },
): ContextMenuTarget {
  return {
    kind: 'workspace',
    value: { workspaceId: workspace.id, path: workspace.path, displayTitle: workspace.title },
  }
}
