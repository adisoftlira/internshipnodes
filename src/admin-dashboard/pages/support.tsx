import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Lock, Paperclip } from 'lucide-react'
import { toast } from '../lib/toast'
import { getCase, listAdmins, listCases, openAttachment, postCaseMessage, updateCase } from '../api/client'
import type { CasePriority, CaseStatus, SupportCase } from '../api/types'
import { can as roleCan } from '../api/permissions'
import { useAction, useApi, useTableState } from '../lib/hooks'
import { useSession } from '../state/session'
import { DataTable, type Column } from '../components/data-table'
import { Button, Drawer, KV, Mono, PageHeader, Select, Skeleton, Status } from '../components/ui'
import { ConfirmAction, PermissionNote } from '../components/confirm'
import { Thread } from '../components/thread'
import { Forbidden } from '../components/shell'
import { ago, cn, fmtDateTime, fmtNum, labelize } from '../lib/utils'

const STATUSES: CaseStatus[] = ['open', 'in_progress', 'pending_user', 'escalated', 'resolved', 'closed']
const PRIORITIES: CasePriority[] = ['urgent', 'high', 'normal', 'low']
const CATS = ['account', 'placement', 'verification', 'complaint', 'technical', 'report']

function sla(c: SupportCase) {
  if (['resolved', 'closed'].includes(c.status)) return { label: 'Met or closed', cls: 'text-subtle' }
  const ms = new Date(c.slaDueAt).getTime() - Date.now()
  if (ms < 0) return { label: `Breached ${ago(c.slaDueAt)}`, cls: 'text-danger' }
  const h = Math.round(ms / 3_600_000)
  return { label: `${h}h left`, cls: h < 4 ? 'text-accent' : 'text-muted' }
}

export default function Support() {
  const { can, admin } = useSession()
  const t = useTableState({ sort: 'slaDueAt', dir: 'asc' })
  const filters = { status: t.get('status'), priority: t.get('priority'), category: t.get('category'), assigneeId: t.get('mine') === '1' ? admin.id : undefined }
  const { data, isLoading, error, mutate } = useApi(['cases', t.page, t.pageSize, t.sort, t.search, filters], () => listCases({ page: t.page, pageSize: t.pageSize, sort: t.sort, search: t.search, filters }))
  if (!can('support.read')) return <Forbidden />
  const columns: Column<SupportCase>[] = [
    {
      key: 'subject',
      label: 'Case',
      sortable: true,
      required: true,
      render: (c) => (
        <div className="flex min-w-0 max-w-96 flex-col">
          <span className="truncate font-medium">{c.subject}</span>
          <span className="truncate text-xs text-muted">
            {c.requesterName} · {labelize(c.category)}
          </span>
        </div>
      ),
    },
    { key: 'priority', label: 'Priority', sortable: true, render: (c) => <Status value={c.priority} /> },
    { key: 'status', label: 'Status', sortable: true, render: (c) => <Status value={c.status} /> },
    { key: 'assigneeName', label: 'Assignee', sortable: true, render: (c) => <span className={c.assigneeName ? '' : 'text-subtle'}>{c.assigneeName ?? 'Unassigned'}</span> },
    { key: 'slaDueAt', label: 'SLA', sortable: true, render: (c) => <Mono className={sla(c).cls}>{sla(c).label}</Mono> },
    { key: 'createdAt', label: 'Opened', sortable: true, render: (c) => <Mono>{ago(c.createdAt)}</Mono>, defaultHidden: true },
  ]
  return (
    <>
      <PageHeader title="Support cases" description="User reports, complaints, account issues and technical incidents. Internal notes are always visually separated from replies the user can see." />
      <DataTable
        id="cases"
        columns={columns}
        data={data}
        isLoading={isLoading}
        error={error}
        onRetry={() => mutate()}
        state={t}
        searchPlaceholder="Subject, requester or ID"
        filters={[
          { key: 'status', label: 'Status', options: STATUSES.map((s) => ({ value: s, label: labelize(s) })) },
          { key: 'priority', label: 'Priority', options: PRIORITIES.map((s) => ({ value: s, label: labelize(s) })) },
          { key: 'category', label: 'Category', options: CATS.map((s) => ({ value: s, label: labelize(s) })) },
          { key: 'mine', label: 'Assigned', options: [{ value: '1', label: 'To me' }] },
        ]}
        onRowClick={(c) => t.set({ open: c.id }, false)}
      />
      <CaseDrawer id={t.get('open')} onClose={() => t.set({ open: undefined }, false)} />
    </>
  )
}

