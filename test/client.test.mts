import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import { getOverlayManager } from '@miorin/dsh-global-overlay'
import {
  assertEightLocaleParity,
  createMemoryStorage,
  createTestConfigForm,
  createTestContext,
  installDomEnvironment,
  loadClientBundle,
  type TestContext,
} from '@miorin/dsh-plugin-test-kit'
import { CSS } from '../src/client/styles.ts'

const activeContexts = new Set<TestContext>()
afterEach(() => {
  for (const ctx of [...activeContexts].reverse()) {
    activeContexts.delete(ctx)
    try { ctx.disposeSync() } catch { /* Cleanup failures must not hide test results. */ }
  }
})

test('workspace navigation highlights the cursor independently of selection', () => {
  assert.match(CSS, /\.wsp-row\[data-active='true'\][^{]*\{\s*background:/)
  const selectionRules = CSS.match(/[^{}]*\[data-selected='true'\][^{]*\{[^}]*\}/g) ?? []
  assert.equal(selectionRules.length, 2)
  assert.ok(selectionRules.every(rule => rule.trim().startsWith(".wsp-navigation-list[data-mode='sessions']")))
  assert.doesNotMatch(selectionRules[0], /background/)
  assert.match(selectionRules[1], /::before\s*\{[^}]*inset-inline-start:/)
  assert.match(CSS, /\.wsp-navigation-row\[data-active='true'\] \{\s*outline:/)
  assert.match(CSS, /\.wsp-menu-row:has\(\.wsp-row-action, \[data-context-menu-trigger\]\)/)
  assert.match(CSS, /\.wsp-menu-row:has\(\[data-context-menu-trigger\]\):has\(\.wsp-row-new-session\)/)
  assert.doesNotMatch(CSS, /\.wsp-row-menu\b/)
  assert.doesNotMatch(CSS, /\.wsp-recent-hint\b/)
  assert.match(CSS, /\.wsp-modal-layer-floating::before\s*\{\s*display:\s*none;\s*\}/)
  assert.match(CSS, /@keyframes wsp-float-in\b/)
  assert.equal((CSS.match(/\.wsp-dialog-compact\s*\{/g) ?? []).length, 2)
})

/** Minimal global window/document stubs for keyboard listener and animation frame wiring. */
const windowListeners = new Map()
const documentListeners = new Map()
function addTargetListener(map, type, listener) {
  let set = map.get(type)
  if (!set) { set = new Set(); map.set(type, set) }
  set.add(listener)
}
function removeTargetListener(map, type, listener) {
  map.get(type)?.delete(listener)
}
function emitTargetEvent(map, type, event = {}) {
  const payload = {
    defaultPrevented: false,
    isComposing: false,
    preventDefault() { this.defaultPrevented = true },
    stopPropagation() { this.propagationStopped = true },
    ...event,
  }
  for (const listener of [...(map.get(type) ?? [])]) listener(payload)
  return payload
}
globalThis.HTMLElement = class HTMLElement {}
globalThis.document = {
  activeElement: null,
  hidden: false,
  addEventListener: (type, listener) => addTargetListener(documentListeners, type, listener),
  removeEventListener: (type, listener) => removeTargetListener(documentListeners, type, listener),
}
globalThis.window = {
  requestAnimationFrame: callback => callback(),
  addEventListener: (type, listener) => addTargetListener(windowListeners, type, listener),
  removeEventListener: (type, listener) => removeTargetListener(windowListeners, type, listener),
}

const ReactStub = {
  Fragment: Symbol('Fragment'),
  createElement: () => null,
  useCallback: fn => fn,
  useEffect: () => {},
  useId: () => 'test',
  useLayoutEffect: () => {},
  useMemo: fn => fn(),
  useRef: value => ({ current: value }),
  useState: value => [value, () => {}],
  useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot(),
}
const ReactDOMStub = { createPortal: (node) => node }
const JsxStub = {
  Fragment: ReactStub.Fragment,
  jsx: (type, props) => ReactStub.createElement(type, props),
  jsxs: (type, props) => ReactStub.createElement(type, props),
}
const bundleUrl = new URL('../client.js', import.meta.url)
const bundle = loadClientBundle(bundleUrl, {
  expectedId: '@miorin/dsh-workspace-switcher',
  react: ReactStub,
  jsxRuntime: JsxStub,
  primitives: {},
  modules: { 'react-dom': { default: ReactDOMStub } },
})
const plugin = bundle.plugin
const {
  buildRows, filterRows, shortenPath, relativeTime, toMillis, SHORTLIST, placeWorkspacePopover,
  HEADER_ORDER, HEADER_BUTTON_STORAGE_KEY, createHeaderButtonPreference,
  buildNavigation, chooseSession, filterTree, flattenTree, initialExpansion, remoteSearchQuery, searchSessions,
  startSearch, stepNavigationIndex,
  createRecentSessions, createViewPreferences, moveSession, sessionStatuses, REVEAL_DELAY_MS,
} = plugin.__test

test('arrow navigation steps from the current row and clamps repeated moves at both ends', () => {
  const moves = (start, directions) => {
    let index = start
    return directions.map(direction => index = stepNavigationIndex(5, index, direction))
  }
  assert.deepEqual(moves(2, [1, 1, 1, -1, -1, -1, -1, -1]), [3, 4, 4, 3, 2, 1, 0, 0])
  assert.deepEqual(moves(-1, [1, 1]), [0, 1])
  assert.deepEqual(moves(-1, [-1, -1]), [4, 3])
  assert.equal(stepNavigationIndex(0, -1, 1), -1)
  assert.equal(stepNavigationIndex(0, -1, -1), -1)
})

/** A test-kit Cordis context plus plugin-specific DSH host services (shortcuts, menus, workspaces). */
function fakeContext() {
  const catalogListeners = new Set()
  const commands = new Map()
  const fixedCommands = new Map()
  const fixedInputListeners = new Set()
  const register = command => {
    commands.set(command.id, command)
    for (const listener of catalogListeners) listener()
    return () => {
      commands.delete(command.id)
      for (const listener of catalogListeners) listener()
    }
  }
  const registerFixed = command => {
    fixedCommands.set(command.id, command)
    return () => { fixedCommands.delete(command.id) }
  }
  const observeFixedInput = listener => {
    fixedInputListeners.add(listener)
    return () => { fixedInputListeners.delete(listener) }
  }
  const emitFixedKey = (gesture, context = { modal: null, region: 'editable' }) => {
    let consumed = false
    const input = {
      type: 'keydown',
      gesture: {
        code: 'Tab', control: false, alt: false, shift: false, meta: false,
        repeat: false, composing: false, defaultPrevented: false, ...gesture,
      },
      context,
      consume: () => { consumed = true },
    }
    for (const listener of [...fixedInputListeners]) listener(input)
    return consumed
  }
  const ctx = createTestContext({
    services: {
      shortcuts: {
        runtime: 'desktop', platform: 'macos', registry: { commands }, register,
        registerFixed, observeFixedInput,
        catalog: { subscribe: listener => {
          catalogListeners.add(listener)
          return () => { catalogListeners.delete(listener) }
        } },
      },
      contextMenus: { active: {} },
      remote: { $host: { home: '/Users/tester', isLoopback: true } },
      uiWorkspace: { openSession: () => {}, pickDirectory: async () => null },
      workspaces: { create: async input => ({ workspaceId: 'ws-created', path: input.path }) },
    },
  })
  activeContexts.add(ctx)
  return { ctx, commands, fixedCommands, fixedInputListeners, emitFixedKey }
}

test('centers the narrow shortlist above the New Session workspace button', () => {
  const anchor = { left: 20, top: 432, bottom: 460 }
  const viewport = { left: 0, top: 0, width: 402, height: 860 }
  assert.deepEqual(placeWorkspacePopover(anchor, viewport, true), {
    left: 12, width: 378, top: 428, side: 'above', maxHeight: 416,
  })
  assert.deepEqual(placeWorkspacePopover({ ...anchor, top: 80, bottom: 108 }, viewport, true), {
    left: 12, width: 378, top: 112, side: 'below', maxHeight: 420,
  })
})

test('keeps the shortlist within the visual viewport when the keyboard covers the trigger', () => {
  const anchor = { left: 20, top: 432, bottom: 460 }
  const viewport = { left: 10, top: 20, width: 380, height: 350 }
  assert.deepEqual(placeWorkspacePopover(anchor, viewport, true), {
    left: 22, width: 356, top: 358, side: 'above', maxHeight: 326,
  })
})

test('uses the visible height when neither side can fit a usable narrow shortlist', () => {
  const anchor = { left: 20, top: 90, bottom: 122 }
  const viewport = { left: 0, top: 0, width: 402, height: 200 }
  assert.deepEqual(placeWorkspacePopover(anchor, viewport, true), {
    left: 12, width: 378, top: 12, side: 'below', maxHeight: 176,
  })
})

test('prefers the space below on desktop and clamps the popover at the right edge', () => {
  const anchor = { left: 1040, top: 350, bottom: 380 }
  const viewport = { left: 0, top: 0, width: 1200, height: 900 }
  assert.deepEqual(placeWorkspacePopover(anchor, viewport, false), {
    left: 828, width: 360, top: 384, side: 'below', maxHeight: 420,
  })
})

test('declares the services it injects', () => {
  assert.deepEqual(plugin.inject, [
    'slots', 'locale', 'uiWorkspace', 'workspaces', 'remote', 'sessions', 'shortcuts', 'contextMenus', 'configForms',
  ])
})

test('registers the eight locale dictionaries and releases them on unload', () => {
  const { ctx } = fakeContext()
  plugin.apply(ctx)

  assert.ok(ctx.locale.hasNamespace('dsh-workspace-switcher'))
  const labels = ctx.locale.getNamespace('dsh-workspace-switcher')
  assertEightLocaleParity(labels)
  assert.equal(labels.zh['dialog.title'], '选择工作区')

  ctx.disposeSync()
  assert.equal(ctx.locale.hasNamespace('dsh-workspace-switcher'), false)
  ctx.assertClean()
})

test('shadows the shipped hero picker at a lower priority', () => {
  const { ctx } = fakeContext()
  plugin.apply(ctx)

  assert.equal(ctx.slots.size, 4)
  const hero = ctx.slots.require('conversation.hero.workspace')
  const { options, component } = hero
  assert.ok(ctx.slots.has('shell.overlay'))
  assert.equal(ctx.slots.require('conversation.session.header.utilities').options.order, -50)
  assert.equal(ctx.slots.require('plugins.bundle.config').options.key, '@miorin/dsh-workspace-switcher')
  assert.equal(options.name, 'conversation.hero.workspace')
  assert.equal(options.priority, -1)
  assert.equal(options.locale, 'dsh-workspace-switcher')
  assert.equal(typeof component, 'function')

  const injected = options.inject()
  assert.equal(typeof injected.pickDirectory, 'function')
  assert.equal(typeof injected.createWorkspace, 'function')
  assert.equal(injected.localHost, true)
  assert.equal(typeof injected.hooks.directoryFlow.getSnapshot, 'function')
  assert.equal(typeof injected.hooks.directoryFlow.subscribe, 'function')

  ctx.disposeSync()
  assert.equal(ctx.slots.size, 0)
  ctx.assertClean()
})

test('marks a remote carrier as unable to add workspaces', () => {
  const { ctx } = fakeContext()
  ctx.remote.$host.isLoopback = false
  plugin.apply(ctx)
  const injected = ctx.slots.require('conversation.hero.workspace').options.inject()
  assert.equal(injected.localHost, false)
})

test('normalizes seconds, milliseconds, and ISO stamps', () => {
  assert.equal(toMillis(1700000000), 1700000000000)
  assert.equal(toMillis(1700000000000), 1700000000000)
  assert.equal(toMillis('2026-11-20T00:00:00.000Z'), Date.parse('2026-11-20T00:00:00.000Z'))
  assert.equal(toMillis(undefined), 0)
  assert.equal(toMillis('not a date'), 0)
})

test('builds recently used rows from session activity', () => {
  const now = Date.parse('2026-11-20T12:00:00.000Z')
  const items = [
    { workspaceId: 'a', title: 'Alpha', path: '/work/alpha', updatedAt: '2026-11-01T00:00:00.000Z', sessionIds: ['s1', 's2'] },
    { workspaceId: 'b', title: 'default-workspace', path: '/work/default', updatedAt: '2026-11-02T00:00:00.000Z', sessionIds: ['s3'] },
    { workspaceId: 'c', title: '', path: '/work/gamma', updatedAt: '2026-11-03T00:00:00.000Z', sessionIds: [] },
  ]
  const byId = {
    s1: { updatedAt: now - 60_000, origin: 'user' },
    s2: { updatedAt: now - 10 * 60_000, origin: 'subagent' },
    s3: { updatedAt: now - 3 * 60 * 60_000, origin: 'user' },
  }

  const rows = buildRows(items, byId, '默认工作区')
  assert.deepEqual(rows.map(row => row.id), ['a', 'b', 'c'])
  assert.equal(rows[0].count, 1, 'subagent sessions do not inflate the visible count')
  assert.equal(rows[0].latest, now - 60_000)
  assert.equal(rows[1].title, '默认工作区')
  assert.equal(rows[2].title, 'gamma', 'an untitled workspace falls back to its leaf directory')
  assert.equal(rows[0].showPath, false, 'a title that matches its leaf needs no second line')
  assert.equal(rows[1].showPath, true, 'the localized default workspace keeps its path line')
})

test('duplicate titles keep the path line for disambiguation', () => {
  const rows = buildRows([
    { workspaceId: 'a', title: 'Project', path: '/clients/a/project', updatedAt: '2026-11-01T00:00:00.000Z', sessionIds: [] },
    { workspaceId: 'b', title: 'Project', path: '/clients/b/project', updatedAt: '2026-11-02T00:00:00.000Z', sessionIds: [] },
    { workspaceId: 'c', title: 'Solo', path: '/solo/solo', updatedAt: '2026-11-03T00:00:00.000Z', sessionIds: [] },
  ], {}, 'Default')
  assert.equal(rows.find(row => row.id === 'a').showPath, true)
  assert.equal(rows.find(row => row.id === 'b').showPath, true)
  assert.equal(rows.find(row => row.id === 'c').showPath, false)
})

test('a blank New Session counts toward its workspace and falls back to the creation stamp', () => {
  const now = Date.parse('2026-11-20T12:00:00.000Z')
  const rows = buildRows([
    { workspaceId: 'fresh', title: 'Fresh', path: '/work/fresh', updatedAt: new Date(now).toISOString(), sessionIds: ['blank'] },
    { workspaceId: 'old', title: 'Old', path: '/work/old', updatedAt: new Date(now - 86400000).toISOString(), sessionIds: ['used'] },
  ], {
    blank: { updatedAt: 0, origin: 'user', blank: true },
    used: { updatedAt: now - 86400000, origin: 'user' },
  }, 'Default')
  assert.deepEqual(rows.map(row => row.id), ['fresh', 'old'])
  assert.equal(rows[0].count, 1)
})

test('side and subagent activity affects recency without inflating workspace counts', () => {
  const [row] = buildRows([{ workspaceId: 'a', sessionIds: ['user', 'side', 'child', 'missing'] }], {
    user: { updatedAt: 10 },
    child: { updatedAt: 20, origin: 'subagent' },
    side: { updatedAt: 30, origin: 'side' },
  }, 'Default')
  assert.equal(row.count, 1)
  assert.equal(row.latest, 30_000)
})

test('prefers session activity over a Workspace rename stamp', () => {
  const now = Date.parse('2026-11-20T12:00:00.000Z')
  const rows = buildRows([
    { workspaceId: 'renamed', title: 'Renamed', path: '/work/renamed', updatedAt: new Date(now).toISOString(), sessionIds: ['s1'] },
    { workspaceId: 'active', title: 'Active', path: '/work/active', updatedAt: '2026-11-01T00:00:00.000Z', sessionIds: ['s2'] },
  ], {
    s1: { updatedAt: now - 60 * 60_000, origin: 'user' },
    s2: { updatedAt: now - 60_000, origin: 'user' },
  }, 'Default')
  assert.deepEqual(rows.map(row => row.id), ['active', 'renamed'])
})

test('orders equal activity by title', () => {
  const stamp = '2026-11-19T00:00:00.000Z'
  const items = [
    { workspaceId: 'z', title: 'Zeta', path: '/z', updatedAt: stamp, sessionIds: [] },
    { workspaceId: 'a', title: 'Alpha', path: '/a', updatedAt: stamp, sessionIds: [] },
  ]
  assert.deepEqual(buildRows(items, {}, 'Default').map(row => row.id), ['a', 'z'])
})

test('filters by every whitespace-separated term across title and path', () => {
  const rows = [
    { id: 'a', title: 'DeepSeek Harness', path: '/work/deepseek-harness/default-workspace' },
    { id: 'b', title: 'Research', path: '/work/research/dsh' },
  ]
  assert.deepEqual(filterRows(rows, 'harness deepseek').map(row => row.id), ['a'])
  assert.deepEqual(filterRows(rows, 'dsh').map(row => row.id), ['b'])
  assert.deepEqual(filterRows(rows, '  ').map(row => row.id), ['a', 'b'])
  assert.deepEqual(filterRows(rows, 'missing').map(row => row.id), [])
})

test('shortens long paths to the two trailing segments', () => {
  assert.equal(shortenPath('/Users/me/work/deepseek-harness'), '…/work/deepseek-harness')
  assert.equal(shortenPath('/work/research'), '/work/research')
  assert.equal(shortenPath(''), '')
})

test('formats relative time with the caller locale seat', () => {
  const now = 10_000_000
  const t = (key, params) => params === undefined ? key : `${key}:${params.n}`
  assert.equal(relativeTime(0, now, t), '')
  assert.equal(relativeTime(now - 10_000, now, t), 'time.now')
  assert.equal(relativeTime(now - 5 * 60_000, now, t), 'time.minutes:5')
  assert.equal(relativeTime(now - 3 * 60 * 60_000, now, t), 'time.hours:3')
  assert.equal(relativeTime(now - 30 * 60 * 60_000, now, t), 'time.yesterday')
  assert.equal(relativeTime(now - 3 * 24 * 60 * 60_000, now, t), 'time.days:3')
})

test('keeps the compact shortlist at five rows', () => {
  assert.equal(SHORTLIST, 5)
})

test('routes sidebar search to the switcher and restores the owner on reload and unload', () => {
  const { ctx, commands } = fakeContext()
  let sidebarCalls = 0
  const original = () => ({ status: 'handled', run: () => { sidebarCalls++ } })
  const search = { id: 'session.search', modals: ['sidebar'], resolve: original }
  const manager = getOverlayManager()
  const other = manager.register('test-activity-dialog')
  const unregister = ctx.shortcuts.register(search)
  plugin.apply(ctx)
  const { controls } = ctx.slots.require('shell.overlay').options.inject()
  const tree = commands.get('workspace.switcher')
  const page = { modal: null, region: 'editable' }

  assert.deepEqual(tree.defaults['desktop:macos'], { code: 'KeyK', modifiers: ['primary', 'shift'] })
  search.resolve(page).run()
  assert.equal(controls.getSnapshot(), 'sessions')
  assert.equal(sidebarCalls, 0)
  assert.ok(search.modals.includes('dsh-global-overlay'))
  tree.resolve({ ...page, modal: 'dsh-global-overlay' }).run()
  assert.equal(controls.getSnapshot(), 'workspaces')
  // Another dialog in the shared scope is replaced by the switcher.
  assert.ok(tree.modals.includes('dsh-global-overlay'))
  other.open()
  assert.equal(controls.getSnapshot(), null)
  search.resolve({ ...page, modal: 'dsh-global-overlay' }).run()
  assert.equal(controls.getSnapshot(), 'sessions')
  assert.equal(other.isOpen(), false)
  tree.resolve({ ...page, modal: 'dsh-global-overlay' }).run()
  assert.equal(controls.getSnapshot(), 'workspaces')
  assert.equal(tree.resolve({ ...page, modal: 'other' }).status, 'pass')
  assert.equal(tree.resolve({ ...page, region: 'terminal' }).status, 'pass')

  unregister()
  assert.equal(search.resolve, original)
  const updated = { id: 'session.search', modals: ['sidebar'], resolve: original }
  ctx.shortcuts.register(updated)
  assert.notEqual(updated.resolve, original)
  ctx.disposeSync()
  assert.equal(updated.resolve, original)
  assert.deepEqual(updated.modals, ['sidebar'])
  assert.equal(commands.has('workspace.switcher'), false)
  other.dispose()
  ctx.assertClean()
})

test('web routes the primary key when delivered and leaves composing or consumed events alone', () => {
  const { ctx } = fakeContext()
  let receive
  ctx.shortcuts.runtime = 'web'
  ctx.shortcuts.observeFixedInput = listener => {
    receive = listener
    return () => { receive = undefined }
  }
  plugin.apply(ctx)
  const { controls } = ctx.slots.require('shell.overlay').options.inject()
  let consumed = 0
  const gesture = { code: 'KeyK', meta: true, control: false, alt: false, shift: false, composing: false, repeat: false }
  const input = { type: 'keydown', gesture, context: { modal: null, region: 'editable' }, consume: () => { consumed++ } }
  receive({ ...input, gesture: { ...gesture, composing: true } })
  receive({ ...input, gesture: { ...gesture, defaultPrevented: true } })
  assert.equal(controls.getSnapshot(), null)
  assert.equal(consumed, 0)
  receive(input)
  assert.equal(controls.getSnapshot(), 'sessions')
  receive({ ...input, gesture: { ...gesture, repeat: true } })
  assert.equal(controls.getSnapshot(), 'sessions')
  receive(input)
  assert.equal(controls.getSnapshot(), null)
  assert.equal(consumed, 3)
  ctx.disposeSync()
  assert.equal(receive, undefined)
  ctx.assertClean()
})

test('the workspace chooser delegates selection to the live New Session owner', () => {
  const { ctx } = fakeContext()
  plugin.apply(ctx)
  const { controls } = ctx.slots.require('shell.overlay').options.inject()
  const picked = []
  const unbind = controls.bindHero(() => ({ selectedId: 'old', onPick: id => picked.push(id) }))
  assert.equal(controls.hero().selectedId, 'old')
  controls.pickWorkspace('new')
  unbind()
  controls.pickWorkspace('ignored')
  assert.deepEqual(picked, ['new'])
})

function navigationFixture(groupId, view) {
  const items = [
    { workspaceId: 'project', path: '/project', title: 'Project', sessionIds: ['root-session'] },
    { workspaceId: 'nested', path: '/project/app/src', title: 'Code', sessionIds: ['code', 'archived', 'draft', 'subagent', 'side'] },
    { workspaceId: 'near', path: '/project-copy', title: 'Copy', sessionIds: [] },
    { workspaceId: 'drive', path: 'D:\\', title: 'Drive', sessionIds: [] },
    { workspaceId: 'windows', path: 'D:\\project', title: 'Windows', sessionIds: [] },
  ]
  const list = [
    ['code', { title: 'Fix checkout', updatedAt: 30, retainedBy: { mainView: 1 } }],
    ['root-session', { title: 'Start release', updatedAt: 10 }],
    ['loose', { title: 'Personal', updatedAt: 20 }],
    ['archived', { updatedAt: 40 }],
    ['draft', { blank: true }],
    ['subagent', { origin: 'subagent' }],
    ['side', { origin: 'side' }],
  ].map(([id, fields]) => [id, { id, blank: false, retainedBy: {}, ...fields }])
  return buildNavigation({ items, archivedSessionIds: ['archived'] },
    { ids: [...list.map(([id]) => id), 'missing'], byId: Object.fromEntries(list) }, 'Default workspace', 'Untitled session', groupId, view)
}

test('nests registered directories, preserves ancestors in search, and omits drafts and archives', () => {
  const { roots, sessions, currentId } = navigationFixture()
  const project = roots.find(root => root.key === 'workspace:project')
  assert.deepEqual(project.children.map(child => child.key), ['workspace:nested'])
  assert.ok(roots.some(root => root.key === 'workspace:near'))
  assert.equal(roots.find(root => root.key === 'workspace:drive').children[0].key, 'workspace:windows')
  assert.equal(currentId, 'code')
  assert.deepEqual(initialExpansion(roots, undefined, currentId), ['workspace:project', 'workspace:nested'])
  assert.deepEqual(sessions.map(row => row.id), ['code', 'loose', 'root-session'])
  const [match] = filterTree(roots, 'fix checkout', 'Ungrouped')
  assert.equal(match.branch.key, 'workspace:project')
  assert.deepEqual(match.children[0].sessions.map(session => session.id), ['code'])
  const [content] = filterTree(roots, 'keywords', 'Ungrouped', [
    { sessionId: 'code', snippet: 'Found in the conversation' },
    { sessionId: 'side', snippet: 'Hidden side conversation' },
  ])
  assert.deepEqual(content.children[0].sessions.map(session => session.id), ['code'])
  assert.equal(content.children[0].sessions[0].snippet, 'Found in the conversation')
})

test('divides child workspaces from the parent\'s own sessions', () => {
  const items = [
    { workspaceId: 'parent', path: '/project', title: 'Project', sessionIds: ['release', 'triage'] },
    { workspaceId: 'child', path: '/project/app', title: 'App', sessionIds: ['build'] },
  ]
  const list = [['build', 'Build app', 30], ['release', 'Start release', 20], ['triage', 'Triage issues', 10]]
    .map(([id, title, updatedAt]) => [id, { id, title, updatedAt, blank: false, retainedBy: {} }])
  const { roots } = buildNavigation({ items, archivedSessionIds: [] },
    { ids: list.map(([id]) => id), byId: Object.fromEntries(list) }, 'Default', 'Untitled')
  const open = new Set(['workspace:parent', 'workspace:child'])
  const layout = (query, expanded = new Map()) =>
    flattenTree(filterTree(roots, query, 'Ungrouped'), expanded, open, query !== '', 'Ungrouped')
      .map(row => row.kind === 'branch' ? row.key : `${row.session.id}${row.followsBranches ? ' |' : ''}`)

  // Only the first of the parent's own sessions follows the child block; the child's sessions stand alone.
  assert.deepEqual(layout(''), ['workspace:parent', 'workspace:child', 'build', 'release |', 'triage'])
  // A folded child still forms a block, so toggling it never moves the divider.
  assert.deepEqual(layout('', new Map([['workspace:child', false]])),
    ['workspace:parent', 'workspace:child', 'release |', 'triage'])
  // A search that keeps both blocks keeps the divider.
  assert.deepEqual(layout('project'), ['workspace:parent', 'workspace:child', 'build', 'release |', 'triage'])
  // Rejected: a search that leaves no child branch.
  assert.deepEqual(layout('release'), ['workspace:parent', 'release'])
})

test('workspace list keeps all real workspace rows at the root', () => {
  const { roots } = navigationFixture('workspace')
  assert.ok(roots.some(root => root.key === 'workspace:nested'))
  assert.ok(roots.every(root => root.children.length === 0))
})

const defaults = { grouping: 'workspace-tree', orderBy: 'updated', archiveFilter: 'hide-archived' }
const groupingKey = 'dsh-workspace-welcome-switcher.grouping'
const viewKey = 'dsh-workspace-welcome-switcher.session-view'

test('migrates the two legacy keys together without uploading local order or header state', async () => {
  const orders = { flat: ['session'] }
  const legacy = { grouping: 'workspace', orderBy: 'manual', archiveFilter: 'only-archived' }
  const storage = createMemoryStorage({
    [groupingKey]: legacy.grouping,
    [viewKey]: JSON.stringify({ orderBy: legacy.orderBy, archiveFilter: legacy.archiveFilter, orders, other: 3 }),
    [HEADER_BUTTON_STORAGE_KEY]: 'true',
  })
  const form = createTestConfigForm(defaults, { revision: 7 })
  const prefs = createViewPreferences(form, storage)
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(form.writes, [{
    kind: 'mutate', expectedRevision: 7,
    ops: Object.entries(legacy).map(([key, value]) => ({ op: 'set', path: [key], value })),
  }])
  assert.deepEqual(prefs.profile.getSnapshot(), legacy)
  assert.deepEqual(prefs.local.getSnapshot(), { orders })
  assert.equal(storage.getItem(groupingKey), null)
  assert.deepEqual(JSON.parse(storage.getItem(viewKey)), { orders, other: 3 })
  assert.equal(storage.getItem(HEADER_BUTTON_STORAGE_KEY), 'true')
  prefs.local.set({ orders: { flat: [] } })
  assert.deepEqual(JSON.parse(storage.getItem(viewKey)), { orders: { flat: [] }, other: 3 })
  assert.equal(form.writes.length, 1)
  prefs.dispose()
})

test('respects Host choices and preserves a concurrent edit in the shared JSON key', async () => {
  const storage = createMemoryStorage({
    [groupingKey]: 'workspace',
    [viewKey]: JSON.stringify({ orderBy: 'updated', archiveFilter: 'only-archived' }),
  })
  const form = createTestConfigForm({ ...defaults, orderBy: 'manual' }, { user: { grouping: 'workspace-tree' } })
  const prefs = createViewPreferences(form, storage)
  storage.setItem(viewKey, JSON.stringify({ archiveFilter: 'show-archived', orders: { flat: ['new'] } }))
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(form.getSnapshot().user, { grouping: 'workspace-tree', archiveFilter: 'only-archived' })
  assert.deepEqual(prefs.profile.getSnapshot(), { grouping: 'workspace-tree', orderBy: 'manual', archiveFilter: 'only-archived' })
  assert.deepEqual(JSON.parse(storage.getItem(viewKey)), { archiveFilter: 'show-archived', orders: { flat: ['new'] } })
  prefs.dispose()
})

test('discarded grouping IDs and malformed view data never seed profile defaults', () => {
  for (const raw of [null, '{', JSON.stringify({ orderBy: 'invalid', archiveFilter: 'invalid', orders: { flat: [5] } })]) {
    const form = createTestConfigForm(defaults)
    const storage = createMemoryStorage({ [groupingKey]: 'workspace-file-tree' })
    if (raw !== null) storage.setItem(viewKey, raw)
    const prefs = createViewPreferences(form, storage)
    assert.deepEqual(prefs.profile.getSnapshot(), defaults)
    assert.deepEqual(prefs.local.getSnapshot().orders, {})
    assert.deepEqual(form.writes, [])
    prefs.dispose()
  }
})

test('merges metadata and content hits without duplicate or non-openable rows', () => {
  const { sessions } = navigationFixture()
  const results = searchSessions(sessions, 'fix project', [
    { sessionId: 'root-session', snippet: 'body-only match' },
    { sessionId: 'archived', snippet: 'hidden' },
    { sessionId: 'side', snippet: 'hidden' },
    { sessionId: 'code', snippet: 'metadata plus content' },
  ])
  assert.deepEqual(results.map(({ id, snippet }) => [id, snippet]), [
    ['code', 'metadata plus content'], ['root-session', 'body-only match'],
  ])
})

test('the dialog maps saved filters and follows the optional title service across searches', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { ctx } = fakeContext()
  const root = new Context()
  const query = 'Retired draft name'
  const bodyHit = { sessionId: 'loose', snippet: 'Body match' }
  const withHistory = historyReady([{ sessionId: 'code', snippet: 'Former title: Retired draft name' }], true)
  const nativeCalls = []
  const historyFilters = []
  ctx.sessions = { async *searchStream(request, signal) {
    nativeCalls.push([request, signal.aborted])
    yield { type: 'matches', items: [bodyHit, { ...bodyHit, snippet: 'Later duplicate' }] }
    yield { type: 'done', available: true, complete: true, hasMore: false }
  } }
  const consumer = root.plugin(seat => {
    ctx.get = seat.get.bind(seat)
    plugin.apply(ctx)
  })
  try {
    await consumer
    const { searchBody, searchHistory } = ctx.slots.require('shell.overlay').options.inject()
    const search = async filter => {
      const updates = []
      const stop = startSearch(query, filter, searchBody, searchHistory, progress => updates.push(progress))
      t.mock.timers.tick(250)
      await flushSearch()
      stop()
      return updates.at(-1)
    }
    const bodyOnly = { hits: [bodyHit], hasMore: false, pending: false, timedOut: false }
    assert.deepEqual(await search('hide-archived'), bodyOnly)
    const provider = root.plugin(seat => {
      const capability = { async searchHistory(text, abort, archive) {
        assert.equal(this, capability)
        assert.equal(text, query)
        assert.equal(abort.aborted, false)
        historyFilters.push(archive)
        return withHistory
      } }
      seat.provide('sessionTitleHistorySearch', capability)
    })
    await provider
    for (const archiveFilter of ['show-archived', 'hide-archived', 'only-archived']) {
      const { hits, ...feedback } = await search(archiveFilter)
      assert.deepEqual(
        hits.toSorted((a, b) => a.sessionId.localeCompare(b.sessionId)),
        [...withHistory.items.map(hit => ({ ...hit, field: 'prompt', highlights: [] })), bodyHit],
      )
      assert.deepEqual(feedback, { hasMore: true, pending: false, timedOut: false })
    }
    assert.deepEqual(historyFilters, ['all', 'unarchived', 'archived'])
    await provider.dispose()
    assert.deepEqual(await search('only-archived'), bodyOnly)
    const legacy = t.mock.fn()
    await root.plugin(seat => { seat.provide('sessionTitleHistorySearch', { search: legacy }) })
    assert.deepEqual(await search('show-archived'), bodyOnly)
    assert.equal(legacy.mock.callCount(), 0)
    assert.deepEqual(nativeCalls, [
      [{ query, archived: 'exclude' }, false],
      [{ query, archived: 'include' }, false],
      [{ query, archived: 'exclude' }, false],
      [{ query, archived: 'only' }, false],
      [{ query, archived: 'only' }, false],
      [{ query, archived: 'include' }, false],
    ])
    assert.throws(() => searchHistory(query, AbortSignal.abort(), 'unarchived'), { name: 'AbortError' })
  } finally {
    await root.fiber.dispose()
  }
})

function deferred() {
  return Promise.withResolvers()
}

function bodyReady(items, hasMore = false) {
  return { available: true, complete: true, items, hasMore }
}

function historyReady(items, hasMore = false) {
  return { status: 'ready', items, hasMore }
}

async function flushSearch() {
  for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve))
}

function controlledSearch(t, query = 'Retired draft name', archiveFilter = 'hide-archived') {
  const body = deferred()
  const history = deferred()
  const updates = []
  const calls = []
  const stop = startSearch(query, archiveFilter, async function* (request, signal) {
    calls.push(['body', request, signal])
    const res = await body.promise
    if (signal.aborted) return
    if (res.items?.length) yield { type: 'matches', items: res.items }
    yield { type: 'done', available: res.available ?? true, complete: res.complete ?? true, hasMore: res.hasMore ?? false }
  }, (...args) => {
    calls.push(['history', ...args])
    return history.promise
  }, progress => updates.push(progress))
  t.after(stop)
  return { body, history, updates, calls, stop }
}

for (const first of ['body', 'history']) {
  test(`renders ${first} matches while the other lane is pending, then merges both in either layout`, async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const query = 'Retired draft name'
    const { body, history, calls, updates } = controlledSearch(t, query)
    const bodyHits = [{ sessionId: 'loose', snippet: 'Body only' }, { sessionId: 'code', snippet: 'Body excerpt' }]
    const oldTitle = 'Former title: Retired draft name'
    const archivedTitle = 'Former title: Retired draft name (alternate)'
    const historyHits = [{ sessionId: 'code', snippet: oldTitle }, { sessionId: 'archived', snippet: archivedTitle }]
    const projectedHistoryHits = historyHits.map(hit => ({ ...hit, field: 'prompt', highlights: [] }))
    const finishBody = () => body.resolve(bodyReady(bodyHits))
    const finishHistory = () => history.resolve(historyReady(historyHits, true))
    const finish = { body: finishBody, history: finishHistory }
    const { sessions, roots } = navigationFixture('workspace-tree')

    t.mock.timers.tick(249)
    assert.deepEqual(calls, [])
    t.mock.timers.tick(1)
    assert.deepEqual(calls.map(([lane, reqOrText, signal, filter]) => [lane, reqOrText, signal.aborted, filter]), [
      ['body', { query, archived: 'exclude' }, false, undefined], ['history', query, false, 'unarchived'],
    ])
    finish[first]()
    await flushSearch()
    const afterFirst = updates.at(-1)
    assert.deepEqual(afterFirst, {
      hits: first === 'body' ? bodyHits : projectedHistoryHits, hasMore: first === 'history', pending: true, timedOut: false,
    })
    assert.deepEqual(searchSessions(sessions, query, afterFirst.hits).map(row => row.id),
      first === 'body' ? ['loose', 'code'] : ['code'])
    const firstTree = flattenTree(filterTree(roots, query, 'Ungrouped', afterFirst.hits), new Map(), new Set(), true, 'Ungrouped')
    assert.ok(firstTree.some(row => row.key === 'session:code'))
    assert.equal(firstTree.some(row => row.key === 'session:loose'), first === 'body')

    finish[first === 'body' ? 'history' : 'body']()
    await flushSearch()
    const merged = updates.at(-1)
    const snippets = { code: `${oldTitle} · Body excerpt`, loose: 'Body only' }
    assert.deepEqual({ ...merged, hits: undefined }, { hits: undefined, hasMore: true, pending: false, timedOut: false })
    const results = searchSessions(sessions, query, merged.hits)
    assert.deepEqual(results.map(row => row.id), first === 'body' ? ['loose', 'code'] : ['code', 'loose'])
    assert.deepEqual(results.find(row => row.id === 'code'), {
      ...sessions.find(row => row.id === 'code'), title: 'Fix checkout', snippet: snippets.code,
    })
    assert.equal(results.find(row => row.id === 'loose').snippet, snippets.loose)
    const rows = flattenTree(filterTree(roots, query, 'Ungrouped', merged.hits), new Map(), new Set(), true, 'Ungrouped')
    assert.deepEqual(rows.map(row => row.key), [
      'workspace:project', 'workspace:nested', 'session:code', 'ungrouped', 'session:loose',
    ])
    assert.equal(rows[2].session.snippet, snippets.code)
    const archivedOnly = navigationFixture('workspace-tree', { orderBy: 'updated', archiveFilter: 'only-archived', orders: {} })
    assert.deepEqual(filterTree(archivedOnly.roots, query, 'Ungrouped', merged.hits)[0].children[0].sessions
      .map(({ id, snippet }) => [id, snippet]), [['archived', archivedTitle]])
  })
}

