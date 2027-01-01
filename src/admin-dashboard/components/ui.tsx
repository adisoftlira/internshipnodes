import { useEffect, useId, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { AlertTriangle, Inbox, Loader2, Lock, X } from 'lucide-react'
import { cn, labelize } from '../lib/utils'

// ── Button ─────────────────────────────────────────────────────
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline'
const variants: Record<Variant, string> = {
  primary: 'bg-primary text-primary-foreground hover:bg-primary-strong',
  secondary: 'bg-overlay text-foreground hover:bg-border',
  outline: 'border border-border bg-transparent text-foreground hover:bg-raised hover:border-border-strong',
  ghost: 'bg-transparent text-muted hover:text-foreground hover:bg-raised',
  danger: 'bg-danger text-background hover:opacity-90',
}
export function Button({
  variant = 'secondary',
  size = 'md',
  loading,
  className,
  children,
  disabled,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'icon'; loading?: boolean }) {
  return (
    <button
      {...props}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        size === 'sm' && 'h-7 px-2.5 text-xs',
        size === 'md' && 'h-8 px-3 text-[13px]',
        size === 'icon' && 'size-8',
        variants[variant],
        className,
      )}
    >
      {loading && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
      {children}
    </button>
  )
}

// ── Status pills ───────────────────────────────────────────────
type Tone = 'positive' | 'warning' | 'negative' | 'neutral' | 'info' | 'muted'
const toneCls: Record<Tone, string> = {
  positive: 'text-primary bg-primary-soft',
  warning: 'text-accent bg-accent-soft',
  negative: 'text-danger bg-danger-soft',
  neutral: 'text-foreground bg-overlay',
  info: 'text-primary-strong bg-primary-soft',
  muted: 'text-muted bg-raised',
}
const STATUS_TONE: Record<string, Tone> = {
  active: 'positive', verified: 'positive', published: 'positive', delivered: 'positive', operational: 'positive', ok: 'positive', success: 'positive', completed: 'positive', accepted: 'positive', approved: 'positive', converted: 'positive', resolved: 'positive', committed: 'positive', sent: 'positive', offered: 'positive',
  pending: 'warning', pending_review: 'warning', info_requested: 'warning', under_review: 'warning', awaiting_info: 'warning', clarification: 'warning', degraded: 'warning', restricted: 'warning', partial: 'warning', queued: 'warning', scheduled: 'info', in_progress: 'info', screening: 'info', shortlisted: 'info', interview: 'info', submitted: 'neutral', new: 'neutral', open: 'neutral', pending_user: 'warning', running: 'info', sending: 'info', escalated: 'negative', high: 'warning', urgent: 'negative', normal: 'neutral', low: 'muted',
  rejected: 'negative', suspended: 'negative', failed: 'negative', bounced: 'negative', outage: 'negative', critical: 'negative', rolled_back: 'warning',
  unverified: 'muted', draft: 'muted', expired: 'muted', archived: 'muted', deactivated: 'muted', cancelled: 'muted', withdrawn: 'muted', closed: 'muted', paused: 'muted', unknown: 'muted', skipped: 'muted', hidden: 'muted',
  info: 'muted', notice: 'neutral', warning: 'warning',
}
export function Status({ value, className, label }: { value: string; className?: string; label?: string }) {
  const tone = STATUS_TONE[value] ?? 'neutral'
  return (
    <span className={cn('inline-flex h-5 items-center gap-1.5 rounded-sm px-1.5 text-[11px] font-medium whitespace-nowrap', toneCls[tone], className)}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      {label ?? labelize(value)}
    </span>
  )
}
export function Tag({ children, tone = 'muted', className }: { children: ReactNode; tone?: Tone; className?: string }) {
  return <span className={cn('inline-flex h-5 items-center rounded-sm px-1.5 text-[11px] font-medium whitespace-nowrap', toneCls[tone], className)}>{children}</span>
}

