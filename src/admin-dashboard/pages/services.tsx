import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ShieldAlert } from 'lucide-react'
import { getService, listAdmins, listServices, postServiceMessage, serviceCounts, serviceTransitions, updateService } from '../api/client'
import type { ServiceRequest, ServiceStatus } from '../api/types'
import { can as roleCan } from '../api/permissions'
import { useAction, useApi, useTableState } from '../lib/hooks'
import { useSession } from '../state/session'
import { DataTable, type Column } from '../components/data-table'
import { Button, Drawer, KV, Mono, PageHeader, Select, Skeleton, Status } from '../components/ui'
import { ConfirmAction, PermissionNote } from '../components/confirm'
import { Thread } from '../components/thread'
import { Forbidden } from '../components/shell'
import { ago, cn, fmtDate, fmtNum, labelize } from '../lib/utils'

const STATUSES: ServiceStatus[] = ['new', 'under_review', 'awaiting_info', 'in_progress', 'completed', 'rejected', 'cancelled']
const CATS = ['coursework', 'research_proposal', 'dissertation', 'internship_report'] as const

export default function Services() {
  const { can } = useSession()
  const t = useTableState({ sort: 'deadline', dir: 'asc' })
  const filters = { status: t.get('status'), category: t.get('category'), integrityAcknowledged: t.get('integrity') === '1' ? 'false' : undefined, assigneeId: t.get('assigneeId') }
  const { data, isLoading, error, mutate } = useApi(['svc', t.page, t.pageSize, t.sort, t.search, filters], () => listServices({ page: t.page, pageSize: t.pageSize, sort: t.sort, search: t.search, filters }))
  const { data: counts } = useApi(['svc-counts'], serviceCounts)
  if (!can('services.read')) return <Forbidden />

  const columns: Column<ServiceRequest>[] = [
    {
      key: 'topic',
      label: 'Request',
      sortable: true,
      required: true,
      render: (s) => (
        <div className="flex min-w-0 max-w-96 flex-col">
          <span className="flex items-center gap-1.5 truncate font-medium">
            {!s.integrityAcknowledged && <ShieldAlert className="size-3.5 shrink-0 text-danger" aria-label="Integrity hold" />}
            {s.topic}
          </span>
          <span className="truncate text-xs text-muted">{s.studentName}</span>
        </div>
      ),
    },
    { key: 'category', label: 'Service', sortable: true, render: (s) => <span className="text-muted">{labelize(s.category)}</span> },
    { key: 'status', label: 'Status', sortable: true, render: (s) => <Status value={s.status} /> },
    { key: 'assigneeName', label: 'Assignee', sortable: true, render: (s) => <span className={s.assigneeName ? '' : 'text-subtle'}>{s.assigneeName ?? 'Unassigned'}</span> },
    {
      key: 'deadline',
      label: 'Deadline',
      sortable: true,
      render: (s) => {
        const overdue = !['completed', 'rejected', 'cancelled'].includes(s.status) && new Date(s.deadline).getTime() < Date.now()
        return <Mono className={cn(overdue && 'text-danger')}>{fmtDate(s.deadline)}{overdue && ' · overdue'}</Mono>
      },
    },
    { key: 'updatedAt', label: 'Updated', sortable: true, render: (s) => <Mono>{ago(s.updatedAt)}</Mono>, defaultHidden: true },
  ]

  return (
    <>
      <PageHeader title="Academic & career services" description="Guidance-only support for coursework, research proposals, dissertations and internship reports." />
      <div className="mb-4 flex gap-3 rounded-lg border border-border bg-surface px-4 py-3 text-xs text-muted">
        <ShieldAlert className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <p className="text-pretty">
          <span className="font-medium text-foreground">Academic integrity safeguard.</span> Staff provide feedback, skills coaching and structure only. Requests that ask for assessed work to be written, data to be fabricated or authorship to be misrepresented are placed on hold and cannot move to in-progress until reviewed. <Link to="/admin/content" className="text-primary hover:underline">Read the policy</Link>.
        </p>
      </div>
      <div className="mb-4 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border md:grid-cols-4 xl:grid-cols-7">
        {STATUSES.map((s) => (
          <button key={s} onClick={() => t.set({ status: s })} className={cn('flex flex-col gap-1 bg-surface px-3 py-2.5 text-left hover:bg-raised', t.get('status') === s && 'bg-raised')}>
            <span className="text-xs text-muted">{labelize(s)}</span>
            <span className="font-mono text-lg">{fmtNum(counts?.byStatus[s] ?? 0)}</span>
          </button>
        ))}
      </div>
      <DataTable
        id="services"
        columns={columns}
        data={data}
        isLoading={isLoading}
        error={error}
        onRetry={() => mutate()}
        state={t}
        searchPlaceholder="Topic, student or ID"
        filters={[
          { key: 'status', label: 'Status', options: STATUSES.map((s) => ({ value: s, label: labelize(s) })) },
          { key: 'category', label: 'Service', options: CATS.map((c) => ({ value: c, label: `${labelize(c)} (${counts?.byCategory[c] ?? 0})` })) },
          { key: 'integrity', label: 'Integrity', options: [{ value: '1', label: 'On hold' }] },
        ]}
        onRowClick={(s) => t.set({ open: s.id }, false)}
      />
      <ServiceDrawer id={t.get('open')} onClose={() => t.set({ open: undefined }, false)} />
    </>
  )
}

