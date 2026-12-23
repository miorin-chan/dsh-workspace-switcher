import { StateDot } from '@deepseek-ai/dsh-client-ui-primitives'
import * as React from 'react'
import type { ReactNode } from 'react'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { WorkspaceSnapshot } from '@deepseek-ai/dsh-api-workspace-controller/client'
import { SwitcherDialog, trapTab } from './dialog'
import type { TranslateSeat } from './labels'
import { relativeTime, shortenPath } from './model'
import { buildNavigation, type NavigationCatalog } from './navigation-model'
import type { createRecentSessions } from './recent-sessions'
import { sessionStatuses, type SessionStatusSnapshot } from './session-presentation'
import type { SnapshotHook } from './view'

const h = React.createElement

export interface RecentDialogProps {
  readonly recent: ReturnType<typeof createRecentSessions>
  readonly t: TranslateSeat
  readonly workspaceLabel: PropsLocale<'workspace'>['t']
  readonly useWorkspaces: SnapshotHook<WorkspaceSnapshot>
  readonly useSessions: SnapshotHook<NavigationCatalog & Partial<Pick<SessionListState, 'projectionsBySession'>>>
  readonly useSessionStatus: SnapshotHook<SessionStatusSnapshot>
}

export function RecentSessionDialog({
  recent, t, workspaceLabel, useWorkspaces, useSessions, useSessionStatus,
}: RecentDialogProps): ReactNode {
  const selection = React.useSyncExternalStore(recent.subscribe, recent.getSnapshot)
  const workspaces = useWorkspaces(state => state)
  const sessions = useSessions(state => state)
  const statuses = useSessionStatus(state => state)
  const panelRef = React.useRef<HTMLDivElement>(null)
  const listRef = React.useRef<HTMLDivElement>(null)
  const listId = React.useId()
  const [now] = React.useState(Date.now)

  const ids = selection?.ids
  const { visibleRows, currentId } = React.useMemo(() => {
    if (ids === undefined) return { visibleRows: [], currentId: undefined }
    const built = buildNavigation(workspaces, { ...sessions, ids: [...ids] }, t('defaultName'), t('untitledSession'))
    const byId = new Map(built.sessions.map(row => [row.id, row]))
    return {
      visibleRows: ids.flatMap(id => {
        const row = byId.get(id)
        return row === undefined ? [] : [row]
      }),
      currentId: built.currentId,
    }
  }, [ids, workspaces, sessions, t])

  const activeId = selection?.ids[selection.index]
  const activePosition = visibleRows.findIndex(row => row.id === activeId)
  const visible = selection !== null && selection.visible

  React.useLayoutEffect(() => {
    if (visible) listRef.current?.focus({ preventScroll: true })
  }, [visible])

  // Switching sessions live causes DSH's composer to auto-focus on sessionId changes; keep focus inside the open dialog.
  React.useEffect(() => {
    if (!visible || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return
    const reclaim = () => {
      const panel = panelRef.current
      if (panel === null || typeof panel.contains !== 'function' || panel.contains(document.activeElement)) return
      listRef.current?.focus({ preventScroll: true })
    }
    reclaim()
    document.addEventListener('focusin', reclaim)
    return () => { document.removeEventListener('focusin', reclaim) }
  }, [visible, activeId])

  React.useLayoutEffect(() => {
    if (!visible || activePosition < 0) return
    document.getElementById(`${listId}-${activePosition}`)?.scrollIntoView({
      block: 'nearest', inline: 'nearest', behavior: 'instant',
    })
  }, [visible, activePosition, listId])

  if (!visible) return null

  const optionId = (i: number) => `${listId}-${i}`
  // Escape, Enter, and Arrows are handled in capture phase by `shortcuts.ts` so they also work before reveal.
  const onKeyDown: React.KeyboardEventHandler<HTMLDivElement> = event => {
    if (!event.defaultPrevented && !event.ctrlKey && !event.altKey && !event.metaKey) trapTab(event, panelRef.current)
  }

  return h(SwitcherDialog, {
    title: t('recentSession.title'),
    compact: true,
    panelRef,
    busy: false,
    t,
    onClose: recent.cancel,
    onKeyDown,
    body: h('div', {
      ref: listRef,
      id: listId,
      className: 'wsp-list wsp-navigation-list wsp-recent-list',
      'data-mode': 'sessions',
      role: 'listbox',
      tabIndex: 0,
      'aria-label': t('recentSession.title'),
      'aria-activedescendant': activePosition >= 0 ? optionId(activePosition) : undefined,
    }, visibleRows.map((row, position) => {
      const sameName = visibleRows.filter(candidate => candidate.title === row.title && candidate.workspace === row.workspace)
      const details = [row.workspace || t('ungrouped')]
      if (sameName.length > 1 && row.path !== '') details.push(shortenPath(row.path))
      if (sameName.some(candidate => candidate.id !== row.id && candidate.path === row.path)) details.push(row.id.slice(0, 8))
      const subtitle = details.join(' · ')
      const isCurrent = row.id === currentId
      const isActive = row.id === activeId
      const rowStatuses = sessionStatuses(row, sessions, statuses, workspaceLabel)
      const status = rowStatuses[0]
      const statusTitle = rowStatuses.map(item => item.label).join(' · ')
      return h('button', {
        key: row.id,
        id: optionId(position),
        type: 'button',
        role: 'option',
        tabIndex: -1,
        className: 'wsp-row wsp-navigation-row',
        'aria-selected': isActive,
        'aria-current': isCurrent || undefined,
        'data-active': isActive || undefined,
        'data-selected': isCurrent || undefined,
        'data-search-meta': true,
        title: row.path || row.title,
        onClick: () => recent.confirm(row.id),
      },
        h('span', { className: 'wsp-row-icon' }, status === undefined || status.state === 'idle' ? null
          : h('span', { role: 'img', 'aria-label': statusTitle, title: statusTitle }, h(StateDot, { state: status.state, size: 12 }))),
        h('span', { className: 'wsp-row-text' },
          h('span', { className: 'wsp-row-title' }, row.title),
          h('span', { className: 'wsp-row-path', title: subtitle }, subtitle),
        ),
        h('span', { className: 'wsp-row-resting' },
          h('span', {
            className: 'wsp-row-time',
            'data-timestamp': status?.trailingLabel === undefined || undefined,
            title: status?.trailingLabel ? statusTitle : undefined,
          }, status?.trailingLabel ?? relativeTime(row.latest, now, t)),
        ),
      )
    })),
    status: selection.failed ? h('div', { className: 'wsp-error', role: 'alert' }, t('openFailed')) : undefined,
  })
}
