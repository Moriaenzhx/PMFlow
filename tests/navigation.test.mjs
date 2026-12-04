import assert from 'node:assert/strict'
import test from 'node:test'
import {
  defaultTopItems,
  destinations,
  isCurrentDestination,
  setTopNav,
  topItems,
  visibleTopNav,
} from '../src/navigation.ts'

test('new optional shortcuts are opt-in for fresh and previously customized workspaces', () => {
  const defaults = ['requirements', 'design', 'delivery', 'metrics', 'assets', 'knowledge']
  assert.deepEqual(visibleTopNav({}), defaults)
  assert.deepEqual(visibleTopNav({ hiddenTopNav: defaults }), [])
  const settings = { hiddenTopNav: ['design'], runner: 'codex' }
  const previous = defaults.filter((id) => id !== 'design')
  assert.deepEqual(visibleTopNav(settings), previous)
  setTopNav(settings, ['connectors', ...previous, 'inbox'])
  assert.deepEqual(visibleTopNav(settings), [...previous, 'inbox', 'connectors'])
  setTopNav(settings, topItems)
  assert.deepEqual(visibleTopNav(settings), topItems)
  setTopNav(settings, [])
  assert.deepEqual(visibleTopNav(settings), [])
  setTopNav(settings, defaultTopItems)
  assert.deepEqual(visibleTopNav(settings), defaults)
  assert.deepEqual(settings, { hiddenTopNav: [], pinnedTopNav: [], runner: 'codex' })
})

test('shortcuts sharing the knowledge or settings page select their specific destination', () => {
  function current(nav) {
    return topItems.filter((id) => {
      const { page, tab } = destinations[id]
      return isCurrentDestination(nav, page, tab)
    })
  }
  for (const id of topItems) assert.deepEqual(current(destinations[id]), [id])
  assert.deepEqual(current({ page: 'knowledge', tab: '决策记录' }), ['knowledge'])
  assert.deepEqual(current({ page: 'settings', tab: '导航设置' }), [])
  assert.deepEqual(current({ page: 'settings', tab: '本地工作区' }), [])
})
