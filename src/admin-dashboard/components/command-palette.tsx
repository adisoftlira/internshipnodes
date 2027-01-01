import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Briefcase, Building2, CornerDownLeft, FileText, GraduationCap, LifeBuoy, Loader2, School, Search, ShieldCheck, User, Zap } from 'lucide-react'
import { NAV_FLAT } from '../nav'
import { globalSearch, type SearchHit } from '../api/client'
import { useSession } from '../state/session'
import type { Permission } from '../api/permissions'
import { cn } from '../lib/utils'
import { Kbd } from './ui'

const HIT_ICON: Record<SearchHit['type'], typeof User> = { user: User, organisation: Building2, institution: School, placement: Briefcase, application: FileText, service: GraduationCap, case: LifeBuoy, audit: ShieldCheck }

const COMMANDS: { label: string; href: string; perm: Permission; keywords: string }[] = [
  { label: 'Review pending host verifications', href: '/admin/organisations?status=pending', perm: 'entities.verify', keywords: 'approve verify queue' },
  { label: 'Review pending institution verifications', href: '/admin/institutions?status=pending', perm: 'entities.verify', keywords: 'approve verify university' },
  { label: 'Open placement request queue', href: '/admin/placement-requests?status=submitted', perm: 'placements.review', keywords: 'review approve convert' },
  { label: 'Show flagged applications', href: '/admin/applications?flagged=1', perm: 'applications.read', keywords: 'unusual suspicious anomaly' },
  { label: 'Show academic integrity holds', href: '/admin/services?integrity=1', perm: 'services.read', keywords: 'integrity hold' },
  { label: 'Show urgent support cases', href: '/admin/support?priority=urgent', perm: 'support.read', keywords: 'escalate sla' },
  { label: 'Retry failed notifications', href: '/admin/communications?status=failed', perm: 'comms.send', keywords: 'resend email delivery' },
  { label: 'Create a campaign', href: '/admin/communications?tab=campaigns&new=1', perm: 'comms.send', keywords: 'announce email broadcast' },
  { label: 'Import users from CSV', href: '/admin/data?tab=imports', perm: 'data.manage', keywords: 'upload bulk' },
  { label: 'Resolve duplicate records', href: '/admin/data?tab=duplicates', perm: 'data.manage', keywords: 'merge dedupe' },
  { label: 'Build a report', href: '/admin/reports', perm: 'reports.export', keywords: 'export csv' },
  { label: 'Review approvals awaiting second approver', href: '/admin/access?tab=approvals', perm: 'access.read', keywords: 'four eyes role' },
  { label: 'Verify audit log integrity', href: '/admin/audit?verify=1', perm: 'audit.read', keywords: 'hash chain tamper' },
]

type Item = { id: string; label: string; sub?: string; href: string; icon: typeof User; section: string }

