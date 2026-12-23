import type { SessionId } from './navigation-model'

const HISTORY_LIMIT = 32

/** Delay before showing the popup on the first Ctrl+Tab so quick taps switch without flashing. */
export const REVEAL_DELAY_MS = 100

export interface RecentSelection {
  readonly ids: readonly SessionId[]
  readonly index: number
  readonly visible: boolean
  readonly failed: boolean
}

export interface RecentStepOptions {
  readonly revealImmediately?: boolean
}

export interface RecentSessionsOptions {
  readonly revealDelayMs?: number
}

/**
 * Window-local MRU session history (supplemented by remaining recently active
 * sessions) and the frozen selection state for one keyboard switching gesture.
 */
export function createRecentSessions(
  openSession: (id: SessionId) => void,
  options: RecentSessionsOptions = {},
) {
  const revealDelayMs = options.revealDelayMs ?? REVEAL_DELAY_MS
  let visits: SessionId[] = []
  let fallback: SessionId[] = []
  let current: SessionId | undefined
  let available = (_id: SessionId) => false
  let selection: RecentSelection | null = null
  let revealTimer: ReturnType<typeof setTimeout> | undefined
  const listeners = new Set<() => void>()

  const clearRevealTimer = () => {
    if (revealTimer !== undefined) {
      clearTimeout(revealTimer)
      revealTimer = undefined
    }
  }

  const notify = () => {
    for (const listener of [...listeners]) listener()
  }

  const publish = (next: RecentSelection | null) => {
    if (next === null || next.visible) clearRevealTimer()
    selection = next
    notify()
  }

  const cancel = () => {
    clearRevealTimer()
    if (selection !== null) publish(null)
  }

  const candidates = (): SessionId[] => {
    const ordered: SessionId[] = []
    const seen = new Set<SessionId>()
    for (const id of visits) {
      if (ordered.length >= HISTORY_LIMIT) break
      if (!seen.has(id) && available(id)) {
        seen.add(id)
        ordered.push(id)
      }
    }
    for (const id of fallback) {
      if (ordered.length >= HISTORY_LIMIT) break
      if (!seen.has(id) && available(id)) {
        seen.add(id)
        ordered.push(id)
      }
    }
    return ordered
  }

  const armRevealTimer = (target: RecentSelection) => {
    clearRevealTimer()
    revealTimer = setTimeout(() => {
      revealTimer = undefined
      if (selection === target && !selection.visible) {
        publish({ ...selection, visible: true })
      }
    }, revealDelayMs)
  }

  return {
    getSnapshot: () => selection,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    observe(
      id: SessionId | undefined,
      isAvailable: typeof available,
      recentOrder: readonly SessionId[] = [],
    ) {
      available = isAvailable
      fallback = [...recentOrder]
      if (current !== id) cancel()
      current = id
      if (id !== undefined && available(id) && visits[0] !== id) {
        visits = [id, ...visits.filter(previous => previous !== id)].slice(0, HISTORY_LIMIT)
      }
      if (selection === null) return
      const activeId = selection.ids[selection.index]
      if (activeId !== undefined && available(activeId)) return
      const nextIndex = selection.ids.findIndex(candidate => candidate !== current && available(candidate))
      if (nextIndex < 0) cancel()
      else publish({ ...selection, index: nextIndex })
    },
    canStep: () => candidates().some(id => id !== current),
    step(direction: 1 | -1, stepOptions: RecentStepOptions = {}): boolean {
      const active = selection
      const opening = active === null
      const ids = opening ? candidates() : active.ids
      if (ids.length === 0) return false
      if (opening && !ids.some(id => id !== current)) return false
      const start = opening ? (current === undefined ? -1 : ids.indexOf(current)) : active.index
      const initial = start >= 0 ? start : direction === 1 ? -1 : 0
      for (let offset = 1; offset <= ids.length; offset++) {
        const index = (initial + direction * offset + ids.length * 2) % ids.length
        if (available(ids[index])) {
          const visible = !opening || stepOptions.revealImmediately === true || revealDelayMs <= 0
          const next: RecentSelection = { ids, index, visible, failed: false }
          publish(next)
          if (!visible) armRevealTimer(next)
          return true
        }
      }
      return false
    },
    confirm(id = selection?.ids[selection.index]) {
      clearRevealTimer()
      if (selection === null) return
      if (id === undefined || !available(id) || id === current) {
        cancel()
        return
      }
      const pending = selection
      try {
        openSession(id)
        cancel()
      } catch {
        if (selection === pending) publish({ ...pending, visible: true, failed: true })
      }
    },
    cancel,
    dispose() {
      cancel()
      listeners.clear()
    },
  }
}
