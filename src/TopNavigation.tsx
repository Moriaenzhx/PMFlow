import { useLayoutEffect, useRef, useState } from 'react'
import { Choice } from './Choice'
import type { TopNavId } from './domain/types'
import { destinations, isCurrentDestination } from './navigation'
import { useApp } from './state'

function Caption({ id }: { id: TopNavId }) {
  const { icon: Icon, label } = destinations[id]
  return (
    <>
      <Icon size={15} />
      <span>{label}</span>
    </>
  )
}

export function TopNavigation({ items }: { items: readonly TopNavId[] }) {
  const { nav, go } = useApp()
  const bar = useRef<HTMLElement>(null)
  const ruler = useRef<HTMLDivElement>(null)
  const [inlineCount, setInlineCount] = useState(items.length)
  const current = items.find((id) => {
    const { page, tab } = destinations[id]
    return isCurrentDestination(nav, page, tab)
  })
  const itemClass = (id: TopNavId) => 'top-nav-item' + (id === current ? ' on' : '')

  useLayoutEffect(() => {
    const host = bar.current!
    const row = ruler.current!
    function measure() {
      const available = host.getBoundingClientRect().width
      const gap = parseFloat(getComputedStyle(host).columnGap) || 0
      const widths = Array.from(row.children, (el) => el.getBoundingClientRect().width)
      const moreWidth = widths.pop()!
      const total = widths.reduce((sum, width) => sum + width, 0) + gap * (widths.length - 1)
      if (total <= available) {
        setInlineCount(widths.length)
        return
      }
      let used = moreWidth
      let count = 0
      for (const width of widths) {
        used += width + gap
        if (used > available) break
        count++
      }
      setInlineCount(count)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(host)
    observer.observe(row)
    return () => observer.disconnect()
  }, [items, current])

  function open(id: TopNavId) {
    const { page, tab } = destinations[id]
    go(page, undefined, undefined, tab)
  }
  const overflow = items.slice(inlineCount)
  const currentInOverflow = current && overflow.includes(current) ? current : undefined
  return (
    <nav ref={bar} className="top-nav" aria-label="顶部导航">
      <div className="top-nav-measure" aria-hidden="true" inert>
        <div className="top-nav-ruler" ref={ruler}>
          {items.map((id) => (
            <span key={id} className={itemClass(id)}>
              <Caption id={id} />
            </span>
          ))}
          <span className="top-nav-more" />
        </div>
      </div>
      {items.slice(0, inlineCount).map((id) => (
        <button
          type="button"
          className={itemClass(id)}
          key={id}
          title={destinations[id].label}
          aria-label={destinations[id].label}
          aria-current={id === current ? 'page' : undefined}
          onClick={() => open(id)}
        >
          <Caption id={id} />
        </button>
      ))}
      {overflow.length > 0 && (
        <Choice
          aria-label="更多导航"
          className={'top-nav-more' + (currentInOverflow ? ' on' : '')}
          displayValue="更多"
          value={currentInOverflow ?? ''}
          options={overflow.map((id) => ({ value: id, label: destinations[id].label }))}
          onValueChange={(value) => {
            const id = overflow.find((id) => id === value)
            if (id) open(id)
          }}
        />
      )}
    </nav>
  )
}
