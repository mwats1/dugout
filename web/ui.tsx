import { useEffect, useRef, useState, type ReactNode, type ButtonHTMLAttributes } from 'react'
import { Check, ChevronDown, X } from 'lucide-react'

export type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { label: string }
export function IconButton({ label, children, className = '', ...props }: IconButtonProps) {
  return (
    <button type="button" aria-label={label} title={label} className={'icon ' + className} {...props}>
      {children}
    </button>
  )
}

export function Dialog({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string
  onClose: () => void
  children: ReactNode
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    dialog.querySelector<HTMLElement>('[data-focus]')?.focus()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      aria-label={title}
      className={wide ? 'wide' : ''}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="modal">
        <header>
          <h2>{title}</h2>
          <IconButton label="Close" onClick={onClose}>
            <X />
          </IconButton>
        </header>
        {children}
      </div>
    </dialog>
  )
}

export function Pop({
  label,
  trigger,
  children,
  align = 'left',
  up = false,
  className = '',
  disabled,
}: {
  label: string
  trigger: ReactNode
  children: (close: () => void) => ReactNode
  align?: 'left' | 'right'
  up?: boolean
  className?: string
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const click = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        setOpen(false)
        ref.current?.querySelector('button')?.focus()
      }
    }
    document.addEventListener('pointerdown', click)
    document.addEventListener('focusin', click)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', click)
      document.removeEventListener('focusin', click)
      document.removeEventListener('keydown', key)
    }
  }, [open])
  return (
    <div className="pop" ref={ref}>
      <button
        type="button"
        className={className || 'choice'}
        aria-label={label}
        title={label}
        disabled={disabled}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {trigger}
        {!className?.includes('icon') && <ChevronDown size={13} />}
      </button>
      {open && (
        <div className={`menu ${align} ${up ? 'above' : ''}`}>{children(() => setOpen(false))}</div>
      )}
    </div>
  )
}

export function Option({
  icon,
  title,
  detail,
  selected,
  onClick,
  disabled,
}: {
  icon?: ReactNode
  title: string
  detail?: string
  selected?: boolean
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <button className="option" type="button" onClick={onClick} disabled={disabled}>
      {icon}
      <span>
        {title}
        {detail && <small>{detail}</small>}
      </span>
      {selected && <Check size={15} className="tick" />}
    </button>
  )
}

export function Clock({ at }: { at: number }) {
  return (
    <time dateTime={new Date(at).toISOString()} title={new Date(at).toLocaleString()}>
      {new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
    </time>
  )
}

export function brief(text: string, limit = 105) {
  const plain = text.replace(/[\s]+/g, ' ').replace(/[*`]/g, '')
  return plain.slice(0, limit) + (plain.length > limit ? '…' : '')
}
export function basename(path: string) {
  return path.split(/[\\/]/).filter(Boolean).at(-1) || path
}
