import { createProfilePreferences, type ProfileForm } from '@miorin/dsh-client-preferences/profile'
import { createJsonPreferencesStore, jsonPreferenceCodec, type PreferenceStorageLike } from '@miorin/dsh-client-preferences/storage'
import { ARCHIVE_FILTERS, GROUPINGS, ORDER_BY, type ViewOptions } from '../view-options'
import type { SessionId } from './navigation-model'

export type OrderBy = ViewOptions['orderBy']
export type ArchiveFilter = ViewOptions['archiveFilter']
export type SessionOrders = Readonly<Record<string, readonly string[]>>
export const FLAT_ORDER = 'flat'
export const UNGROUPED_ORDER = 'ungrouped'

const groupingKey = 'dsh-workspace-welcome-switcher.grouping'
const viewKey = 'dsh-workspace-welcome-switcher.session-view'

const record = jsonPreferenceCodec<Record<string, unknown>>(raw =>
  raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {})

function isWorkspaceGrouping(value: unknown): value is ViewOptions['grouping'] {
  return GROUPINGS.some(id => id === value)
}

export function isOrderBy(value: unknown): value is OrderBy {
  return ORDER_BY.some(id => id === value)
}

export function isArchiveFilter(value: unknown): value is ArchiveFilter {
  return ARCHIVE_FILTERS.some(id => id === value)
}

function normalizeOrders(raw: unknown): { orders: SessionOrders } {
  const orders = raw && typeof raw === 'object' && 'orders' in raw ? raw.orders : undefined
  if (!orders || typeof orders !== 'object' || Array.isArray(orders)) return { orders: {} }
  return { orders: Object.fromEntries(Object.entries(orders).filter((entry): entry is [string, string[]] =>
    Array.isArray(entry[1]) && entry[1].every(id => typeof id === 'string'))) }
}

export function createViewPreferences(form: ProfileForm<ViewOptions>, storage: PreferenceStorageLike | undefined) {
  const readView = () => record.parse(storage?.getItem(viewKey) ?? null)
  function clearField(key: 'orderBy' | 'archiveFilter', value: string) {
    const current = readView()
    if (current[key] !== value) return
    delete current[key]
    if (Object.keys(current).length) storage?.setItem(viewKey, JSON.stringify(current))
    else storage?.removeItem?.(viewKey)
  }

  const profile = createProfilePreferences<ViewOptions>(form, {
    grouping: {
      defaultValue: GROUPINGS[0], validate: isWorkspaceGrouping,
      readLegacy: () => {
        const value = storage?.getItem(groupingKey)
        return isWorkspaceGrouping(value) ? value : undefined
      },
      clearLegacy: value => {
        if (storage?.getItem(groupingKey) === value) storage.removeItem?.(groupingKey)
      },
    },
    orderBy: {
      defaultValue: ORDER_BY[0], validate: isOrderBy,
      readLegacy: () => {
        const { orderBy } = readView()
        return isOrderBy(orderBy) ? orderBy : undefined
      },
      clearLegacy: value => clearField('orderBy', value),
    },
    archiveFilter: {
      defaultValue: ARCHIVE_FILTERS[0], validate: isArchiveFilter,
      readLegacy: () => {
        const { archiveFilter } = readView()
        return isArchiveFilter(archiveFilter) ? archiveFilter : undefined
      },
      clearLegacy: value => clearField('archiveFilter', value),
    },
  })

  // Merge into the latest record so a reorder never restores migrated fields or drops a pending migration.
  const local = createJsonPreferencesStore({
    key: viewKey,
    normalize: normalizeOrders,
    storage: storage ? {
      getItem: key => storage.getItem(key),
      setItem: (key, raw) => storage.setItem(key, JSON.stringify({ ...readView(), ...JSON.parse(raw) })),
    } : null,
    onWriteFailure: 'temporary',
    listenStorage: false,
  })
  return {
    profile, local,
    dispose() {
      profile.dispose()
      local.dispose()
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
