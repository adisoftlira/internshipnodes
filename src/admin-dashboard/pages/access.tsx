import { useState } from 'react'
import { UserCog } from 'lucide-react'
import { decideApproval, listAdmins, listApprovals, requestRoleChange } from '../api/client'
import type { Admin, Role } from '../api/types'
import { useAction, useApi } from '../lib/hooks'
import { useSession } from '../state/session'
import { Button, Empty, ErrorState, Field, KV, Modal, PageHeader, Panel, Select, Skeleton, Status } from '../components/ui'
import { Forbidden } from '../components/shell'
import { labelize } from '../lib/utils'

const ROLES: Role[] = ['super_admin', 'platform_admin', 'operations', 'support', 'analyst']

export default function Access() {
  const { can, admin } = useSession()
  const admins = useApi(['admins'], () => listAdmins())
  const approvals = useApi<import('../api/types').ApprovalRequest[]>(['approvals'], () => listApprovals())
  const [target, setTarget] = useState<Admin | null>(null)
  const [role, setRole] = useState<Role>('operations')
  const [reason, setReason] = useState('')
  const change = useAction((id: string, r: Role, why: string) => requestRoleChange(id, r, why), {
    success: 'Role change recorded', onSuccess: () => { setTarget(null); setReason('') },
  })
  const decide = useAction((id: string, d: 'approved' | 'rejected') => decideApproval(id, d), { success: 'Decision recorded' })
  if (!can('access.read')) return <Forbidden />

  return (
    <>
      <PageHeader title="Access & roles" description="Administrator accounts, role assignments and pending approvals. Role changes are enforced server-side and recorded in the audit log." />
      {admins.isLoading && <Skeleton className="h-40 w-full" />}
      {admins.error && <ErrorState error={admins.error} onRetry={() => admins.mutate()} />}
      {admins.data && (
        <Panel title="Administrators" bodyClassName="p-0">
          <ul className="divide-y divide-border">
            {admins.data.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-medium">{a.name}{a.id === admin.id ? ' (you)' : ''}</p>
                  <p className="truncate text-xs text-muted">{a.email}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Status value={a.role} label={labelize(a.role)} />
                  <Status value={a.status} />
                  <Button size="sm" variant="outline" disabled={!can('access.manage')} onClick={() => { setTarget(a); setRole(a.role) }}>
                    <UserCog className="size-3.5" /> Change role
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <div className="mt-4">
        <Panel title="Pending approvals" bodyClassName="p-0">
          {approvals.isLoading ? <Skeleton className="h-24 w-full" /> : (approvals.data ?? []).length === 0 ? (
            <Empty title="No pending approvals" description="Sensitive actions that need a second administrator will appear here." />
          ) : (
            <ul className="divide-y divide-border">
              {(approvals.data ?? []).map((ap) => (
                <li key={ap.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-[13px]">
                  <div>
                    <p className="font-medium">{labelize(ap.action)}</p>
                    <p className="text-xs text-muted">{ap.summary} · requested by {ap.requestedBy}</p>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" disabled={!can('access.manage')} onClick={() => decide.run(ap.id, 'rejected')}>Reject</Button>
                    <Button size="sm" disabled={!can('access.manage')} onClick={() => decide.run(ap.id, 'approved')}>Approve</Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
      <Modal open={!!target} onClose={() => setTarget(null)} title={target ? `Change role — ${target.name}` : ''} footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setTarget(null)}>Cancel</Button>
          <Button loading={change.pending} disabled={reason.trim().length < 5} onClick={() => target && change.run(target.id, role, reason)}>Save role</Button>
        </div>
      }>
        <div className="flex flex-col gap-3 p-4">
          <KV items={[['Account', target?.email ?? ''], ['Current role', labelize(target?.role ?? '')]]} />
          <Field label="New role">
            <Select value={role} onChange={(e) => setRole(e.target.value as Role)}>
              {ROLES.map((r) => <option key={r} value={r}>{labelize(r)}</option>)}
            </Select>
          </Field>
          <Field label="Reason" hint="Recorded in the audit log with your administrator identity.">
            <textarea className="min-h-20 w-full rounded-md border border-border bg-surface px-2.5 py-2 text-[13px]" value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        </div>
      </Modal>
    </>
  )
}