// ── Form controls ──────────────────────────────────────────────
const control = 'w-full rounded-md border border-border bg-surface px-2.5 text-[13px] text-foreground placeholder:text-subtle transition-colors hover:border-border-strong focus:border-primary focus:outline-none disabled:opacity-50'
export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cn(control, 'h-8', className)} />
}
export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cn(control, 'min-h-20 py-2 leading-relaxed', className)} />
}
export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...props} className={cn(control, 'h-8 cursor-pointer pr-7', className)}>
      {children}
    </select>
  )
}
export function Field({ label, hint, error, children, htmlFor }: { label: string; hint?: string; error?: string; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-xs font-medium text-muted">
        {label}
      </label>
      {children}
      {error ? <p className="text-xs text-danger">{error}</p> : hint ? <p className="text-xs text-subtle">{hint}</p> : null}
    </div>
  )
}
export function Checkbox({ checked, indeterminate, onChange, label, className }: { checked: boolean; indeterminate?: boolean; onChange: (v: boolean) => void; label: string; className?: string }) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = !!indeterminate
  }, [indeterminate])
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label={label}
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      onClick={(e) => e.stopPropagation()}
      className={cn('size-3.5 cursor-pointer accent-[var(--color-primary)]', className)}
    />
  )
}
export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn('relative inline-flex h-4.5 w-8 shrink-0 items-center rounded-full transition-colors disabled:opacity-50', checked ? 'bg-primary' : 'bg-border-strong')}
    >
      <span className={cn('size-3.5 rounded-full bg-foreground transition-transform', checked ? 'translate-x-4' : 'translate-x-0.5')} />
    </button>
  )
}

// ── Surfaces ───────────────────────────────────────────────────
export function Panel({ title, action, children, className, bodyClassName, description }: { title?: ReactNode; description?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; bodyClassName?: string }) {
  return (
    <section className={cn('flex min-w-0 flex-col rounded-lg border border-border bg-surface', className)}>
      {(title || action) && (
        <header className="flex min-h-11 items-center justify-between gap-3 border-b border-border px-4 py-2">
          <div className="flex min-w-0 flex-col">
            {title && <h2 className="truncate text-[13px] font-semibold text-foreground">{title}</h2>}
            {description && <p className="truncate text-xs text-muted">{description}</p>}
          </div>
          {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
        </header>
      )}
      <div className={cn('flex min-w-0 flex-1 flex-col', bodyClassName)}>{children}</div>
    </section>
  )
}
export function PageHeader({ title, description, actions, meta }: { title: string; description?: string; actions?: ReactNode; meta?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 pb-5 md:flex-row md:items-end md:justify-between">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="text-xl font-semibold tracking-tight text-balance text-foreground">{title}</h1>
        {description && <p className="max-w-2xl text-[13px] text-pretty text-muted">{description}</p>}
        {meta}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}
export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-sm bg-raised', className)} aria-hidden />
}
export function Empty({ title, description, action, icon }: { title: string; description?: string; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
      <div className="flex size-9 items-center justify-center rounded-md border border-border text-subtle">{icon ?? <Inbox className="size-4" />}</div>
      <p className="text-[13px] font-medium text-foreground">{title}</p>
      {description && <p className="max-w-sm text-xs text-pretty text-muted">{description}</p>}
      {action}
    </div>
  )
}
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const status = (error as { status?: number })?.status
  const forbidden = status === 403
  return (
    <div role="alert" className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
      <div className={cn('flex size-9 items-center justify-center rounded-md', forbidden ? 'bg-raised text-muted' : 'bg-danger-soft text-danger')}>
        {forbidden ? <Lock className="size-4" /> : <AlertTriangle className="size-4" />}
      </div>
      <p className="text-[13px] font-medium">{forbidden ? 'You do not have access to this data' : 'Could not load this data'}</p>
      <p className="max-w-sm text-xs text-muted">{(error as Error)?.message ?? 'Unexpected error'}</p>
      {onRetry && !forbidden && (
        <Button size="sm" variant="outline" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  )
}
export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded-sm border border-border bg-raised px-1 font-mono text-[10px] text-muted">{children}</kbd>
}
export function KV({ items, className }: { items: [string, ReactNode][]; className?: string }) {
  return (
    <dl className={cn('grid grid-cols-[minmax(120px,auto)_1fr] gap-x-4 gap-y-2.5 text-[13px]', className)}>
      {items.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted">{k}</dt>
          <dd className="min-w-0 break-words text-foreground">{v ?? <span className="text-subtle">—</span>}</dd>
        </div>
      ))}
    </dl>
  )
}
export function Mono({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn('font-mono text-[12px] text-muted', className)}>{children}</span>
}

// ── Tabs ───────────────────────────────────────────────────────
export function Tabs<T extends string>({ tabs, value, onChange, className }: { tabs: { id: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void; className?: string }) {
  return (
    <div role="tablist" className={cn('flex items-center gap-1 overflow-x-auto border-b border-border', className)}>
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={cn(
            '-mb-px flex h-9 items-center gap-1.5 border-b-2 px-3 text-[13px] whitespace-nowrap transition-colors',
            value === t.id ? 'border-primary text-foreground' : 'border-transparent text-muted hover:text-foreground',
          )}
        >
          {t.label}
          {t.count !== undefined && <span className="rounded-sm bg-raised px-1 font-mono text-[10px] text-muted">{t.count}</span>}
        </button>
      ))}
    </div>
  )
}

