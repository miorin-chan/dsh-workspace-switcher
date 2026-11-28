/**
 * Browser half of `dsh-workspace-switcher`.
 *
 * The New Session chooser keeps its five-row shortlist. Its expanded dialog
 * shares its controls and theme with the frame-wide Session search and Workspace
 * tree. The tree delegates New Session picks to the currently mounted Hero.
 *
 * `client.js` is generated from `src/client/` by `scripts/build.mjs` and is
 * committed; edit the sources, never the artifact. The module loader envelope
 * around the bundle is the build's job, so this module only exports `inject`
 * and `apply`.
 *
 * Data comes only from the slot's standard shares: `useWorkspaces` for the
 * registry rows and `useSessions` for each member Session's activity time, so
 * "recently used" means the latest activity of the Workspaces' Sessions, not
 * the Workspace row's own last-mutation stamp. Recency is computed at render
 * time and never written back — the durable Workspace order is left alone.
 * Both hooks are read fail-safe: a composition that lacks one renders the
 * empty list instead of throwing.
 *
 * Adding a Workspace cannot reuse the shipped directory-flow hole: the hole is
 * declared by the registration this entry shadows, and one slot has exactly one
 * declaring entry. The entry therefore asks the Host's composed chooser through
 * `ctx.uiWorkspace.pickDirectory()` and adopts the path through
 * `ctx.workspaces.create()`, and it offers that action only while the hole is
 * occupied (the same published signal the shipped picker reads).
 *
 * Everything is fail-safe: without the standard hooks or services the entry
 * renders nothing and leaves the hero's own trigger in charge; a failed pick or
 * adoption keeps the chooser open with the Host's message.
 *
 * Runtime internals this bundle depends on, verified against 0.2.2-rc.5: the
 * hero slot key and its published child directory-flow hole, the `locale`
 * namespace registration form, the Desktop `session.search` command resolver
 * (`shortcuts.ts`), and the `react-dom` module-table shape (`portal.ts`). If the
 * command is absent or inaccessible, the shipped action remains untouched.
 * The `/client` entries of the owning packages are imported as types only.
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type { ContextMenus, MenuActionView } from '@deepseek-ai/dsh-client-ui-context-menu/client'
import * as React from 'react'

import { createGroupingPreferences } from './grouping'
import { NS } from './labels'
import { buildRows, filterRows, relativeTime, shortenPath, toMillis, SHORTLIST } from './model'
import { SwitcherOverlay, type NavigationActions } from './navigation'
import { buildNavigation, contentHits, filterTree, flattenTree, initialExpansion, searchSessions, stepNavigationIndex } from './navigation-model'
import { HERO_SLOT, heroInjection, registerLocale } from './remote'
import { sessionStatuses } from './session-presentation'
import { createRecentSessions } from './recent-sessions'
import { createSwitcherControls, installPreviousSessionShortcut, installSwitcherShortcuts } from './shortcuts'
import { createViewPreferences, moveSession, type ArchiveFilter } from './view-preferences'
import { placeWorkspacePopover, WorkspacePicker, type WorkspacePickerProps } from './view'

/** Services this module needs before `apply` runs. */
export const inject = ['slots', 'locale', 'uiWorkspace', 'workspaces', 'remote', 'sessions', 'shortcuts', 'contextMenus']

type HistoryArchive = 'all' | 'archived' | 'unarchived'

interface SessionTitleHistorySearch {
  search(query: string, signal: AbortSignal, archive?: HistoryArchive): ReturnType<Context['sessions']['search']>
}

const historyArchive = {
  'show-archived': 'all',
  'only-archived': 'archived',
  'hide-archived': 'unarchived',
} as const satisfies Record<ArchiveFilter, HistoryArchive>

function hasTitleHistorySearch(service: unknown): service is SessionTitleHistorySearch {
  return typeof service === 'object' && service !== null && 'search' in service && typeof service.search === 'function'
}

/**
 * Register the shared picker UI and shortcuts for this Client lifetime.
 * @param ctx - client root context.
 */
export function apply(ctx: Context): void {
  ctx.effect(() => registerLocale(ctx), `${NS}: locale`)

  const controls = createSwitcherControls()
  const groupingPreferences = createGroupingPreferences()
  const injected = heroInjection(ctx)
  const contextMenus: ContextMenus = ctx.contextMenus
  const actions: NavigationActions = {
    controls,
    openSession: id => ctx.uiWorkspace.openSession(id),
    startSession: id => ctx.uiWorkspace.startSession(id),
    groupingPreferences,
    viewPreferences: createViewPreferences(),
    workspaceLabel: ctx.locale.bind('workspace'),
    searchContent: (query, signal, archiveFilter) => {
      // Resolve per query so enabling or disabling the provider needs no switcher restart.
      const service: unknown = ctx.get('sessionTitleHistorySearch')
      return hasTitleHistorySearch(service)
        ? service.search(query, signal, historyArchive[archiveFilter])
        : ctx.sessions.search(query, signal)
    },
    runSessionAction: (target, id, icon) => {
      const menu = contextMenus.resolve(target)
      try {
        // Built-in row contributions resolve synchronously from the live permission and membership snapshots.
        const action = menu.source.getSnapshot().find((item: MenuActionView) => item.id === id && item.icon?.key === icon)
        if (action !== undefined) menu.select(action.id)
      } finally {
        menu.dispose()
      }
    },
  }
  const recent = createRecentSessions(actions.openSession)
  ctx.effect(() => ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay', id: NS, locale: NS,
    inject: () => {
      const { localHost, pickDirectory, createWorkspace } = injected()
      const hooks = { rowMenuTarget: contextMenus.active }
      if (!localHost) return { ...actions, recent, hooks }
      return {
        ...actions, recent, hooks,
        addWorkspace: async (signal: AbortSignal) => {
          const path = await pickDirectory()
          return path && !signal.aborted ? (await createWorkspace({ path })).workspaceId : undefined
        },
      }
    },
  }, SwitcherOverlay)), `${NS}: shortcut overlay`)
  ctx.effect(() => installSwitcherShortcuts(ctx, controls), `${NS}: shortcuts`)
  ctx.effect(() => installPreviousSessionShortcut(ctx, recent), `${NS}: previous session shortcut`)

  function HeroPicker(props: WorkspacePickerProps) {
    const current = React.useRef(props)
    React.useLayoutEffect(() => { current.current = props }, [props])
    React.useLayoutEffect(() => controls.bindHero(() => current.current), [])
    return React.createElement(WorkspacePicker, props)
  }
  // Priority -1 shadows the shipped picker: in a single slot the lowest
  // priority renders. Disabling this bundle restores the shipped menu.
  ctx.effect(() => ctx.slots.inject(HERO_SLOT, () => ctx.slots.register({
    name: HERO_SLOT,
    priority: -1,
    locale: NS,
    inject: injected,
  }, HeroPicker)), `${NS}: hero picker`)
}

/** Pure model helpers the offline tests drive directly. */
export const __test = {
  SHORTLIST,
  placeWorkspacePopover,
  createGroupingPreferences,
  createViewPreferences,
  moveSession,
  sessionStatuses,
  buildRows,
  buildNavigation,
  filterTree,
  flattenTree,
  initialExpansion,
  contentHits,
  searchSessions,
  stepNavigationIndex,
  filterRows,
  shortenPath,
  relativeTime,
  toMillis,
}
