'use client'

import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

export function useListControls<T>(items: T[], opts: { search: (item: T) => string; filters?: Record<string, (item: T) => string>; pageSize?: number }) {
  const [q, setQ] = useState('')
  const [filters, setFilters] = useState<Record<string, string>>({})
  const [page, setPage] = useState(1)
  const pageSize = opts.pageSize ?? 8

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return items.filter((item) => {
      if (needle && !opts.search(item).toLowerCase().includes(needle)) return false
      for (const [key, value] of Object.entries(filters)) {
        if (value && opts.filters?.[key]?.(item) !== value) return false
      }
      return true
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, q, filters])

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const current = Math.min(page, pages)
  const visible = filtered.slice((current - 1) * pageSize, current * pageSize)

  return {
    q,
    setQ: (v: string) => {
      setQ(v)
      setPage(1)
    },
    filters,
    setFilter: (k: string, v: string) => {
      setFilters((f) => ({ ...f, [k]: v }))
      setPage(1)
    },
    reset: () => {
      setQ('')
      setFilters({})
      setPage(1)
    },
    filtered,
    visible,
    page: current,
    pages,
    setPage,
    pageSize,
  }
}

export function NativeSelect({ label, value, onChange, options, className, id }: { label: string; value: string; onChange: (v: string) => void; options: string[]; className?: string; id?: string }) {
  return (
    <label className={cn('flex flex-col gap-1', className)}>
      <span className="sr-only">{label}</span>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-9 rounded-md border border-input bg-card px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <option value="">{label}: All</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </label>
  )
}

export function ListToolbar({
  q,
  onQ,
  placeholder,
  children,
  count,
  noun,
}: {
  q: string
  onQ: (v: string) => void
  placeholder: string
  children?: React.ReactNode
  count: number
  noun: [string, string]
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2 md:flex-row md:items-center">
        <label className="relative flex-1 md:max-w-sm">
          <span className="sr-only">Search</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input type="search" value={q} onChange={(e) => onQ(e.target.value)} placeholder={placeholder} className="h-9 bg-card pl-9" />
        </label>
        {children && <div className="flex flex-wrap gap-2">{children}</div>}
      </div>
      <p className="text-sm text-muted-foreground" aria-live="polite">
        <span className="font-medium text-foreground">{count}</span> {count === 1 ? noun[0] : noun[1]}
      </p>
    </div>
  )
}

export function Pagination({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  if (pages <= 1) return null
  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-4 pt-2">
      <p className="text-sm text-muted-foreground">
        Page {page} of {pages}
      </p>
      <div className="flex gap-1">
        <Button variant="outline" size="icon-sm" onClick={() => onPage(page - 1)} disabled={page === 1}>
          <ChevronLeft aria-hidden />
          <span className="sr-only">Previous page</span>
        </Button>
        {Array.from({ length: pages }, (_, i) => i + 1).map((p) => (
          <Button key={p} variant={p === page ? 'default' : 'ghost'} size="icon-sm" onClick={() => onPage(p)} aria-current={p === page ? 'page' : undefined}>
            {p}
          </Button>
        ))}
        <Button variant="outline" size="icon-sm" onClick={() => onPage(page + 1)} disabled={page === pages}>
          <ChevronRight aria-hidden />
          <span className="sr-only">Next page</span>
        </Button>
      </div>
    </nav>
  )
}
