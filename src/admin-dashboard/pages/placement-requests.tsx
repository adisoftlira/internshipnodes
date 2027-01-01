import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { convertRequest, decidePlacementRequest, getPlacementRequest, listPlacementRequests, type RequestDecision } from '../api/client'
import type { Placement, PlacementRequest } from '../api/types'
import { useAction, useApi, useTableState } from '../lib/hooks'
import { useSession } from '../state/session'
import { DataTable, type Column } from '../components/data-table'
import { Button, Drawer, Field, Input, KV, Modal, Mono, PageHeader, Select, Skeleton, Status, Timeline } from '../components/ui'
import { ConfirmAction, PermissionNote } from '../components/confirm'
import { Forbidden } from '../components/shell'
import { ago, fmtDate, labelize } from '../lib/utils'

const STATUSES: PlacementRequest['status'][] = ['submitted', 'under_review', 'clarification', 'approved', 'rejected', 'converted']

export default function PlacementRequests() {
  const { can } = useSession()
  const t = useTableState({ sort: 'submittedAt', dir: 'asc' })
  const filters = { status: t.get('status') }
  const { data, isLoading, error, mutate } = useApi(['prq', t.page, t.pageSize, t.sort, t.search, filters], () => listPlacementRequests({ page: t.page, pageSize: t.pageSize, sort: t.sort, search: t.search, filters }))
  if (!can('placements.read')) return <Forbidden />
  const columns: Column<PlacementRequest>[] = [
    {
      key: 'title',
      label: 'Request',
      sortable: true,
      required: true,
      render: (r) => (
        <div className="flex min-w-0 flex-col">
          <span className="truncate font-medium">{r.title}</span>
          <span className="truncate text-xs text-muted">{r.organisationName}</span>
        </div>
      ),
    },
    { key: 'status', label: 'Status', sortable: true, render: (r) => <Status value={r.status} /> },
    { key: 'category', label: 'Category', render: (r) => <span className="text-muted">{r.category}</span> },
    { key: 'slots', label: 'Slots', className: 'text-right', render: (r) => <span className="font-mono">{r.slots}</span> },
    { key: 'submittedAt', label: 'Waiting', sortable: true, render: (r) => <Mono>{['submitted', 'under_review', 'clarification'].includes(r.status) ? ago(r.submittedAt) : fmtDate(r.submittedAt)}</Mono> },
    { key: 'id', label: 'ID', render: (r) => <Mono>{r.id}</Mono>, defaultHidden: true },
  ]
  return (
    <>
      <PageHeader title="Placement request queue" description="Requests submitted by host organisations. Approving a request does not publish it — conversion into a placement is a separate, explicit step." />
      <DataTable id="prq" columns={columns} data={data} isLoading={isLoading} error={error} onRetry={() => mutate()} state={t} searchPlaceholder="Title, organisation or ID" filters={[{ key: 'status', label: 'Status', options: STATUSES.map((s) => ({ value: s, label: labelize(s) })) }]} onRowClick={(r) => t.set({ open: r.id }, false)} emptyTitle="Queue is clear" />
      <RequestDrawer id={t.get('open')} onClose={() => t.set({ open: undefined }, false)} />
    </>
  )
}

const DEC: Record<RequestDecision, { label: string; desc: string; min: number; danger?: boolean }> = {
  start_review: { label: 'Start review', desc: 'Marks the request as under review so other administrators know it is being handled.', min: 0 },
  approve: { label: 'Approve', desc: 'The host is notified. The request can then be converted into a published placement.', min: 3 },
  clarify: { label: 'Request clarification', desc: 'Your message is sent to the host contact.', min: 10 },
  reject: { label: 'Reject', desc: 'The host is notified with your reason.', min: 10, danger: true },
}

