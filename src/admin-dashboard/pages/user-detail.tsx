import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Star, Trash2, UserCog } from 'lucide-react'
import { addUserNote, deleteUser, getUser, listAffiliationOptions, reviewRegistration, setUserAffiliation, setUserRole, setUserStatus, type PlatformRole } from '../api/client'
import type { User } from '../api/types'
import { useAction, useApi } from '../lib/hooks'
import { useSession } from '../state/session'
import { Button, Empty, ErrorState, Field, KV, Modal, Mono, Panel, Select, Skeleton, Status, Tabs, Textarea, Timeline } from '../components/ui'
import { ConfirmAction, PermissionNote } from '../components/confirm'
import { ago, cn, fmtDate, fmtDateTime, labelize } from '../lib/utils'

type Tab = 'overview' | 'activity' | 'records' | 'notes' | 'audit'

export default function UserDetail() {
  const { id = '' } = useParams()
  const nav = useNavigate()
  const { can, visit, togglePin, isPinned } = useSession()
  const { data, error, isLoading, mutate } = useApi(['user', id], () => getUser(id))
  const [tab, setTab] = useState<Tab>('overview')
  const [status, setStatus] = useState<User['status'] | null>(null)
  const [del, setDel] = useState(false)
  const [note, setNote] = useState('')
  const [roleOpen, setRoleOpen] = useState(false)
  const [newRole, setNewRole] = useState<PlatformRole>('student')
  const [roleAffId, setRoleAffId] = useState('')
  const [affOpen, setAffOpen] = useState(false)
  const [affId, setAffId] = useState('')
  const [review, setReview] = useState<'approved' | 'rejected' | null>(null)
  const u = data?.user
  const affKind: 'organization' | 'institution' = newRole === 'hostSupervisor' ? 'organization' : 'institution'
  const needsAffiliation = newRole === 'hostSupervisor' || newRole === 'universityCoordinator' || newRole === 'institutionAdmin'
  const { data: affOptions } = useApi(roleOpen || affOpen ? ['aff-options', affKind] : null, () => listAffiliationOptions(affKind))
  useEffect(() => {
    if (u) visit({ href: `/admin/users/${u.id}`, label: u.name, kind: 'User' })
  }, [u?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const statusAction = useAction((s: User['status'], reason: string) => setUserStatus([{ id, version: u!.version }], s, reason), { success: 'Account status updated', onSuccess: () => setStatus(null) })
  const delAction = useAction((reason: string, confirm: string) => deleteUser(id, u!.version, reason, confirm), { success: 'Deletion scheduled. Data will be purged after 30 days.', onSuccess: () => setDel(false) })
  const noteAction = useAction(() => addUserNote(id, note), { success: 'Note added', onSuccess: () => setNote('') })
  const roleAction = useAction((role: PlatformRole, reason: string, affiliationId?: string) => setUserRole(id, role, reason, affiliationId), { success: 'Role updated', onSuccess: () => setRoleOpen(false) })
  const affAction = useAction((affiliationId: string, reason: string) => setUserAffiliation(id, affKind, affiliationId, reason), { success: 'Affiliation updated', onSuccess: () => setAffOpen(false) })
  const reviewAction = useAction((decision: 'approved' | 'rejected', reason: string) => reviewRegistration(id, decision, reason), { success: 'Registration reviewed', onSuccess: () => setReview(null) })

  if (error) return <ErrorState error={error} onRetry={() => mutate()} />
  if (isLoading || !u || !data)
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-8 w-72" />
        <Skeleton className="h-64" />
      </div>
    )

  const pinned = isPinned(`/admin/users/${u.id}`)
  return (
    <>
      <button onClick={() => nav(-1)} className="mb-3 flex items-center gap-1 text-xs text-muted hover:text-foreground">
        <ArrowLeft className="size-3" /> Back
      </button>
      <div className="mb-5 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight">{u.name}</h1>
            <Status value={u.status} />
            {u.restrictions.map((r) => (
              <span key={r} className="rounded-sm bg-accent-soft px-1.5 py-0.5 text-[11px] text-accent">
                {r}
              </span>
            ))}
          </div>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted">
            <span>{u.email}</span>
            <span>{labelize(u.type)}</span>
            <Mono>{u.id}</Mono>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => togglePin({ href: `/admin/users/${u.id}`, label: u.name, kind: 'User' })} aria-pressed={pinned}>
            <Star className={cn('size-3.5', pinned && 'fill-accent text-accent')} /> {pinned ? 'Pinned' : 'Pin'}
          </Button>
          {can('users.manage') && u.status !== 'deactivated' && (
            <>
              {u.status !== 'active' && (
                <Button variant="primary" onClick={() => setStatus('active')}>
                  Reactivate
                </Button>
              )}
              {u.status === 'active' && (
                <Button variant="outline" onClick={() => setStatus('restricted')}>
                  Restrict
                </Button>
              )}
              {u.status !== 'suspended' && (
                <Button variant="outline" className="text-danger" onClick={() => setStatus('suspended')}>
                  Suspend
                </Button>
              )}
              {u.platformRole !== 'platformAdmin' && (
                <Button variant="outline" onClick={() => { setNewRole((u.platformRole as PlatformRole) ?? 'student'); setRoleAffId(u.affiliationId ?? ''); setRoleOpen(true) }}>
                  <UserCog className="size-3.5" /> Change role
                </Button>
              )}
              {u.affiliationId && u.platformRole !== 'platformAdmin' && (
                <Button variant="outline" onClick={() => { setAffId(u.affiliationId ?? ''); setAffOpen(true) }}>
                  Change affiliation
                </Button>
              )}
              {u.status === 'pending' && (
                <Button variant="primary" onClick={() => setReview('approved')}>
                  Approve registration
                </Button>
              )}
              {u.status === 'pending' && (
                <Button variant="outline" className="text-danger" onClick={() => setReview('rejected')}>
                  Reject registration
                </Button>
              )}
            </>
          )}
          {can('users.delete') && u.status !== 'deactivated' && (
            <Button variant="ghost" className="text-danger" onClick={() => setDel(true)}>
              <Trash2 className="size-3.5" /> Delete
            </Button>
          )}
        </div>
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        className="mb-4"
        tabs={[
          { id: 'overview', label: 'Overview' },
          { id: 'activity', label: 'Timeline', count: u.timeline.length },
          { id: 'records', label: 'Related records', count: data.applications.length + data.services.length + data.cases.length },
          { id: 'notes', label: 'Admin notes', count: u.notes.length },
          { id: 'audit', label: 'Audit trail', count: data.audit.length },
        ]}
      />

      {tab === 'overview' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Account" bodyClassName="p-4">
            <KV
              items={[
                ['Status', <Status key="s" value={u.status} />],
                ['Account type', labelize(u.type)],
                ['Affiliation', u.affiliationId ? <Link key="a" className="text-primary hover:underline" to={`/admin/${u.type === 'host' ? 'organisations' : 'institutions'}/${u.affiliationId}`}>{u.affiliationName}</Link> : null],
                ['Location', `${u.region}, ${u.country}`],
                ['Registered', fmtDateTime(u.createdAt)],
                ['Last active', `${ago(u.lastActiveAt)} (${fmtDate(u.lastActiveAt)})`],
              ]}
            />
          </Panel>
          <Panel title="Verification & security" description="Credentials and secrets are never shown." bodyClassName="p-4">
            <KV
              items={[
                ['Email verified', u.emailVerified ? 'Yes' : 'No — awaiting confirmation'],
                ['Identity verified', u.identityVerified ? 'Yes' : 'No'],
                ['Multi-factor auth', u.mfa ? 'Enabled' : 'Not enabled'],
                ['Password', <span key="p" className="text-subtle">Managed by auth provider · not accessible</span>],
                ['Restrictions', u.restrictions.length ? u.restrictions.join(', ') : 'None'],
              ]}
            />
          </Panel>
        </div>
      )}

      {tab === 'activity' && (
        <Panel bodyClassName="p-4">
          <Timeline events={u.timeline} />
        </Panel>
      )}

      {tab === 'records' && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Panel title={`Applications (${data.applications.length})`}>
            {data.applications.length ? (
              <ul className="flex flex-col divide-y divide-border/60">
                {data.applications.slice(0, 12).map((a) => (
                  <li key={a.id}>
                    <Link to={`/admin/applications?open=${a.id}`} className="flex items-center justify-between gap-2 px-4 py-2 hover:bg-raised">
                      <span className="min-w-0 truncate text-[13px]">{a.placementTitle}</span>
                      <Status value={a.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="No applications" />
            )}
          </Panel>
          <Panel title={`Service requests (${data.services.length})`}>
            {data.services.length ? (
              <ul className="flex flex-col divide-y divide-border/60">
                {data.services.map((s) => (
                  <li key={s.id}>
                    <Link to={`/admin/services?open=${s.id}`} className="flex items-center justify-between gap-2 px-4 py-2 hover:bg-raised">
                      <span className="min-w-0 truncate text-[13px]">{s.topic}</span>
                      <Status value={s.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="No service requests" />
            )}
          </Panel>
          <Panel title={`Support cases (${data.cases.length})`}>
            {data.cases.length ? (
              <ul className="flex flex-col divide-y divide-border/60">
                {data.cases.map((c) => (
                  <li key={c.id}>
                    <Link to={`/admin/support?open=${c.id}`} className="flex items-center justify-between gap-2 px-4 py-2 hover:bg-raised">
                      <span className="min-w-0 truncate text-[13px]">{c.subject}</span>
                      <Status value={c.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="No support cases" />
            )}
          </Panel>
        </div>
      )}

      {tab === 'notes' && (
        <Panel title="Administrative notes" description="Internal only. Never visible to the user." bodyClassName="p-4 gap-4">
          {can('users.manage') ? (
            <form
              className="flex flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                noteAction.run()
              }}
            >
              <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} placeholder="Add context for other administrators" aria-label="New note" />
              <div className="flex justify-end">
                <Button type="submit" variant="primary" disabled={note.trim().length < 2} loading={noteAction.pending}>
                  Add note
                </Button>
              </div>
            </form>
          ) : (
            <PermissionNote>Adding notes requires users.manage.</PermissionNote>
          )}
          {u.notes.length === 0 ? (
            <Empty title="No notes yet" />
          ) : (
            <ul className="flex flex-col gap-3">
              {u.notes.map((n) => (
                <li key={n.id} className="rounded-md border border-border bg-raised/50 px-3 py-2.5">
                  <p className="text-[13px] whitespace-pre-wrap">{n.body}</p>
                  <p className="mt-1 text-xs text-muted">
                    {n.author} · {ago(n.at)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}

      {tab === 'audit' && (
        <Panel>
          {data.audit.length === 0 ? (
            <Empty title="No administrative actions recorded for this account" />
          ) : (
            <ul className="flex flex-col divide-y divide-border/60">
              {data.audit.map((e) => (
                <li key={e.id}>
                  <Link to={`/admin/audit?open=${e.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-raised">
                    <Status value={e.severity} />
                    <span className="min-w-0 flex-1 truncate text-[13px]">{e.summary}</span>
                    <span className="text-xs text-muted">{e.actorName}</span>
                    <Mono>{fmtDateTime(e.at)}</Mono>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}

      <ConfirmAction
        open={!!status}
        onClose={() => setStatus(null)}
        title={`${status === 'active' ? 'Reactivate' : status === 'restricted' ? 'Restrict' : 'Suspend'} ${u.name}`}
        description={status === 'suspended' ? 'The user is signed out immediately and cannot sign in until reactivated.' : undefined}
        confirmLabel="Confirm"
        danger={status === 'suspended'}
        pending={statusAction.pending}
        onConfirm={(r) => status ? statusAction.run(status, r) : undefined}
      />
      <DeleteDialog open={del} onClose={() => setDel(false)} email={u.email} pending={delAction.pending} onConfirm={(r) => delAction.run(r, 'DELETE')} />
      <Modal
        open={roleOpen}
        onClose={() => setRoleOpen(false)}
        title={`Change role — ${u.name}`}
        description="The role controls what this account can do. Host and institution roles require a verified affiliation."
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRoleOpen(false)}>Cancel</Button>
            <Button variant="primary" loading={roleAction.pending} disabled={needsAffiliation && !roleAffId} onClick={() => roleAction.run(newRole, 'Role changed by administrator', needsAffiliation ? roleAffId : undefined)}>Save role</Button>
          </div>
        }
      >
        <div className="flex flex-col gap-3 p-4">
          <KV items={[['Account', u.email], ['Current role', labelize(u.platformRole ?? u.type)]]} />
          <Field label="New role" htmlFor="ud-role">
            <Select id="ud-role" value={newRole} onChange={(e) => { setNewRole(e.target.value as PlatformRole); setRoleAffId('') }}>
              <option value="student">Student</option>
              <option value="hostSupervisor">Host supervisor</option>
              <option value="universityCoordinator">University coordinator</option>
              <option value="institutionAdmin">Institution administrator</option>
            </Select>
          </Field>
          {needsAffiliation && (
            <Field label={affKind === 'organization' ? 'Verified host organisation' : 'Verified institution'} htmlFor="ud-role-aff" hint="Required for this role. Only verified records are listed.">
              <Select id="ud-role-aff" value={roleAffId} onChange={(e) => setRoleAffId(e.target.value)}>
                <option value="">Select an option</option>
                {(affOptions ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </Select>
            </Field>
          )}
        </div>
      </Modal>
      <Modal
        open={affOpen}
        onClose={() => setAffOpen(false)}
        title={`Change affiliation — ${u.name}`}
        description="Accounts may be linked only to verified organisations or institutions."
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setAffOpen(false)}>Cancel</Button>
            <Button variant="primary" loading={affAction.pending} disabled={!affId} onClick={() => affAction.run(affId, 'Affiliation changed by administrator')}>Save affiliation</Button>
          </div>
        }
      >
        <div className="flex flex-col gap-3 p-4">
          <Field label={affKind === 'organization' ? 'Host organisation' : 'Institution'} htmlFor="ud-aff">
            <Select id="ud-aff" value={affId} onChange={(e) => setAffId(e.target.value)}>
              <option value="">Select an option</option>
              {(affOptions ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </Select>
          </Field>
        </div>
      </Modal>
      <ConfirmAction
        open={!!review}
        onClose={() => setReview(null)}
        title={review === 'approved' ? `Approve registration — ${u.name}` : `Reject registration — ${u.name}`}
        description={review === 'approved' ? 'The account is activated and the linked affiliation is verified if it is still pending.' : 'The account is marked rejected and the applicant is told the reason.'}
        confirmLabel={review === 'approved' ? 'Approve' : 'Reject'}
        danger={review === 'rejected'}
        minReason={review === 'rejected' ? 10 : 3}
        pending={reviewAction.pending}
        onConfirm={(r) => review ? reviewAction.run(review, r) : undefined}
      />
    </>
  )
}

function DeleteDialog({ open, onClose, email, pending, onConfirm }: { open: boolean; onClose: () => void; email: string; pending: boolean; onConfirm: (reason: string) => void }) {
  return (
    <ConfirmAction
      open={open}
      onClose={onClose}
      title="Schedule account deletion"
      description="The account is deactivated now and personal data is purged after a 30-day recovery window. Records required for legal retention are anonymised rather than deleted."
      confirmLabel="Schedule deletion"
      danger
      minReason={15}
      typeToConfirm={email}
      pending={pending}
      onConfirm={(r) => onConfirm(r)}
    />
  )
}