test('invalid input does not produce a remote query', () => {
  assert.equal(remoteSearchQuery('  valid search  '), 'valid search')
  assert.equal(remoteSearchQuery('foo\0bar'), 'foobar')
  assert.equal(remoteSearchQuery(' \0 '), '')
  assert.equal(remoteSearchQuery('a'.repeat(501)), '')
  assert.equal(remoteSearchQuery('a'.repeat(500)).length, 500)
})

for (const historyFirst of ['pending', 'empty', 'ready', 'unavailable']) {
  test(`reports the body deadline with ${historyFirst} history and never publishes the late body`, async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const { body, history, calls, updates } = controlledSearch(t)
    const hits = [{ sessionId: 'code', snippet: 'Former title: Retired draft name' }]
    const projectedHits = hits.map(hit => ({ ...hit, field: 'prompt', highlights: [] }))
    t.mock.timers.tick(250)
    if (historyFirst === 'ready') history.resolve(historyReady(hits, true))
    if (historyFirst === 'empty') history.resolve(historyReady([]))
    if (historyFirst === 'unavailable') history.resolve({ status: 'unavailable' })
    await flushSearch()
    t.mock.timers.tick(4999)
    assert.ok(updates.every(progress => !progress.timedOut))
    t.mock.timers.tick(1)
    assert.equal(calls[0][2].reason.name, 'TimeoutError')
    assert.equal(calls[1][2].aborted, false)
    const showingHits = historyFirst === 'ready'
    assert.deepEqual(updates.at(-1), {
      hits: showingHits ? projectedHits : [], hasMore: showingHits, pending: historyFirst === 'pending', timedOut: true,
    })
    if (historyFirst === 'pending') {
      history.resolve(historyReady(hits, true))
      await flushSearch()
      assert.deepEqual(updates.at(-1), { hits: projectedHits, hasMore: true, pending: false, timedOut: true })
    }
    const count = updates.length
    body.resolve(bodyReady([{ sessionId: 'loose', snippet: 'late body' }]))
    await flushSearch()
    assert.equal(updates.length, count)
  })
}