function CaseDrawer({ id, onClose }: { id?: string; onClose: () => void }) {
  const { can } = useSession()
  const { data, isLoading } = useApi(id ? ['case', id] : null, () => getCase(id!))
  const c = data?.case
  const [reasonFor, setReasonFor] = useState<CaseStatus | null>(null)
  const upd = useAction((change: Parameters<typeof updateCase>[2], reason?: string) => updateCase(c!.id, c!.version, change, reason), { success: 'Case updated', onSuccess: () => setReasonFor(null) })
  const post = useAction((k: 'public' | 'internal', b: string) => postCaseMessage(c!.id, k, b), { success: 'Message added' })
  const att = useAction((attId: string) => openAttachment(c!.id, attId), { onSuccess: (r) => toast.success('Access logged', { description: `${r.name} · signed link valid ${r.expiresInSeconds}s (requires storage integration)` }) })
  const manage = can('support.manage')
  const { data: admins } = useApi(manage ? ['admins'] : null, () => listAdmins())
  const assignable = (admins ?? []).filter((a) => a.status === 'active' && roleCan(a.role, 'support.manage'))
  const setStatus = (s: CaseStatus) => (s === 'escalated' || s === 'closed' ? setReasonFor(s) : upd.run({ status: s }))

  return (
    <Drawer
      open={!!id}
      onClose={onClose}
      width="lg"
      title={c?.subject ?? 'Loading…'}
      subtitle={
        c && (
          <>
            <Status value={c.status} />
            <Status value={c.priority} />
            <Mono>{c.id}</Mono>
          </>
        )
      }
    >
      {isLoading || !c ? (
        <Skeleton className="m-5 h-80" />
      ) : (
        <div className="grid flex-1 lg:grid-cols-[1fr_280px]">
          <div className="flex min-h-0 flex-col border-border lg:border-r">
            <Thread thread={c.thread} canPost={manage} pending={post.pending} onPost={(k, b) => post.run(k, b)} />
          </div>
          <div className="flex flex-col gap-5 p-5">
            <KV
              className="grid-cols-[90px_1fr]"
              items={[
                ['Requester', <Link key="r" to={`/admin/users/${c.requesterId}`} className="text-primary hover:underline">{c.requesterName}</Link>],
                ['Account', data?.requester ? <Status key="s" value={data.requester.status} /> : null],
                ['Category', labelize(c.category)],
                ['Opened', fmtDateTime(c.createdAt)],
                ['SLA', <span key="sla" className={sla(c).cls}>{sla(c).label}</span>],
              ]}
            />
            {c.attachments.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-muted">Attachments</span>
                {c.attachments.map((a) => (
                  <button key={a.id} onClick={() => att.run(a.id)} disabled={att.pending} className="flex items-center gap-2 rounded-md border border-border px-2.5 py-1.5 text-left text-xs hover:bg-raised">
                    {a.restricted ? <Lock className="size-3.5 text-accent" aria-label="Restricted" /> : <Paperclip className="size-3.5 text-muted" />}
                    <span className="flex-1 truncate">{a.name}</span>
                    <span className="font-mono text-subtle">{fmtNum(a.sizeKb)} KB</span>
                  </button>
                ))}
                <p className="text-[11px] text-subtle">Restricted attachments require applications.documents. All access is logged.</p>
              </div>
            )}
            {manage ? (
              <>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="case-assign" className="text-xs font-medium text-muted">
                    Assignee
                  </label>
                  <Select id="case-assign" value={c.assigneeId ?? ''} disabled={upd.pending} onChange={(e) => e.target.value && upd.run({ assigneeId: e.target.value })}>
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
                  <label htmlFor="case-pri" className="text-xs font-medium text-muted">
                    Priority
                  </label>
                  <Select id="case-pri" value={c.priority} disabled={upd.pending} onChange={(e) => upd.run({ priority: e.target.value as CasePriority })}>
                    {PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {labelize(p)}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-muted">Status</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {STATUSES.filter((s) => s !== c.status).map((s) => (
                      <Button key={s} size="sm" variant={s === 'resolved' ? 'primary' : 'outline'} className={cn(s === 'escalated' && 'text-danger')} onClick={() => setStatus(s)}>
                        {labelize(s)}
                      </Button>
                    ))}
                  </div>
                </div>
              </>
            ) : (
              <PermissionNote>Managing cases requires support.manage.</PermissionNote>
            )}
          </div>
        </div>
      )}
      {reasonFor && <ConfirmAction open onClose={() => setReasonFor(null)} title={reasonFor === 'escalated' ? 'Escalate case' : 'Close case'} description={reasonFor === 'escalated' ? 'The duty lead is notified.' : 'Closed cases can be reopened by changing status.'} confirmLabel={labelize(reasonFor)} pending={upd.pending} onConfirm={(r) => upd.run({ status: reasonFor }, r)} />}
    </Drawer>
  )
}
