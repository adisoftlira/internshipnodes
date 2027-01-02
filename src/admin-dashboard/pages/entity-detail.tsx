import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowDownLeft, ArrowLeft, ArrowUpRight, FileText, Star, Trash2 } from 'lucide-react'
import { decideEntity, deleteEntity, getEntity, type EntityDecision } from '../api/client'
import { useAction, useApi } from '../lib/hooks'
import { useSession } from '../state/session'
import { Button, Empty, ErrorState, KV, Mono, Panel, Skeleton, Status, Tabs, Timeline } from '../components/ui'
import { ConfirmAction, PermissionNote } from '../components/confirm'
import { cn, fmtDate, fmtDateTime, fmtNum } from '../lib/utils'

const DECISIONS: Record<EntityDecision, { label: string; title: string; danger?: boolean; desc: string; min: number }> = {
  approve: { label: 'Approve verification', title: 'Approve verification', desc: 'The entity becomes verified and can publish placements. The contact is notified by email.', min: 3 },
  request_info: { label: 'Request information', title: 'Request more information', desc: 'Your reason is sent to the contact as the list of what is needed.', min: 10 },
  reject: { label: 'Reject', title: 'Reject verification', danger: true, desc: 'The entity cannot publish placements. The contact is told the reason and may resubmit.', min: 10 },
  suspend: { label: 'Suspend', title: 'Suspend entity', danger: true, desc: 'All published placements are hidden and users cannot act on behalf of this entity until reinstated.', min: 10 },
  revoke: { label: 'Revoke verification', title: 'Revoke verification', danger: true, desc: 'Verification is removed entirely. The entity must go through onboarding again.', min: 10 },
  reinstate: { label: 'Reinstate', title: 'Reinstate entity', desc: 'Restores verified status and placement visibility.', min: 10 },
}

const AVAILABLE: Record<string, EntityDecision[]> = {
  pending: ['approve', 'request_info', 'reject'],
  info_requested: ['approve', 'reject'],
  verified: ['suspend', 'revoke'],
  suspended: ['reinstate', 'revoke'],
  rejected: [],
  unverified: [],
}

