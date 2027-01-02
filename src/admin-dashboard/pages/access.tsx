import { useState } from 'react'
import { ShieldCheck, UserCog } from 'lucide-react'
import { listAdmins } from '../api/client'
import { setAdminAccess } from '../api/records'
import type { Admin } from '../api/types'
import { useAction, useApi } from '../lib/hooks'
import { useSession } from '../state/session'
import { Button, Empty, ErrorState, Field, Input, Modal, PageHeader, Panel, Skeleton, Status } from '../components/ui'
import { ConfirmAction } from '../components/confirm'
import { Forbidden } from '../components/shell'
import { labelize } from '../lib/utils'

export default function Access() {
  const { can, admin } = useSession()
  const admins = useApi(['admins'], () => listAdmins())
  const [grantOpen, setGrantOpen] = useState(false)
  const [grantEmail, setGrantEmail] = useState('')
  const [revoke, setRevoke] = useState<Admin | null>(null)
  const grant = useAction((uid: string, reason: string) => setAdminAccess(uid, true, reason), {
    success: 'Administrator access granted', onSuccess: () => { setGrantOpen(false); setGrantEmail('') },
  })
  const revokeAction = useAction((uid: string, reason: string) => setAdminAccess(uid, false, reason), {
    success: 'Administrator access revoked', onSuccess: () => setRevoke(null),
  })
  if (!can('access.read')) return <Forbidden />

  return (
    <>
      <PageHeader
        title="Access & roles"
        description="Administrator accounts and their access. Granting or revoking administrator access is enforced server-side and recorded in the audit log."
        actions={
          can('access.manage') ? (
            <Button variant="primary" onClick={() => setGrantOpen(true)}>
              <ShieldCheck className="size-3.5" /> Grant admin access
            </Button>
          ) : undefined
        }
      />
      {admins.isLoading && <Skeleton className="h-40 w-full" />}
      {admins.error && <ErrorState error={admins.error} onRetry={() => admins.mutate()} />}
      {admins.data && (
        <Panel title="Administrators" bodyClassName="p-0">
          {admins.data.length === 0 ? (
            <Empty title="No administrator accounts" description="Administrator accounts will appear here." />
          ) : (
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
                    {a.id !== admin.id && can('access.manage') && (
                      <Button size="sm" variant="outline" className="text-danger" onClick={() => setRevoke(a)}>
                        <UserCog className="size-3.5" /> Revoke access
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}
      <Modal
        open={grantOpen}
        onClose={() => setGrantOpen(false)}
        title="Grant administrator access"
        description="The account must have a confirmed email address. Enter the account's user ID."
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setGrantOpen(false)}>Cancel</Button>
            <Button variant="primary" loading={grant.pending} disabled={grantEmail.trim().length < 8} onClick={() => grant.run(grantEmail.trim(), 'Administrator access granted')}>Grant access</Button>
          </div>
        }
      >
        <div className="flex flex-col gap-3 p-4">
          <Field label="User ID" htmlFor="ac-uid" hint="Find the ID on the user's profile page.">
            <Input id="ac-uid" value={grantEmail} onChange={(e) => setGrantEmail(e.target.value)} placeholder="00000000-0000-0000-0000-000000000000" />
          </Field>
        </div>
      </Modal>
      <ConfirmAction
        open={!!revoke}
        onClose={() => setRevoke(null)}
        title={revoke ? `Revoke administrator access — ${revoke.name}` : ''}
        description="The account is returned to a standard student role and loses all administrator access."
        confirmLabel="Revoke access"
        danger
        minReason={8}
        pending={revokeAction.pending}
        onConfirm={(r) => revoke ? revokeAction.run(revoke.id, r) : undefined}
      />
    </>
  )
}