function ServiceDrawer({ id, onClose }: { id?: string; onClose: () => void }) {
  const { can } = useSession()
  const { data: s, isLoading } = useApi(id ? ['svc-d', id] : null, () => getService(id!))
  const [target, setTarget] = useState<ServiceStatus | null>(null)
  const [ack, setAck] = useState(false)
  const upd = useAction((change: Parameters<typeof updateService>[2], reason?: string) => updateService(s!.id, s!.version, change, reason), {
    success: 'Request updated',
    onSuccess: () => {
      setTarget(null)
      setAck(false)
    },
  })
  const post = useAction((kind: 'public' | 'internal', body: string) => postServiceMessage(s!.id, kind, body), { success: () => 'Message added' })
  const manage = can('services.manage')
  const { data: admins } = useApi(manage ? ['admins'] : null, () => listAdmins())
  const assignable = (admins ?? []).filter((a) => a.status === 'active' && roleCan(a.role, 'services.manage'))
  const needsReason = (st: ServiceStatus) => st === 'rejected' || st === 'cancelled'

  return (
    <Drawer
      open={!!id}
      onClose={onClose}
      width="lg"
      title={s?.topic ?? 'Loading…'}
      subtitle={
        s && (
          <>
            <Status value={s.status} />
            <span>{labelize(s.category)}</span>
            <Mono>{s.id}</Mono>
          </>
        )
      }
    >
      {isLoading || !s ? (
        <Skeleton className="m-5 h-80" />
      ) : (
        <div className="grid flex-1 gap-0 lg:grid-cols-[1fr_280px]">
          <div className="flex min-h-0 flex-col border-border lg:border-r">
            {s.integrityFlag && !s.integrityAcknowledged && (
              <div className="m-5 mb-0 flex flex-col gap-2 rounded-md border border-danger/30 bg-danger-soft px-3 py-2.5 text-xs text-danger">
                <p className="flex items-center gap-1.5 font-medium">
                  <ShieldAlert className="size-3.5" /> Academic integrity hold
                </p>
                <p className="text-pretty">{s.integrityFlag}</p>
                {manage && (
                  <Button size="sm" variant="outline" className="self-start" onClick={() => setAck(true)}>
                    Record integrity review
                  </Button>
                )}
              </div>
            )}
            <Thread thread={s.thread} canPost={manage} pending={post.pending} onPost={(k, b) => post.run(k, b)} />
          </div>
          <div className="flex flex-col gap-5 p-5">
            <KV
              className="grid-cols-[90px_1fr]"
              items={[
                ['Student', <Link key="s" to={`/admin/users/${s.studentId}`} className="text-primary hover:underline">{s.studentName}</Link>],
                ['Deadline', fmtDate(s.deadline)],
                ['Created', fmtDate(s.createdAt)],
                ['Integrity', s.integrityAcknowledged ? 'Acknowledged' : 'On hold'],
              ]}
            />
            {manage ? (
              <>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="svc-assign" className="text-xs font-medium text-muted">
                    Assignee
                  </label>
                  <Select id="svc-assign" value={s.assigneeId ?? ''} disabled={upd.pending} onChange={(e) => e.target.value && upd.run({ assigneeId: e.target.value })}>
                    <option value="" disabled>
                      Unassigned
                    </option>
                    {assignable.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-muted">Move to</span>
                  {serviceTransitions(s.status).length === 0 ? (
                    <p className="text-xs text-subtle">This request is closed.</p>
                  ) : (
                    serviceTransitions(s.status).map((st) => (
                      <Button key={st} variant={st === 'completed' || st === 'in_progress' ? 'primary' : 'outline'} className={cn('justify-start', needsReason(st) && 'text-danger')} disabled={st === 'in_progress' && !s.integrityAcknowledged} onClick={() => (needsReason(st) ? setTarget(st) : upd.run({ status: st }))} loading={upd.pending && !needsReason(st)}>
                        {labelize(st)}
                      </Button>
                    ))
                  )}
                </div>
              </>
            ) : (
              <PermissionNote>Managing service requests requires services.manage.</PermissionNote>
            )}
          </div>
        </div>
      )}
      {target && <ConfirmAction open onClose={() => setTarget(null)} title={`Mark as ${labelize(target)}`} description="The student is notified with your reason." confirmLabel="Confirm" danger pending={upd.pending} onConfirm={(r) => upd.run({ status: target }, r)} />}
      <ConfirmAction open={ack} onClose={() => setAck(false)} title="Record academic integrity review" description="Confirm the scope has been agreed as guidance only (no drafting of assessed work, no fabricated data). Your note is added to the internal thread." confirmLabel="Lift hold" minReason={15} pending={upd.pending} onConfirm={(r) => upd.run({ acknowledgeIntegrity: true }, r)} />
    </Drawer>
  )
}