test('an explicit history timeout does not remove native results or prolong their deadline', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { body, history, calls, updates } = controlledSearch(t)
  const hits = [{ sessionId: 'loose', snippet: 'Body only' }]
  t.mock.timers.tick(250)
  body.resolve(bodyReady(hits))
  await flushSearch()
  assert.deepEqual(updates.at(-1), { hits, hasMore: false, pending: true, timedOut: false })
  const countBeforeTimeout = updates.length
  history.resolve({ status: 'timeout' })
  await flushSearch()
  t.mock.timers.tick(5000)
  assert.equal(calls[0][2].aborted, false)
  assert.equal(updates.length, countBeforeTimeout + 1)
  assert.deepEqual(updates.at(-1), { hits, hasMore: false, pending: false, timedOut: true })
})

test('superseding a query or closing the popup cancels both lanes and stops late responses', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const beforeDebounce = controlledSearch(t, 'not yet started')
  beforeDebounce.stop()
  const old = controlledSearch(t, 'same text', 'hide-archived')
  t.mock.timers.tick(250)
  assert.deepEqual(beforeDebounce.calls, [])
  old.stop()
  assert.equal(old.calls.length, 2)
  assert.ok(old.calls.every(([, , signal]) => signal.aborted))
  const next = controlledSearch(t, 'same text', 'only-archived')
  t.mock.timers.tick(250)
  old.history.reject(new DOMException('Aborted', 'AbortError'))
  old.body.resolve(bodyReady([{ sessionId: 'code', snippet: 'old body' }]))
  next.body.resolve(bodyReady([{ sessionId: 'archived', snippet: 'new body' }]))
  await flushSearch()
  t.mock.timers.tick(5000)
  assert.deepEqual(old.updates, [])
  assert.deepEqual(next.updates.at(-1), {
    hits: [{ sessionId: 'archived', snippet: 'new body' }], hasMore: false, pending: true, timedOut: false,
  })
  const settledCount = next.updates.length
  next.stop()
  next.history.resolve(historyReady([{ sessionId: 'archived', snippet: 'late title' }]))
  await flushSearch()
  assert.equal(next.updates.length, settledCount)
})

