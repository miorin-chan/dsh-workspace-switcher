import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-shortcuts/client'
import { NS } from './labels'
import type { WorkspaceId } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { WorkspacePickerProps } from './view'
import type { createRecentSessions } from './recent-sessions'

export const SWITCHER_MODAL = 'workspace-switcher'
/** The Activity hub dialog's shortcut scope; the switcher opens on top of it and returns focus to it. */
export const HUB_DIALOG = 'dsh-activity-hub'
export type SwitcherMode = 'sessions' | 'workspaces'

type HeroProps = Pick<WorkspacePickerProps, 'onPick' | 'onClose' | 'selectedId' | 'anchorRef'>
type HeroPicker = HeroProps & {
  readonly canAdd: boolean
  readonly query: string
  readonly focusTrigger: () => void
}

export function createSwitcherControls() {
  let mode: SwitcherMode | null = null
  let origin: HTMLElement | null = null
  let heroQuery = ''
  let heroCanAdd = false
  let chooserQuery = ''
  const listeners = new Set<() => void>()
  const heroPickers = new Set<() => HeroProps>()
  const setMode = (next: SwitcherMode | null, restoreFocus = true) => {
    if (mode === next) return
    mode = next
    if (next === null) chooserQuery = ''
    for (const listener of listeners) listener()
    if (next === null) {
      const previous = origin
      origin = null
      if (!restoreFocus) return
      window.requestAnimationFrame(() => {
        if (mode !== null) return
        if (previous?.isConnected) {
          previous.focus({ preventScroll: true })
          return
        }
        const active = document.activeElement
        if (active === null || active === document.body || active === document.documentElement) {
          hero()?.focusTrigger()
        }
      })
    }
  }
  const hero = (): HeroPicker | undefined => {
    const picker = [...heroPickers].at(-1)?.()
    if (picker === undefined) return undefined
    return {
      ...picker,
      canAdd: heroCanAdd,
      query: heroQuery,
      focusTrigger: () => {
        const anchor: HTMLElement | null = picker.anchorRef?.current ?? null
        if (anchor !== null && typeof anchor.focus === 'function') anchor.focus({ preventScroll: true })
      },
    }
  }
  return {
    hero,
    bindHero(get: () => HeroProps) {
      heroPickers.add(get)
      return () => { heroPickers.delete(get) }
    },
    setHeroQuery(value: string) { heroQuery = value },
    setHeroCanAdd(value: boolean) { heroCanAdd = value },
    chooserQuery: () => chooserQuery,
    pickWorkspace(id: WorkspaceId) { hero()?.onPick(id) },
    getSnapshot: () => mode,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    close: () => setMode(null),
    // The next dialog owns focus as soon as it accepts the request.
    closeForHandoff: () => setMode(null, false),
    openChooser(query?: string) {
      const initial = query ?? heroQuery
      if (mode === null) {
        origin = document.activeElement instanceof HTMLElement ? document.activeElement : null
        hero()?.onClose()
      }
      chooserQuery = initial
      setMode('workspaces')
    },
    toggle(next: SwitcherMode) {
      if (mode === null) {
        origin = document.activeElement instanceof HTMLElement ? document.activeElement : null
        const initial = next === 'workspaces' ? heroQuery : ''
        hero()?.onClose()
        chooserQuery = initial
      } else if (next === 'workspaces') {
        chooserQuery = heroQuery
      } else {
        chooserQuery = ''
      }
      setMode(mode === next ? null : next)
    },
  }
}

type ShortcutService = Context['shortcuts']
type ShortcutCommand = Parameters<ShortcutService['register']>[0]
type ShortcutContext = Parameters<ShortcutCommand['resolve']>[0]
type CommandEntry = { resolve: ShortcutCommand['resolve']; modals: ShortcutCommand['modals'] }

function allowed({ modal, region }: ShortcutContext): boolean {
  return region !== 'terminal'
    && (modal === null || modal === 'sidebar' || modal === SWITCHER_MODAL || modal === HUB_DIALOG)
}

