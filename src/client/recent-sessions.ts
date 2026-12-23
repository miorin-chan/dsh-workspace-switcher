import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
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

export interface RecentObserveMeta {
  readonly panelId?: MainPanelId | null
  readonly mainId?: SessionId | undefined
  readonly isRestorable?: (id: SessionId) => boolean
}

interface GestureOrigin {
  readonly sessionId: SessionId | undefined
  readonly panelId: MainPanelId | null
}

/**
 * Window-local MRU session history (supplemented by remaining recently active
 * sessions) and the frozen selection state for one keyboard switching gesture.
 *
 * Each step switches the active session immediately so there is no lag on the
 * first Ctrl+Tab, while revealing the popup itself waits `REVEAL_DELAY_MS` (or
 * a second step). Intermediate hops do not reorder `visits` until the gesture
 * finishes (`confirm` / `settle`), and explicit cancellation (`cancel`) reverts
 * to the originating session and panel.
 */
export function createRecentSessions(
  openSession: (id: SessionId) => void,
  selectPanel?: (panelId: MainPanelId | null) => void,
) {
  let visits: SessionId[] = []
  let fallback: SessionId[] = []
  let current: SessionId | undefined
  let liveMainId: SessionId | undefined
  let livePanelId: MainPanelId | null = null
  let available = (_id: SessionId) => false
  let restorable = (_id: SessionId) => false
  let selection: RecentSelection | null = null
  let origin: GestureOrigin | null = null
  let switchedTo: SessionId | undefined
  let gestureOpened = new Set<SessionId>()
  let reverting = false
  let revealTimer: ReturnType<typeof setTimeout> | undefined
  const listeners = new Set<() => void>()

  const clearTimer = () => {
    if (revealTimer === undefined) return
    clearTimeout(revealTimer)
    revealTimer = undefined
  }

  const recordVisit = (id: SessionId) => {
    if (visits[0] === id) return
    visits = [id, ...visits.filter(previous => previous !== id)].slice(0, HISTORY_LIMIT)
  }

  const effectiveMainId = () => switchedTo ?? liveMainId
  const effectivePanelId = () => switchedTo !== undefined ? null : livePanelId

  const publish = (next: RecentSelection | null) => {
    if (next === null || next.visible) clearTimer()
    selection = next
    for (const listener of [...listeners]) listener()
  }

  const clearGesture = () => {
    clearTimer()
    origin = null
    switchedTo = undefined
    gestureOpened = new Set()
    if (selection !== null) publish(null)
  }

  const settle = () => {
    if (selection === null) return
    const landed = switchedTo
    clearGesture()
    if (landed !== undefined && available(landed)) {
      recordVisit(landed)
      liveMainId = landed
      livePanelId = null
      current = landed
    }
  }

  const cancel = () => {
    const start = origin
    const switched = switchedTo
    clearGesture()
    if (start === null || switched === undefined) return
    reverting = true
    try {
      if (start.sessionId !== undefined && start.sessionId !== switched && restorable(start.sessionId)) {
        openSession(start.sessionId)
        liveMainId = start.sessionId
        livePanelId = null
      }
      if (start.panelId !== null) {
        selectPanel?.(start.panelId)
        livePanelId = start.panelId
      }
      current = livePanelId === null ? liveMainId : undefined
    } catch {
      // Keep the current session if the original target can no longer be restored.
    } finally {
      reverting = false
    }
  }

  const candidates = (): SessionId[] =>
    [...new Set([...visits, ...fallback])].filter(available).slice(0, HISTORY_LIMIT)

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
      meta?: RecentObserveMeta,
    ) {
      available = isAvailable
      restorable = meta?.isRestorable ?? isAvailable
      fallback = [...recentOrder]
      const nextPanelId = meta?.panelId ?? null
      const nextMainId = meta !== undefined && 'mainId' in meta ? meta.mainId : id
      const switchedExternally =
        selection !== null
        && (nextPanelId !== livePanelId || nextMainId !== liveMainId)
        && (nextPanelId !== null || nextMainId === undefined || !gestureOpened.has(nextMainId))
      if (switchedExternally) clearGesture()
      livePanelId = nextPanelId
      liveMainId = nextMainId
      current = id
      if (selection === null) {
        if (!reverting && id !== undefined && available(id)) recordVisit(id)
        return
      }
      if (available(selection.ids[selection.index])) return
      const nextIndex = selection.ids.findIndex(candidate => candidate !== current && available(candidate))
      const fallbackIndex = nextIndex >= 0 ? nextIndex : selection.ids.findIndex(available)
      if (fallbackIndex < 0) clearGesture()
      else publish({ ...selection, index: fallbackIndex })
    },
    canStep: () => selection !== null
      ? selection.ids.some(available)
      : candidates().some(id => id !== current),
    step(direction: 1 | -1, revealImmediately = false): boolean {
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
        const visible = !opening || revealImmediately
        const next: RecentSelection = { ids, index, visible, failed: false }
        if (opening) {
          origin = { sessionId: liveMainId, panelId: livePanelId }
          gestureOpened = new Set(liveMainId === undefined ? [] : [liveMainId])
          switchedTo = undefined
        }
        const alreadyLive = effectivePanelId() === null && target === effectiveMainId()
        const hadTarget = gestureOpened.has(target)
        gestureOpened.add(target)
        // Set selection before opening so a synchronous observe(target) stays inside the gesture.
        selection = next
        if (!alreadyLive) {
          try {
            openSession(target)
            switchedTo = target
          } catch {
            if (!hadTarget) gestureOpened.delete(target)
            publish({ ...next, visible: true, failed: true })
            return true
          }
        }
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
      if (id === undefined || !available(id)) {
        settle()
        return
      }
      const pending = selection
      const clickedIndex = pending.ids.indexOf(id)
      if (effectivePanelId() !== null || id !== effectiveMainId()) {
        const hadTarget = gestureOpened.has(id)
        gestureOpened.add(id)
        try {
          openSession(id)
          switchedTo = id
        } catch {
          if (!hadTarget) gestureOpened.delete(id)
          if (selection === pending) {
            publish({
              ...pending,
              index: clickedIndex >= 0 ? clickedIndex : pending.index,
              visible: true,
              failed: true,
            })
          }
          return
        }
      }
      recordVisit(id)
      liveMainId = id
      livePanelId = null
      current = id
      clearGesture()
    },
    settle,
    cancel,
    dispose() {
      clearGesture()
      listeners.clear()
    },
  }
}