// ── Modal dialog (native <dialog> for focus trapping and Esc) ──
export function Modal({ open, onClose, title, description, children, footer, size = 'md' }: { open: boolean; onClose: () => void; title: string; description?: ReactNode; children?: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg' }) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => e.target === ref.current && onClose()}
      className={cn(
        'm-auto w-[calc(100%-2rem)] rounded-lg border border-border-strong bg-surface p-0 text-foreground shadow-2xl backdrop:bg-background/70 backdrop:backdrop-blur-[2px] open:animate-rise',
        size === 'sm' && 'max-w-md',
        size === 'md' && 'max-w-lg',
        size === 'lg' && 'max-w-3xl',
      )}
    >
      {open && (
        <div className="flex max-h-[85vh] flex-col">
          <header className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
            <div className="flex flex-col gap-1">
              <h2 id={titleId} className="text-[15px] font-semibold">
                {title}
              </h2>
              {description && <div className="text-[13px] text-muted">{description}</div>}
            </div>
            <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close dialog">
              <X className="size-4" />
            </Button>
          </header>
          {children && <div className="flex flex-col gap-4 overflow-y-auto px-5 py-4">{children}</div>}
          {footer && <footer className="flex items-center justify-end gap-2 border-t border-border px-5 py-3">{footer}</footer>}
        </div>
      )}
    </dialog>
  )
}

// ── Side drawer for record detail ─────────────────────────────
export function Drawer({ open, onClose, title, subtitle, children, actions, width = 'md' }: { open: boolean; onClose: () => void; title: ReactNode; subtitle?: ReactNode; children: ReactNode; actions?: ReactNode; width?: 'md' | 'lg' }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => e.target === ref.current && onClose()}
      className={cn(
        'fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-dvh w-full border-l border-border-strong bg-surface p-0 text-foreground shadow-2xl backdrop:bg-background/60 open:animate-slide-in',
        width === 'md' ? 'max-w-xl' : 'max-w-3xl',
      )}
    >
      {open && (
        <div className="flex h-full flex-col">
          <header className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
            <div className="flex min-w-0 flex-col gap-1">
              <h2 className="truncate text-[15px] font-semibold">{title}</h2>
              {subtitle && <div className="flex flex-wrap items-center gap-2 text-xs text-muted">{subtitle}</div>}
            </div>
            <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close panel">
              <X className="size-4" />
            </Button>
          </header>
          <div className="flex flex-1 flex-col overflow-y-auto">{children}</div>
          {actions && <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-5 py-3">{actions}</footer>}
        </div>
      )}
    </dialog>
  )
}

// ── Timeline ───────────────────────────────────────────────────
export function Timeline({ events }: { events: { id: string; at: string; label: string; detail?: string; actor?: string; tone?: string }[] }) {
  if (!events.length) return <Empty title="No history yet" />
  const dot: Record<string, string> = { positive: 'bg-primary', warning: 'bg-accent', negative: 'bg-danger', neutral: 'bg-border-strong' }
  return (
    <ol className="flex flex-col">
      {[...events]
        .sort((a, b) => b.at.localeCompare(a.at))
        .map((e, i, arr) => (
          <li key={e.id} className="relative flex gap-3 pb-4">
            {i < arr.length - 1 && <span className="absolute top-3 left-[3px] h-full w-px bg-border" aria-hidden />}
            <span className={cn('mt-1.5 size-[7px] shrink-0 rounded-full', dot[e.tone ?? 'neutral'])} aria-hidden />
            <div className="flex min-w-0 flex-col gap-0.5">
              <p className="text-[13px] text-foreground">
                {e.label}
                {e.actor && <span className="text-muted"> · {e.actor}</span>}
              </p>
              {e.detail && <p className="text-xs text-pretty text-muted">{e.detail}</p>}
              <time className="font-mono text-[11px] text-subtle" dateTime={e.at}>
                {new Date(e.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}
              </time>
            </div>
          </li>
        ))}
    </ol>
  )
}

export function Segmented<T extends string>({ options, value, onChange, label }: { options: { id: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex h-8 items-center rounded-md border border-border bg-surface p-0.5">
      {options.map((o) => (
        <button
          key={o.id}
          role="radio"
          aria-checked={value === o.id}
          onClick={() => onChange(o.id)}
          className={cn('h-full rounded-sm px-2.5 text-xs font-medium transition-colors', value === o.id ? 'bg-overlay text-foreground' : 'text-muted hover:text-foreground')}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}
