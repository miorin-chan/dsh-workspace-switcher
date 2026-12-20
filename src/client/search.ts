import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import {
  INITIAL_SEARCH_LANES, mergeSearchPages, runSearchLanes, searchFeedback, updateSearchLanes,
  type HistorySearch, type SearchPage,
} from '@miorin/dsh-session-list/search'
import type { ArchiveFilter } from './view-preferences'

export type BodySearch = Context['sessions']['search']

export interface SearchProgress {
  readonly hits: SearchPage['items']
  readonly hasMore: boolean
  readonly pending: boolean
  readonly timedOut: boolean
}

export const IDLE_SEARCH: SearchProgress = { hits: [], hasMore: false, pending: false, timedOut: false }
export const PENDING_SEARCH: SearchProgress = { ...IDLE_SEARCH, pending: true }
const DEBOUNCE_MS = 250
const SEARCH_FILTER = {
  'hide-archived': 'default',
  'show-archived': 'show',
  'only-archived': 'only',
} as const

export function remoteSearchQuery(query: string): string {
  const phrase = query.trim().replaceAll('\0', '')
  return phrase.length <= 500 ? phrase : ''
}

/** Debounce a single query, then publish each independent lane as it settles. */
export function startSearch(
  query: string, archiveFilter: ArchiveFilter, searchBody: BodySearch, searchHistory: HistorySearch,
  publish: (progress: SearchProgress) => void,
): () => void {
  const controller = new AbortController()
  const debounce = setTimeout(() => {
    let lanes = INITIAL_SEARCH_LANES
    runSearchLanes(query, SEARCH_FILTER[archiveFilter], controller.signal, async (text, signal) => {
      const result = await searchBody(text, signal)
      if (!result.ok) throw result.error
      return result.value
    }, searchHistory, patch => {
      lanes = updateSearchLanes(lanes, patch)
      if (lanes.body.status === 'pending' && lanes.history.status === 'pending') return
      const { items: hits, hasMore } = mergeSearchPages(lanes)
      const { pending, timedOut } = searchFeedback(lanes, hits.length)
      publish({ hits, hasMore, pending, timedOut })
    })
  }, DEBOUNCE_MS)
  return () => {
    clearTimeout(debounce)
    controller.abort()
  }
}
