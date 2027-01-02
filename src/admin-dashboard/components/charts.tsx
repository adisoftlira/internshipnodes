import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react'
import { cn, delta, fmtNum } from '../lib/utils'
import { Skeleton } from './ui'

export const C = {
  primary: 'var(--admin-primary)',
  accent: 'var(--admin-accent)',
  danger: 'var(--admin-danger)',
  muted: 'var(--admin-subtle)',
  grid: 'var(--admin-border)',
  text: 'var(--admin-muted)',
}


/** Maps a chart series colour to a CSP-safe utility class (no inline styles). */
export function colorClass(color: string) {
  if (color === C.primary) return 'bg-primary'
  if (color === C.accent) return 'bg-accent'
  if (color === C.danger) return 'bg-danger'
  if (color === C.muted) return 'bg-muted'
  return 'bg-primary'
}

export const axisProps = {
  stroke: C.muted,
  tick: { fill: C.text, fontSize: 11, fontFamily: 'IBM Plex Mono' },
  tickLine: false,
  axisLine: false,
} as const

export function ChartTooltip({ active, payload, label, format }: { active?: boolean; payload?: { name: string; value: number; color: string }[]; label?: string; format?: (l: string) => string }) {
  if (!active || !payload?.length) return null
  return (
    <div className="rounded-md border border-border-strong bg-raised px-3 py-2 text-xs shadow-xl">
      {label && <p className="mb-1 font-mono text-subtle">{format ? format(label) : label}</p>}
      {payload.map((p) => (
        <p key={p.name} className="flex items-center gap-2">
          <span className={cn('size-2 rounded-sm', colorClass(p.color))} aria-hidden />
          <span className="text-muted">{p.name}</span>
          <span className="ml-auto font-mono text-foreground">{fmtNum(p.value)}</span>
        </p>
      ))}
    </div>
  )
}

export function Delta({ current, previous, invert }: { current: number; previous: number; invert?: boolean }) {
  const d = delta(current, previous)
  if (d === null) return <span className="text-xs text-subtle">no prior data</span>
  const up = d > 0
  const good = invert ? !up : up
  const Icon = d === 0 ? Minus : up ? ArrowUpRight : ArrowDownRight
  return (
    <span className={cn('inline-flex items-center gap-0.5 font-mono text-[11px]', d === 0 ? 'text-muted' : good ? 'text-primary' : 'text-danger')}>
      <Icon className="size-3" aria-hidden />
      {Math.abs(d * 100).toFixed(1)}%<span className="sr-only">{up ? 'increase' : 'decrease'} vs previous period</span>
    </span>
  )
}

/** Metric tile: always links to the underlying records. */
export function Metric({ label, value, href, current, previous, sub, loading, invert, children }: { label: string; value?: number | string; href: string; current?: number; previous?: number; sub?: ReactNode; loading?: boolean; invert?: boolean; children?: ReactNode }) {
  return (
    <Link to={href} className="group flex min-w-0 flex-col gap-1.5 bg-surface px-4 py-3.5 transition-colors hover:bg-raised focus-visible:bg-raised">
      <span className="truncate text-xs text-muted group-hover:text-foreground">{label}</span>
      {loading ? (
        <Skeleton className="h-7 w-20" />
      ) : (
        <span className="font-mono text-2xl font-medium tracking-tight text-foreground tabular-nums">{typeof value === 'number' ? fmtNum(value) : value}</span>
      )}
      <span className="flex min-h-4 items-center gap-2 text-xs text-subtle">
        {!loading && current !== undefined && previous !== undefined && <Delta current={current} previous={previous} invert={invert} />}
        {sub}
      </span>
      {children}
    </Link>
  )
}

export function BarList({ items, total, href }: { items: { label: string; value: number; tone?: 'primary' | 'accent' | 'danger' }[]; total?: number; href?: (label: string) => string }) {
  const max = total ?? Math.max(1, ...items.map((i) => i.value))
  return (
    <ul className="flex flex-col gap-2">
      {items.map((i) => {
        const inner = (
          <>
            <div className="flex items-center justify-between gap-3 text-[13px]">
              <span className="truncate text-foreground">{i.label}</span>
              <span className="font-mono text-xs text-muted tabular-nums">{fmtNum(i.value)}</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-raised">
              <div className={cn('h-full rounded-full', `w-pct-${Math.round((i.value / max) * 100)}`, i.tone === 'accent' ? 'bg-accent' : i.tone === 'danger' ? 'bg-danger' : 'bg-primary')} />
            </div>
          </>
        )
        return (
          <li key={i.label}>
            {href ? (
              <Link to={href(i.label)} className="flex flex-col gap-1 rounded-sm hover:opacity-80">
                {inner}
              </Link>
            ) : (
              <div className="flex flex-col gap-1">{inner}</div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

export function DataSource({ children }: { children: ReactNode }) {
  return <p className="px-4 pb-3 font-mono text-[10px] tracking-wide text-subtle uppercase">{children}</p>
}
