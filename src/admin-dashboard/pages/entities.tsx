import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { entityCounts, listEntities } from '../api/client'
import { createEntity } from '../api/records'
import type { Entity, VerificationStatus } from '../api/types'
const COUNTRIES = ['Uganda']
import { useAction, useApi, useTableState } from '../lib/hooks'
import { useSession } from '../state/session'
import { DataTable, type Column } from '../components/data-table'
import { Button, Field, Input, Modal, Mono, PageHeader, Select, Status, Textarea } from '../components/ui'
import { Forbidden } from '../components/shell'
import { ago, cn, fmtDate, fmtNum, labelize } from '../lib/utils'

const ORDER: VerificationStatus[] = ['pending', 'info_requested', 'verified', 'rejected', 'suspended', 'unverified']

export default function Entities({ kind }: { kind: Entity['kind'] }) {
  const { can } = useSession()
  const nav = useNavigate()
  const t = useTableState({ sort: 'submittedAt', dir: 'asc' })
  const base = kind === 'host' ? '/admin/organisations' : '/admin/institutions'
  const filters = { kind, status: t.get('status'), country: t.get('country'), sector: t.get('sector') }
  const { data, isLoading, error, mutate } = useApi(['entities', t.page, t.pageSize, t.sort, t.search, filters], () => listEntities({ page: t.page, pageSize: t.pageSize, sort: t.sort, search: t.search, filters }))
  const { data: counts } = useApi(['entity-counts', kind], () => entityCounts(kind))
  const [adding, setAdding] = useState(false)
  if (!can('entities.read')) return <Forbidden />

  const columns: Column<Entity>[] = [
    {
      key: 'name',
      label: kind === 'host' ? 'Organisation' : 'Institution',
      sortable: true,
      required: true,
      render: (e) => (
        <div className="flex min-w-0 flex-col">
          <span className="truncate font-medium">{e.name}</span>
          <span className="truncate text-xs text-muted">{e.sector}</span>
        </div>
      ),
    },
    { key: 'status', label: 'Verification', sortable: true, render: (e) => <Status value={e.status} /> },
    {
      key: 'documents',
      label: 'Documents',
      render: (e) => {
        const ok = e.documents.filter((d) => d.status === 'accepted').length
        const missing = e.documents.filter((d) => d.status === 'missing').length
        return (
          <span className="font-mono text-xs">
            <span className="text-foreground">{ok}</span>
            <span className="text-subtle">/{e.documents.length}</span>
            {missing > 0 && <span className="ml-2 text-accent">{missing} missing</span>}
          </span>
        )
      },
    },
    { key: 'country', label: 'Country', sortable: true, render: (e) => <span className="text-muted">{e.country}</span> },
    { key: 'userCount', label: 'Users', sortable: true, className: 'text-right', render: (e) => <span className="font-mono">{fmtNum(e.userCount)}</span> },
    ...(kind === 'host' ? [{ key: 'placementCount', label: 'Placements', sortable: true, className: 'text-right', render: (e: Entity) => <span className="font-mono">{fmtNum(e.placementCount)}</span> }] : []),
    { key: 'submittedAt', label: 'Submitted', sortable: true, render: (e) => <Mono>{['pending', 'info_requested'].includes(e.status) ? `${ago(e.submittedAt)}` : fmtDate(e.submittedAt)}</Mono> },
    { key: 'registrationNo', label: 'Reg. no.', render: (e) => <Mono>{e.registrationNo}</Mono>, defaultHidden: true },
    { key: 'contactName', label: 'Contact', render: (e) => <span className="text-muted">{e.contactName}</span>, defaultHidden: true },
  ]

  const total = counts ? Object.values(counts).reduce((s, n) => s + n, 0) : 0
  return (
    <>
      <PageHeader
        title={kind === 'host' ? 'Host organisations' : 'Educational institutions'}
        description={kind === 'host' ? 'Onboarding, verification and oversight of organisations that host placements.' : 'Universities and colleges whose students and staff use the platform.'}
        actions={
          can('entities.verify') ? (
            <Button variant="primary" onClick={() => setAdding(true)}>
              <Plus className="size-3.5" /> {kind === 'host' ? 'Add organisation' : 'Add institution'}
            </Button>
          ) : undefined
        }
      />
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Filter by verification status">
        <button onClick={() => t.set({ status: undefined })} className={cn('flex h-8 items-center gap-2 rounded-md border px-3 text-xs transition-colors', !t.get('status') ? 'border-primary/60 bg-primary-soft text-foreground' : 'border-border text-muted hover:text-foreground')}>
          All <span className="font-mono">{fmtNum(total)}</span>
        </button>
        {ORDER.map((s) => (
          <button key={s} onClick={() => t.set({ status: s })} aria-pressed={t.get('status') === s} className={cn('flex h-8 items-center gap-2 rounded-md border px-3 text-xs transition-colors', t.get('status') === s ? 'border-primary/60 bg-primary-soft text-foreground' : 'border-border text-muted hover:text-foreground')}>
            <Status value={s} className="bg-transparent px-0" />
            <span className="font-mono">{fmtNum(counts?.[s] ?? 0)}</span>
          </button>
        ))}
      </div>
      <DataTable
        id={`entities-${kind}`}
        columns={columns}
        data={data}
        isLoading={isLoading}
        error={error}
        onRetry={() => mutate()}
        state={t}
        searchPlaceholder="Name, registration number or contact"
        filters={[
          { key: 'country', label: 'Country', options: COUNTRIES.map((c) => ({ value: c, label: c })) },
          {
            key: 'sector',
            label: 'Sector',
            options: (kind === 'host' ? ['Technology', 'Financial services', 'Healthcare', 'Energy', 'Consulting', 'NGO', 'Manufacturing', 'Media'] : ['University', 'Polytechnic', 'Business school', 'College']).map((s) => ({ value: s, label: labelize(s) })),
          },
        ]}
        onRowClick={(e) => nav(`${base}/${e.id}`)}
        emptyTitle={t.get('status') === 'pending' ? 'Verification queue is clear' : undefined}
      />
      {adding && <AddEntityModal kind={kind} onClose={() => setAdding(false)} onCreated={() => { setAdding(false); mutate() }} />}
    </>
  )
}