function RequestDrawer({ id, onClose }: { id?: string; onClose: () => void }) {
  const { can } = useSession()
  const { data, isLoading } = useApi(id ? ['prq-detail', id] : null, () => getPlacementRequest(id!))
  const r = data?.request
  const [d, setD] = useState<RequestDecision | null>(null)
  const [convert, setConvert] = useState(false)
  const act = useAction((dec: RequestDecision, note: string) => decidePlacementRequest(r!.id, r!.version, dec, note), { success: 'Decision recorded and host notified', onSuccess: () => setD(null) })
  const open = ['submitted', 'under_review', 'clarification'].includes(r?.status ?? '')
  return (
    <Drawer
      open={!!id}
      onClose={onClose}
      title={r?.title ?? 'Loading…'}
      subtitle={
        r && (
          <>
            <Status value={r.status} />
            <span>{r.organisationName}</span>
            <Mono>{r.id}</Mono>
          </>
        )
      }
      actions={
        r &&
        (can('placements.review') ? (
          <>
            {r.status === 'submitted' && (
              <Button variant="ghost" onClick={() => act.run('start_review', '')} loading={act.pending}>
                Start review
              </Button>
            )}
            {open && (
              <>
                {r.status !== 'clarification' && (
                  <Button variant="outline" onClick={() => setD('clarify')}>
                    Request clarification
                  </Button>
                )}
                <Button variant="outline" className="text-danger" onClick={() => setD('reject')}>
                  Reject
                </Button>
                <Button variant="primary" onClick={() => setD('approve')}>
                  Approve
                </Button>
              </>
            )}
            {r.status === 'approved' && (can('placements.manage') ? <Button variant="primary" onClick={() => setConvert(true)}>Convert to placement</Button> : <PermissionNote>Conversion requires placements.manage.</PermissionNote>)}
            {r.status === 'converted' && r.placementId && (
              <Link to={`/admin/placements?open=${r.placementId}`} className="flex items-center gap-1 text-[13px] text-primary hover:underline">
                View placement <ArrowRight className="size-3" />
              </Link>
            )}
          </>
        ) : (
          <PermissionNote>Reviewing requires placements.review.</PermissionNote>
        ))
      }
    >
      {isLoading || !r || !data ? (
        <Skeleton className="m-5 h-72" />
      ) : (
        <div className="flex flex-col gap-6 p-5">
          <p className="text-[13px] leading-relaxed text-pretty">{r.description}</p>
          <KV
            items={[
              ['Organisation', <Link key="o" to={`/admin/organisations/${r.organisationId}`} className="text-primary hover:underline">{r.organisationName}</Link>],
              ['Organisation status', data.organisation ? <Status key="s" value={data.organisation.status} /> : null],
              ['Category', r.category],
              ['Region', r.region],
              ['Slots requested', r.slots],
              ['Submitted', fmtDate(r.submittedAt)],
              ['Last decision note', r.decisionNote],
            ]}
          />
          {data.organisation?.status !== 'verified' && <p className="rounded-md bg-accent-soft px-3 py-2 text-xs text-accent">This organisation is not verified. The request can be reviewed but cannot be converted until verification completes.</p>}
          <div>
            <h3 className="mb-3 text-xs font-medium text-muted">History</h3>
            <Timeline events={r.history} />
          </div>
        </div>
      )}
      {d && r && <ConfirmAction open onClose={() => setD(null)} title={`${DEC[d].label}: ${r.title}`} description={DEC[d].desc} confirmLabel={DEC[d].label} danger={DEC[d].danger} minReason={DEC[d].min} pending={act.pending} onConfirm={(n) => act.run(d, n)} />}
      {convert && r && <ConvertDialog request={r} onClose={() => setConvert(false)} />}
    </Drawer>
  )
}

function ConvertDialog({ request, onClose }: { request: PlacementRequest; onClose: () => void }) {
  const [title, setTitle] = useState(request.title)
  const [expires, setExpires] = useState('')
  const [vis, setVis] = useState<Placement['visibility']>('public')
  useEffect(() => setExpires(new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10)), [])
  const act = useAction(() => convertRequest(request.id, request.version, { title, expiresAt: expires, visibility: vis }), { success: 'Placement published from request', onSuccess: onClose })
  return (
    <Modal
      open
      onClose={onClose}
      title="Convert to published placement"
      description="Creates a new live placement linked to this request. This can only happen once per request."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={act.pending} disabled={title.trim().length < 4 || !expires} onClick={() => act.run()}>
            Publish placement
          </Button>
        </>
      }
    >
      <Field label="Listing title" htmlFor="cv-title">
        <Input id="cv-title" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Expires" htmlFor="cv-exp">
          <Input id="cv-exp" type="date" value={expires} onChange={(e) => setExpires(e.target.value)} />
        </Field>
        <Field label="Visibility" htmlFor="cv-vis">
          <Select id="cv-vis" value={vis} onChange={(e) => setVis(e.target.value as Placement['visibility'])}>
            <option value="public">Public</option>
            <option value="institutions">Partner institutions only</option>
          </Select>
        </Field>
      </div>
    </Modal>
  )
}
