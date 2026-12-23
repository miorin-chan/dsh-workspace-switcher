import type { SessionId } from './navigation-model'

const HISTORY_LIMIT = 32

export interface RecentSelection {
  readonly ids: readonly SessionId[]
  readonly index: number
  readonly failed: boolean
}

/**
 * Window-local MRU session history (supplemented by remaining recently active
 * sessions) and the frozen selection state for one keyboard switching gesture.
 *
 * Each step switches the active session and shows the picker immediately.
 * `visits` only promotes the landed session once the gesture ends, and
 * `cancel(true)` reverts to the origin session.
 */
export function createRecentSessions(openSession: (id: SessionId) => void) {
  let visits: SessionId[] = []
  let fallback: SessionId[] = []
  let current: SessionId | undefined
  let available = (_id: SessionId) => false
  let selection: RecentSelection | null = null
  let origin: SessionId | undefined
  const listeners = new Set<() => void>()

  const recordVisit = (id: SessionId | undefined) => {
    if (id === undefined || !available(id) || visits[0] === id) return
    visits = [id, ...visits.filter(previous => previous !== id)].slice(0, HISTORY_LIMIT)
  }

  const publish = (next: RecentSelection | null) => {
    selection = next
    for (const listener of [...listeners]) listener()
  }

  const close = () => {
    origin = undefined
    if (selection !== null) publish(null)
  }

  const open = (id: SessionId, next: RecentSelection): boolean => {
    selection = next
    if (id === current) return true
    const previous = current
    current = id
    try {
      openSession(id)
      return true
    } catch {
      current = previous
      publish({ ...next, failed: true })
      return false
    }
  }

  const cancel = (revert = false) => {
    if (selection === null) return
    const back = revert ? origin : undefined
    const landed = current
    close()
    if (back !== undefined && back !== landed && available(back)) {
      current = back
      try {
        openSession(back)
        return
      } catch {
        current = landed
      }
    }
    recordVisit(landed)
  }

  const candidates = (): SessionId[] =>
    [...new Set([...visits, ...fallback])].filter(available).slice(0, HISTORY_LIMIT)

  return {
    getSnapshot: () => selection,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    observe(id: SessionId | undefined, isAvailable: typeof available, recentOrder: readonly SessionId[] = []) {
      available = isAvailable
      fallback = [...recentOrder]
      if (current !== id) close()
      current = id
      if (selection === null) {
        recordVisit(id)
        return
      }
      if (available(selection.ids[selection.index])) return
      const nextIndex = selection.ids.findIndex(candidate => candidate !== current && available(candidate))
      if (nextIndex < 0) close()
      else publish({ ...selection, index: nextIndex })
    },
    canStep: () => selection !== null
      ? selection.ids.some(available)
      : candidates().some(id => id !== current),
    step(direction: 1 | -1): boolean {
      const active = selection
      const opening = active === null
      const ids = opening ? candidates() : active.ids
      if (opening && !ids.some(id => id !== current)) return false
      const start = opening ? (current === undefined ? -1 : ids.indexOf(current)) : active.index
      const initial = start >= 0 ? start : direction === 1 ? -1 : 0
      for (let offset = 1; offset <= ids.length; offset++) {
        const index = (initial + direction * offset + ids.length * 2) % ids.length
        const target = ids[index]
        if (!available(target)) continue
        if (opening) origin = current
        const next: RecentSelection = { ids, index, failed: false }
        if (!open(target, next)) return true
        publish(next)
        return true
      }
      return false
    },
    confirm(id = selection?.ids[selection.index]) {
      if (selection === null) return
      if (id === undefined || !available(id)) {
        cancel()
        return
      }
      const clicked = selection.ids.indexOf(id)
      if (!open(id, clicked >= 0 ? { ...selection, index: clicked } : selection)) return
      recordVisit(id)
      close()
    },
    cancel,
    dispose() {
      close()
      listeners.clear()
    },
  }
}
