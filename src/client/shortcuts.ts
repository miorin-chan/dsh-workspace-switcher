import type { Context } from '@deepseek-ai/cordis'
import type { ShortcutBinding } from '@deepseek-ai/dsh-client-shortcuts/client'
import { OVERLAY_MODAL, type OverlayHandle, type OverlayManager } from '@miorin/dsh-global-overlay'
import { NS } from './labels'
import type { WorkspaceId } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { WorkspacePickerProps } from './view'
import type { createRecentSessions } from './recent-sessions'

export type SwitcherMode = 'sessions' | 'workspaces'
export type SwitcherOverlayMode = SwitcherMode | 'recent'
export const SWITCHER_DIALOG_IDS = {
  sessions: 'dsh-workspace-switcher:sessions',
  workspaces: 'dsh-workspace-switcher:workspaces',
  recent: 'dsh-workspace-switcher:recent',
} as const
export interface SwitcherDialogs {
  readonly sessions: OverlayHandle
  readonly workspaces: OverlayHandle
  readonly recent: OverlayHandle
}

type HeroProps = Pick<WorkspacePickerProps, 'onPick' | 'onClose' | 'selectedId' | 'anchorRef'>
type HeroPicker = HeroProps & {
  readonly canAdd: boolean
  readonly query: string
  readonly focusTrigger: () => void
}

export function createSwitcherControls(manager: OverlayManager) {
  let heroQuery = ''
  let heroCanAdd = false
  let chooserQuery = ''
  const heroPickers = new Set<() => HeroProps>()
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
  const fallbackFocus = (): void => { hero()?.focusTrigger() }
  const dialogs: SwitcherDialogs = {
    sessions: manager.register(SWITCHER_DIALOG_IDS.sessions, { fallbackFocus }),
    workspaces: manager.register(SWITCHER_DIALOG_IDS.workspaces, { fallbackFocus }),
    recent: manager.register(SWITCHER_DIALOG_IDS.recent, { fallbackFocus }),
  }
  const mode = (): SwitcherOverlayMode | null =>
    dialogs.sessions.isOpen() ? 'sessions'
      : dialogs.workspaces.isOpen() ? 'workspaces'
        : dialogs.recent.isOpen() ? 'recent'
          : null
  const closeMode = (restoreFocus: boolean): void => {
    const current = mode()
    if (current === null) return
    chooserQuery = ''
    dialogs[current].close(restoreFocus ? undefined : { restoreFocus: false })
  }
  return {
    dialogs,
    hero,
    bindHero(get: () => HeroProps) {
      heroPickers.add(get)
      return () => { heroPickers.delete(get) }
    },
    setHeroQuery(value: string) { heroQuery = value },
    setHeroCanAdd(value: boolean) { heroCanAdd = value },
    chooserQuery: () => chooserQuery,
    pickWorkspace(id: WorkspaceId) { hero()?.onPick(id) },
    getSnapshot: mode,
    isAnyOpen: () => manager.getSnapshot() !== null,
    subscribe: manager.subscribe,
    close: () => closeMode(true),
    // The next dialog owns focus as soon as it accepts the request.
    closeForHandoff: () => closeMode(false),
    openRecent() {
      if (manager.getSnapshot() === null) hero()?.onClose()
      chooserQuery = ''
      dialogs.recent.open()
    },
    closeRecent() {
      if (dialogs.recent.isOpen()) dialogs.recent.close()
    },
    openChooser(query?: string) {
      const initial = query ?? heroQuery
      if (mode() === null) hero()?.onClose()
      chooserQuery = initial
      dialogs.workspaces.open()
    },
    toggle(next: SwitcherMode) {
      const current = mode()
      if (current === next) {
        chooserQuery = ''
        dialogs[next].close()
        return
      }
      if (manager.getSnapshot() === null) hero()?.onClose()
      chooserQuery = next === 'workspaces' ? heroQuery : ''
      dialogs[next].open()
    },
    dispose() {
      dialogs.sessions.dispose()
      dialogs.workspaces.dispose()
      dialogs.recent.dispose()
    },
  }
}

type ShortcutService = Context['shortcuts']
type ShortcutCommand = Parameters<ShortcutService['register']>[0]
type ShortcutContext = Parameters<ShortcutCommand['resolve']>[0]
type CommandEntry = { resolve: ShortcutCommand['resolve']; modals: ShortcutCommand['modals'] }