export default function EntityDetail() {
  const { id = '' } = useParams()
  const nav = useNavigate()
  const { can, visit, togglePin, isPinned } = useSession()
  const { data, error, isLoading, mutate } = useApi(['entity', id], () => getEntity(id))
  const [tab, setTab] = useState<'review' | 'history' | 'users' | 'placements' | 'correspondence'>('review')
  const [decision, setDecision] = useState<EntityDecision | null>(null)
  const [del, setDel] = useState(false)
  const e = data?.entity
  const base = e?.kind === 'institution' ? '/admin/institutions' : '/admin/organisations'
  useEffect(() => {
    if (e) visit({ href: `${base}/${e.id}`, label: e.name, kind: e.kind === 'host' ? 'Organisation' : 'Institution' })
  }, [e?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const act = useAction((d: EntityDecision, reason: string) => decideEntity(id, e!.version, d, reason, e!.kind), { success: 'Decision recorded and contact notified', onSuccess: () => setDecision(null) })
  const remove = useAction((reason: string) => deleteEntity(id, e!.kind, reason), { success: 'Record archived', onSuccess: () => { setDel(false); nav(base) } })

  if (error) return <ErrorState error={error} onRetry={() => mutate()} />
  if (isLoading || !e || !data) return <Skeleton className="h-96" />

  const available = AVAILABLE[e.status] ?? []
  const permitted = (d: EntityDecision) => can(d === 'suspend' || d === 'revoke' ? 'entities.revoke' : 'entities.verify')
  const pinned = isPinned(`${base}/${e.id}`)

  return (
    <>
      <button onClick={() => nav(-1)} className="mb-3 flex items-center gap-1 text-xs text-muted hover:text-foreground">
        <ArrowLeft className="size-3" /> Back
      </button>
      <div className="mb-5 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight">{e.name}</h1>
            <Status value={e.status} />
          </div>
          <p className="flex flex-wrap items-center gap-x-3 text-[13px] text-muted">
            <span>{e.sector}</span>
            <span>
              {e.region}, {e.country}
            </span>
            <Mono>{e.id}</Mono>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => togglePin({ href: `${base}/${e.id}`, label: e.name, kind: e.kind })} aria-pressed={pinned}>
            <Star className={cn('size-3.5', pinned && 'fill-accent text-accent')} /> {pinned ? 'Pinned' : 'Pin'}
          </Button>
          {can('entities.revoke') && (
            <Button variant="ghost" className="text-danger" onClick={() => setDel(true)}>
              <Trash2 className="size-3.5" /> Archive
            </Button>
          )}
        </div>
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        className="mb-4"
        tabs={[
          { id: 'review', label: 'Review' },
          { id: 'history', label: 'Status history', count: e.history.length },
          { id: 'users', label: 'Associated users', count: data.users.length },
          ...(e.kind === 'host' ? [{ id: 'placements' as const, label: 'Placements', count: data.placements.length }] : []),
          { id: 'correspondence', label: 'Correspondence', count: e.correspondence.length },
        ]}
      />

      {tab === 'review' && (
        <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
          <div className="flex flex-col gap-4">
            <Panel title="Profile" bodyClassName="p-4">
              <KV
                items={[
                  ['Registration no.', <Mono key="r">{e.registrationNo}</Mono>],
                  ['Website', <span key="w" className="text-muted">{e.website}</span>],
                  ['Primary contact', `${e.contactName} · ${e.contactEmail}`],
                  ['Created', fmtDateTime(e.createdAt)],
                  ['Submitted for review', fmtDateTime(e.submittedAt)],
                  ['Users', fmtNum(e.userCount)],
                ]}
              />
            </Panel>
            <Panel title="Submitted documents" description="Opening a document is logged in the audit trail.">
              <ul className="flex flex-col divide-y divide-border/60">
                {e.documents.map((d) => (
                  <li key={d.id} className="flex items-center gap-3 px-4 py-2.5">
                    <FileText className={cn('size-4 shrink-0', d.status === 'missing' ? 'text-subtle' : 'text-muted')} aria-hidden />
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-[13px]">{d.name}</span>
                      <span className="text-xs text-subtle">{d.uploadedAt ? `${fmtDate(d.uploadedAt)} · ${fmtNum(d.sizeKb ?? 0)} KB` : 'Not uploaded'}</span>
                    </div>
                    <Status value={d.status === 'under_review' ? 'pending' : d.status === 'missing' ? 'unverified' : d.status} label={d.status === 'missing' ? 'Missing' : undefined} />
                  </li>
                ))}
              </ul>
            </Panel>
          </div>
          <Panel title="Decision" description="Each action requires a reason and is audited." bodyClassName="p-4 gap-2">
            {available.length === 0 ? (
              <p className="text-[13px] text-muted">No verification actions are available for {e.status} entities. The entity must resubmit through onboarding.</p>
            ) : (
              available.map((d) =>
                permitted(d) ? (
                  <Button key={d} variant={d === 'approve' || d === 'reinstate' ? 'primary' : DECISIONS[d].danger ? 'outline' : 'secondary'} className={cn('justify-start', DECISIONS[d].danger && 'text-danger')} onClick={() => setDecision(d)}>
                    {DECISIONS[d].label}
                  </Button>
                ) : (
                  <PermissionNote key={d}>
                    {DECISIONS[d].label} requires {d === 'suspend' || d === 'revoke' ? 'entities.revoke' : 'entities.verify'}.
                  </PermissionNote>
                ),
              )
            )}
            {e.status === 'pending' && e.documents.some((d) => d.status === 'missing') && <p className="mt-2 rounded-md bg-accent-soft px-3 py-2 text-xs text-accent">Some required documents are missing. Consider requesting information rather than approving.</p>}
          </Panel>
        </div>
      )}

      {tab === 'history' && (
        <Panel bodyClassName="p-4">
          <Timeline events={e.history} />
        </Panel>
      )}

      {tab === 'users' && (
        <Panel>
          {data.users.length === 0 ? (
            <Empty title="No associated users" />
          ) : (
            <ul className="flex flex-col divide-y divide-border/60">
              {data.users.map((u) => (
                <li key={u.id}>
                  <Link to={`/admin/users/${u.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-raised">
                    <span className="min-w-0 flex-1 truncate text-[13px]">{u.name}</span>
                    <span className="hidden text-xs text-muted sm:inline">{u.email}</span>
                    <Status value={u.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}

      {tab === 'placements' && (
        <Panel>
          {data.placements.length === 0 ? (
            <Empty title="No placements" />
          ) : (
            <ul className="flex flex-col divide-y divide-border/60">
              {data.placements.map((p) => (
                <li key={p.id}>
                  <Link to={`/admin/placements?open=${p.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-raised">
                    <span className="min-w-0 flex-1 truncate text-[13px]">{p.title}</span>
                    <span className="font-mono text-xs text-muted">{fmtNum(p.applications)} apps</span>
                    <Status value={p.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}

      {tab === 'correspondence' && (
        <Panel>
          {e.correspondence.length === 0 ? (
            <Empty title="No correspondence" />
          ) : (
            <ul className="flex flex-col divide-y divide-border/60">
              {[...e.correspondence].reverse().map((c) => (
                <li key={c.id} className="flex items-center gap-3 px-4 py-2.5">
                  {c.direction === 'outbound' ? <ArrowUpRight className="size-4 text-primary" aria-label="Outbound" /> : <ArrowDownLeft className="size-4 text-accent" aria-label="Inbound" />}
                  <span className="min-w-0 flex-1 truncate text-[13px]">{c.subject}</span>
                  <span className="text-xs text-muted">{c.by}</span>
                  <Mono>{fmtDateTime(c.at)}</Mono>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}

      {decision && (
        <ConfirmAction
          open
          onClose={() => setDecision(null)}
          title={`${DECISIONS[decision].title}: ${e.name}`}
          description={DECISIONS[decision].desc}
          confirmLabel={DECISIONS[decision].label}
          danger={DECISIONS[decision].danger}
          minReason={DECISIONS[decision].min}
          typeToConfirm={decision === 'revoke' ? 'REVOKE' : undefined}
          pending={act.pending}
          onConfirm={(r) => act.run(decision, r)}
        />
      )}
      <ConfirmAction
        open={del}
        onClose={() => setDel(false)}
        title={`Archive ${e.kind === 'host' ? 'organisation' : 'institution'}: ${e.name}`}
        description="The record is archived and hidden from public listings. Its history and linked records are preserved."
        confirmLabel="Archive"
        danger
        minReason={10}
        typeToConfirm="ARCHIVE"
        pending={remove.pending}
        onConfirm={(r) => remove.run(r)}
      />
    </>
  )
}
