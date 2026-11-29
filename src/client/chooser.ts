/**
 * The switcher's chooser mode: pick the Workspace a new Session starts in.
 *
 * On the new-session page this is the only full chooser. It deliberately keeps
 * the compact hero picker's flat, recency-first list instead of the browser's
 * workspace tree: the task is choosing a draft's folder, not browsing Sessions.
 * The component owns its own search and add-error state and leaves picking to
 * the switcher controls, which forwards the choice to the mounted Hero picker.
 */

import type { ReactNode } from 'react'
import * as React from 'react'

import type { WorkspaceId, WorkspaceSnapshot } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { ContextMenuTarget } from '@deepseek-ai/dsh-client-ui-context-menu/client'
import type { PropsLocale, PropsRenderFactories, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'

import type { TranslateSeat } from './labels'
import {
  SHORTLIST, buildRows, filterRows, relativeTime, type WorkspaceRow,
} from './model'
import type { SessionCatalog, SnapshotHook } from './view'
import { SwitcherDialog, trapTab } from './dialog'
import {
  AddWorkspaceButton, EmptyState, ErrorBanner, SearchField, SectionHeader, Skeleton, WorkspaceRowButton,
} from './components'
import { menuOpenFor, rowMenuButton, workspaceMenuTarget, type RowMenu } from './row-interaction'

const h = React.createElement
const { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } = React

/** Props the chooser reads from the switcher overlay and the bound Hero. */
export interface ChooserDialogProps {
  /** The compact picker's query when the chooser opened; empty when opened by shortcut. */
  readonly initialQuery: string
  readonly selectedId?: WorkspaceId | undefined
  readonly t: TranslateSeat
  readonly useWorkspaces: SnapshotHook<WorkspaceSnapshot>
  readonly useSessions: SnapshotHook<SessionCatalog>
  /** Same availability as the compact picker's add action. */
  readonly canAdd: boolean
  /** Adopt a local directory after the Host's native picker; undefined when unavailable. */
  readonly addWorkspace?: ((signal: AbortSignal) => Promise<WorkspaceId | undefined>) | undefined
  /** Standard menu seats, forwarded from the switcher's shell overlay entry. */
  readonly useContextMenu: PropsRuntime<'shell.overlay'>['useContextMenu']
  readonly renderFactorySlot: PropsRenderFactories['renderFactorySlot']
  readonly useRowMenuTarget: SnapshotHook<ContextMenuTarget | null>
  /** Workspace-browser labels for the row menu; the chooser's `t` is the switcher namespace. */
  readonly workspaceLabel: PropsLocale<'workspace'>['t']
  readonly onPick: (id: WorkspaceId) => void
  readonly onClose: () => void
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Render the full workspace chooser for a new Session.
 * @param props - data hooks and picking actions from the switcher.
 * @returns the chooser dialog.
 */
export function ChooserDialog({
  initialQuery, selectedId, t, useWorkspaces, useSessions, canAdd, addWorkspace,
  useContextMenu, renderFactorySlot, useRowMenuTarget, workspaceLabel, onPick, onClose,
}: ChooserDialogProps): ReactNode {
  const snapshot = useWorkspaces(state => state)
  const sessions = useSessions(state => state)
  const { getTriggerProps } = useContextMenu()
  const openMenuTarget = useRowMenuTarget(value => value)

  const [query, setQuery] = useState(initialQuery)
  const [activeId, setActiveId] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [now, setNow] = useState(() => Date.now())

  const inputRef = useRef<HTMLInputElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const lifetime = useRef<AbortController | null>(null)
  const mounted = useRef(false)
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const listId = 'wsp-list-' + uid
  const optionId = (index: number): string => 'wsp-opt-' + uid + '-' + index

  const rows = useMemo(
    () => buildRows(snapshot.items, sessions.byId, t('defaultName')),
    [snapshot.items, sessions.byId, t],
  )
  const filtered = useMemo(() => filterRows(rows, query), [rows, query])
  // No row is highlighted until the user moves the keyboard cursor or types a
  // query. Opening the chooser and pressing Enter must not silently pick the
  // most recent Workspace.
  const activeRow = filtered.find(row => row.id === activeId)
    ?? (query.trim() === '' ? undefined : filtered[0])
  const activeIndex = activeRow === undefined ? -1 : filtered.indexOf(activeRow)

  const pending = snapshot.phase !== 'ready' && snapshot.items.length === 0
  const listError = snapshot.state === 'error'
  const listRendered = !pending && filtered.length > 0 && !(listError && rows.length === 0)

  useEffect(() => {
    const abort = new AbortController()
    lifetime.current = abort
    mounted.current = true
    // A native rename/delete dialog owns focus while it is up. When it closes
    // back to the body (its opener was a transient menu item), the combobox
    // takes focus again instead of leaving the chooser keyboard-inert.
    let retries: number[] = []
    const refocus = (): void => {
      for (const timer of retries) window.clearTimeout(timer)
      const attempt = (): void => {
        if (!mounted.current || document.activeElement !== document.body) return
        const nativeOpen = [...document.querySelectorAll('[role="dialog"]')]
          .some(dialog => dialog !== panelRef.current)
        if (nativeOpen) return
        inputRef.current?.focus({ preventScroll: true })
      }
      retries = [window.setTimeout(attempt, 0), window.setTimeout(attempt, 120), window.setTimeout(attempt, 400)]
    }
    document.addEventListener('focusout', refocus, true)
    return () => {
      mounted.current = false
      abort.abort()
      document.removeEventListener('focusout', refocus, true)
      for (const timer of retries) window.clearTimeout(timer)
      retries = []
    }
  }, [])

  useEffect(() => {
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 60000)
    return () => window.clearInterval(timer)
  }, [])

  useLayoutEffect(() => {
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }))
    return () => window.cancelAnimationFrame(frame)
  }, [])

  // The ellipsis button is its own menu opener, so the native menu returns
  // focus to it rather than to the search box. Refocus the combobox once the
  // menu has closed; a native dialog that opened from the menu keeps focus.
  const menuWasOpen = useRef(false)
  useEffect(() => {
    const open = openMenuTarget !== null
    const wasOpen = menuWasOpen.current
    menuWasOpen.current = open
    if (!wasOpen || open) return
    const timer = window.setTimeout(() => {
      if (!mounted.current) return
      const nativeOpen = [...document.querySelectorAll('[role="dialog"]')]
        .some(dialog => dialog !== panelRef.current)
      if (!nativeOpen) inputRef.current?.focus({ preventScroll: true })
    }, 220)
    return () => window.clearTimeout(timer)
  }, [openMenuTarget])

  const activeOptionId = activeRow === undefined ? undefined : optionId(activeIndex)
  useLayoutEffect(() => {
    if (activeOptionId === undefined) return
    document.getElementById(activeOptionId)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [activeOptionId])

  const choose = useCallback((row: WorkspaceRow) => {
    if (busy) return
    onPick(row.id)
    onClose()
  }, [busy, onPick, onClose])

  /** Capture one flat row as the same workspace menu target the tree uses. */
  const menuForRow = (row: WorkspaceRow): RowMenu => {
    const target = workspaceMenuTarget({ id: row.id, path: row.path, title: row.title })
    return {
      trigger: getTriggerProps(target, { tabIndex: -1 }),
      open: menuOpenFor(openMenuTarget, target),
      button: rowMenuButton(renderFactorySlot, target,
        workspaceLabel('actions.workspace.aria', { name: row.title }),
        'wsp-row-action wsp-row-menu'),
    }
  }

  const add = useCallback(async () => {
    if (busy || !canAdd || addWorkspace === undefined) return
    const signal = lifetime.current?.signal
    if (signal === undefined) return
    setBusy(true)
    setError(undefined)
    try {
      const id = await addWorkspace(signal)
      if (!mounted.current || signal.aborted || id === undefined) return
      onPick(id)
      onClose()
    } catch (reason) {
      if (mounted.current && !signal.aborted) setError(errorMessage(reason))
    } finally {
      if (mounted.current) setBusy(false)
    }
  }, [busy, canAdd, addWorkspace, onPick, onClose])

  const onKeyDown: React.KeyboardEventHandler<HTMLDivElement> = event => {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.keyCode === 229) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onClose()
      return
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (filtered.length === 0) return
      event.preventDefault()
      const next = event.key === 'ArrowDown'
        ? (activeIndex < 0 ? 0 : Math.min(filtered.length - 1, activeIndex + 1))
        : (activeIndex < 0 ? filtered.length - 1 : Math.max(0, activeIndex - 1))
      setActiveId(filtered[next].id)
      return
    }
    if (event.key === 'Enter' && event.target === inputRef.current) {
      if (activeRow === undefined) return
      event.preventDefault()
      choose(activeRow)
      return
    }
    trapTab(event, panelRef.current)
  }

  const renderRows = (run: readonly WorkspaceRow[], offset: number): ReactNode[] => run.map((row, index) => h(WorkspaceRowButton, {
    key: row.id,
    row,
    id: optionId(offset + index),
    active: activeRow !== undefined && activeRow.id === row.id,
    selected: selectedId === row.id,
    now,
    t,
    compact: false,
    busy,
    menu: busy ? undefined : menuForRow(row),
    onFocusRow: () => {
      setActiveId(row.id)
      inputRef.current?.focus({ preventScroll: true })
    },
    onChoose: choose,
    onHover: id => setActiveId(id),
  }))

  let body: ReactNode
  if (listError && rows.length === 0) {
    body = h(EmptyState, { title: t('error.title'), body: t('error.body') })
  } else if (pending) {
    body = h(React.Fragment, null,
      h('span', { className: 'wsp-sr-only', role: 'status' }, t('loading')),
      h(Skeleton, { rows: 6 }),
    )
  } else if (rows.length === 0) {
    body = h(EmptyState, {
      title: t('empty.noWorkspacesTitle'),
      body: canAdd ? t('empty.noWorkspacesBody') : t('empty.noAddBody'),
    })
  } else if (filtered.length === 0) {
    body = h(EmptyState, { title: t('empty.title'), body: t('empty.body') })
  } else {
    const showRecent = query.trim() === '' && rows.length > SHORTLIST + 1
    const recentRows = showRecent ? filtered.slice(0, SHORTLIST) : []
    const restRows = showRecent ? filtered.slice(SHORTLIST) : filtered
    body = h('div', {
      role: 'listbox', id: listId, 'aria-label': t('list.label'), className: 'wsp-list',
    },
      showRecent ? h(SectionHeader, { key: 'recent', label: t('recent'), count: recentRows.length }) : null,
      showRecent ? renderRows(recentRows, 0) : null,
      h(SectionHeader, {
        key: 'rest',
        label: showRecent ? t('others') : query.trim() === '' ? t('all') : t('results'),
        count: restRows.length,
      }),
      renderRows(restRows, showRecent ? SHORTLIST : 0),
    )
  }

  // Shift+F10 and the ContextMenu key open the active row's menu from the
  // search box, matching the workspace tree's search-field binding. Before the
  // first arrow the current workspace stands in, so the shortcut works on open.
  const menuRow = activeRow
    ?? (selectedId === undefined ? undefined : filtered.find(row => row.id === selectedId))
  const activeMenuKeyDown = busy || menuRow === undefined ? undefined
    : getTriggerProps(
      workspaceMenuTarget({ id: menuRow.id, path: menuRow.path, title: menuRow.title }),
      { tabIndex: -1 },
    ).onKeyDown

  const search = h(SearchField, {
    t,
    value: query,
    onChange: value => {
      setQuery(value)
      setActiveId(undefined)
    },
    inputRef,
    listId: listRendered ? listId : undefined,
    activeOptionId,
    onKeyDown: activeMenuKeyDown,
  })

  const addAction = canAdd ? h(AddWorkspaceButton, { t, busy, onClick: add })
    : h('span', { className: 'wsp-foot-note' }, t('sorted'))

  const staleWarning = listError && rows.length > 0
    ? h('div', { className: 'wsp-warning', role: 'status' }, t('error.stale'))
    : null
  const banner = error === undefined ? null : h(ErrorBanner, {
    label: t('addFailed'),
    message: error,
    dismiss: t('dismiss'),
    onDismiss: () => setError(undefined),
  })

  return h(SwitcherDialog, {
    title: t('dialog.title'),
    subtitle: t('dialog.subtitle'),
    panelRef,
    busy: busy || pending,
    search,
    body,
    onClose,
    onKeyDown,
    t,
    status: h(React.Fragment, null, staleWarning, banner),
    footer: h(React.Fragment, null,
      addAction,
      h('span', { className: 'wsp-dialog-count' },
        pending ? t('loadingList')
          : query.trim() === ''
            ? (filtered.length === 1 ? t('count.one') : t('count.other', { n: filtered.length }))
            : t('countResults', { n: filtered.length })),
    ),
  })
}
