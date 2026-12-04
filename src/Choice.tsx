import { Check, ChevronDown, type LucideIcon } from 'lucide-react'
import {
  Fragment,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react'

type Option = string | number | { value: string | number; label: string; group?: string }
interface ChoiceProps {
  options: readonly Option[]
  value: string | number
  onValueChange: (value: string) => void
  id?: string
  'aria-label'?: string
  'aria-describedby'?: string
  disabled?: boolean
  className?: string
  icon?: LucideIcon
  editable?: boolean
  required?: boolean
  placeholder?: string
  displayValue?: string
}

export function Choice({
  options,
  value,
  onValueChange,
  editable = false,
  disabled,
  required,
  placeholder,
  displayValue,
  icon: Icon,
  className = '',
  ...labels
}: ChoiceProps) {
  const listId = useId()
  const control = useRef<HTMLButtonElement | HTMLInputElement | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [index, setIndex] = useState(-1)
  const [filter, setFilter] = useState('')
  const search = useRef({ text: '', at: 0 })
  const entries = options.map((opt) =>
    typeof opt === 'object'
      ? { value: String(opt.value), label: opt.label, group: opt.group }
      : { value: String(opt), label: String(opt), group: undefined },
  )
  const current = entries.find((opt) => opt.value === String(value))
  const items =
    editable && filter
      ? entries.filter((opt) => opt.label.toLocaleLowerCase().includes(filter.toLocaleLowerCase()))
      : entries
  const active = index >= 0 && index < items.length ? index : -1
  const visible = open && !disabled && items.length > 0

  function show() {
    setFilter('')
    setIndex(entries.findIndex((opt) => opt.value === String(value)))
    setOpen(true)
  }
  function choose(i: number) {
    if (!items[i]) return
    setOpen(false)
    setFilter('')
    onValueChange(items[i].value)
  }

  // A top-layer list can sit above both a scrolling toolbar and a modal dialog.
  useLayoutEffect(() => {
    if (!visible) return
    const anchor = control.current!
    const popup = list.current!
    popup.showPopover()
    const place = () => {
      const rect = anchor.getBoundingClientRect()
      const gap = 5,
        edge = 8
      const below = window.innerHeight - rect.bottom - gap - edge
      const above = rect.top - gap - edge
      const needed = Math.min(300, popup.scrollHeight + popup.offsetHeight - popup.clientHeight)
      const flip = below < needed && above > below
      popup.style.maxHeight = Math.max(32, Math.min(300, flip ? above : below)) + 'px'
      popup.style.minWidth = Math.min(rect.width, window.innerWidth - edge * 2) + 'px'
      popup.style.left =
        Math.max(edge, Math.min(rect.left, window.innerWidth - edge - popup.offsetWidth)) + 'px'
      popup.style.top =
        Math.max(edge, flip ? rect.top - gap - popup.offsetHeight : rect.bottom + gap) + 'px'
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(anchor)
    const visibility = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) setOpen(false)
    })
    visibility.observe(anchor)
    window.addEventListener('resize', place)
    const scroll = (event: Event) => {
      if (!popup.contains(event.target as Node)) place()
    }
    document.addEventListener('scroll', scroll, true)
    return () => {
      observer.disconnect()
      visibility.disconnect()
      window.removeEventListener('resize', place)
      document.removeEventListener('scroll', scroll, true)
      if (popup.matches(':popover-open')) popup.hidePopover()
    }
  }, [visible, items.length])

  useLayoutEffect(() => {
    if (visible && active >= 0)
      list.current?.querySelectorAll('[role="option"]')[active]?.scrollIntoView({ block: 'nearest' })
  }, [visible, active])
  useEffect(() => {
    if (!open) return
    const outside = (event: Event) => {
      const target = event.target as Node
      const anchor = control.current
      if (
        anchor?.contains(target) ||
        list.current?.contains(target) ||
        (editable && anchor?.parentElement?.contains(target))
      )
        return
      setOpen(false)
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside)
    }
  }, [open, editable])

  function keyDown(event: KeyboardEvent<HTMLButtonElement | HTMLInputElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (event.key === 'Escape' && open) {
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
    } else if (event.key === 'Tab') {
      setOpen(false)
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) {
        show()
        if (!current) setIndex(event.key === 'ArrowDown' ? 0 : entries.length - 1)
      } else {
        setIndex(
          event.key === 'ArrowDown'
            ? Math.min(active + 1, items.length - 1)
            : active < 0
              ? items.length - 1
              : Math.max(active - 1, 0),
        )
      }
    } else if (visible && !editable && (event.key === 'End' || event.key === 'Home')) {
      event.preventDefault()
      setIndex(event.key === 'Home' ? 0 : items.length - 1)
    } else if (visible && (event.key === 'Enter' || (!editable && event.key === ' '))) {
      event.preventDefault()
      if (active >= 0) choose(active)
      else setOpen(false)
    } else if (
      !editable &&
      event.key.length === 1 &&
      event.key !== ' ' &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      const now = performance.now()
      search.current.text =
        (now - search.current.at < 600 ? search.current.text : '') + event.key.toLocaleLowerCase()
      search.current.at = now
      const match = entries.findIndex((opt) =>
        opt.label.toLocaleLowerCase().startsWith(search.current.text),
      )
      if (match >= 0) {
        setOpen(true)
        setIndex(match)
      }
    }
  }
  const aria = {
    ...labels,
    role: 'combobox',
    'aria-expanded': visible,
    'aria-haspopup': 'listbox' as const,
    'aria-controls': visible ? listId : undefined,
    'aria-activedescendant': visible && active >= 0 ? listId + '-' + active : undefined,
  }
  return (
    <>
      {editable ? (
        <div className="choice-input">
          <input
            {...aria}
            ref={(el) => {
              control.current = el
            }}
            type="text"
            autoComplete="off"
            aria-autocomplete="list"
            value={value}
            placeholder={placeholder}
            required={required}
            disabled={disabled}
            onClick={show}
            onKeyDown={keyDown}
            onChange={(event) => {
              const next = event.target.value
              onValueChange(next)
              setFilter(next)
              setIndex(-1)
              setOpen(true)
            }}
          />
          {entries.length > 0 && (
            <button
              type="button"
              tabIndex={-1}
              aria-label="显示模型列表"
              disabled={disabled}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                control.current?.focus()
                if (visible) setOpen(false)
                else show()
              }}
            >
              <ChevronDown size={15} />
            </button>
          )}
        </div>
      ) : (
        <button
          {...aria}
          ref={(el) => {
            control.current = el
          }}
          type="button"
          disabled={disabled}
          className={'choice-trigger ' + className}
          onKeyDown={keyDown}
          title={current?.label}
          onClick={() => (visible ? setOpen(false) : show())}
        >
          {Icon && <Icon size={15} />}
          <span>{displayValue ?? current?.label ?? placeholder}</span>
          <ChevronDown className="choice-chevron" size={13} />
        </button>
      )}
      {visible && (
        <div
          id={listId}
          ref={list}
          popover="manual"
          role="listbox"
          className="choice-list"
          aria-label={labels['aria-label']}
          aria-labelledby={
            labels['aria-label'] ? undefined : labels.id ? labels.id + '-label' : undefined
          }
        >
          {items.map((opt, i) => (
            <Fragment key={opt.value}>
              {opt.group && opt.group !== items[i - 1]?.group && (
                <div className="choice-group">{opt.group}</div>
              )}
              <div
                id={listId + '-' + i}
                role="option"
                aria-selected={opt.value === String(value)}
                data-highlighted={i === active || undefined}
                onPointerMove={() => setIndex(i)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(i)}
              >
                <span>{opt.label}</span>
                {opt.value === String(value) && <Check size={14} />}
              </div>
            </Fragment>
          ))}
        </div>
      )}
    </>
  )
}
