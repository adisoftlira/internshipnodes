import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Flag, Plus, Star, Trash2 } from 'lucide-react'
import { createPlacement, deletePlacement, getPlacement, listPlacements, listVerifiedOrganisations, updatePlacement } from '../api/client'
import type { Placement } from '../api/types'
const CATEGORIES = ['Engineering', 'IT & Software', 'Business', 'Health', 'Education', 'Agriculture', 'Finance', 'Other']
import { useAction, useApi, useTableState } from '../lib/hooks'
import { useSession } from '../state/session'
import { DataTable, type Column } from '../components/data-table'
import { BarList } from '../components/charts'
import { Button, Drawer, Field, Input, KV, Modal, Mono, PageHeader, Select, Skeleton, Status, Tag, Textarea, Timeline, Toggle } from '../components/ui'
import { ConfirmAction, PermissionNote } from '../components/confirm'
import { Forbidden } from '../components/shell'
import { ago, cn, fmtDate, fmtNum, fmtPct, labelize } from '../lib/utils'

const STATUSES: Placement['status'][] = ['draft', 'pending_review', 'published', 'expired', 'archived', 'rejected']

export default function Placements() {
  const { can } = useSession()
  const t = useTableState({ sort: 'createdAt' })
  const openId = t.get('open')
  const filters = { status: t.get('status'), category: t.get('category'), visibility: t.get('visibility'), flagged: t.get('flagged') === '1' ? 'true' : undefined }
  const { data, isLoading, error, mutate } = useApi(['placements', t.page, t.pageSize, t.sort, t.search, filters], () => listPlacements({ page: t.page, pageSize: t.pageSize, sort: t.sort, search: t.search, filters }))
  const [adding, setAdding] = useState(false)
  if (!can('placements.read')) return <Forbidden />

  const columns: Column<Placement>[] = [
    {
      key: 'title',
      label: 'Placement',
      sortable: true,
      required: true,
      render: (p) => (
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex min-w-0 flex-col">
            <span className="flex items-center gap-1.5 truncate font-medium">
              {p.title}
              {p.featured && <Star className="size-3 fill-accent text-accent" aria-label="Featured" />}
              {p.flagged && <Flag className="size-3 text-danger" aria-label="Flagged for moderation" />}
            </span>
            <span className="truncate text-xs text-muted">{p.organisationName}</span>
          </div>
        </div>
      ),
    },
    { key: 'status', label: 'Status', sortable: true, render: (p) => <Status value={p.status} /> },
    { key: 'visibility', label: 'Visibility', render: (p) => <span className="text-xs text-muted">{labelize(p.visibility)}</span> },
    { key: 'category', label: 'Category', sortable: true, render: (p) => <span className="text-muted">{p.category}</span>, defaultHidden: true },
    { key: 'region', label: 'Region', sortable: true, render: (p) => <span className="text-muted">{p.region}</span> },
    { key: 'slots', label: 'Slots', sortable: true, className: 'text-right', render: (p) => <span className="font-mono">{p.slots}</span> },
    { key: 'applications', label: 'Apps', sortable: true, className: 'text-right', render: (p) => <span className="font-mono">{fmtNum(p.applications)}</span> },
    { key: 'views', label: 'Views', sortable: true, className: 'text-right', render: (p) => <span className="font-mono text-muted">{fmtNum(p.views)}</span>, defaultHidden: true },
    {
      key: 'expiresAt',
      label: 'Expires',
      sortable: true,
      render: (p) => {
        const days = (new Date(p.expiresAt).getTime() - Date.now()) / 86_400_000
        return <Mono className={cn(p.status === 'published' && days < 7 && days >= 0 && 'text-accent', p.status === 'published' && days < 0 && 'text-danger')}>{fmtDate(p.expiresAt)}</Mono>
      },
    },
  ]

  return (
    <>
      <PageHeader
        title="Placements"
        description="Published opportunities and listings under moderation. Host submissions arrive via the placement request queue, not here."
        actions={
          <div className="flex items-center gap-3">
            <Link to="/admin/placement-requests" className="text-[13px] text-primary hover:underline">Open request queue</Link>
            {can('placements.manage') && (
              <Button variant="primary" onClick={() => setAdding(true)}>
                <Plus className="size-3.5" /> Add placement
              </Button>
            )}
          </div>
        }
      />
      <DataTable
        id="placements"
        columns={columns}
        data={data}
        isLoading={isLoading}
        error={error}
        onRetry={() => mutate()}
        state={t}
        searchPlaceholder="Title, organisation or ID"
        filters={[
          { key: 'status', label: 'Status', options: STATUSES.map((s) => ({ value: s, label: labelize(s) })) },
          { key: 'category', label: 'Category', options: CATEGORIES.map((c) => ({ value: c, label: c })) },
          { key: 'visibility', label: 'Visibility', options: ['public', 'institutions', 'hidden'].map((v) => ({ value: v, label: labelize(v) })) },
          { key: 'flagged', label: 'Moderation', options: [{ value: '1', label: 'Flagged only' }] },
        ]}
        onRowClick={(p) => t.set({ open: p.id }, false)}
      />
      <PlacementDrawer id={openId} onClose={() => t.set({ open: undefined }, false)} />
      {adding && <AddPlacementModal onClose={() => setAdding(false)} onCreated={() => { setAdding(false); mutate() }} />}
    </>
  )
}

function AddPlacementModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const { data: orgs } = useApi(['verified-orgs'], () => listVerifiedOrganisations())
  const [form, setForm] = useState({ organizationId: '', title: '', role: CATEGORIES[0], town: '', region: 'Central', description: '', slots: 1, applicationDeadline: '', stipend: '', requirements: '', status: 'draft' as 'draft' | 'published' })
  const create = useAction(() => createPlacement({ ...form, slots: Number(form.slots) || 1, applicationDeadline: form.applicationDeadline || undefined }), {
    success: 'Placement created',
    onSuccess: onCreated,
  })
  const valid = form.organizationId && form.title.trim().length >= 3 && form.town.trim().length >= 2 && form.description.trim().length >= 10
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Add placement"
      description="Create a listing directly. It can be saved as a draft or published immediately for a verified host organisation."
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={create.pending} disabled={!valid} onClick={() => create.run()}>Create placement</Button>
        </div>
      }
    >
      <div className="grid gap-4 p-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field label="Host organisation" htmlFor="np-org" hint="Only verified organisations can host a published placement.">
            <Select id="np-org" value={form.organizationId} onChange={(e) => setForm({ ...form, organizationId: e.target.value })}>
              <option value="">Select an organisation</option>
              {(orgs ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </Select>
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field label="Title" htmlFor="np-title">
            <Input id="np-title" value={form.title} maxLength={180} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </Field>
        </div>
        <Field label="Category" htmlFor="np-role">
          <Select id="np-role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
            {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </Select>
        </Field>
        <Field label="Slots" htmlFor="np-slots">
          <Input id="np-slots" type="number" min={1} max={1000} value={form.slots} onChange={(e) => setForm({ ...form, slots: Number(e.target.value) })} />
        </Field>
        <Field label="Town" htmlFor="np-town">
          <Input id="np-town" value={form.town} maxLength={100} onChange={(e) => setForm({ ...form, town: e.target.value })} />
        </Field>
        <Field label="Region" htmlFor="np-region">
          <Select id="np-region" value={form.region} onChange={(e) => setForm({ ...form, region: e.target.value })}>
            {['Central', 'Eastern', 'Northern', 'Western'].map((r) => <option key={r}>{r}</option>)}
          </Select>
        </Field>
        <Field label="Application deadline" htmlFor="np-deadline">
          <Input id="np-deadline" type="date" value={form.applicationDeadline} onChange={(e) => setForm({ ...form, applicationDeadline: e.target.value })} />
        </Field>
        <Field label="Stipend" htmlFor="np-stipend">
          <Input id="np-stipend" value={form.stipend} maxLength={300} onChange={(e) => setForm({ ...form, stipend: e.target.value })} />
        </Field>
        <div className="sm:col-span-2">
          <Field label="Description" htmlFor="np-desc" hint="At least 10 characters.">
            <Textarea id="np-desc" value={form.description} maxLength={10000} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field label="Requirements" htmlFor="np-req">
            <Textarea id="np-req" value={form.requirements} maxLength={5000} onChange={(e) => setForm({ ...form, requirements: e.target.value })} />
          </Field>
        </div>
        <Field label="Status" htmlFor="np-status">
          <Select id="np-status" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as 'draft' | 'published' })}>
            <option value="draft">Draft</option>
            <option value="published">Published</option>
          </Select>
        </Field>
      </div>
    </Modal>
  )
}

