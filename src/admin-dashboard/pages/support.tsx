import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Lock, Paperclip } from 'lucide-react'
import { toast } from '../lib/toast'
import { ADMIN_LIST, getCase, listCases, openAttachment, postCaseMessage, updateCase } from '../api/client'
import type { CasePriority, CaseStatus, SupportCase } from '../api/types'
import { can as roleCan } from '../api/permissions'
import { useAction, useApi, useTableState } from '../lib/hooks'
import { useSession } from '../state/session'
import { DataTable, type Column } from '../components/data-table'
import { Button, Drawer, KV, Mono, PageHeader, Panel, Skeleton, Status, Tag, Timeline } from '../components/ui'
import { ConfirmAction, PermissionNote } from '../components/confirm'
import { Forbidden } from '../components/shell'
import { ago, cn, fmtDate, labelize } from '../lib/utils'

const STATUSES: CaseStatus[] = ['open', 'pending', 'escalated', 'resolved', 'closed']
const PRIORITIES: CasePriority[] = ['low', 'normal', 'high', 'urgent']

export default function Support() {
  const { can } = useSession()
  const t = useTableState({ sort: 'updatedAt' })
  const filters = { status: t.get('status'), priority: t.get('priority'), assignee: t.get('assignee') }
  const { data, isLoading, error, mutate } = useApi(['cases', t.page, t.pageSize, t.sort, t.search, filters], () => listCases({ page: t.page, pageSize: t.pageSize, sort: t.sort, search: t.search, filters }))
  if (!can('support.read')) return <Forbidden />

  const columns: Column<SupportCase>[] = [
    { key: 'subject', label: 'Subject', sortable: true, required: true, render: (c) => <span className="font-medium">{c.subject}</span> },
    { key: 'requesterName', label: 'Requester', sortable: true, render: (c) => <span className="truncate">{c.requesterName}</span> },
    { key: 'priority', label: 'Priority', sortable: true, render: (c) => <Tag tone={c.priority === 'urgent' ? 'danger' : c.priority === 'high' ? 'warning' : 'neutral'}>{labelize(c.priority)}</Tag> },
    { key: 'status', label: 'Status', sortable: true, render: (c) => <Status value={c.status} /> },
    { key: 'assigneeName', label: 'Assignee', sortable: true, render: (c) => c.assigneeName ?? <span className="text-subtle">Unassigned</span> },
    { key: 'updatedAt', label: 'Updated', sortable: true, render: (c) => <Mono>{ago(c.updatedAt)}</Mono> },
  ]

  return (
    <>
      <PageHeader title="Support cases" description="Student, host and institution support threads. Replies and status changes are recorded against your administrator account." />
      <DataTable
        id="support"
        columns={columns}
        data={data}
        isLoading={isLoading}
        error={error}
        onRetry={() => mutate()}
        state={t}
        searchPlaceholder="Subject, requester or case ID"
        filters={[
          { key: 'status', label: 'Status', options: STATUSES.map((s) => ({ value: s, label: labelize(s) })) },
          { key: 'priority', label: 'Priority', options: PRIORITIES.map((p) => ({ value: p, label: labelize(p) })) },
        ]}
        onRowClick={(c) => t.set({ open: c.id }, false)}
      />
      <CaseDrawer id={t.get('open')} onClose={() => t.set({ open: undefined }, false)} />
    </>
  )
}

function CaseDrawer({ id, onClose }: { id?: string; onClose: () => void }) {
  const { can } = useSession()
  const { data: c, isLoading, mutate } = useApi(id ? ['case', id] : null, () => getCase(id!))
  const [reply, setReply] = useState('')
  const [status, setStatus] = useState<CaseStatus | ''>('')
  const [confirmClose, setConfirmClose] = useState(false)
  const send = useAction((body: string) => postCaseMessage(c!.id, body), { success: 'Reply sent', onSuccess: () => { setReply(''); mutate() } })
  const change = useAction((next: CaseStatus) => updateCase(c!.id, { status: next }), { success: 'Case updated', onSuccess: () => { setStatus(''); mutate() } })
  const attach = useAction((reason: string) => openAttachment(c!.id, reason), { onSuccess: (r) => toast.success('Attachment access granted', { description: `${r.name} · link valid for ${r.expiresInSeconds}s` }) })

  return (
    <Drawer
      open={!!id}
      onClose={onClose}
      title={c ? c.subject : 'Loading…'}
      subtitle={c && (<><Status value={c.status} /><Mono>{c.id}</Mono></>)}
      actions={
        c && (
          <>
            {can('support.attachments') ? (
              <Button variant="secondary" onClick={() => attach.run('Support case attachment review')}>
                <Paperclip className="size-3.5" /> Attachment
              </Button>
            ) : (
              <PermissionNote>Attachments require support.attachments.</PermissionNote>
            )}
            {can('support.manage') && c.status !== 'closed' && (
              <Button variant="outline" onClick={() => setConfirmClose(true)}>
                <Lock className="size-3.5" /> Close case
              </Button>
            )}
          </>
        )
      }
    >
      {isLoading || !c ? (
        <Skeleton className="m-5 h-72" />
      ) : (
        <div className="flex flex-col gap-6 p-5">
          <KV
            items={[
              ['Requester', c.requesterName],
              ['Priority', labelize(c.priority)],
              ['Assignee', c.assigneeName ?? 'Unassigned'],
              ['Opened', fmtDate(c.createdAt)],
              ['Last update', ago(c.updatedAt)],
            ]}
          />
          <div>
            <h3 className="mb-3 text-xs font-medium text-muted">Thread</h3>
            <Timeline events={c.messages.map((m) => ({ at: m.createdAt, title: m.authorName, detail: m.body }))} />
          </div>
          {can('support.reply') && c.status !== 'closed' && (
            <div className="flex flex-col gap-2">
              <label htmlFor="case-reply" className="text-xs font-medium text-muted">Reply</label>
              <textarea id="case-reply" value={reply} onChange={(e) => setReply(e.target.value)} rows={3} className="w-full rounded-md border border-border bg-raised px-3 py-2 text-sm text-foreground placeholder:text-subtle" placeholder="Write a reply to the requester…" />
              <div className="flex items-center gap-2">
                <Button disabled={!reply.trim() || send.pending} onClick={() => send.run(reply.trim())}>{send.pending ? 'Sending…' : 'Send reply'}</Button>
                {can('support.manage') && (
                  <select aria-label="Change status" value={status} onChange={(e) => { const v = e.target.value as CaseStatus; setStatus(v); if (v) change.run(v) }} className="rounded-md border border-border bg-raised px-2 py-1.5 text-sm text-foreground">
                    <option value="">Change status…</option>
                    {STATUSES.map((s) => <option key={s} value={s}>{labelize(s)}</option>)}
                  </select>
                )}
              </div>
            </div>
          )}
        </div>
      )}
      <ConfirmAction open={confirmClose} onClose={() => setConfirmClose(false)} title="Close this support case" description="The requester will no longer be able to reply. This is recorded in the audit log." confirmLabel="Close case" pending={change.pending} onConfirm={() => { change.run('closed'); setConfirmClose(false) }} />
    </Drawer>
  )
}
