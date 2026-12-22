/**
 * Optional collapsed-sidebar right-header button (`order: -50`, off by default)
 * and plugin detail setting for `@miorin/dsh-workspace-switcher`.
 */
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import { Switch, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { KnobRow, KnobsPanel } from '@miorin/dsh-plugin-knobs-ui'
import { useBlankHeaderAnchor, useSidebarCollapsed } from '@miorin/dsh-sidebar-anchors'
import * as React from 'react'
import type { ReactNode } from 'react'
import { SearchGlyph } from './glyphs'
import type { NS, TranslateSeat } from './labels'
import { createPortal } from './portal'
import type { createSwitcherControls } from './shortcuts'
import type { SnapshotHook } from './view'

const h = React.createElement

export const HEADER_ORDER = -50
export const HEADER_BUTTON_STORAGE_KEY = 'dsh.workspace-switcher.header-button.v1'

export interface HeaderButtonStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export interface HeaderButtonPreference {
  getSnapshot(): boolean
  subscribe(listener: () => void): () => void
  setEnabled(next: boolean): boolean
  sync(): void
}

export function createHeaderButtonPreference(storage: HeaderButtonStorage | undefined): HeaderButtonPreference {
  const read = (): boolean => {
    try {
      return storage?.getItem(HEADER_BUTTON_STORAGE_KEY) === 'true'
    } catch {
      return false
    }
  }
  let current = read()
  const listeners = new Set<() => void>()
  const emit = () => { for (const listener of listeners) listener() }

  return {
    getSnapshot: () => current,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    setEnabled(next: boolean): boolean {
      const normalized = Boolean(next)
      let persisted = true
      try {
        storage?.setItem(HEADER_BUTTON_STORAGE_KEY, normalized ? 'true' : 'false')
      } catch {
        persisted = false
      }
      if (normalized !== current) {
        current = normalized
        emit()
      }
      return persisted
    },
    sync() {
      const next = read()
      if (next !== current) {
        current = next
        emit()
      }
    },
  }
}

const HEADER_BUTTON_CSS = `
.wsp-header-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0.5px solid transparent;
  border-radius: var(--dsw-radius-sm, 6px);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  cursor: pointer;
  -webkit-app-region: no-drag;
  transition: background-color 120ms ease, color 120ms ease;
}
.wsp-header-btn[data-open='true'] {
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-primary);
}
@media (hover: hover) {
  .wsp-header-btn:hover {
    background: var(--dsw-alias-interactive-bg-hover);
    color: var(--dsw-alias-label-primary);
  }
}
.wsp-header-btn:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 2px;
}
@media (prefers-reduced-motion: reduce) {
  .wsp-header-btn { transition: none; }
}
`

type Controls = ReturnType<typeof createSwitcherControls>

function SwitcherHeaderTrigger({ controls, t }: {
  readonly controls: Controls
  readonly t: TranslateSeat
}): ReactNode {
  const open = React.useSyncExternalStore(controls.subscribe, () => controls.getSnapshot() !== null)
  const label = t('headerButton.tooltip')
  return h(React.Fragment, null,
    h('style', null, HEADER_BUTTON_CSS),
    h(Tooltip, {
      label,
      side: 'bottom',
      delayMs: 500,
      disabled: open,
      portal: true,
      children: h('button', {
        type: 'button',
        className: 'wsp-header-btn',
        'data-dsh-workspace-switcher-button': '',
        'data-open': open || undefined,
        'aria-label': label,
        'aria-haspopup': 'dialog',
        'aria-expanded': open,
        onClick: () => { controls.toggle('sessions') },
      }, h(SearchGlyph, { size: 14 })),
    }),
  )
}

export interface SwitcherHeaderSlotProps {
  readonly controls: Controls
  readonly t: TranslateSeat
  readonly useHeaderButton: SnapshotHook<boolean>
}

function LiveHeaderPill({ controls, t }: { readonly controls: Controls; readonly t: TranslateSeat }): ReactNode {
  const probeRef = React.useRef<HTMLSpanElement>(null)
  const collapsed = useSidebarCollapsed(probeRef)
  return h(React.Fragment, null,
    h('span', { ref: probeRef, hidden: true }),
    collapsed ? h(SwitcherHeaderTrigger, { controls, t }) : null,
  )
}

/** Right-side collapsed-sidebar switcher button inside `conversation.session.header.utilities`. */
export function SwitcherHeaderPill({ controls, t, useHeaderButton }: SwitcherHeaderSlotProps): ReactNode {
  return useHeaderButton(value => value) ? h(LiveHeaderPill, { controls, t }) : null
}

function LiveBlankHeaderButton({ controls, t }: { readonly controls: Controls; readonly t: TranslateSeat }): ReactNode {
  const target = useBlankHeaderAnchor(true, {
    order: HEADER_ORDER,
    attr: 'data-dsh-workspace-switcher-blank',
  })
  if (target === null) return null
  return createPortal(h(SwitcherHeaderTrigger, { controls, t }), target)
}

function LiveBlankHeaderGate({ controls, t }: { readonly controls: Controls; readonly t: TranslateSeat }): ReactNode {
  return useSidebarCollapsed() ? h(LiveBlankHeaderButton, { controls, t }) : null
}

/** Blank Hero fallback button rendered inside `shell.overlay` only when enabled and collapsed. */
export function SwitcherBlankHeaderPill({ controls, t, useHeaderButton }: SwitcherHeaderSlotProps): ReactNode {
  return useHeaderButton(value => value) ? h(LiveBlankHeaderGate, { controls, t }) : null
}

type ConfigProps = PropsRuntime<'plugins.bundle.config'> & PropsLocale<typeof NS> & {
  readonly headerButton: HeaderButtonPreference
}

/** Plugin detail settings panel toggling the optional collapsed-sidebar header button. */
export function SwitcherSettings({ view, t, headerButton }: ConfigProps): ReactNode {
  const enabled = React.useSyncExternalStore(headerButton.subscribe, headerButton.getSnapshot)
  if (view !== 'page') return null
  const label = t('settings.headerButton')
  return h(KnobsPanel, {
    scope: '@miorin/dsh-workspace-switcher',
    heading: t('settings.section'),
    note: t('localOnly'),
    'data-dsh-workspace-switcher-settings': '',
    children: h(KnobRow, {
      'data-dsh-wsp-header-button-setting': '',
      icon: h(SearchGlyph, { size: 16 }),
      title: label,
      description: t('settings.headerButtonHint'),
      onTitleClick: () => { headerButton.setEnabled(!enabled) },
      control: h(Switch, {
        checked: enabled,
        onChange: next => { headerButton.setEnabled(next) },
        label,
      }),
    }),
  })
}
