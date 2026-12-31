import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Config, apply } from '../index.js'

test('only shared view choices are volatile, with no automatic settings panel', () => {
  const defaults = Config({})
  assert.deepEqual(Object.keys(defaults), ['grouping', 'orderBy', 'archiveFilter'])
  assert.equal(defaults.grouping.get(), 'workspace-tree')
  assert.equal(defaults.orderBy.get(), 'updated')
  assert.equal(defaults.archiveFilter.get(), 'hide-archived')
  const saved = { grouping: 'workspace', orderBy: 'manual', archiveFilter: 'only-archived' }
  const config = Config({ ...saved })
  for (const [key, value] of Object.entries(saved)) {
    assert.equal(config[key].get(), value)
    assert.throws(() => Config({ [key]: 'flat' }), new RegExp(`${key} expected .*got`))
  }

  const fiber = {}
  const calls = []
  const release = () => {}
  apply({
    fiber,
    inject(names, register) {
      assert.deepEqual(names, ['settings'])
      register({
        effect: start => assert.equal(start(), release),
        settings: { configure: (...args) => { calls.push(args); return release } },
      })
    },
  })
  assert.deepEqual(calls, [[{ auto: false }, fiber]])
})
