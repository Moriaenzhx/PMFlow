import assert from 'node:assert/strict'
import test from 'node:test'
import { matchesShortcut, platformFrom, shortcutLabel } from '../src/platform.ts'

test('browser previews and Electron select shortcuts for their operating system', () => {
  for (const [names, platform, label] of [
    [['Windows', 'Win32'], 'win32', 'Ctrl + K'],
    [['macOS', 'MacIntel', 'darwin'], 'darwin', '⌘K'],
    [['Linux x86_64', 'linux'], 'linux', 'Ctrl + K'],
  ]) {
    for (const name of names) assert.equal(platformFrom(name), platform)
    assert.equal(shortcutLabel('k', platform), label)
  }
})

test('search and save respond only to the primary modifier on the active platform', () => {
  for (const key of ['k', 's']) {
    const control = { key, ctrlKey: true, metaKey: false }
    const command = { key, ctrlKey: false, metaKey: true }
    for (const platform of ['win32', 'linux']) {
      assert.equal(matchesShortcut(control, key, platform), true)
      assert.equal(matchesShortcut(command, key, platform), false)
    }
    assert.equal(matchesShortcut(command, key, 'darwin'), true)
    assert.equal(matchesShortcut(control, key, 'darwin'), false)
    for (const flag of ['shiftKey', 'altKey', 'metaKey', 'isComposing', 'defaultPrevented']) {
      assert.equal(matchesShortcut({ ...control, [flag]: true }, key, 'win32'), false)
    }
  }
})
