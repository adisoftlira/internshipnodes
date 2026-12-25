import { Link } from '@/components/shared/nav'
import { ArrowLeft, Check } from 'lucide-react'
import { cn } from '@/lib/utils'

export function PageBody({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('workspace-page-body flex flex-col gap-8 px-4 py-8 md:px-8', className)}>{children}</div>
}

export function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="size-4" aria-hidden />
      {children}
    </Link>
  )
}

export function Panel({ title, description, action, children, className, id }: { title?: string; description?: string; action?: React.ReactNode; children: React.ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={cn('flex flex-col gap-4 rounded-xl border bg-card p-5 md:p-6', className)}>
      {(title || action) && (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            {title && <h2 className="text-lg font-semibold">{title}</h2>}
            {description && <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  )
}

export function SectionLabel({ children }: { children: React.ReactNode }) {
  return <h2 className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">{children}</h2>
}

export function DetailList({ items, className }: { items: { label: string; value: React.ReactNode }[]; className?: string }) {
  return (
    <dl className={cn('grid gap-x-6 gap-y-4 sm:grid-cols-2', className)}>
      {items.map((i) => (
        <div key={i.label} className="flex flex-col gap-0.5">
          <dt className="text-xs text-muted-foreground">{i.label}</dt>
          <dd className="text-sm leading-relaxed">{i.value}</dd>
        </div>
      ))}
    </dl>
  )
}

export function Timeline({ items }: { items: { label: string; date: string; detail?: string; done: boolean }[] }) {
  const currentIndex = items.findIndex((i) => !i.done)
  return (
    <ol className="flex flex-col">
      {items.map((item, idx) => {
        const current = idx === currentIndex
        return (
          <li key={item.label + idx} className="relative flex gap-4 pb-6 last:pb-0">
            {idx < items.length - 1 && <span className={cn('absolute left-[11px] top-6 h-[calc(100%-1.5rem)] w-px', item.done ? 'bg-foreground/30' : 'bg-border')} aria-hidden />}
            <span
              className={cn(
                'relative flex size-6 shrink-0 items-center justify-center rounded-full border text-[10px] font-semibold',
                item.done && 'border-primary bg-primary text-primary-foreground',
                current && 'border-highlight bg-highlight text-highlight-foreground',
                !item.done && !current && 'bg-card text-muted-foreground',
              )}
            >
              {item.done ? <Check className="size-3.5" aria-hidden /> : idx + 1}
            </span>
            <div className="flex flex-col gap-0.5 pt-0.5">
              <p className={cn('text-sm font-medium', !item.done && !current && 'text-muted-foreground')}>
                {item.label}
                {current && <span className="sr-only"> (current step)</span>}
              </p>
              <p className="text-xs text-muted-foreground">{item.date}</p>
              {item.detail && <p className="text-sm leading-relaxed text-muted-foreground">{item.detail}</p>}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

export function StatTile({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-xl border bg-card p-5">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="text-3xl font-semibold tabular-nums">{value}</p>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

export function Pill({ children, tone = 'neutral', className }: { children: React.ReactNode; tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'highlight' | 'info'; className?: string }) {
  const tones = {
    neutral: 'border-border bg-muted text-foreground',
    success: 'border-success/40 bg-success/10 text-success',
    warning: 'border-warning/50 bg-warning/15 text-foreground',
    danger: 'border-destructive/40 bg-destructive/10 text-destructive',
    highlight: 'border-highlight bg-highlight/25 text-foreground',
    info: 'border-verify-org/40 bg-verify-org/10 text-verify-org',
  }
  return (
    <span className={cn('inline-flex w-fit items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium', tones[tone], className)}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      {children}
    </span>
  )
}

const toneMap: Record<string, Parameters<typeof Pill>[0]['tone']> = {
  Active: 'success',
  Approved: 'success',
  Accepted: 'success',
  Published: 'success',
  Resolved: 'success',
  Confirmed: 'success',
  'Up to date': 'success',
  Completed: 'success',
  Closed: 'neutral',
  Offer: 'success',
  'On placement': 'info',
  Interview: 'highlight',
  'Under review': 'highlight',
  'In review': 'highlight',
  'In progress': 'highlight',
  'Checks in progress': 'highlight',
  Assigned: 'highlight',
  'Feedback sent': 'info',
  Scheduled: 'info',
  Proposed: 'warning',
  Pending: 'warning',
  'Pending verification': 'warning',
  'Awaiting applicant': 'warning',
  'Offer pending approval': 'warning',
  'Changes requested': 'warning',
  Invited: 'neutral',
  Draft: 'neutral',
  Received: 'neutral',
  Submitted: 'neutral',
  Searching: 'neutral',
  Applied: 'neutral',
  'Documents received': 'neutral',
  Open: 'warning',
  Overdue: 'danger',
  Suspended: 'danger',
  Rejected: 'danger',
  Declined: 'danger',
  'Not selected': 'neutral',
  Withdrawn: 'neutral',
  High: 'danger',
  Medium: 'warning',
  Low: 'neutral',
  Live: 'success',
  Paused: 'warning',
}

export function StatusPill({ status, className }: { status: string; className?: string }) {
  return (
    <Pill tone={toneMap[status] ?? 'neutral'} className={className}>
      {status}
    </Pill>
  )
}
