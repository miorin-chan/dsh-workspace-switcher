/**
 * Browser half of `dsh-workspace-switcher`.
 *
 * The New Session chooser keeps its five-row shortlist; its full chooser is a
 * distinct mode of the frame-wide switcher, while the regular workspace tree
 * stays the browsing mode. The tree delegates New Session picks to the
 * currently mounted Hero.
 *
 * Edit the sources. The build generates `client.js` and its module loader envelope.
 * Browsing preferences come from the Host entry through `configForms`. Manual
 * row positions and the optional header button stay on this device.
 *
 * Workspace data comes from the slot's standard shares: `useWorkspaces` for the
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
 * (`shortcuts.ts`), and the `react-dom` module-table shape (`@miorin/dsh-client-micro-ui/portal`). If the
 * command is absent or inaccessible, the shipped action remains untouched.
 * The `/client` entries of the owning packages are imported as types only.
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type { ContextMenus, MenuActionView } from '@deepseek-ai/dsh-client-ui-context-menu/client'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { resolveLocalStorage, watchStorageKeys } from '@miorin/dsh-client-preferences/storage'
import { requestArchive } from '@miorin/dsh-session-list/archive'
import { createHistorySearch } from '@miorin/dsh-session-list/search'
import { getOverlayManager } from '@miorin/dsh-global-overlay'
import * as React from 'react'

import { ENTRY_ID, type ViewOptions } from '../view-options'
import {
  createHeaderButtonPreference,
  HEADER_BUTTON_STORAGE_KEY,
  HEADER_ORDER,
  SwitcherHeaderPill,
  SwitcherSettings,
} from './header-button'
import { NS } from './labels'
import { buildRows, filterRows, relativeTime, shortenPath, toMillis, SHORTLIST } from './model'
import { chooseSession, SwitcherOverlay, type NavigationActions } from './navigation'
import { buildNavigation, filterTree, flattenTree, initialExpansion, searchSessions, stepNavigationIndex } from './navigation-model'
import { HERO_SLOT, heroInjection, registerLocale } from './remote'
import { remoteSearchQuery, startSearch } from './search'
import { sessionStatuses } from './session-presentation'
import { createRecentSessions, REVEAL_DELAY_MS } from './recent-sessions'
import { createSwitcherControls, installRecentSessionShortcut, installSwitcherShortcuts } from './shortcuts'
import { createViewPreferences, moveSession } from './view-preferences'
import { placeWorkspacePopover, WorkspacePicker, type WorkspacePickerProps } from './view'

const PACKAGE_NAME = '@miorin/dsh-workspace-switcher'
const CONFIG_SLOT = 'plugins.bundle.config'
const HEADER_UTILITIES_SLOT = 'conversation.session.header.utilities'

/** Services this module needs before `apply` runs. */
export const inject = [
  'slots', 'locale', 'uiWorkspace', 'workspaces', 'remote', 'sessions', 'shortcuts', 'contextMenus',
  'configForms',
] satisfies (keyof Context)[]

type PluginContext = Pick<Context, (typeof inject)[number] | 'effect' | 'get'>

/**
 * Register the shared picker UI and shortcuts for this Client lifetime.
 * @param ctx - client root context.
 */
export function apply(ctx: PluginContext): void {
  ctx.effect(() => registerLocale(ctx), `${NS}: locale`)

  const controls = createSwitcherControls(getOverlayManager())
  ctx.effect(() => () => controls.dispose(), `${NS}: dialogs`)
  const storage = resolveLocalStorage()
  const headerButton = createHeaderButtonPreference(storage)
  ctx.effect(
    () => watchStorageKeys([HEADER_BUTTON_STORAGE_KEY], () => headerButton.sync()),
    `${NS}: header button storage sync`,
  )
  const viewPreferences = createViewPreferences(ctx.configForms.get<ViewOptions>(ENTRY_ID), storage)
  ctx.effect(() => () => viewPreferences.dispose(), `${NS}: view preferences`)
  const injected = heroInjection(ctx)
  const contextMenus: ContextMenus = ctx.contextMenus
  const actions: NavigationActions = {
    controls,
    openSession: id => ctx.uiWorkspace.openSession(id),
    openArchivedSession: id => requestArchive(ctx, id) === true,
    startSession: id => ctx.uiWorkspace.startSession(id),
    viewPreferences,
    workspaceLabel: ctx.locale.bind('workspace'),
    searchBody: (request, signal) => ctx.sessions.searchStream(request, signal),
    searchHistory: createHistorySearch(ctx),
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
  ctx.effect(() => () => recent.dispose(), `${NS}: recent sessions`)
  ctx.effect(() => ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay', id: NS, locale: NS,
    inject: () => {
      const { localHost, pickDirectory, createWorkspace } = injected()
      const hooks = { rowMenuTarget: contextMenus.active, headerButton }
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
  ctx.effect(() => ctx.slots.inject(HEADER_UTILITIES_SLOT, () => ctx.slots.register({
    name: HEADER_UTILITIES_SLOT,
    id: NS,
    order: HEADER_ORDER,
    locale: NS,
    inject: () => ({ controls, hooks: { headerButton } }),
  }, SwitcherHeaderPill)), `${NS}: header button`)
  ctx.effect(() => ctx.slots.inject(CONFIG_SLOT, () => ctx.slots.register({
    name: CONFIG_SLOT,
    key: PACKAGE_NAME,
    locale: NS,
  }, (props: PropsRuntime<typeof CONFIG_SLOT> & PropsLocale<typeof NS>) =>
    React.createElement(SwitcherSettings, { ...props, headerButton }))), `${NS}: settings`)
  ctx.effect(() => installSwitcherShortcuts(ctx, controls), `${NS}: shortcuts`)
  ctx.effect(() => installRecentSessionShortcut(ctx, controls, recent), `${NS}: recent session shortcut`)

  function HeroPicker(props: WorkspacePickerProps) {
    const current = React.useRef(props)
    React.useLayoutEffect(() => { current.current = props }, [props])
    React.useLayoutEffect(() => controls.bindHero(() => current.current), [])
    return React.createElement(WorkspacePicker, {
      ...props,
      onBrowseAll: query => controls.openChooser(query),
      onQueryChange: query => controls.setHeroQuery(query),
      onCanAdd: canAdd => controls.setHeroCanAdd(canAdd),
    })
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

/** Helpers the offline tests drive directly. */
export const __test = {
  SHORTLIST,
  HEADER_ORDER,
  HEADER_BUTTON_STORAGE_KEY,
  placeWorkspacePopover,
  createHeaderButtonPreference,
  createRecentSessions,
  createViewPreferences,
  REVEAL_DELAY_MS,
  SwitcherHeaderPill,
  SwitcherSettings,
  moveSession,
  sessionStatuses,
  buildRows,
  buildNavigation,
  chooseSession,
  filterTree,
  flattenTree,
  initialExpansion,
  remoteSearchQuery,
  searchSessions,
  startSearch,
  stepNavigationIndex,
  filterRows,
  shortenPath,
  relativeTime,
  toMillis,
}
