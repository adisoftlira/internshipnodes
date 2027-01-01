import { Link } from 'react-router-dom'
import { Area, AreaChart, CartesianGrid, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ArrowRight, EyeOff, Settings2 } from 'lucide-react'
import { useState } from 'react'
import { getOverview } from '../api/client'
import { useApi } from '../lib/hooks'
import { useSession } from '../state/session'
import { Button, ErrorState, PageHeader, Panel, Segmented, Skeleton, Status, Toggle } from '../components/ui'
import { axisProps, C, ChartTooltip, DataSource, Metric } from '../components/charts'
import { Forbidden } from '../components/shell'
import { ago, cn, fmtDate, fmtNum } from '../lib/utils'

const WIDGETS = [
  { id: 'decisions', label: 'Pending decisions' },
  { id: 'trend', label: 'Registrations & applications trend' },
  { id: 'health', label: 'System health' },
  { id: 'events', label: 'Recent critical events' },
] as const

export default function Dashboard() {
  const { can, ws, update, admin } = useSession()
  const range = ws.prefs.dashboardRange
  const days = Number(range)
  const { data, error, isLoading, mutate } = useApi(['overview', days], () => getOverview(days))
  const [customise, setCustomise] = useState(false)
  if (!can('analytics.read')) return <Forbidden />
  const hidden = ws.prefs.hiddenWidgets
  const show = (id: string) => !hidden.includes(id)
  const setRange = (r: '7' | '30' | '90') => update((w) => ({ ...w, prefs: { ...w.prefs, dashboardRange: r } }))

  const p = data?.pending
  const decisions = p
    ? [
        { label: 'Host & institution verifications', n: p.verifications, href: '/admin/organisations?status=pending', tone: 'warning' },
        { label: 'Placement requests awaiting review', n: p.placementRequests, href: '/admin/placement-requests?status=submitted,under_review', tone: 'warning' },
        { label: 'Academic integrity holds', n: p.integrityHolds, href: '/admin/services?integrity=1', tone: 'negative' },
        { label: 'Support cases past SLA', n: p.slaBreaches, href: '/admin/support?sla=breached', tone: 'negative' },
        { label: 'Urgent open cases', n: p.urgentCases, href: '/admin/support?priority=urgent', tone: 'negative' },
        { label: 'Approvals needing a second approver', n: p.approvals, href: '/admin/access?tab=approvals', tone: 'warning' },
        { label: 'Flagged applications', n: p.flaggedApplications, href: '/admin/applications?flagged=1', tone: 'warning' },
        { label: 'Placements expiring within 7 days', n: p.expiringSoon, href: '/admin/placements?status=published&sort=expiresAt&dir=asc', tone: 'neutral' },
        { label: 'Failed notifications', n: p.failedMessages, href: '/admin/communications?status=failed', tone: 'warning' },
        { label: 'New academic service requests', n: p.servicesNew, href: '/admin/services?status=new', tone: 'neutral' },
      ].sort((a, b) => b.n - a.n)
    : []

  return (
    <>
      <PageHeader
        title={`Good ${new Date().getHours() < 12 ? 'morning' : 'afternoon'}, ${admin.name.split(' ')[0]}`}
        description="Live operational state of the platform. Every figure links to the records behind it."
        actions={
          <>
            <Segmented
              label="Date range"
              value={range}
              onChange={setRange}
              options={[
                { id: '7', label: '7 days' },
                { id: '30', label: '30 days' },
                { id: '90', label: '90 days' },
              ]}
            />
            <Button variant="outline" onClick={() => setCustomise((v) => !v)} aria-expanded={customise}>
              <Settings2 className="size-3.5" /> Customise
            </Button>
          </>
        }
      />
      {customise && (
        <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg border border-border bg-surface px-4 py-3 animate-fade">
          <span className="text-xs text-muted">Visible widgets (only affects your view):</span>
          {WIDGETS.map((w) => (
            <label key={w.id} className="flex items-center gap-2 text-[13px]">
              <Toggle label={w.label} checked={show(w.id)} onChange={(v) => update((ws) => ({ ...ws, prefs: { ...ws.prefs, hiddenWidgets: v ? ws.prefs.hiddenWidgets.filter((x) => x !== w.id) : [...ws.prefs.hiddenWidgets, w.id] } }))} />
              {w.label}
            </label>
          ))}
        </div>
      )}

      {error ? (
        <Panel>
          <ErrorState error={error} onRetry={() => mutate()} />
        </Panel>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-3 xl:grid-cols-6">
            <Metric label="Registered users" value={data?.totals.users} href="/admin/users" loading={isLoading} sub={data && <span>{fmtNum(data.totals.students)} students</span>} />
            <Metric label={`Active users · ${range}d`} value={data?.activeUsers.current} current={data?.activeUsers.current} previous={data?.activeUsers.previous} href={`/admin/users?active=${range}`} loading={isLoading} />
            <Metric label={`New registrations · ${range}d`} value={data?.registrations.current} current={data?.registrations.current} previous={data?.registrations.previous} href={`/admin/users?since=${range}&sort=createdAt`} loading={isLoading} />
            <Metric label="Host organisations" value={data?.totals.hosts} href="/admin/organisations" loading={isLoading} sub={data && <span>{fmtNum(data.totals.institutions)} institutions</span>} />
            <Metric label="Active placements" value={data?.totals.activePlacements} href="/admin/placements?status=published" loading={isLoading} />
            <Metric label={`Applications · ${range}d`} value={data?.applications.current} current={data?.applications.current} previous={data?.applications.previous} href={`/admin/applications?since=${range}`} loading={isLoading} />
          </div>

          <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
            {show('trend') && (
              <Panel
                title="Registrations and applications"
                description={`Per ${days <= 30 ? 'day' : 'week'}. Dashed line is the previous ${range}-day period.`}
                action={
                  <Link to="/admin/analytics" className="flex items-center gap-1 text-xs text-muted hover:text-foreground">
                    Analytics <ArrowRight className="size-3" />
                  </Link>
                }
              >
                <div className="h-72 px-2 pt-4">
                  {isLoading && !data ? (
                    <Skeleton className="mx-2 h-64" />
                  ) : (
                    <ResponsiveContainer>
                      <AreaChart data={data?.trend} margin={{ left: 0, right: 12, top: 4 }}>
                        <defs>
                          <linearGradient id="gReg" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor={C.primary} stopOpacity={0.25} />
                            <stop offset="100%" stopColor={C.primary} stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid stroke={C.grid} vertical={false} />
                        <XAxis dataKey="date" {...axisProps} tickFormatter={(d) => fmtDate(d).slice(0, 6)} minTickGap={24} />
                        <YAxis {...axisProps} width={36} />
                        <Tooltip content={<ChartTooltip format={(l) => fmtDate(l)} />} cursor={{ stroke: C.muted }} />
                        <Area type="monotone" dataKey="registrations" name="Registrations" stroke={C.primary} strokeWidth={1.75} fill="url(#gReg)" />
                        <Line type="monotone" dataKey="prevRegistrations" name="Registrations (prev.)" stroke={C.primary} strokeDasharray="4 4" strokeOpacity={0.5} dot={false} />
                        <Area type="monotone" dataKey="applications" name="Applications" stroke={C.accent} strokeWidth={1.5} fill="transparent" />
                      </AreaChart>
                    </ResponsiveContainer>
                  )}
                </div>
                <DataSource>Source: users.createdAt, applications.submittedAt · measured</DataSource>
              </Panel>
            )}

            {show('decisions') && (
              <Panel title="Pending decisions" description="Sorted by volume. Click to open the filtered queue.">
                {isLoading && !data ? (
                  <div className="flex flex-col gap-3 p-4">
                    {Array.from({ length: 6 }, (_, i) => (
                      <Skeleton key={i} className="h-5" />
                    ))}
                  </div>
                ) : (
                  <ul className="flex flex-col py-1">
                    {decisions.map((d) => (
                      <li key={d.label}>
                        <Link to={d.href} className={cn('group flex h-9 items-center gap-3 px-4 transition-colors hover:bg-raised', d.n === 0 && 'opacity-50')}>
                          <span className={cn('size-1.5 shrink-0 rounded-full', d.n === 0 ? 'bg-border-strong' : d.tone === 'negative' ? 'bg-danger' : d.tone === 'warning' ? 'bg-accent' : 'bg-muted')} aria-hidden />
                          <span className="flex-1 truncate text-[13px]">{d.label}</span>
                          <span className="font-mono text-[13px] tabular-nums">{fmtNum(d.n)}</span>
                          <ArrowRight className="size-3 text-subtle opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            )}
          </div>

          <div className="grid gap-4 xl:grid-cols-[380px_1fr]">
            {show('health') && (
              <Panel
                title="System health"
                action={
                  <Link to="/admin/health" className="flex items-center gap-1 text-xs text-muted hover:text-foreground">
                    Details <ArrowRight className="size-3" />
                  </Link>
                }
              >
                <ul className="flex flex-col py-1">
                  {(data?.health ?? []).map((h) => (
                    <li key={h.id}>
                      <Link to={`/admin/health?open=${h.id}`} className="flex h-9 items-center justify-between gap-3 px-4 hover:bg-raised">
                        <span className="truncate text-[13px]">{h.name}</span>
                        <Status value={h.status} />
                      </Link>
                    </li>
                  ))}
                  {isLoading && !data && <Skeleton className="m-4 h-40" />}
                </ul>
              </Panel>
            )}
            {show('events') && (
              <Panel
                title="Recent critical and warning events"
                action={
                  <Link to="/admin/audit?severity=critical,warning" className="flex items-center gap-1 text-xs text-muted hover:text-foreground">
                    Audit log <ArrowRight className="size-3" />
                  </Link>
                }
              >
                {data?.critical.length === 0 ? (
                  <p className="px-4 py-8 text-center text-[13px] text-muted">No warning or critical events.</p>
                ) : (
                  <ul className="flex flex-col divide-y divide-border/60">
                    {(data?.critical ?? []).map((e) => (
                      <li key={e.id}>
                        <Link to={`/admin/audit?open=${e.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-raised">
                          <Status value={e.severity} />
                          <span className="min-w-0 flex-1 truncate text-[13px]">{e.summary}</span>
                          <span className="hidden truncate text-xs text-muted md:inline">{e.actorName}</span>
                          <span className="shrink-0 font-mono text-[11px] text-subtle">{ago(e.at)}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            )}
          </div>
          {hidden.length > 0 && (
            <p className="flex items-center gap-1.5 text-xs text-subtle">
              <EyeOff className="size-3" /> {hidden.length} widget{hidden.length > 1 ? 's' : ''} hidden in your view.
            </p>
          )}
        </div>
      )}
    </>
  )
}