function allowed({ modal, region }: ShortcutContext): boolean {
  return region !== 'terminal'
    && (modal === null || modal === 'sidebar' || modal === OVERLAY_MODAL)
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
    const switcherModals = [...new Set([...modals, OVERLAY_MODAL])]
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
      regions: ['page', 'editable'], modals: ['sidebar', OVERLAY_MODAL], resolve: resolve('workspaces'),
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

function fixedKeycaps(shortcuts: ShortcutService, binding: ShortcutBinding): readonly string[] {
  if (typeof shortcuts.describeBinding === 'function') return shortcuts.describeBinding(binding).keys
  const shift = binding.modifiers.includes('shift')
  if (shortcuts.platform === 'macos') return shift ? ['⌃', '⇧', 'Tab'] : ['⌃', 'Tab']
  if (shortcuts.platform === 'windows') return shift ? ['Ctrl', '+', 'Shift', '+', 'Tab'] : ['Ctrl', '+', 'Tab']
  return shift ? ['Ctrl', 'Shift', 'Tab'] : ['Ctrl', 'Tab']
}

function isControlRelease(event: KeyboardEvent): boolean {
  return (event.key === 'Control' || event.code === 'ControlLeft' || event.code === 'ControlRight') && !event.ctrlKey
}

/**
 * VS Code-style MRU session switcher on Desktop (`Ctrl+Tab` / `Ctrl+Shift+Tab`).
 *
 * Uses `registerFixed` + `observeFixedInput` instead of `shortcuts.register` so
 * Electron's `before-input-event` does not `preventDefault()` `Tab` keydown,
 * which would trigger Chromium's `suppress_events_until_keydown_` and swallow
 * the trailing `Control` keyup. Releasing `Shift` while `Control` remains held
 * keeps the list open until `Control` itself is released.
 */
export function installRecentSessionShortcut(
  ctx: Context,
  controls: ReturnType<typeof createSwitcherControls>,
  recent: ReturnType<typeof createRecentSessions>,
): () => void {
  const { shortcuts } = ctx
  if (shortcuts.runtime !== 'desktop' || typeof shortcuts.observeFixedInput !== 'function') return () => {}

  const t = ctx.locale.bind(NS)
  const dispose: (() => void)[] = []

  const forwardBinding: ShortcutBinding = { code: 'Tab', modifiers: ['control'] }
  const backwardBinding: ShortcutBinding = { code: 'Tab', modifiers: ['control', 'shift'] }
  if (typeof shortcuts.registerFixed === 'function') {
    for (const [id, labelKey, binding] of [
      ['workspace.recentSession', 'recentSession.next', forwardBinding],
      ['workspace.recentSessionReverse', 'recentSession.previous', backwardBinding],
    ] as const) {
      try {
        dispose.push(shortcuts.registerFixed({
          id: id as ShortcutCommand['id'],
          label: () => t(labelKey),
          keys: fixedKeycaps(shortcuts, binding),
          bindings: [binding],
          group: 'application',
        }))
      } catch (error) {
        console.warn(`workspace-switcher: could not register fixed ${id}`, error)
      }
    }
  }

  let recentOverlayOpen = controls.dialogs.recent.isOpen()
  dispose.push(recent.subscribe(() => {
    const snap = recent.getSnapshot()
    if (snap?.visible === true) {
      if (!controls.dialogs.recent.isOpen()) controls.openRecent()
    } else if (controls.dialogs.recent.isOpen()) {
      controls.closeRecent()
    }
    recentOverlayOpen = controls.dialogs.recent.isOpen()
  }))
  dispose.push(controls.subscribe(() => {
    const isOpen = controls.dialogs.recent.isOpen()
    const anotherOpen = controls.isAnyOpen() && !isOpen
    if ((recentOverlayOpen && !isOpen) || anotherOpen) recent.cancel()
    recentOverlayOpen = isOpen
  }))

  dispose.push(shortcuts.observeFixedInput(input => {
    if (input.type !== 'keydown') return
    const { gesture, context } = input
    if (gesture.code !== 'Tab' || !gesture.control || gesture.alt || gesture.meta
      || gesture.composing || gesture.defaultPrevented) return
    if (!allowed(context) || !recent.canStep()) return
    input.consume()
    const direction = gesture.shift ? -1 : 1
    recent.step(direction, { revealImmediately: controls.isAnyOpen() && !controls.dialogs.recent.isOpen() })
  }))

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    const onKeyDown = (event: KeyboardEvent) => {
      const snap = recent.getSnapshot()
      if (snap === null || event.defaultPrevented || event.isComposing) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        recent.cancel()
      } else if (event.key === 'Enter') {
        const target = event.target instanceof HTMLElement ? event.target : null
        if (snap.visible && target?.closest?.('button:not([role="option"])') != null) return
        event.preventDefault()
        event.stopPropagation()
        recent.confirm()
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        event.stopPropagation()
        recent.step(event.key === 'ArrowDown' ? 1 : -1, { revealImmediately: true })
      }
    }
    const onKeyUp = (event: KeyboardEvent) => {
      if (recent.getSnapshot() === null) return
      if (isControlRelease(event)) recent.confirm()
    }
    const onBlur = () => { recent.cancel() }
    const onVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.hidden) recent.cancel()
    }
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('keyup', onKeyUp, true)
    window.addEventListener('blur', onBlur)
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', onVisibilityChange)
    }
    dispose.push(() => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('keyup', onKeyUp, true)
      window.removeEventListener('blur', onBlur)
      if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        document.removeEventListener('visibilitychange', onVisibilityChange)
      }
    })
  }

  dispose.push(() => { recent.cancel() })
  return () => { for (const release of dispose.reverse()) release() }
}