test('a disabled native search and missing history leave local metadata matches without a notice', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const query = 'fix project'
  const { body, history, updates } = controlledSearch(t, query)
  t.mock.timers.tick(250)
  body.resolve({ available: false, complete: true, items: [], hasMore: false })
  history.resolve({ status: 'unavailable' })
  await flushSearch()
  assert.deepEqual(updates.at(-1), { hits: [], hasMore: false, pending: false, timedOut: false })
  const { sessions } = navigationFixture()
  assert.deepEqual(searchSessions(sessions, query, updates.at(-1).hits).map(({ id, snippet }) => [id, snippet]),
    [['code', undefined]])
})

test('a Host error still leaves the first title snippet for each history match', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { body, history, updates } = controlledSearch(t)
  const hit = { sessionId: 'code', snippet: 'Former title' }
  t.mock.timers.tick(250)
  body.resolve({ available: false, complete: true, items: [], hasMore: false })
  history.resolve(historyReady([hit, { ...hit, snippet: 'Later duplicate' }], true))
  await flushSearch()
  assert.deepEqual(updates.at(-1), { hits: [{ ...hit, field: 'prompt', highlights: [] }], hasMore: true, pending: false, timedOut: false })
})

test('archive filter controls paths, metadata search and message matches', () => {
  const only = navigationFixture('workspace-tree', { orderBy: 'updated', archiveFilter: 'only-archived', orders: {} })
  assert.deepEqual(only.sessions.map(({ id, archived }) => [id, archived]), [['archived', true]])
  assert.deepEqual(only.roots.map(root => root.key), ['workspace:project'])
  assert.deepEqual(only.roots[0].children[0].sessions.map(row => row.id), ['archived'])
  assert.deepEqual(searchSessions(only.sessions, 'message', [
    { sessionId: 'archived', snippet: 'match' }, { sessionId: 'code', snippet: 'other match' },
  ]).map(row => row.id), ['archived'])
  const all = navigationFixture('flat', { orderBy: 'updated', archiveFilter: 'show-archived', orders: {} })
  assert.deepEqual(all.sessions.map(row => row.id), ['archived', 'code', 'loose', 'root-session'])
})

