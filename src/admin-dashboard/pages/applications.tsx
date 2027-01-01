import { useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, FileLock2 } from 'lucide-react'
import { applicationSummary, clearApplicationFlags, getApplication, listApplications, openApplicationDocument } from '../api/client'
import type { Application, ApplicationStatus } from '../api/types'
import { useAction, useApi, useTableState } from '../lib/hooks'
import { useSession } from '../state/session'
import { DataTable, type Column } from '../components/data-table'
import { Button, Drawer, KV, Mono, PageHeader, Panel, Skeleton, Status, Tag, Timeline } from '../components/ui'
import { ConfirmAction, PermissionNote } from '../components/confirm'
import { Forbidden } from '../components/shell'
import { ago, cn, fmtDate, fmtNum, labelize } from '../lib/utils'
import { toast } from '../lib/toast'

const STATUSES: ApplicationStatus[] = ['submitted', 'screening', 'shortlisted', 'interview', 'offered', 'accepted', 'rejected', 'withdrawn']

export default function Applications() {
  const { can } = useSession()
  const t = useTableState({ sort: 'submittedAt' })
  const flaggedOnly = t.get('flagged') === '1'
  const filters = { status: t.get('status'), since: t.get('since') }
  const { data, isLoading, error, mutate } = useApi(['apps', t.page, t.pageSize, t.sort, t.search, filters, flaggedOnly], () => listApplications({ page: t.page, pageSize: t.pageSize, sort: t.sort, search: t.search, filters, flaggedOnly }))
  const { data: summary } = useApi(['app-summary'], applicationSummary)
  if (!can('applications.read')) return <Forbidden />

  const columns: Column<Application>[] = [
    {
      key: 'studentName',
      label: 'Student',
      sortable: true,
      required: true,
      render: (a) => (
        <span className="flex items-center gap-1.5 font-medium">
          {a.flags.length > 0 && <AlertTriangle className="size-3.5 text-accent" aria-label="Flagged" />}
          {a.studentName}
        </span>
      ),
    },
    {
      key: 'placementTitle',
      label: 'Placement',
      sortable: true,
      render: (a) => (
        <div className="flex min-w-0 max-w-72 flex-col">
          <span className="truncate">{a.placementTitle}</span>
          <span className="truncate text-xs text-muted">{a.organisationName}</span>
        </div>
      ),
    },
    { key: 'status', label: 'Stage', sortable: true, render: (a) => <Status value={a.status} /> },
    { key: 'matchScore', label: 'Match', sortable: true, className: 'text-right', render: (a) => <span className={cn('font-mono', a.matchScore < 40 ? 'text-subtle' : a.matchScore > 80 ? 'text-primary' : '')}>{a.matchScore}</span> },
    { key: 'submittedAt', label: 'Submitted', sortable: true, render: (a) => <Mono>{fmtDate(a.submittedAt)}</Mono> },
    { key: 'updatedAt', label: 'Updated', sortable: true, render: (a) => <Mono>{ago(a.updatedAt)}</Mono>, defaultHidden: true },
  ]
  const byStatus = summary?.byStatus ?? {}
  const total = Object.values(byStatus).reduce((s, n) => s + n, 0)

  return (
    <>
      <PageHeader title="Applications & student activity" description="Application progress, matching and unusual activity. Student documents require an explicit, audited reason to open." />
      <div className="mb-4 grid gap-4 lg:grid-cols-[1fr_380px]">
        <Panel title="Pipeline" description={`${fmtNum(total)} applications across all stages`} bodyClassName="p-4">
          <div className="flex h-8 overflow-hidden rounded-md" role="img" aria-label="Applications by stage">
            {STATUSES.map((s) => {
              const n = byStatus[s] ?? 0
              if (!n) return null
              return (
                <button key={s} title={`${labelize(s)}: ${n}`} onClick={() => t.set({ status: s })} className={cn('h-full border-r border-background transition-opacity hover:opacity-80', `w-pct-${Math.round((n / total) * 100)}`, s === 'rejected' ? 'bg-danger/70' : s === 'withdrawn' ? 'bg-border-strong' : s === 'accepted' || s === 'offered' ? 'bg-primary' : 'bg-primary/40')} />
              )
            })}
          </div>
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5">
            {STATUSES.map((s) => (
              <button key={s} onClick={() => t.set({ status: s })} className="flex items-center gap-1.5 text-xs text-muted hover:text-foreground">
                {labelize(s)} <span className="font-mono text-foreground">{fmtNum(byStatus[s] ?? 0)}</span>
              </button>
            ))}
          </div>
        </Panel>
        <Panel title="Unusual activity" description="≥10 applications by one student in 24h">
          {!summary ? (
            <Skeleton className="m-4 h-20" />
          ) : summary.anomalies.length === 0 ? (
            <p className="px-4 py-6 text-center text-xs text-muted">No unusual activity detected.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border/60">
              {summary.anomalies.map((a) => (
                <li key={a.studentId} className="flex items-center gap-3 px-4 py-2">
                  <Link to={`/admin/users/${a.studentId}`} className="min-w-0 flex-1 truncate text-[13px] hover:underline">
                    {a.studentName}
                  </Link>
                  <Tag tone="warning">{a.n} in 24h</Tag>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
      <DataTable
        id="applications"
        columns={columns}
        data={data}
        isLoading={isLoading}
        error={error}
        onRetry={() => mutate()}
        state={t}
        searchPlaceholder="Student, placement or ID"
        filters={[
          { key: 'status', label: 'Stage', options: STATUSES.map((s) => ({ value: s, label: labelize(s) })) },
          { key: 'since', label: 'Submitted', options: [{ value: '1', label: 'Last 24h' }, { value: '7', label: 'Last 7 days' }, { value: '30', label: 'Last 30 days' }, { value: '90', label: 'Last 90 days' }] },
          { key: 'flagged', label: 'Flags', options: [{ value: '1', label: 'Flagged only' }] },
        ]}
        onRowClick={(a) => t.set({ open: a.id }, false)}
      />
      <ApplicationDrawer id={t.get('open')} onClose={() => t.set({ open: undefined }, false)} />
    </>
  )
}

function ApplicationDrawer({ id, onClose }: { id?: string; onClose: () => void }) {
  const { can } = useSession()
  const { data: a, isLoading } = useApi(id ? ['app', id] : null, () => getApplication(id!))
  const [docOpen, setDocOpen] = useState(false)
  const [clear, setClear] = useState(false)
  const doc = useAction((reason: string) => openApplicationDocument(a!.id, reason), {
    onSuccess: (r) => {
      setDocOpen(false)
      toast.success('Access granted and logged', { description: `${r.name} · signed link valid for ${r.expiresInSeconds}s (requires document storage integration)` })
    },
  })
  const clr = useAction((reason: string) => clearApplicationFlags(a!.id, reason), { success: 'Flags cleared', onSuccess: () => setClear(false) })
  return (
    <Drawer
      open={!!id}
      onClose={onClose}
      title={a ? `${a.studentName} → ${a.placementTitle}` : 'Loading…'}
      subtitle={
        a && (
          <>
            <Status value={a.status} />
            <Mono>{a.id}</Mono>
          </>
        )
      }
      actions={
        a && (
          <>
            {a.flags.length > 0 && can('users.manage') && (
              <Button variant="outline" onClick={() => setClear(true)}>
                Clear flags
              </Button>
            )}
            {can('applications.documents') ? (
              <Button variant="secondary" onClick={() => setDocOpen(true)}>
                <FileLock2 className="size-3.5" /> Open CV
              </Button>
            ) : (
              <PermissionNote>Student documents require applications.documents.</PermissionNote>
            )}
          </>
        )
      }
    >
      {isLoading || !a ? (
        <Skeleton className="m-5 h-72" />
      ) : (
        <div className="flex flex-col gap-6 p-5">
          {a.flags.length > 0 && (
            <div className="flex flex-col gap-1 rounded-md border border-accent/30 bg-accent-soft px-3 py-2.5 text-xs text-accent">
              {a.flags.map((f) => (
                <span key={f} className="flex items-center gap-1.5">
                  <AlertTriangle className="size-3" /> {f}
                </span>
              ))}
            </div>
          )}
          <KV
            items={[
              ['Student', <Link key="s" to={`/admin/users/${a.studentId}`} className="text-primary hover:underline">{a.studentName}</Link>],
              ['Placement', <Link key="p" to={`/admin/placements?open=${a.placementId}`} className="text-primary hover:underline">{a.placementTitle}</Link>],
              ['Organisation', a.organisationName],
              ['Match score', `${a.matchScore} / 100`],
              ['Submitted', fmtDate(a.submittedAt)],
              ['Last update', ago(a.updatedAt)],
            ]}
          />
          <div>
            <h3 className="mb-3 text-xs font-medium text-muted">Progress</h3>
            <Timeline events={a.history} />
          </div>
        </div>
      )}
      <ConfirmAction open={docOpen} onClose={() => setDocOpen(false)} title="Open student document" description="Access to student documents is restricted. Your reason and identity are logged and visible to security reviewers." confirmLabel="Open document" pending={doc.pending} onConfirm={(r) => doc.run(r)} />
      <ConfirmAction open={clear} onClose={() => setClear(false)} title="Clear activity flags" description="Use only after confirming the activity is legitimate." confirmLabel="Clear flags" pending={clr.pending} onConfirm={(r) => clr.run(r)} />
    </Drawer>
  )
}
