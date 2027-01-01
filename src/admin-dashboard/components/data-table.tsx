import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Columns3, Search, X } from 'lucide-react'
import { Button, Checkbox, Empty, ErrorState, Input, Select, Skeleton } from './ui'
import { cn, fmtNum } from '../lib/utils'
import type { useTableState } from '../lib/hooks'
import { useSession } from '../state/session'

export interface Column<T> {
  key: string
  label: string
  sortable?: boolean
  render: (row: T) => ReactNode
  className?: string
  defaultHidden?: boolean
  required?: boolean
}

export interface FilterDef {
  key: string
  label: string
  options: { value: string; label: string }[]
}

type TableState = ReturnType<typeof useTableState>

export function DataTable<T extends { id: string }>({
  id,
  columns,
  data,
  isLoading,
  error,
  onRetry,
  state,
  filters = [],
  searchPlaceholder = 'Search…',
  onRowClick,
  selectable,
  selected,
  onSelectedChange,
  bulkActions,
  toolbar,
  emptyTitle = 'No records match',
  emptyDescription = 'Try clearing filters or widening your search.',
}: {
  id: string
  columns: Column<T>[]
  data?: { rows: T[]; total: number }
  isLoading: boolean
  error?: unknown
  onRetry?: () => void
  state: TableState
  filters?: FilterDef[]
  searchPlaceholder?: string
  onRowClick?: (row: T) => void
  selectable?: boolean
  selected?: Map<string, T>
  onSelectedChange?: (m: Map<string, T>) => void
  bulkActions?: ReactNode
  toolbar?: ReactNode
  emptyTitle?: string
  emptyDescription?: string
}) {
  const { ws } = useSession()
  const compact = ws.prefs.density === 'compact'
  const colKey = `meridian.cols.${id}`
  const [hidden, setHidden] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(colKey) ?? 'null') ?? columns.filter((c) => c.defaultHidden).map((c) => c.key)
    } catch {
      return []
    }
  })
  const [showCols, setShowCols] = useState(false)
  const [q, setQ] = useState(state.search)
  useEffect(() => setQ(state.search), [state.search])
  useEffect(() => {
    const t = setTimeout(() => q !== state.search && state.set({ q }), 260)
    return () => clearTimeout(t)
  }, [q]) // eslint-disable-line react-hooks/exhaustive-deps

  const visible = useMemo(() => columns.filter((c) => !hidden.includes(c.key)), [columns, hidden])
  const rows = data?.rows ?? []
  const total = data?.total ?? 0
  const pages = Math.max(1, Math.ceil(total / state.pageSize))
  const from = total ? (state.page - 1) * state.pageSize + 1 : 0
  const to = Math.min(total, state.page * state.pageSize)
  const sel = selected ?? new Map<string, T>()
  const allOnPage = rows.length > 0 && rows.every((r) => sel.has(r.id))
  const someOnPage = rows.some((r) => sel.has(r.id))
  const activeFilters = filters.filter((f) => state.get(f.key))

  const toggleCol = (k: string) => {
    const next = hidden.includes(k) ? hidden.filter((h) => h !== k) : [...hidden, k]
    setHidden(next)
    localStorage.setItem(colKey, JSON.stringify(next))
  }
  const sortBy = (k: string) => {
    const dir = state.sort?.key === k && state.sort.dir === 'desc' ? 'asc' : 'desc'
    state.set({ sort: k, dir }, false)
  }

  return (
    <div className="flex min-w-0 flex-col rounded-lg border border-border bg-surface">
      <div className="flex flex-wrap items-center gap-2 border-b border-border p-2.5">
        <div className="relative min-w-48 flex-1 md:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-subtle" aria-hidden />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={searchPlaceholder} aria-label="Search table" className="pl-8" maxLength={120} />
        </div>
        {filters.map((f) => (
          <Select key={f.key} aria-label={f.label} value={state.get(f.key) ?? 'all'} onChange={(e) => state.set({ [f.key]: e.target.value })} className={cn('w-auto min-w-32', state.get(f.key) && 'border-primary/60 text-primary')}>
            <option value="all">{f.label}: All</option>
            {f.options.map((o) => (
              <option key={o.value} value={o.value}>
                {f.label}: {o.label}
              </option>
            ))}
          </Select>
        ))}
        {activeFilters.length > 0 && (
          <Button size="sm" variant="ghost" onClick={() => state.set(Object.fromEntries(filters.map((f) => [f.key, undefined])))}>
            <X className="size-3" /> Clear
          </Button>
        )}
        <div className="ml-auto flex items-center gap-2">
          {toolbar}
          <div className="relative">
            <Button size="sm" variant="outline" onClick={() => setShowCols((v) => !v)} aria-expanded={showCols} aria-haspopup="true">
              <Columns3 className="size-3.5" /> Columns
            </Button>
            {showCols && (
              <div className="absolute right-0 z-20 mt-1 flex w-52 flex-col rounded-md border border-border-strong bg-raised p-1 shadow-xl animate-fade" onMouseLeave={() => setShowCols(false)}>
                {columns.map((c) => (
                  <label key={c.key} className={cn('flex h-8 items-center gap-2 rounded-sm px-2 text-[13px] hover:bg-overlay', c.required ? 'opacity-50' : 'cursor-pointer')}>
                    <Checkbox label={`Show ${c.label}`} checked={!hidden.includes(c.key)} onChange={() => !c.required && toggleCol(c.key)} />
                    {c.label}
                  </label>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {selectable && sel.size > 0 && (
        <div className="flex flex-wrap items-center gap-3 border-b border-border bg-primary-soft px-3 py-2 animate-fade" role="region" aria-label="Bulk actions">
          <span className="text-[13px] font-medium text-primary">{fmtNum(sel.size)} selected</span>
          <Button size="sm" variant="ghost" onClick={() => onSelectedChange?.(new Map())}>
            Clear selection
          </Button>
          <div className="ml-auto flex flex-wrap items-center gap-2">{bulkActions}</div>
        </div>
      )}

      <div className="relative overflow-x-auto">
        <table className="w-full border-collapse text-[13px]">
          <thead className="sticky top-0 z-10 bg-surface">
            <tr className="border-b border-border">
              {selectable && (
                <th scope="col" className="w-9 px-3">
                  <Checkbox
                    label="Select all on this page"
                    checked={allOnPage}
                    indeterminate={!allOnPage && someOnPage}
                    onChange={(v) => {
                      const m = new Map(sel)
                      rows.forEach((r) => (v ? m.set(r.id, r) : m.delete(r.id)))
                      onSelectedChange?.(m)
                    }}
                  />
                </th>
              )}
              {visible.map((c) => {
                const active = state.sort?.key === c.key
                return (
                  <th key={c.key} scope="col" aria-sort={active ? (state.sort!.dir === 'asc' ? 'ascending' : 'descending') : undefined} className={cn('h-9 px-3 text-left text-[11px] font-medium tracking-wide whitespace-nowrap text-subtle uppercase', c.className)}>
                    {c.sortable ? (
                      <button onClick={() => sortBy(c.key)} className={cn('inline-flex items-center gap-1 uppercase hover:text-foreground', active && 'text-foreground')}>
                        {c.label}
                        {active && (state.sort!.dir === 'asc' ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
                      </button>
                    ) : (
                      c.label
                    )}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody className={cn(isLoading && data && 'opacity-60 transition-opacity')}>
            {isLoading && !data
              ? Array.from({ length: 8 }, (_, i) => (
                  <tr key={i} className="border-b border-border/60">
                    {selectable && <td className="px-3" />}
                    {visible.map((c) => (
                      <td key={c.key} className="h-11 px-3">
                        <Skeleton className="h-3.5 w-3/4" />
                      </td>
                    ))}
                  </tr>
                ))
              : rows.map((r) => (
                  <tr
                    key={r.id}
                    onClick={onRowClick ? () => onRowClick(r) : undefined}
                    onKeyDown={onRowClick ? (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onRowClick(r)) : undefined}
                    tabIndex={onRowClick ? 0 : undefined}
                    className={cn('border-b border-border/60 transition-colors last:border-0', onRowClick && 'cursor-pointer hover:bg-raised focus-visible:bg-raised focus-visible:outline-none', sel.has(r.id) && 'bg-primary-soft/50')}
                  >
                    {selectable && (
                      <td className="px-3">
                        <Checkbox
                          label={`Select row ${r.id}`}
                          checked={sel.has(r.id)}
                          onChange={(v) => {
                            const m = new Map(sel)
                            v ? m.set(r.id, r) : m.delete(r.id)
                            onSelectedChange?.(m)
                          }}
                        />
                      </td>
                    )}
                    {visible.map((c) => (
                      <td key={c.key} className={cn('px-3 whitespace-nowrap', compact ? 'h-9' : 'h-11', c.className)}>
                        {c.render(r)}
                      </td>
                    ))}
                  </tr>
                ))}
          </tbody>
        </table>
        {error ? <ErrorState error={error} onRetry={onRetry} /> : !isLoading && data && rows.length === 0 ? <Empty title={emptyTitle} description={emptyDescription} /> : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2 text-xs text-muted">
        <span aria-live="polite">{total ? `${fmtNum(from)}–${fmtNum(to)} of ${fmtNum(total)}` : isLoading ? 'Loading…' : '0 results'}</span>
        <div className="flex items-center gap-2">
          <Select aria-label="Rows per page" value={state.pageSize} onChange={(e) => state.set({ size: e.target.value })} className="h-7 w-auto text-xs">
            {[25, 50, 100].map((n) => (
              <option key={n} value={n}>
                {n} / page
              </option>
            ))}
          </Select>
          <Button size="icon" variant="ghost" className="size-7" aria-label="Previous page" disabled={state.page <= 1} onClick={() => state.set({ page: state.page - 1 }, false)}>
            <ChevronLeft className="size-4" />
          </Button>
          <span className="font-mono tabular-nums">
            {state.page} / {pages}
          </span>
          <Button size="icon" variant="ghost" className="size-7" aria-label="Next page" disabled={state.page >= pages} onClick={() => state.set({ page: state.page + 1 }, false)}>
            <ChevronRight className="size-4" />
          </Button>
        </div>
      </div>
    </div>
  )
}
