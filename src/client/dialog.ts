import * as React from 'react'
import type { ReactNode, Ref } from 'react'
import { OVERLAY_MODAL } from '@miorin/dsh-global-overlay'
import type { TranslateSeat } from './labels'
import { CloseGlyph } from './glyphs'
import { createPortal } from '@miorin/dsh-client-micro-ui/portal'
import { CSS } from './styles'

const h = React.createElement

export function trapTab(event: { key: string; shiftKey: boolean; preventDefault(): void }, panel: HTMLElement | null): void {
  if (event.key !== 'Tab' || panel === null) return
  const items = panel.querySelectorAll<HTMLElement>(
    'button:not([disabled]):not([tabindex="-1"]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
  )
  const first = items[0]
  const last = items[items.length - 1]
  if (first === undefined || last === undefined) return
  const focused = document.activeElement
  const beforeFirst = focused?.compareDocumentPosition(first) === Node.DOCUMENT_POSITION_FOLLOWING
  const afterLast = focused?.compareDocumentPosition(last) === Node.DOCUMENT_POSITION_PRECEDING
  if (event.shiftKey && (focused === first || beforeFirst || !panel.contains(focused))) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && (focused === last || afterLast || !panel.contains(focused))) {
    event.preventDefault()
    first.focus()
  }
}

interface SwitcherDialogProps {
  readonly title: string
  readonly subtitle?: string
  readonly compact?: boolean
  readonly panelRef: Ref<HTMLDivElement>
  readonly busy: boolean
  readonly search?: ReactNode
  readonly toolbar?: ReactNode
  readonly body: ReactNode
  readonly status?: ReactNode
  readonly footer?: ReactNode
  readonly t: TranslateSeat
  readonly onClose: () => void
  readonly onKeyDown: React.KeyboardEventHandler<HTMLDivElement>
}

export function SwitcherDialog({
  title, subtitle, compact = false, panelRef, busy, search, toolbar, body, status, footer, t, onClose, onKeyDown,
}: SwitcherDialogProps): ReactNode {
  const titleId = React.useId()
  React.useEffect(() => {
    const style = document.body.style
    const previous = style.overflow
    style.overflow = 'hidden'
    return () => { style.overflow = previous }
  }, [])

  const showSearch = search !== undefined || toolbar !== undefined

  return createPortal(h(React.Fragment, null,
    h('style', null, CSS),
    h('div', {
      className: compact ? 'wsp-modal-layer wsp-modal-layer-floating' : 'wsp-modal-layer',
      onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => {
        if (event.target === event.currentTarget) onClose()
      },
    },
      h('div', {
        ref: panelRef,
        className: compact ? 'wsp-dialog wsp-dialog-compact' : 'wsp-dialog',
        role: 'dialog',
        'aria-modal': true,
        'aria-labelledby': titleId,
        'aria-busy': busy || undefined,
        'data-shortcut-modal': OVERLAY_MODAL,
        onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => event.stopPropagation(),
        onKeyDown: (event: React.KeyboardEvent<HTMLDivElement>) => onKeyDown(event),
      },
        h('div', { className: 'wsp-dialog-head' },
          h('div', { className: 'wsp-dialog-heading' },
            h('h2', { className: 'wsp-dialog-title', id: titleId }, title),
            subtitle === undefined ? null : h('p', { className: 'wsp-dialog-subtitle' }, subtitle),
          ),
          h('button', {
            type: 'button', className: 'wsp-icon-btn',
            'aria-label': t('close'), title: t('close'), onClick: onClose,
          }, h(CloseGlyph, { size: 14 })),
        ),
        showSearch
          ? h('div', { className: toolbar ? 'wsp-dialog-search wsp-dialog-search-tools' : 'wsp-dialog-search' }, search, toolbar)
          : null,
        h('div', { className: 'wsp-dialog-body' }, body),
        status,
        footer == null ? null : h('div', { className: 'wsp-dialog-foot' }, footer),
      ),
    ),
  ), document.body)
}
