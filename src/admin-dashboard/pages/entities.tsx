import { useNavigate } from 'react-router-dom'
import { entityCounts, listEntities } from '../api/client'
import type { Entity, VerificationStatus } from '../api/types'
const COUNTRIES = ['Uganda']
import { useApi, useTableState } from '../lib/hooks'
import { useSession } from '../state/session'
import { DataTable, type Column } from '../components/data-table'
import { Mono, PageHeader, Status } from '../components/ui'
import { Forbidden } from '../components/shell'
import { ago, cn, fmtDate, fmtNum, labelize } from '../lib/utils'

const ORDER: VerificationStatus[] = ['pending', 'info_requested', 'verified', 'rejected', 'suspended', 'unverified']

export default function Entities({ kind }: { kind: Entity['kind'] }) {
  const { can } = useSession()
  const nav = useNavigate()
  const t = useTableState({ sort: 'submittedAt', dir: 'asc' })
  const base = kind === 'host' ? '/organisations' : '/institutions'
  const filters = { kind, status: t.get('status'), country: t.get('country'), sector: t.get('sector') }
  const { data, isLoading, error, mutate } = useApi(['entities', t.page, t.pageSize, t.sort, t.search, filters], () => listEntities({ page: t.page, pageSize: t.pageSize, sort: t.sort, search: t.search, filters }))
  const { data: counts } = useApi(['entity-counts', kind], () => entityCounts(kind))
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
    </>
  )
}
