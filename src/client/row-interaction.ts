/**
 * Browser-row interaction shared by the workspace tree and the chooser: the
 * native menu target, the factory ellipsis, and the row wrapper that hosts
 * them. Presentational row content stays with each surface, so the compact
 * menu rows do not opt into this layer.
 */

import type { FocusEventHandler, PointerEventHandler, ReactNode, Ref } from 'react'
import * as React from 'react'
import type { WorkspaceId } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { ContextMenuTarget, ContextMenuTriggerProps } from '@deepseek-ai/dsh-client-ui-context-menu/client'
import type { PropsRenderFactories } from '@deepseek-ai/dsh-client-ui-slots'

const h = React.createElement

/** One browser row's captured menu: gesture props, open state, and the factory ellipsis. */
export interface RowMenu {
  readonly trigger: ContextMenuTriggerProps
  readonly open: boolean
  readonly button: ReactNode
}

/** Capture one Workspace as the native row menu target. */
export function workspaceMenuTarget(
  workspace: { readonly id: WorkspaceId; readonly path: string; readonly title: string },
): ContextMenuTarget {
  return {
    kind: 'workspace',
    value: { workspaceId: workspace.id, path: workspace.path, displayTitle: workspace.title },
  }
}

/** Whether the row's own menu is the one currently open. */
export function menuOpenFor(
  active: ContextMenuTarget | null,
  target: ContextMenuTarget | undefined,
): boolean {
  if (active === null || target === undefined || active.kind !== target.kind) return false
  if (active.kind === 'workspace' && target.kind === 'workspace') {
    return active.value.workspaceId === target.value.workspaceId
  }
  if (active.kind === 'session' && target.kind === 'session') {
    return active.value.sessionId === target.value.sessionId
  }
  return false
}

/** The shared ellipsis for a target kind with registered contributions. */
export function rowMenuButton(
  renderFactorySlot: PropsRenderFactories['renderFactorySlot'],
  target: ContextMenuTarget | undefined,
  label: string,
  className: string,
): ReactNode {
  return target === undefined
    ? undefined
    : renderFactorySlot('contextMenu.button', { target, label, className })
}

export interface BrowserRowFrameProps {
  /** Wrapper class: `wsp-menu-row` for the tree, `wsp-chooser-row` for the chooser. */
  readonly className: string
  readonly menuOpen: boolean
  readonly rowMenu?: ReactNode
  readonly quickActions?: ReactNode
  readonly rowRef?: Ref<HTMLDivElement>
  readonly onFocus?: FocusEventHandler<HTMLDivElement>
  readonly onPointerEnter?: PointerEventHandler<HTMLDivElement>
  readonly onPointerLeave?: PointerEventHandler<HTMLDivElement>
  /** Tree-only: the workspace branch is expanded and has child rows. */
  readonly dataCollapsedWorkspace?: boolean
  readonly children: ReactNode
}

/**
 * Wrap a browser row with its hover actions. Without any action this is the
 * row itself, so rows that offer nothing keep their bare DOM shape.
 */
export function BrowserRowFrame({
  className, menuOpen, rowMenu, quickActions, rowRef, onFocus, onPointerEnter, onPointerLeave,
  dataCollapsedWorkspace, children,
}: BrowserRowFrameProps): ReactNode {
  if (rowMenu === undefined && quickActions === undefined) return children
  return h('div', {
    className,
    role: 'presentation',
    'data-menu-open': menuOpen || undefined,
    'data-collapsed-workspace': dataCollapsedWorkspace || undefined,
    ref: rowRef,
    onFocus,
    onPointerEnter,
    onPointerLeave,
  }, children, h('span', { className: 'wsp-row-actions' }, rowMenu, quickActions))
}