export function CommandPalette({ open, onClose, onNavigate }: { open: boolean; onClose: () => void; onNavigate: (href: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const { can, ws } = useSession()
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<SearchHit[]>([])
  const [loading, setLoading] = useState(false)
  const [active, setActive] = useState(0)

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) {
      d.showModal()
      setQ('')
      setHits([])
      setActive(0)
      setTimeout(() => inputRef.current?.focus(), 0)
    }
    if (!open && d.open) d.close()
  }, [open])

  useEffect(() => {
    if (q.trim().length < 2) {
      setHits([])
      return
    }
    let cancelled = false
    setLoading(true)
    const t = setTimeout(async () => {
      const r = await globalSearch(q).catch(() => [])
      if (!cancelled) {
        setHits(r)
        setLoading(false)
        setActive(0)
      }
    }, 140)
    return () => {
      cancelled = true
      clearTimeout(t)
    }
  }, [q])

  const items = useMemo<Item[]>(() => {
    const term = q.trim().toLowerCase()
    const match = (s: string) => !term || s.toLowerCase().includes(term)
    const nav = NAV_FLAT.filter((n) => (!n.perm || can(n.perm)) && match(`${n.label} ${n.keywords ?? ''}`)).map((n) => ({ id: `nav-${n.href}`, label: n.label, sub: n.group, href: n.href, icon: n.icon, section: 'Go to' }))
    const cmds = COMMANDS.filter((c) => can(c.perm) && match(`${c.label} ${c.keywords}`)).map((c) => ({ id: `cmd-${c.href}`, label: c.label, href: c.href, icon: Zap, section: 'Actions' }))
    const recents = !term ? ws.recents.slice(0, 5).map((r) => ({ id: `rec-${r.href}`, label: r.label, sub: r.kind, href: r.href, icon: ArrowRight, section: 'Recently viewed' })) : []
    const records = hits.map((h) => ({ id: `hit-${h.type}-${h.id}`, label: h.title, sub: h.subtitle, href: h.href, icon: HIT_ICON[h.type], section: `Records · ${h.type}` }))
    return [...records, ...recents, ...cmds.slice(0, term ? 6 : 5), ...nav.slice(0, term ? 6 : 20)]
  }, [q, hits, can, ws.recents])

  const go = (i: Item | undefined) => {
    if (!i) return
    onClose()
    onNavigate(i.href)
  }

  let lastSection = ''
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => e.target === ref.current && onClose()}
      aria-label="Command palette"
      className="mx-auto mt-[12vh] w-[calc(100%-2rem)] max-w-xl rounded-lg border border-border-strong bg-raised p-0 text-foreground shadow-2xl backdrop:bg-background/70 open:animate-rise"
    >
      <div className="flex items-center gap-2 border-b border-border px-3">
        {loading ? <Loader2 className="size-4 animate-spin text-subtle" /> : <Search className="size-4 text-subtle" aria-hidden />}
        <input
          ref={inputRef}
          value={q}
          maxLength={120}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setActive((a) => Math.min(items.length - 1, a + 1))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setActive((a) => Math.max(0, a - 1))
            } else if (e.key === 'Enter') {
              e.preventDefault()
              go(items[active])
            }
          }}
          role="combobox"
          aria-expanded
          aria-controls="palette-list"
          aria-activedescendant={items[active]?.id}
          placeholder="Search users, organisations, placements, cases, audit events…"
          className="h-12 flex-1 bg-transparent text-[14px] placeholder:text-subtle focus:outline-none"
        />
        <Kbd>Esc</Kbd>
      </div>
      <ul id="palette-list" role="listbox" className="max-h-[55vh] overflow-y-auto p-1.5">
        {items.length === 0 && <li className="px-3 py-8 text-center text-[13px] text-muted">{q.length >= 2 && !loading ? 'No permitted records or commands match.' : 'Type at least 2 characters to search records.'}</li>}
        {items.map((it, idx) => {
          const header = it.section !== lastSection ? it.section : null
          lastSection = it.section
          return (
            <li key={it.id} role="presentation">
              {header && <p className="px-2.5 pt-2.5 pb-1 font-mono text-[10px] tracking-wider text-subtle uppercase">{header}</p>}
              <div
                id={it.id}
                role="option"
                aria-selected={idx === active}
                onMouseEnter={() => setActive(idx)}
                onClick={() => go(it)}
                className={cn('flex h-10 cursor-pointer items-center gap-3 rounded-md px-2.5', idx === active ? 'bg-overlay' : '')}
              >
                <it.icon className="size-4 shrink-0 text-muted" aria-hidden />
                <span className="truncate text-[13px]">{it.label}</span>
                {it.sub && <span className="truncate text-xs text-subtle">{it.sub}</span>}
                {idx === active && <CornerDownLeft className="ml-auto size-3.5 shrink-0 text-subtle" aria-hidden />}
              </div>
            </li>
          )
        })}
      </ul>
      <p className="border-t border-border px-3 py-2 text-[11px] text-subtle">Results are limited to records your role is permitted to view.</p>
    </dialog>
  )
}
