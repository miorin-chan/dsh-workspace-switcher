import type { SessionId } from './navigation-model'

const HISTORY_LIMIT = 32

/** Delay before showing the popup on the first Ctrl+Tab so quick taps switch without flashing. */
export const REVEAL_DELAY_MS = 80

export interface RecentSelection {
  readonly ids: readonly SessionId[]
  readonly index: number
  readonly visible: boolean
  readonly failed: boolean
}

/**
 * Window-local MRU session history (supplemented by remaining recently active
 * sessions) and the frozen selection state for one keyboard switching gesture.
 */
export function createRecentSessions(openSession: (id: SessionId) => void) {
  let visits: SessionId[] = []
  let fallback: SessionId[] = []
  let current: SessionId | undefined
  let available = (_id: SessionId) => false
  let selection: RecentSelection | null = null
  let handoff = false
  let revealTimer: ReturnType<typeof setTimeout> | undefined
  const listeners = new Set<() => void>()

  const clearTimer = () => {
    if (revealTimer === undefined) return
    clearTimeout(revealTimer)
    revealTimer = undefined
  }

  const publish = (next: RecentSelection | null, closingForHandoff = handoff) => {
    if (next === null || next.visible) clearTimer()
    selection = next
    handoff = next === null && closingForHandoff
    for (const listener of [...listeners]) listener()
    handoff = false
  }

  const cancel = () => {
    clearTimer()
    if (selection !== null) publish(null)
  }

  const candidates = (): SessionId[] =>
    [...new Set([...visits, ...fallback])].filter(available).slice(0, HISTORY_LIMIT)

  return {
    getSnapshot: () => selection,
    isClosingForHandoff: () => handoff,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    observe(id: SessionId | undefined, isAvailable: typeof available, recentOrder: readonly SessionId[] = []) {
      available = isAvailable
      fallback = [...recentOrder]
      if (current !== id) cancel()
      current = id
      if (id !== undefined && available(id) && visits[0] !== id) {
        visits = [id, ...visits.filter(previous => previous !== id)].slice(0, HISTORY_LIMIT)
      }
      if (selection === null || available(selection.ids[selection.index])) return
      const nextIndex = selection.ids.findIndex(candidate => candidate !== current && available(candidate))
      if (nextIndex < 0) cancel()
      else publish({ ...selection, index: nextIndex })
    },
    canStep: () => candidates().some(id => id !== current),
    step(direction: 1 | -1, revealImmediately = false): boolean {
      const active = selection
      const opening = active === null
      const ids = opening ? candidates() : active.ids
      if (opening && !ids.some(id => id !== current)) return false
      const start = opening ? (current === undefined ? -1 : ids.indexOf(current)) : active.index
      const initial = start >= 0 ? start : direction === 1 ? -1 : 0
      for (let offset = 1; offset <= ids.length; offset++) {
        const index = (initial + direction * offset + ids.length * 2) % ids.length
        if (!available(ids[index])) continue
        const visible = !opening || revealImmediately
        const next: RecentSelection = { ids, index, visible, failed: false }
        publish(next)
        if (!visible) {
          clearTimer()
          revealTimer = setTimeout(() => {
            revealTimer = undefined
            if (selection === next && !selection.visible) publish({ ...selection, visible: true })
          }, REVEAL_DELAY_MS)
        }
        return true
      }
      return false
    },
    confirm(id = selection?.ids[selection.index]) {
      if (selection === null) return
      if (id === undefined || !available(id) || id === current) {
        cancel()
        return
      }
      const pending = selection
      handoff = true
      try {
        openSession(id)
        if (selection === pending) publish(null, true)
      } catch {
        handoff = false
        if (selection === pending) publish({ ...pending, visible: true, failed: true })
      } finally {
        handoff = false
      }
    },
    cancel,
    dispose() {
      cancel()
      listeners.clear()
    },
  }
}
