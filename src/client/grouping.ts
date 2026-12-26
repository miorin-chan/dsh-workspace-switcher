import {
  createPreferenceField,
  enumPreferenceCodec,
  type PreferenceStorageLike,
} from '@miorin/dsh-client-preferences/storage'
import type { SwitcherMode } from './shortcuts'

export const FLAT = 'flat'
export const WORKSPACES = 'workspace'
export const WORKSPACE_TREE = 'workspace-tree'
export type GroupBy = typeof FLAT | typeof WORKSPACES | typeof WORKSPACE_TREE

// Keep the persisted key stable across package renames.
const preferenceKey = 'dsh-workspace-welcome-switcher.grouping'
const groupingCodec = enumPreferenceCodec<Exclude<GroupBy, typeof FLAT>>([WORKSPACES, WORKSPACE_TREE], WORKSPACE_TREE)

export function isGrouping(id: string): id is GroupBy {
  return id === FLAT || id === WORKSPACES || id === WORKSPACE_TREE
}

export function createGroupingPreferences(storage: () => PreferenceStorageLike = () => localStorage) {
  const field = createPreferenceField<Exclude<GroupBy, typeof FLAT>>({
    key: preferenceKey,
    codec: groupingCodec,
    storage,
    onWriteFailure: 'temporary',
    listenStorage: false,
  })
  return {
    initial(mode: SwitcherMode): GroupBy {
      return mode === 'sessions' ? FLAT : field.getSnapshot()
    },
    remember(id: GroupBy) {
      if (id === FLAT) return
      field.set(id)
    },
  }
}
