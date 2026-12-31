import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-settings'
import z from '@deepseek-ai/schemastery'
import { ARCHIVE_FILTERS, GROUPINGS, ORDER_BY } from '../view-options'

function choice(values: readonly [string, ...string[]]) {
  return z.union(values.map(value => z.const(value))).default(values[0]).volatile()
}

export const Config = z.object({
  grouping: choice(GROUPINGS),
  orderBy: choice(ORDER_BY),
  archiveFilter: choice(ARCHIVE_FILTERS),
})

export function apply(ctx: Pick<Context, 'fiber' | 'inject'>): void {
  ctx.inject(['settings'], (scope: Pick<Context, 'settings' | 'effect'>) => {
    scope.effect(() => scope.settings.configure({ auto: false }, ctx.fiber))
  })
}