export function installSwitcherShortcuts(ctx: Context, controls: ReturnType<typeof createSwitcherControls>): () => void {
  const shortcuts = ctx.shortcuts
  const dispose: (() => void)[] = []
  const t = ctx.locale.bind(NS)
  const resolve = (mode: SwitcherMode): ShortcutCommand['resolve'] => context => allowed(context)
    ? { status: 'handled', run: () => controls.toggle(mode) }
    : { status: 'pass' }

  // DSH 0.2.2 has no public command override. Keep the installed command and
  // its binding/preferences, replacing only the action that would focus the sidebar.
  let unwire: (() => void) | undefined
  let wiredCommand: CommandEntry | undefined
  const restore = () => {
    unwire?.()
    unwire = undefined
    wiredCommand = undefined
  }
  const wireSessionSearch = () => {
    const commands = (shortcuts as unknown as { registry?: { commands?: unknown } }).registry?.commands
    const command = commands instanceof Map ? commands.get('session.search') as CommandEntry | undefined : undefined
    if (command === wiredCommand) return
    restore()
    if (typeof command?.resolve !== 'function' || !Array.isArray(command.modals)) return
    const { resolve: original, modals } = command
    const open = resolve('sessions')
    const wrap: CommandEntry['resolve'] = context => {
      const result = original.call(command, context)
      return result.status === 'handled' ? open(context) : result
    }
    const switcherModals = [...modals, SWITCHER_MODAL, HUB_DIALOG]
    command.resolve = wrap
    wiredCommand = command
    unwire = () => {
      if (command.resolve === wrap) command.resolve = original
      if (command.modals === switcherModals) command.modals = modals
    }
    command.modals = switcherModals
  }
  try {
    wireSessionSearch()
    const stopWatching = shortcuts.catalog.subscribe(wireSessionSearch)
    dispose.push(() => { stopWatching(); restore() })
  } catch (error) {
    console.warn('workspace-switcher: session.search could not be overridden', error)
  }

  const shifted = { code: 'KeyK', modifiers: ['primary', 'shift'] } as const
  try {
    dispose.push(shortcuts.register({
      id: 'workspace.switcher' as ShortcutCommand['id'],
      label: () => t('workspaceTree'), aliases: ['workspace tree', 'switch workspace'],
      defaults: {
        'desktop:macos': shifted, 'desktop:windows': shifted, 'desktop:linux': shifted,
        'web:macos': shifted, 'web:windows': shifted,
      },
      regions: ['page', 'editable'], modals: ['sidebar', SWITCHER_MODAL, HUB_DIALOG], resolve: resolve('workspaces'),
    }))
  } catch (error) {
    console.warn('workspace-switcher: workspace shortcut could not be registered', error)
  }

  // Web reserves some primary shortcuts at the browser layer, and DSH's Web
  // binding catalog excludes them. Use its local key input if the browser delivers the key.
  if (shortcuts.runtime === 'web' && typeof shortcuts.observeFixedInput === 'function') {
    dispose.push(shortcuts.observeFixedInput(input => {
      if (input.type !== 'keydown' || !allowed(input.context)) return
      const { gesture } = input
      const primary = shortcuts.platform === 'macos' ? gesture.meta && !gesture.control : gesture.control && !gesture.meta
      if (!primary || gesture.code !== 'KeyK' || gesture.alt || gesture.composing || gesture.defaultPrevented) return
      if (gesture.shift && shortcuts.platform !== 'linux') return
      input.consume()
      if (!gesture.repeat) controls.toggle(gesture.shift ? 'workspaces' : 'sessions')
    }))
  }
  return () => { for (const release of dispose.reverse()) release() }
}

/** Open the last visited session as soon as the shortcut is pressed. */
export function installPreviousSessionShortcut(ctx: Context, recent: ReturnType<typeof createRecentSessions>): () => void {
  const t = ctx.locale.bind(NS)
  const binding = { code: 'Tab', modifiers: ['control'] } as const
  try {
    return ctx.shortcuts.register({
      id: 'workspace.recentSession' as ShortcutCommand['id'],
      label: () => t('recentSession.previous'), aliases: [],
      defaults: { 'desktop:macos': binding, 'desktop:windows': binding },
      regions: ['page', 'editable'], modals: [],
      resolve: ({ modal, region }) => {
        if (modal !== null || region === 'terminal') return { status: 'pass' }
        const run = recent.previous()
        return run === undefined ? { status: 'pass' } : { status: 'handled', run }
      },
    })
  } catch (error) {
    console.warn('workspace-switcher: could not register previous session shortcut', error)
    return () => {}
  }
}