test('flat and tree choices follow the live archive viewer without restarting the switcher', async t => {
  const { ctx } = fakeContext()
  const root = new Context()
  t.after(() => root.fiber.dispose())
  const opened = []
  ctx.uiWorkspace.openSession = id => opened.push(id)
  await root.plugin(seat => {
    ctx.get = seat.get.bind(seat)
    plugin.apply(ctx)
  })
  const actions = ctx.slots.require('shell.overlay').options.inject()
  const { controls } = actions
  const frames = t.mock.method(window, 'requestAnimationFrame')
  const view = { orderBy: 'updated', archiveFilter: 'only-archived', orders: {} }
  const hits = [{ sessionId: 'archived', snippet: 'needle' }]
  const { sessions } = navigationFixture('flat', view)
  const [session] = searchSessions(sessions, 'needle', hits)
  const flat = { key: `session:${session.id}`, session }
  const { roots } = navigationFixture('workspace-tree', view)
  const tree = flattenTree(filterTree(roots, 'needle', 'Ungrouped', hits), new Map(), new Set(), true, 'Ungrouped')
    .find(row => row.kind === 'session')
  const choose = row => {
    const highlights = []
    chooseSession(row, actions, key => highlights.push(key))
    return { mode: controls.getSnapshot(), highlights }
  }
  const requests = []
  const enable = async () => {
    const fiber = root.plugin(seat => {
      const viewer = { open(...args) {
        requests.push(args)
        return this === viewer
      } }
      seat.provide('miorinArchivedSessionViewer', viewer)
    })
    await fiber
    // Wrap the handle because returning a thenable Fiber from an async function unwraps it to undefined.
    return { dispose: () => fiber.dispose() }
  }

  controls.toggle('sessions')
  assert.deepEqual(choose(flat), { mode: 'sessions', highlights: [flat.key] })
  const provider = await enable()
  assert.deepEqual(choose(flat), { mode: null, highlights: [] })
  controls.toggle('workspaces')
  await provider.dispose()
  assert.deepEqual(choose(tree), { mode: 'workspaces', highlights: [tree.key] })
  await enable()
  assert.deepEqual(choose(tree), { mode: null, highlights: [] })
  assert.deepEqual(requests, [['archived'], ['archived']])
  assert.deepEqual(opened, [])
  assert.equal(frames.mock.callCount(), 0, 'the switcher must not reclaim focus from the viewer')
})

