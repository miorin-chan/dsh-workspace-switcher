import { createJsonPreferencesStore, type PreferenceStorageLike } from '@miorin/dsh-client-preferences/storage'
import type { SessionId } from './navigation-model'

export type OrderBy = 'updated' | 'manual'
export type ArchiveFilter = 'hide-archived' | 'show-archived' | 'only-archived'
export type SessionOrders = Readonly<Record<string, readonly string[]>>
export const FLAT_ORDER = 'flat'
export const UNGROUPED_ORDER = 'ungrouped'

// Keep the persisted key stable across package renames.
const key = 'dsh-workspace-welcome-switcher.session-view'
interface ViewPreferences {
  readonly orderBy: OrderBy
  readonly archiveFilter: ArchiveFilter
  readonly orders: SessionOrders
}

const DEFAULT_VIEW_PREFERENCES: ViewPreferences = {
  orderBy: 'updated',
  archiveFilter: 'hide-archived',
  orders: {},
}

export function isOrderBy(value: unknown): value is OrderBy {
  return value === 'updated' || value === 'manual'
}

export function isArchiveFilter(value: unknown): value is ArchiveFilter {
  return value === 'hide-archived' || value === 'show-archived' || value === 'only-archived'
}

function normalizeViewPreferences(raw: unknown): ViewPreferences {
  if (raw === null || typeof raw !== 'object') return DEFAULT_VIEW_PREFERENCES
  const { orderBy, archiveFilter, orders } = raw as Partial<Record<keyof ViewPreferences, unknown>>
  const validOrders: SessionOrders = orders !== null && typeof orders === 'object' && !Array.isArray(orders)
    ? Object.fromEntries(Object.entries(orders).filter((entry): entry is [string, string[]] =>
      Array.isArray(entry[1]) && entry[1].every(id => typeof id === 'string')))
    : {}
  return {
    orderBy: isOrderBy(orderBy) ? orderBy : DEFAULT_VIEW_PREFERENCES.orderBy,
    archiveFilter: isArchiveFilter(archiveFilter) ? archiveFilter : DEFAULT_VIEW_PREFERENCES.archiveFilter,
    orders: validOrders,
  }
}

export function createViewPreferences(storage: () => PreferenceStorageLike = () => localStorage) {
  const store = createJsonPreferencesStore<ViewPreferences>({
    key,
    normalize: normalizeViewPreferences,
    storage,
    onWriteFailure: 'temporary',
    listenStorage: false,
  })
  return {
    get: store.getSnapshot,
    set(next: ViewPreferences) {
      store.set(next)
    },
  }
}

/** Apply a visible move to the complete account, including rows the filter hides. */
export function moveSession(
  order: readonly string[], from: SessionId, to: SessionId, side?: 'before' | 'after',
): readonly string[] {
  const fromIndex = order.indexOf(from)
  const toIndex = order.indexOf(to)
  if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return order
  const next = order.filter(id => id !== from)
  const after = side === undefined ? fromIndex < toIndex : side === 'after'
  const index = next.indexOf(to) + Number(after)
  if (index === fromIndex) return order
  next.splice(index, 0, from)
  return next
}
