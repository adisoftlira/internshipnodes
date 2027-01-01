import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'
import { format, formatDistanceToNowStrict } from 'date-fns'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export const fmtNum = (n: number) => new Intl.NumberFormat('en-GB').format(n)

export const fmtCompact = (n: number) =>
  new Intl.NumberFormat('en-GB', { notation: 'compact', maximumFractionDigits: 1 }).format(n)

export const fmtPct = (n: number, digits = 1) => `${(n * 100).toFixed(digits)}%`

export const fmtDate = (iso: string | number | Date) => format(new Date(iso), 'd MMM yyyy')

export const fmtDateTime = (iso: string | number | Date) => format(new Date(iso), 'd MMM yyyy, HH:mm')

export const fmtTime = (iso: string | number | Date) => format(new Date(iso), 'HH:mm:ss')

export const ago = (iso: string | number | Date) => `${formatDistanceToNowStrict(new Date(iso))} ago`

export const labelize = (s: string) =>
  s.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())

export const initials = (name: string) =>
  name
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()

export function delta(current: number, previous: number) {
  if (previous === 0) return current === 0 ? 0 : null
  return (current - previous) / previous
}

export function downloadFile(name: string, content: string, type = 'text/csv') {
  const blob = new Blob([content], { type })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}

export function toCsv(rows: Record<string, unknown>[], fields: string[]) {
  const esc = (v: unknown) => {
    const s = v == null ? '' : String(v)
    // Neutralise spreadsheet formula injection and escape quotes.
    const safe = /^[=+\-@]/.test(s) ? `'${s}` : s
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
  }
  return [fields.join(','), ...rows.map((r) => fields.map((f) => esc(r[f])).join(','))].join('\n')
}