test('a declined, incompatible or failing viewer leaves the row highlighted without navigating', () => {
  const { ctx } = fakeContext()
  const opened = []
  ctx.uiWorkspace.openSession = id => opened.push(id)
  plugin.apply(ctx)
  const actions = ctx.slots.require('shell.overlay').options.inject()
  actions.controls.toggle('sessions')
  const row = { key: 'session:old', session: { id: 'old', archived: true } }
  for (const viewer of [
    { open: () => false }, {}, { open: true }, { open: () => 'yes' }, { open: async () => true },
    { open() { throw Error('viewer unavailable') } }, { async open() { throw Error('incompatible viewer') } },
  ]) {
    ctx.get = () => viewer
    const highlights = []
    chooseSession(row, actions, key => highlights.push(key))
    assert.deepEqual(highlights, [row.key])
    assert.equal(actions.controls.getSnapshot(), 'sessions')
  }
  assert.deepEqual(opened, [])
})

test('a regular session uses native navigation and focus restoration without looking up the viewer', t => {
  const { ctx } = fakeContext()
  const opened = []
  const frames = t.mock.method(window, 'requestAnimationFrame')
  ctx.get = t.mock.fn(() => ({ open: () => true }))
  ctx.uiWorkspace.openSession = id => opened.push(id)
  plugin.apply(ctx)
  const actions = ctx.slots.require('shell.overlay').options.inject()
  actions.controls.toggle('sessions')
  chooseSession({ key: 'session:code', session: { id: 'code', archived: false } }, actions, assert.fail)
  assert.deepEqual(opened, ['code'])
  assert.equal(actions.controls.getSnapshot(), null)
  assert.equal(frames.mock.callCount(), 1)
  assert.equal(ctx.get.mock.callCount(), 0)
})

test('manual ordering retains hidden archive positions and reconciles missing IDs', () => {
  const savedOrder = ['root-session', 'archived', 'loose', 'missing']
  const view = { orderBy: 'manual', archiveFilter: 'hide-archived', orders: { flat: savedOrder } }
  const { sessions, orders } = navigationFixture('flat', view)
  assert.deepEqual(sessions.map(row => row.id), ['root-session', 'loose', 'code'])
  assert.deepEqual(orders.flat, ['root-session', 'archived', 'loose', 'code'])
  const moved = moveSession(orders.flat, 'loose', 'root-session')
  assert.deepEqual(moved, ['loose', 'root-session', 'archived', 'code'])
  assert.equal(moveSession(orders.flat, 'loose', 'missing'), orders.flat)
  assert.equal(moveSession(orders.flat, 'loose', 'code', 'before'), orders.flat)
  assert.deepEqual(moveSession(orders.flat, 'loose', 'code', 'after'), ['root-session', 'archived', 'code', 'loose'])
  const shown = navigationFixture('flat', { ...view, archiveFilter: 'show-archived', orders: { flat: moved } })
  assert.deepEqual(shown.sessions.map(row => row.id), moved)
})

test('the live dialog follows profile updates, retains a temporary flat view and reports rejected writes', async () => {
  const dom = installDomEnvironment({ fromUrl: import.meta.url })
  // JSDOM 26 cannot parse nested CSS. Keep the stylesheet inert for this interaction test.
  const create = dom.document.createElement.bind(dom.document)
  dom.document.createElement = (tag, options) => {
    const element = create(tag, options)
    if (tag === 'style') element.type = 'text/plain'
    return element
  }
  const ui = loadClientBundle(bundleUrl)
  const roots = ui.createRootManager()
  const { ctx } = fakeContext()
  const form = createTestConfigForm(defaults, { status: 'loading' })
  ctx.configForms.register('workspace-switcher', form)
  try {
    ui.plugin.apply(ctx)
    const overlay = ctx.slots.require('shell.overlay')
    const actions = overlay.options.inject()
    const workspaces = { items: [], archivedSessionIds: [], pinnedSessionIds: [], phase: 'ready' }
    const sessions = { ids: [], byId: {}, phase: 'ready' }
    const { act, createElement } = ui.react
    await roots.mountAsync(createElement(overlay.component, {
      ...actions, t: String,
      useWorkspaces: select => select(workspaces),
      useSessions: select => select(sessions),
      useSessionStatus: select => select(new Map()),
      usePanelInfo: select => select({ activePanelId: null }),
      useRowMenuTarget: select => select(null),
      useRemoteAccess: () => false,
      useContextMenu: () => ({ getTriggerProps: () => ({}) }),
    }))
    const title = () => document.querySelector('h2')?.textContent
    const toggleMenu = () => act(async () => document.querySelector('[aria-label="group.options"]').click())
    const item = label => [...document.querySelectorAll('[role=menuitem]')].find(button => button.textContent === label)
    await act(async () => actions.controls.toggle('workspaces'))
    assert.equal(title(), 'workspaceTree')
    await toggleMenu()
    assert.ok(item('order.manual').disabled)
    await act(async () => form.publish({ status: 'ready', writable: false, value: { ...defaults, grouping: 'workspace' } }))
    assert.equal(title(), 'list.label')
    assert.ok(item('filter.onlyArchived').disabled)
    await act(async () => form.setStatus('loading'))
    await act(async () => item('group.flat').click())
    await act(async () => form.publish({ status: 'ready', writable: true, value: defaults }))
    assert.equal(title(), 'sessionSearch')
    assert.deepEqual(form.writes, [])
    await toggleMenu()
    form.setRejectWrites(true)
    await act(async () => item('list.label').click())
    assert.equal(title(), 'sessionSearch')
    assert.match(document.querySelector('[role=alert]').textContent, /saveFailed/)
    await toggleMenu()
    await act(async () => item('order.manual').click())
    assert.equal(dom.localStorage.getItem(viewKey), null)
    form.setRejectWrites(false)
    await toggleMenu()
    await act(async () => item('list.label').click())
    assert.equal(title(), 'list.label')
    assert.ok(!document.querySelector('[role=alert]'))
    await toggleMenu()
    await act(async () => item('order.manual').click())
    await toggleMenu()
    await act(async () => item('filter.onlyArchived').click())
    assert.deepEqual(form.getSnapshot().user, { grouping: 'workspace', orderBy: 'manual', archiveFilter: 'only-archived' })
    assert.deepEqual(JSON.parse(dom.localStorage.getItem(viewKey)), { orders: { flat: [], ungrouped: [] } })
  } finally {
    await roots.unmountAllAsync()
    ctx.disposeSync()
    dom.restore()
  }
  assert.equal(form.listenerCount, 0)
  ctx.assertClean()
})

test('workspace ancestors preserve path boundaries and the first normalized alias', () => {
  const paths = ['/', '//server', '//server/share/', '//server/share/nested', '//server/other/peer',
    'D:/repo/', 'D:/repo', 'D:/repo/src', 'D:/repo-copy', 'd:/repo/src']
  const items = paths.map((path, i) => ({ workspaceId: `${i}`, path, title: `Workspace ${i}`, sessionIds: [] }))
  const { roots } = buildNavigation({ items, archivedSessionIds: [] }, { ids: [], byId: {} },
    'Default workspace', 'Untitled session', 'workspace-tree')
  const parents = new Map()
  function visit(branch, parent) {
    parents.set(branch.workspace?.id, parent)
    for (const child of branch.children) visit(child, branch.workspace?.id)
  }
  for (const branch of roots) visit(branch)
  assert.deepEqual(paths.map((_, i) => parents.get(`${i}`)),
    [undefined, '0', undefined, '2', undefined, undefined, undefined, '5', undefined, undefined])
})

test('session attention status precedes own activity and reports running subagents', () => {
  const catalog = { byId: { child: { running: true } },
    projectionsBySession: { parent: { values: { subagentCatalog: [{ id: 'child' }] } } } }
  const session = { id: 'parent', running: true }
  const translate = (key, params) => params ? `${key}:${params.n}` : key
  const pending = { running: true, completionUnread: true, pendingInteraction: { kind: 'plan-review' } }
  assert.deepEqual(sessionStatuses(session, catalog, new Map(), translate), [
    { state: 'ongoing', label: 'status.running' },
    { state: 'ongoing', label: 'status.subagentsRunning.one:1' },
  ])
  assert.deepEqual(sessionStatuses(session, catalog, new Map([['parent', { running: false }]]), translate), [
    { state: 'ongoing', label: 'status.subagentsRunning.one:1' },
  ])
  const statuses = new Map([['parent', pending]])
  assert.deepEqual(sessionStatuses(session, catalog, statuses, translate), [
    { state: 'warning', label: 'status.planReview', trailingLabel: 'status.compact.planReview' },
    { state: 'ongoing', label: 'status.subagentsRunning.one:1' },
  ])
  statuses.set('child', { running: false })
  statuses.set('parent', { running: false, completionUnread: true })
  assert.deepEqual(sessionStatuses(session, catalog, statuses, translate), [{ state: 'done', label: 'status.completed' }])
  const unreadTranslate = key => key === 'status.unread' ? 'Unread' : translate(key)
  assert.deepEqual(sessionStatuses(session, catalog, statuses, unreadTranslate), [{ state: 'done', label: 'Unread' }])
})


test('quick actions use the exact live official action and dispose the occurrence', () => {
  const { ctx } = fakeContext()
  const target = { kind: 'session', value: { sessionId: 'row', displayTitle: 'Row title' } }
  const selected = []
  let disposed = 0
  let entries = [{ id: 'extension/archive', icon: { key: 'workspace.archive' } }]
  ctx.contextMenus.resolve = captured => {
    assert.equal(captured, target)
    return {
      source: { getSnapshot: () => entries },
      select: id => selected.push(id),
      dispose: () => { disposed++ },
    }
  }
  plugin.apply(ctx)
  const overlay = ctx.slots.require('shell.overlay')
  const { runSessionAction } = overlay.options.inject()
  runSessionAction(target, 'session.archive/archive', 'workspace.archive')
  entries.push({ id: 'session.archive/archive', icon: { key: 'workspace.unarchive' } })
  runSessionAction(target, 'session.archive/archive', 'workspace.archive')
  assert.deepEqual(selected, [])
  runSessionAction(target, 'session.archive/archive', 'workspace.unarchive')
  assert.deepEqual(selected, ['session.archive/archive'])
  assert.equal(disposed, 3)
})