function PlacementDrawer({ id, onClose }: { id?: string; onClose: () => void }) {
  const { can } = useSession()
  const { data, isLoading } = useApi(id ? ['placement', id] : null, () => getPlacement(id!))
  const p = data?.placement
  const [form, setForm] = useState<Partial<Placement>>({})
  const [confirm, setConfirm] = useState<'archive' | 'reject' | 'delete' | null>(null)
  useEffect(() => {
    if (p) setForm({ title: p.title, slots: p.slots, expiresAt: p.expiresAt.slice(0, 10), visibility: p.visibility, featured: p.featured, category: p.category })
  }, [p?.id, p?.version]) // eslint-disable-line react-hooks/exhaustive-deps
  const save = useAction((action?: 'publish' | 'archive' | 'reject' | 'flag' | 'unflag', reason?: string) => updatePlacement(p!.id, p!.version, { ...form, expiresAt: form.expiresAt ? new Date(form.expiresAt).toISOString() : undefined }, action, reason), {
    success: 'Placement updated',
    onSuccess: () => setConfirm(null),
  })
  const remove = useAction((reason: string) => deletePlacement(p!.id, reason), {
    success: 'Placement deleted',
    onSuccess: () => { setConfirm(null); onClose() },
  })
  const editable = can('placements.manage') && p && !['archived'].includes(p.status)
  const total = data ? Object.values(data.funnel).reduce((s, n) => s + n, 0) : 0

  return (
    <Drawer
      open={!!id}
      onClose={onClose}
      width="lg"
      title={p?.title ?? 'Loading…'}
      subtitle={
        p && (
          <>
            <Status value={p.status} />
            <Link className="hover:text-foreground" to={`/admin/organisations/${p.organisationId}`}>
              {p.organisationName}
            </Link>
            <Mono>{p.id}</Mono>
          </>
        )
      }
      actions={
        p &&
        (can('placements.manage') ? (
          <>
            <Button variant="ghost" onClick={() => save.run(p.flagged ? 'unflag' : 'flag')} disabled={save.pending}>
              <Flag className="size-3.5" /> {p.flagged ? 'Clear flag' : 'Flag'}
            </Button>
            {p.status !== 'archived' && (
              <Button variant="outline" onClick={() => setConfirm('archive')}>
                Archive
              </Button>
            )}
            {p.status === 'pending_review' && (
              <Button variant="outline" className="text-danger" onClick={() => setConfirm('reject')}>
                Reject
              </Button>
            )}
            <Button variant="ghost" className="text-danger" onClick={() => setConfirm('delete')}>
              <Trash2 className="size-3.5" /> Delete
            </Button>
            {editable && (
              <Button variant="secondary" loading={save.pending} onClick={() => save.run()}>
                Save changes
              </Button>
            )}
            {p && ['draft', 'pending_review', 'expired'].includes(p.status) && (
              <Button variant="primary" loading={save.pending} onClick={() => save.run('publish')}>
                Publish
              </Button>
            )}
          </>
        ) : (
          <PermissionNote>Editing requires placements.manage.</PermissionNote>
        ))
      }
    >
      {isLoading || !p ? (
        <Skeleton className="m-5 h-80" />
      ) : (
        <div className="grid gap-6 p-5 lg:grid-cols-[1fr_260px]">
          <div className="flex flex-col gap-5">
            <fieldset disabled={!editable} className="grid grid-cols-2 gap-4">
              <div className="col-span-2">
                <Field label="Title" htmlFor="pl-title">
                  <Input id="pl-title" value={form.title ?? ''} maxLength={120} onChange={(e) => setForm({ ...form, title: e.target.value })} />
                </Field>
              </div>
              <Field label="Category" htmlFor="pl-cat">
                <Select id="pl-cat" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                  {CATEGORIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Slots" htmlFor="pl-slots">
                <Input id="pl-slots" type="number" min={1} max={100} value={form.slots ?? 1} onChange={(e) => setForm({ ...form, slots: Number(e.target.value) })} />
              </Field>
              <Field label="Expires" htmlFor="pl-exp" hint="Expired listings are hidden automatically">
                <Input id="pl-exp" type="date" value={form.expiresAt ?? ''} onChange={(e) => setForm({ ...form, expiresAt: e.target.value })} />
              </Field>
              <Field label="Visibility" htmlFor="pl-vis">
                <Select id="pl-vis" value={form.visibility} onChange={(e) => setForm({ ...form, visibility: e.target.value as Placement['visibility'] })}>
                  <option value="public">Public</option>
                  <option value="institutions">Partner institutions only</option>
                  <option value="hidden">Hidden</option>
                </Select>
              </Field>
              <label className="col-span-2 flex items-center gap-3 text-[13px]">
                <Toggle label="Featured on homepage" checked={!!form.featured} onChange={(v) => setForm({ ...form, featured: v })} disabled={!editable || p.status !== 'published'} />
                Featured on homepage {p.status !== 'published' && <span className="text-xs text-subtle">(published only)</span>}
              </label>
            </fieldset>
            <div>
              <h3 className="mb-3 text-xs font-medium text-muted">History</h3>
              <Timeline events={p.history} />
            </div>
          </div>
          <div className="flex flex-col gap-5">
            <KV
              items={[
                ['Region', p.region],
                ['Mode', labelize(p.mode)],
                ['Created', fmtDate(p.createdAt)],
                ['Published', p.publishedAt ? fmtDate(p.publishedAt) : null],
                ['Views', fmtNum(p.views)],
                ['Conversion', p.views ? fmtPct(p.applications / p.views) : null],
                ['Source', data.request ? <Link key="r" to={`/admin/placement-requests?open=${data.request.id}`} className="text-primary hover:underline">Request {data.request.id}</Link> : 'Direct'],
              ]}
            />
            <div>
              <h3 className="mb-3 text-xs font-medium text-muted">Applications by stage ({fmtNum(total)})</h3>
              {total ? <BarList items={Object.entries(data.funnel).map(([k, v]) => ({ label: labelize(k), value: v, tone: k === 'rejected' ? 'danger' : 'primary' }))} /> : <p className="text-xs text-subtle">No applications yet.</p>}
            </div>
            {p.flagged && <Tag tone="negative">Flagged for moderation</Tag>}
            <p className="text-xs text-subtle">Last change {p.history.length ? ago(p.history[p.history.length - 1].at) : '—'}</p>
          </div>
        </div>
      )}
      {confirm && (
        <ConfirmAction
          open
          onClose={() => setConfirm(null)}
          title={confirm === 'archive' ? 'Archive placement' : confirm === 'reject' ? 'Reject placement' : 'Delete placement'}
          description={confirm === 'archive' ? 'Hidden from students; existing applications are preserved.' : confirm === 'reject' ? 'The host is notified with your reason.' : 'Permanently removes the listing. Listings with applications or placements cannot be deleted; archive them instead.'}
          confirmLabel={confirm === 'archive' ? 'Archive' : confirm === 'reject' ? 'Reject' : 'Delete'}
          danger={confirm !== 'archive'}
          typeToConfirm={confirm === 'delete' ? 'DELETE' : undefined}
          pending={confirm === 'delete' ? remove.pending : save.pending}
          onConfirm={(r) => (confirm === 'delete' ? remove.run(r) : save.run(confirm, r))}
        />
      )}
    </Drawer>
  )
}
