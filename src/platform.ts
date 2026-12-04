type Platform = 'win32' | 'darwin' | 'linux' | 'other'

export function platformFrom(name: string): Platform {
  if (/darwin|mac|iphone|ipad/i.test(name)) return 'darwin'
  if (/^win/i.test(name)) return 'win32'
  if (/linux/i.test(name)) return 'linux'
  return 'other'
}

export function systemPlatform(): Platform {
  if (window.pmflow) return platformFrom(window.pmflow.platform)
  const browser = navigator as Navigator & { userAgentData?: { platform: string } }
  return platformFrom(browser.userAgentData?.platform || browser.platform)
}

export function shortcutLabel(key: string, platform = systemPlatform()): string {
  return platform === 'darwin' ? '⌘' + key.toUpperCase() : 'Ctrl + ' + key.toUpperCase()
}

export function matchesShortcut(event: KeyboardEvent, key: string, platform = systemPlatform()) {
  if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey) return false
  const modifier =
    platform === 'darwin' ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
  return modifier && event.key.toLowerCase() === key.toLowerCase()
}