test('Ctrl+Tab uses fixed Desktop shortcuts, 80ms anti-flicker reveal, multi-hop cycling, Shift-release tolerance, focus handoff, and active fallback', t => {
  assert.equal(REVEAL_DELAY_MS, 80)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const listenerCounts = () => [
    windowListeners.get('keydown')?.size ?? 0,
    windowListeners.get('keyup')?.size ?? 0,
    windowListeners.get('blur')?.size ?? 0,
    documentListeners.get('visibilitychange')?.size ?? 0,
  ]
  const before = listenerCounts()
  const { ctx, commands, fixedCommands, fixedInputListeners, emitFixedKey } = fakeContext()
  const opened = []
  const frames = t.mock.method(window, 'requestAnimationFrame')
  ctx.uiWorkspace.openSession = id => { opened.push(id) }
  plugin.apply(ctx)

  // Must register via registerFixed (not editable shortcuts.register) so Electron before-input-event
  // does not preventDefault Tab keydown and suppress trailing Control keyup.
  assert.equal(commands.has('workspace.recentSession'), false)
  assert.equal(commands.has('workspace.recentSessionReverse'), false)
  assert.deepEqual(fixedCommands.get('workspace.recentSession')?.bindings, [{ code: 'Tab', modifiers: ['control'] }])
  assert.deepEqual(fixedCommands.get('workspace.recentSessionReverse')?.bindings, [{ code: 'Tab', modifiers: ['control', 'shift'] }])

  const overlay = ctx.slots.require('shell.overlay')
  const actions = overlay.options.inject()
  t.mock.method(ReactStub, 'useLayoutEffect', effect => effect())
  const catalog = {
    a: { updatedAt: 100 }, b: { updatedAt: 300 }, c: { updatedAt: 200 },
    parent: { updatedAt: 50 }, blank: { blank: true, updatedAt: 400 }, archived: { updatedAt: 500 },
    side: { origin: 'side', parentId: 'parent', updatedAt: 600 },
    child: { origin: 'subagent', parentId: 'parent', updatedAt: 700 },
  }
  const observe = (current, panelId = null) => {
    const ids = Object.keys(catalog)
    const byId = Object.fromEntries(Object.entries(catalog).map(([id, fields]) => [id, {
      id, ...fields, retainedBy: id === current ? { mainView: 1 } : {},
    }]))
    overlay.component({
      ...actions,
      useSessions: select => select({ ids, byId }),
      useWorkspaces: select => select({ archivedSessionIds: ['archived'] }),
      usePanelInfo: select => select({ activePanelId: panelId }),
    })
  }

  // Fresh window start: only 'a' visited so far, yet active sessions [b (300), c (200), parent (50)] supplement MRU.
  observe('a')
  assert.equal(emitFixedKey({ code: 'Tab', control: true }, { modal: 'other', region: 'editable' }), false)
  assert.equal(emitFixedKey({ code: 'Tab', control: true }, { modal: null, region: 'terminal' }), false)

  // Quick tap (< 80ms): switches directly to 'b' on Ctrl release without ever opening the popup!
  assert.equal(emitFixedKey({ code: 'Tab', control: true }), true)
  assert.equal(actions.recent.getSnapshot()?.visible, false)
  assert.equal(actions.controls.getSnapshot(), null)
  assert.deepEqual(opened, [])
  t.mock.timers.tick(50)
  assert.equal(actions.controls.getSnapshot(), null)
  emitTargetEvent(windowListeners, 'keyup', { key: 'Control', code: 'ControlLeft', ctrlKey: false })
  assert.deepEqual(opened, ['b'])
  assert.equal(actions.controls.getSnapshot(), null)
  t.mock.timers.tick(200)
  assert.equal(actions.controls.getSnapshot(), null)

  // Explicit visit order stays strictly ahead of fallback timestamps.
  observe('b')
  observe('c')
  // Now visits = [c, b, a], fallback = [parent].
  // Hold Ctrl past 80ms -> popup opens and stays open indefinitely while held without touching intermediate sessions.
  assert.equal(emitFixedKey({ code: 'Tab', control: true }), true)
  assert.equal(actions.controls.getSnapshot(), null)
  t.mock.timers.tick(REVEAL_DELAY_MS)
  assert.equal(actions.recent.getSnapshot()?.visible, true)
  assert.equal(actions.controls.getSnapshot(), 'recent')
  assert.equal(actions.recent.getSnapshot()?.index, 1) // 'b'
  t.mock.timers.tick(2000)
  assert.equal(actions.controls.getSnapshot(), 'recent')
  assert.deepEqual(opened, ['b'])

  // Multi-hop forward to 'a', then reverse via Ctrl+Shift+Tab back to 'b'; releasing Shift keeps it open!
  assert.equal(emitFixedKey({ code: 'Tab', control: true }, { modal: 'dsh-global-overlay', region: 'page' }), true)
  assert.equal(actions.recent.getSnapshot()?.index, 2) // 'a'
  assert.equal(emitFixedKey({ code: 'Tab', control: true, shift: true }, { modal: 'dsh-global-overlay', region: 'page' }), true)
  assert.equal(actions.recent.getSnapshot()?.index, 1) // 'b'
  emitTargetEvent(windowListeners, 'keyup', { key: 'Shift', code: 'ShiftLeft', ctrlKey: true, shiftKey: false })
  assert.equal(actions.controls.getSnapshot(), 'recent')
  assert.deepEqual(opened, ['b'])
  // Confirming a switch to another session hands off focus (no rAF restoration back to pre-modal element).
  const framesBeforeConfirm = frames.mock.callCount()
  emitTargetEvent(windowListeners, 'keyup', { key: 'Control', code: 'ControlLeft', ctrlKey: false })
  assert.deepEqual(opened, ['b', 'b'])
  assert.equal(actions.controls.getSnapshot(), null)
  assert.equal(frames.mock.callCount(), framesBeforeConfirm)

  // Fast multi-hop (2nd Tab at 40ms < 80ms) reveals popup immediately!
  assert.equal(emitFixedKey({ code: 'Tab', control: true }), true)
  assert.equal(actions.controls.getSnapshot(), null)
  t.mock.timers.tick(40)
  assert.equal(emitFixedKey({ code: 'Tab', control: true }), true)
  assert.equal(actions.recent.getSnapshot()?.visible, true)
  assert.equal(actions.controls.getSnapshot(), 'recent')
  assert.equal(actions.recent.getSnapshot()?.index, 2) // 'a'

  // Switching to Mod+Shift+K cancels recent cleanly so releasing Ctrl does nothing.
  commands.get('workspace.switcher').resolve({ modal: 'dsh-global-overlay', region: 'page' }).run()
  assert.equal(actions.controls.getSnapshot(), 'workspaces')
  assert.equal(actions.recent.getSnapshot(), null)
  emitTargetEvent(windowListeners, 'keyup', { key: 'Control', code: 'ControlLeft', ctrlKey: false })
  assert.deepEqual(opened, ['b', 'b'])

  // Pressing Ctrl+Tab while another overlay is open immediately hands off to recent.
  assert.equal(emitFixedKey({ code: 'Tab', control: true }, { modal: 'dsh-global-overlay', region: 'editable' }), true)
  assert.equal(actions.controls.getSnapshot(), 'recent')
  assert.equal(actions.recent.getSnapshot()?.visible, true)

  // Escape restores prior focus when cancelling; blur also cancels cleanly without opening.
  const framesBeforeEscape = frames.mock.callCount()
  emitTargetEvent(windowListeners, 'keydown', { key: 'Escape' })
  assert.equal(actions.controls.getSnapshot(), null)
  assert.equal(frames.mock.callCount(), framesBeforeEscape + 1)
  assert.equal(emitFixedKey({ code: 'Tab', control: true }), true)
  emitTargetEvent(windowListeners, 'blur')
  assert.equal(actions.recent.getSnapshot(), null)
  assert.equal(actions.controls.getSnapshot(), null)

  // Cycling back to the current session and releasing Ctrl restores prior focus without calling openSession.
  assert.equal(emitFixedKey({ code: 'Tab', control: true }), true)
  t.mock.timers.tick(REVEAL_DELAY_MS)
  assert.equal(emitFixedKey({ code: 'Tab', control: true, shift: true }, { modal: 'dsh-global-overlay', region: 'page' }), true)
  assert.equal(actions.recent.getSnapshot()?.index, 0) // 'c' (current)
  const framesBeforeSame = frames.mock.callCount()
  emitTargetEvent(windowListeners, 'keyup', { key: 'Control', code: 'ControlLeft', ctrlKey: false })
  assert.deepEqual(opened, ['b', 'b'])
  assert.equal(frames.mock.callCount(), framesBeforeSame + 1)

  // From non-conversation page (e.g. New Session / Plugins), Ctrl+Tab targets the most recent session (index 0)
  // and hands off focus even when openSession synchronously triggers observe().
  observe('c', 'plugins')
  ctx.uiWorkspace.openSession = id => {
    opened.push(id)
    observe(id, null)
  }
  assert.equal(emitFixedKey({ code: 'Tab', control: true }), true)
  t.mock.timers.tick(REVEAL_DELAY_MS)
  const framesBeforePanelConfirm = frames.mock.callCount()
  emitTargetEvent(windowListeners, 'keyup', { key: 'Control', code: 'ControlLeft', ctrlKey: false })
  assert.deepEqual(opened, ['b', 'b', 'c'])
  assert.equal(frames.mock.callCount(), framesBeforePanelConfirm)

  // Open failure reveals dialog with failed: true instead of silently dropping.
  observe('c')
  ctx.uiWorkspace.openSession = () => { throw new Error('boom') }
  assert.equal(emitFixedKey({ code: 'Tab', control: true }), true)
  emitTargetEvent(windowListeners, 'keyup', { key: 'Control', code: 'ControlLeft', ctrlKey: false })
  assert.equal(actions.recent.getSnapshot()?.failed, true)
  assert.equal(actions.recent.getSnapshot()?.visible, true)
  assert.equal(actions.controls.getSnapshot(), 'recent')

  // Unload cleans up every fixed command, listener, and timer.
  ctx.disposeSync()
  assert.equal(fixedCommands.size, 0)
  assert.equal(fixedInputListeners.size, 0)
  assert.deepEqual(listenerCounts(), before)
  ctx.assertClean()
})