function AddEntityModal({ kind, onClose, onCreated }: { kind: Entity['kind']; onClose: () => void; onCreated: () => void }) {
  const [form, setForm] = useState({ name: '', type: kind === 'host' ? 'Technology' : 'University', town: '', region: 'Central', contactEmail: '', website: '', description: '', registrationNumber: '', officialPhone: '', officialEmail: '', accreditationDetails: '', status: 'pending' as 'pending' | 'verified' })
  const create = useAction(() => createEntity(kind, { ...form, contactEmail: form.contactEmail || undefined, website: form.website || undefined, description: form.description || undefined, registrationNumber: form.registrationNumber || undefined, officialPhone: form.officialPhone || undefined, officialEmail: form.officialEmail || undefined, accreditationDetails: form.accreditationDetails || undefined }), {
    success: kind === 'host' ? 'Organisation added' : 'Institution added',
    onSuccess: onCreated,
  })
  const valid = form.name.trim().length >= 2 && form.town.trim().length >= 2
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={kind === 'host' ? 'Add host organisation' : 'Add institution'}
      description={kind === 'host' ? 'Create an organisation record. It can be verified now or left pending for review.' : 'Create an institution record. It can be verified now or left pending for review.'}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={create.pending} disabled={!valid} onClick={() => create.run()}>Add {kind === 'host' ? 'organisation' : 'institution'}</Button>
        </div>
      }
    >
      <div className="grid gap-4 p-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field label="Name" htmlFor="ne-name">
            <Input id="ne-name" value={form.name} maxLength={180} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
        </div>
        <Field label={kind === 'host' ? 'Sector' : 'Institution type'} htmlFor="ne-type">
          <Select id="ne-type" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
            {(kind === 'host' ? ['Technology', 'Financial services', 'Healthcare', 'Energy', 'Consulting', 'NGO', 'Manufacturing', 'Media', 'Other'] : ['University', 'Polytechnic', 'Business school', 'College', 'Other']).map((s) => <option key={s}>{s}</option>)}
          </Select>
        </Field>
        <Field label="Town" htmlFor="ne-town">
          <Input id="ne-town" value={form.town} maxLength={100} onChange={(e) => setForm({ ...form, town: e.target.value })} />
        </Field>
        <Field label="Region" htmlFor="ne-region">
          <Select id="ne-region" value={form.region} onChange={(e) => setForm({ ...form, region: e.target.value })}>
            {['Central', 'Eastern', 'Northern', 'Western'].map((r) => <option key={r}>{r}</option>)}
          </Select>
        </Field>
        <Field label="Contact email" htmlFor="ne-email">
          <Input id="ne-email" type="email" value={form.contactEmail} onChange={(e) => setForm({ ...form, contactEmail: e.target.value })} />
        </Field>
        <Field label="Website" htmlFor="ne-web" hint="Must start with https://">
          <Input id="ne-web" value={form.website} placeholder="https://" onChange={(e) => setForm({ ...form, website: e.target.value })} />
        </Field>
        {kind === 'host' ? (
          <>
            <Field label="Registration number" htmlFor="ne-reg">
              <Input id="ne-reg" value={form.registrationNumber} onChange={(e) => setForm({ ...form, registrationNumber: e.target.value })} />
            </Field>
            <Field label="Official phone" htmlFor="ne-phone">
              <Input id="ne-phone" value={form.officialPhone} onChange={(e) => setForm({ ...form, officialPhone: e.target.value })} />
            </Field>
          </>
        ) : (
          <>
            <Field label="Official email" htmlFor="ne-oemail">
              <Input id="ne-oemail" type="email" value={form.officialEmail} onChange={(e) => setForm({ ...form, officialEmail: e.target.value })} />
            </Field>
            <Field label="Accreditation details" htmlFor="ne-accred">
              <Input id="ne-accred" value={form.accreditationDetails} onChange={(e) => setForm({ ...form, accreditationDetails: e.target.value })} />
            </Field>
          </>
        )}
        <div className="sm:col-span-2">
          <Field label="Description" htmlFor="ne-desc">
            <Textarea id="ne-desc" value={form.description} maxLength={2000} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
        </div>
        <Field label="Verification status" htmlFor="ne-status">
          <Select id="ne-status" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as 'pending' | 'verified' })}>
            <option value="pending">Pending review</option>
            <option value="verified">Verified</option>
          </Select>
        </Field>
      </div>
    </Modal>
  )
}
