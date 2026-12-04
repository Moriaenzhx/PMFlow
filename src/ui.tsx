import { ArrowLeft, ChevronRight, FileText, FolderOpen, X, type LucideIcon } from 'lucide-react'
import {
  Children,
  cloneElement,
  isValidElement,
  useEffect,
  useId,
  useRef,
  type ButtonHTMLAttributes,
  type ReactNode,
} from 'react'
import { Choice } from './Choice'
import { locate } from './domain/queries'
import type { Requirement } from './domain/types'
import { useApp } from './state'

export function Logo({ small = false }: { small?: boolean }) {
  return <img className={'brand-mark' + (small ? ' small' : '')} src="./mark.svg" alt="" draggable={false} />
}
export function Button({
  icon: Icon,
  variant = '',
  children,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon?: LucideIcon; variant?: string }) {
  return (
    <button type="button" {...props} className={'btn ' + variant + ' ' + className}>
      {Icon && <Icon size={15} />}
      {children}
    </button>
  )
}
export function IconButton({
  icon: Icon,
  label,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon: LucideIcon; label: string }) {
  return (
    <button
      type="button"
      {...props}
      aria-label={label}
      title={label}
      className={'icon-button ' + (props.className || '')}
    >
      <Icon size={17} />
    </button>
  )
}
export function Badge({
  children,
  tone = 'gray',
  dot = false,
}: {
  children: ReactNode
  tone?: string
  dot?: boolean
}) {
  return (
    <span className={'badge ' + tone}>
      {dot && <i />}
      {children}
    </span>
  )
}
export function PriorityBadge({ value }: { value: Requirement['priority'] }) {
  const tones = { P0: 'rose', P1: 'amber', P2: 'blue', P3: 'gray' }
  return <Badge tone={tones[value]}>{value}</Badge>
}
export function Glyph({
  icon: Icon,
  tone = 'blue',
  small = false,
}: {
  icon: LucideIcon
  tone?: string
  small?: boolean
}) {
  return (
    <span className={'glyph ' + tone + (small ? ' small' : '')}>
      <Icon size={small ? 16 : 19} strokeWidth={1.7} />
    </span>
  )
}
export function PageHead({
  title,
  subtitle,
  children,
  back,
}: {
  title: string
  subtitle?: string
  children?: ReactNode
  back?: () => void
}) {
  return (
    <header className="page-head">
      <div>
        {back && (
          <button className="back" onClick={back}>
            <ArrowLeft size={14} />
            返回列表
          </button>
        )}
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {children && <div className="head-actions">{children}</div>}
    </header>
  )
}
export function SectionHead({
  title,
  children,
  count,
}: {
  title: string
  children?: ReactNode
  count?: number
}) {
  return (
    <div className="section-head">
      <h2>
        {title}
        {count !== undefined && <span className="count">{count}</span>}
      </h2>
      {children}
    </div>
  )
}
export function Empty({
  title,
  children,
  icon: Icon = FolderOpen,
}: {
  title: string
  children?: ReactNode
  icon?: LucideIcon
}) {
  return (
    <div className="empty">
      <Glyph icon={Icon} />
      <h3>{title}</h3>
      {children}
    </div>
  )
}
export function Field({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: ReactNode
}) {
  const id = useId()
  const controls = Children.map(children, (child) =>
    isValidElement<{ id?: string; 'aria-describedby'?: string }>(child) &&
    (child.type === Choice ||
      (typeof child.type === 'string' && ['input', 'textarea'].includes(child.type)))
      ? cloneElement(child, { id, 'aria-describedby': hint ? id + '-hint' : undefined })
      : child,
  )
  return (
    <div className="field">
      <label id={id + '-label'} htmlFor={id}>
        {label}
      </label>
      {controls}
      {hint && <small id={id + '-hint'}>{hint}</small>}
    </div>
  )
}
export function Dialog({
  title,
  subtitle,
  children,
  onClose,
  wide = false,
}: {
  title: string
  subtitle?: string
  children: ReactNode
  onClose: () => void
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const { notice } = useApp()
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={'dialog' + (wide ? ' wide' : '')}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === ref.current) {
          const b = ref.current!.getBoundingClientRect()
          if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
            onClose()
        }
      }}
      aria-label={title}
    >
      <div className="dialog-heading">
        <div>
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <IconButton icon={X} label="关闭" onClick={onClose} />
      </div>
      {notice?.error && (
        <div className="form-error" role="alert">
          {notice.text}
        </div>
      )}
      {children}
    </dialog>
  )
}
export function Footer({ children }: { children: ReactNode }) {
  return <div className="dialog-footer">{children}</div>
}
export function Tabs({
  items,
  value,
  change,
}: {
  items: string[]
  value: string
  change: (item: string) => void
}) {
  return (
    <div className="tabs">
      {items.map((v) => (
        <button
          type="button"
          key={v}
          className={v === value ? 'selected' : ''}
          aria-pressed={v === value}
          onClick={() => change(v)}
        >
          {v}
        </button>
      ))}
    </div>
  )
}
export function RefLink({ id, label }: { id: string; label?: string }) {
  const { space, go } = useApp()
  const link = locate(space, id)
  return (
    link && (
      <button className="ref-link" onClick={() => go(link.page, id)}>
        <FileText size={13} />
        {label || '查看关联记录'}
        <ChevronRight size={12} />
      </button>
    )
  )
}
export const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })
export const fullDate = (iso: string) =>
  new Date(iso).toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
export function relativeDate(iso: string) {
  const d = new Date(iso),
    now = new Date()
  if (d.toDateString() === now.toDateString())
    return (
      '今天 ' + d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
    )
  now.setDate(now.getDate() - 1)
  return d.toDateString() === now.toDateString() ? '昨天' : shortDate(iso)
}
export function TextPreview({ body }: { body: string }) {
  return (
    <article className="doc-preview">
      {body
        .split(/\r?\n/)
        .map((line, i) =>
          line.startsWith('# ') ? (
            <h2 key={i}>{line.slice(2)}</h2>
          ) : line.startsWith('## ') ? (
            <h3 key={i}>{line.slice(3)}</h3>
          ) : line ? (
            <p key={i}>{line}</p>
          ) : null,
        )}
    </article>
  )
}