test('Ctrl+Tab does not register fixed shortcuts on Web and passes through when no other session exists', () => {
  const { ctx, fixedCommands } = fakeContext()
  ctx.shortcuts.runtime = 'web'
  plugin.apply(ctx)
  assert.equal(fixedCommands.has('workspace.recentSession'), false)
  assert.equal(fixedCommands.has('workspace.recentSessionReverse'), false)
  ctx.disposeSync()
  ctx.assertClean()

  const desktop = fakeContext()
  plugin.apply(desktop.ctx)
  const overlay = desktop.ctx.slots.require('shell.overlay')
  const actions = overlay.options.inject()
  actions.recent.observe('only', id => id === 'only', ['only'])
  assert.equal(desktop.emitFixedKey({ code: 'Tab', control: true }), false)
  assert.equal(actions.recent.getSnapshot(), null)
  desktop.ctx.disposeSync()
  desktop.ctx.assertClean()
})

test('row context menu button uses the 0.2.3 size row prop instead of className', async () => {
  const { readFileSync } = await import('node:fs')
  const source = readFileSync(new URL('../src/client/navigation.ts', import.meta.url), 'utf8')
  const call = source.match(/renderFactorySlot\('contextMenu\.button',\s*\{[\s\S]*?\}\)/)
  assert.ok(call, 'contextMenu.button factory call should exist')
  assert.match(call[0], /\bsize:\s*'row'/)
  assert.doesNotMatch(call[0], /\bclassName\b/)
})

const makeEl = (type, props, ...children) => ({
  type,
  props: { ...(props ?? {}), ...(children.length === 1 ? { children: children[0] } : children.length > 1 ? { children } : {}) },
})
function findAll(node, pred) {
  const out = []
  const walk = item => {
    if (!item || typeof item !== 'object') return
    if (Array.isArray(item)) { for (const c of item) walk(c); return }
    if (pred(item)) out.push(item)
    if (typeof item.type === 'function') walk(item.type(item.props ?? {}))
    else if (item.props?.children !== undefined) walk(item.props.children)
  }
  walk(node)
  return out
}
const fakePrimitives = new Proxy({
  Switch: props => makeEl('input', { type: 'checkbox', ...props }),
  Tooltip: props => makeEl('span', { 'data-tooltip': props.label }, props.children),
  StateDot: props => makeEl('span', { 'data-state-dot': props.state }),
}, { get: (target, prop) => target[prop] ?? (props => makeEl('svg', props)) })

function mountUI({ runLayoutEffects = false } = {}) {
  const realReact = {
    ...ReactStub,
    createElement: makeEl,
    useLayoutEffect: runLayoutEffects ? effect => effect() : () => {},
    useState: init => [typeof init === 'function' ? init() : init, () => {}],
  }
  const uiBundle = loadClientBundle(bundleUrl, {
    expectedId: '@miorin/dsh-workspace-switcher',
    react: realReact,
    jsxRuntime: { Fragment: realReact.Fragment, jsx: makeEl, jsxs: makeEl },
    primitives: fakePrimitives,
    modules: { 'react-dom': { default: ReactDOMStub } },
  })
  const { ctx } = fakeContext()
  uiBundle.plugin.apply(ctx)
  return { slots: ctx.slots, dispose: () => { ctx.disposeSync(); ctx.assertClean() } }
}

test('optional collapsed-sidebar header button defaults off, persists, and toggles the Mod+K sessions dialog', () => {
  assert.equal(HEADER_ORDER, -50)
  const backing = createMemoryStorage()
  const pref = createHeaderButtonPreference(backing)
  assert.equal(pref.getSnapshot(), false)

  let notifications = 0
  const unsub = pref.subscribe(() => { notifications += 1 })
  assert.equal(pref.setEnabled(true), true)
  assert.equal(pref.getSnapshot(), true)
  assert.equal(backing.getItem(HEADER_BUTTON_STORAGE_KEY), 'true')
  assert.equal(notifications, 1)

  backing.setItem(HEADER_BUTTON_STORAGE_KEY, 'false')
  pref.sync()
  assert.equal(pref.getSnapshot(), false)
  assert.equal(notifications, 2)
  unsub()

  const blocked = createMemoryStorage()
  blocked.setBlocked(true)
  const broken = createHeaderButtonPreference(blocked)
  assert.equal(broken.getSnapshot(), false)
  assert.equal(broken.setEnabled(true), false)
  assert.equal(broken.getSnapshot(), true)

  const { slots, dispose } = mountUI()
  try {
    const configReg = slots.require('plugins.bundle.config')
    const headerReg = slots.require('conversation.session.header.utilities')
    assert.ok(configReg && headerReg)

    // Summary view renders nothing; page view renders the Switch toggle (default off).
    assert.equal(findAll(configReg.component({ view: 'summary', t: String }), el => el.props?.['data-dsh-wsp-header-button-setting'] !== undefined).length, 0)
    const settingsTree = configReg.component({ view: 'page', t: String })
    const switchEl = findAll(settingsTree, el => el.type === 'input' && el.props?.type === 'checkbox')[0]
    assert.ok(switchEl)
    assert.equal(switchEl.props.checked, false)

    const injected = headerReg.options.inject()
    const headerProps = {
      controls: injected.controls,
      useHeaderButton: sel => sel(injected.hooks.headerButton.getSnapshot()),
      t: String,
    }
    const prevDoc = globalThis.document
    globalThis.document = {
      activeElement: null,
      querySelector: selector => (selector === '[data-sidebar-collapsed]' ? {} : null),
    }
    try {
      // Off by default -> no header button even while collapsed.
      assert.equal(findAll(headerReg.component(headerProps), el => el.props?.['data-dsh-workspace-switcher-button'] !== undefined).length, 0)

      // Enable via settings switch -> button appears while collapsed and toggles 'sessions' modal.
      switchEl.props.onChange(true)
      const btn = findAll(headerReg.component(headerProps), el => el.props?.['data-dsh-workspace-switcher-button'] !== undefined)[0]
      assert.ok(btn)
      assert.equal(injected.controls.getSnapshot(), null)
      btn.props.onClick()
      assert.equal(injected.controls.getSnapshot(), 'sessions')
      btn.props.onClick()
      assert.equal(injected.controls.getSnapshot(), null)
    } finally {
      globalThis.document = prevDoc
    }
  } finally {
    dispose()
  }
})

test('recent session dialog omits the bottom keyboard-hint footer while keeping rows and close controls', () => {
  const prevDoc = globalThis.document
  globalThis.document = { ...prevDoc, body: { style: { overflow: '' } }, getElementById: () => null }
  const { slots, dispose } = mountUI({ runLayoutEffects: true })
  try {
    const overlay = slots.require('shell.overlay')
    const actions = overlay.options.inject()
    const sessions = {
      ids: ['a', 'b'],
      byId: {
        a: { id: 'a', title: 'Alpha', updatedAt: 200, retainedBy: { mainView: 1 } },
        b: { id: 'b', title: 'Beta', updatedAt: 100, retainedBy: {} },
      },
    }
    const workspaces = {
      items: [{ workspaceId: 'w1', path: '/repo', title: 'Repo', sessionIds: ['a', 'b'] }],
      archivedSessionIds: [],
    }
    const render = () => overlay.component({
      ...actions,
      t: key => key,
      useWorkspaces: select => select(workspaces),
      useSessions: select => select(sessions),
      useSessionStatus: select => select(new Map()),
      usePanelInfo: select => select({ activePanelId: null }),
    })

    render()
    assert.equal(actions.recent.step(1, true), true)
    const tree = render()
    assert.equal(findAll(tree, el => el.props?.className === 'wsp-modal-layer wsp-modal-layer-floating').length, 1)
    assert.equal(findAll(tree, el => el.props?.className === 'wsp-dialog-foot').length, 0)
    assert.equal(findAll(tree, el => el.props?.className === 'wsp-recent-hint').length, 0)
    assert.equal(findAll(tree, el => el.props?.className === 'wsp-error').length, 0)
    const listbox = findAll(tree, el => el.props?.role === 'listbox')[0]
    assert.equal(listbox.props['aria-describedby'], undefined)
    const options = findAll(tree, el => el.props?.role === 'option')
    assert.deepEqual(options.map(o => [o.props['data-selected'], o.props['data-active']]), [[true, undefined], [undefined, true]])

    findAll(tree, el => el.type === 'button' && el.props?.['aria-label'] === 'close')[0].props.onClick()
    assert.equal(actions.recent.getSnapshot(), null)
    assert.equal(actions.controls.getSnapshot(), null)
  } finally {
    globalThis.document = prevDoc
    dispose()
  }
})
