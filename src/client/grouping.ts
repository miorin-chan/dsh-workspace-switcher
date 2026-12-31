import { GROUPINGS, type ViewOptions } from '../view-options'

export const FLAT = 'flat'
export const [WORKSPACE_TREE, WORKSPACES] = GROUPINGS
export type GroupBy = typeof FLAT | ViewOptions['grouping']

export function isGrouping(id: string): id is GroupBy {
  return id === FLAT || id === WORKSPACES || id === WORKSPACE_TREE
}
