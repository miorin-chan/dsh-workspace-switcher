import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId, SearchHit } from './navigation-model'
import type { ArchiveFilter } from './view-preferences'

export type HistoryArchive = 'all' | 'archived' | 'unarchived'
export type HistorySearchOutcome = {
  readonly status: 'ready'
  readonly items: readonly SearchHit[]
  readonly hasMore: boolean
} | { readonly status: 'timeout' | 'unavailable' }

export interface SessionTitleHistorySearch {
  searchHistory(query: string, signal: AbortSignal, archive?: HistoryArchive): Promise<HistorySearchOutcome>
}

export type BodySearch = Context['sessions']['search']
export type HistorySearch = (query: string, signal: AbortSignal, archiveFilter: ArchiveFilter) => Promise<HistorySearchOutcome>

export interface SearchProgress {
  readonly hits: readonly SearchHit[]
  readonly hasMore: boolean
  readonly pending: boolean
  readonly timedOut: boolean
}

export const IDLE_SEARCH: SearchProgress = { hits: [], hasMore: false, pending: false, timedOut: false }
export const PENDING_SEARCH: SearchProgress = { ...IDLE_SEARCH, pending: true }
const UNAVAILABLE: HistorySearchOutcome = { status: 'unavailable' }
const DEBOUNCE_MS = 250
const BODY_TIMEOUT_MS = 5000

export function remoteSearchQuery(query: string, choosing: boolean): string {
  if (choosing) return ''
  const phrase = query.trim().replaceAll('\0', '')
  return phrase.length <= 500 ? phrase : ''
}

export function resolveHistorySearch(ctx: Context): HistorySearch {
  const archive = {
    'show-archived': 'all',
    'only-archived': 'archived',
    'hide-archived': 'unarchived',
  } as const satisfies Record<ArchiveFilter, HistoryArchive>
  return async (query, signal, archiveFilter) => {
    // Resolve per request so toggling the optional provider needs no switcher restart.
    signal.throwIfAborted()
    const service: unknown = ctx.get('sessionTitleHistorySearch')
    return hasHistorySearch(service) ? service.searchHistory(query, signal, archive[archiveFilter]) : UNAVAILABLE
  }
}

function hasHistorySearch(service: unknown): service is SessionTitleHistorySearch {
  return typeof service === 'object' && service !== null && 'searchHistory' in service
    && typeof service.searchHistory === 'function'
}

/** Debounce a single query, then publish each independent lane as it settles. */
export function startSearch(
  query: string, archiveFilter: ArchiveFilter, searchBody: BodySearch, searchHistory: HistorySearch,
  publish: (progress: SearchProgress) => void,
): () => void {
  const body = new AbortController()
  const history = new AbortController()
  let bodyDeadline: ReturnType<typeof setTimeout> | undefined
  let progress = PENDING_SEARCH
  let remaining = 2
  const hits = new Map<SessionId, SearchHit>()

  function finish(lane: 'body' | 'history', outcome: HistorySearchOutcome) {
    if (outcome.status === 'ready') {
      const seen = new Set<SessionId>()
      for (const hit of outcome.items) {
        if (seen.has(hit.sessionId)) continue
        seen.add(hit.sessionId)
        const earlier = hits.get(hit.sessionId)
        // Keep first-arrival row order and show both excerpts on a shared match.
        const snippets = lane === 'history' ? [hit.snippet, earlier?.snippet] : [earlier?.snippet, hit.snippet]
        hits.set(hit.sessionId, earlier === undefined ? hit : { ...hit, snippet: snippets.filter(Boolean).join(' · ') })
      }
    }
    progress = {
      hits: outcome.status === 'ready' && outcome.items.length > 0 ? [...hits.values()] : progress.hits,
      hasMore: progress.hasMore || (outcome.status === 'ready' && outcome.hasMore),
      pending: --remaining > 0,
      timedOut: progress.timedOut || outcome.status === 'timeout',
    }
    publish(progress)
  }

  const debounce = setTimeout(() => {
    bodyDeadline = setTimeout(() => {
      body.abort(new DOMException('Search timed out', 'TimeoutError'))
      finish('body', { status: 'timeout' })
    }, BODY_TIMEOUT_MS)
    void settle(async () => {
      const response = await searchBody(query, body.signal)
      return response.ok ? { status: 'ready', ...response.value } : UNAVAILABLE
    }).then(outcome => {
      clearTimeout(bodyDeadline)
      if (!body.signal.aborted) finish('body', outcome)
    })
    void settle(() => searchHistory(query, history.signal, archiveFilter)).then(outcome => {
      if (!history.signal.aborted) finish('history', outcome)
    })
  }, DEBOUNCE_MS)

  return () => {
    clearTimeout(debounce)
    clearTimeout(bodyDeadline)
    body.abort()
    history.abort()
  }
}

async function settle(search: () => Promise<HistorySearchOutcome>): Promise<HistorySearchOutcome> {
  try {
    return await search()
  } catch {
    return UNAVAILABLE
  }
}
