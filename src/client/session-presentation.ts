/**
 * Adapted from @deepseek-ai/dsh-client-ui-workspace 0.2.2-rc.5,
 * src/client/rows/Rows.tsx (sessionStatuses) and src/client/tree.ts (live status derivation).
 * Copyright (c) 2026 DeepSeek. MIT License, see ../../LICENSE.deepseek-harness.
 */
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import type { StateDotState } from '@deepseek-ai/dsh-client-ui-primitives'
import { sessionActivity, type AttentionContext, type WaitingKind } from '@miorin/dsh-session-list/attention'

type SessionId = SessionListState['ids'][number]
type StatusCatalog = AttentionContext['list']
export type SessionStatusSnapshot = AttentionContext['statuses']

const PENDING_LABELS = {
  approval: ['status.waitingApproval', 'status.compact.approval'],
  'plan-review': ['status.planReview', 'status.compact.planReview'],
  question: ['status.waitingAnswer', 'status.compact.answer'],
} as const satisfies Record<WaitingKind, readonly [string, string]>

type SessionStatusLabel = typeof PENDING_LABELS[WaitingKind][number]
  | 'status.subagentsRunning.one' | 'status.subagentsRunning.other'
  | 'status.running' | 'status.idle'

export type SessionStatusTranslate = (key: SessionStatusLabel, params?: { n: number }) => string

function completionUnreadLabel(t: SessionStatusTranslate): string {
  // DSH 0.2.3 renamed workspace locale key `status.completed` to `status.unread`.
  const lookup = t as (key: string) => string
  const unread = lookup('status.unread')
  return unread !== 'status.unread' ? unread : lookup('status.completed')
}

interface SessionStatus {
  readonly state: StateDotState
  readonly label: string
  /** Compact text that can replace the row's update time. */
  readonly trailingLabel?: string
}

/** Project the primary status and any secondary subagent activity in display order. */
export function sessionStatuses(
  session: { readonly id: SessionId; readonly running: boolean },
  catalog: StatusCatalog,
  statuses: SessionStatusSnapshot,
  t: SessionStatusTranslate,
): readonly [SessionStatus, ...SessionStatus[]] {
  const { runningSubagentCount, ownRunning, waiting, unread } = sessionActivity(session.id, catalog, statuses, session.running)
  const subagents: SessionStatus | undefined = runningSubagentCount === 0
    ? undefined
    : {
      state: 'ongoing',
      label: t(runningSubagentCount === 1 ? 'status.subagentsRunning.one' : 'status.subagentsRunning.other', {
        n: runningSubagentCount,
      }),
    }

  if (waiting !== undefined) {
    const [label, trailingLabel] = PENDING_LABELS[waiting]
    const primary: SessionStatus = { state: 'warning', label: t(label), trailingLabel: t(trailingLabel) }
    return subagents === undefined ? [primary] : [primary, subagents]
  }
  if (ownRunning) {
    const primary: SessionStatus = { state: 'ongoing', label: t('status.running') }
    return subagents === undefined ? [primary] : [primary, subagents]
  }
  if (subagents !== undefined) return [subagents]
  if (unread) return [{ state: 'done', label: completionUnreadLabel(t) }]
  return [{ state: 'idle', label: t('status.idle') }]
}
