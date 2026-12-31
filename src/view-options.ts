export const ENTRY_ID = 'workspace-switcher'

export const GROUPINGS = ['workspace-tree', 'workspace'] as const
export const ORDER_BY = ['updated', 'manual'] as const
export const ARCHIVE_FILTERS = ['hide-archived', 'show-archived', 'only-archived'] as const

export interface ViewOptions {
  grouping: typeof GROUPINGS[number]
  orderBy: typeof ORDER_BY[number]
  archiveFilter: typeof ARCHIVE_FILTERS[number]
}
