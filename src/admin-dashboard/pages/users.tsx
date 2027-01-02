import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { BadgeCheck, ShieldAlert } from 'lucide-react'
import { listUsers, setUserStatus } from '../api/client'
import type { User } from '../api/types'
const COUNTRIES = ['Uganda']
import { useAction, useApi, useTableState } from '../lib/hooks'
import { useSession } from '../state/session'
import { DataTable, type Column } from '../components/data-table'
import { Button, Mono, PageHeader, Select, Status } from '../components/ui'
import { ConfirmAction } from '../components/confirm'
import { Forbidden } from '../components/shell'
import { ago, fmtDate, labelize } from '../lib/utils'

const STATUSES: User['status'][] = ['active', 'pending', 'restricted', 'suspended', 'deactivated']

export default function Users() {
  const { can } = useSession()
  const nav = useNavigate()
  const t = useTableState({ sort: 'createdAt', dir: 'desc' })
  const [selected, setSelected] = useState(new Map<string, User>())
  const [bulk, setBulk] = useState<User['status'] | null>(null)
  const filters = { type: t.get('type'), status: t.get('status'), country: t.get('country'), since: t.get('since') }
  const { data, isLoading, error, mutate } = useApi(['users', t.page, t.pageSize, t.sort, t.search, filters], () => listUsers({ page: t.page, pageSize: t.pageSize, sort: t.sort, search: t.search, filters }))
  const action = useAction((status: User['status'], reason: string) => setUserStatus([...selected.values()].map((u) => ({ id: u.id, version: u.version })), status, reason), {
    success: (r) => `Updated ${r.updated} account${r.updated > 1 ? 's' : ''}`,
    onSuccess: () => {
      setSelected(new Map())
      setBulk(null)
    },
  })
  if (!can('users.read')) return <Forbidden />

  const columns: Column<User>[] = [
    {
      key: 'name',
      label: 'User',
      sortable: true,
      required: true,
      render: (u) => (
        <div className="flex min-w-0 flex-col">
          <span className="flex items-center gap-1.5 truncate font-medium">
            {u.name}
            {u.identityVerified && <BadgeCheck className="size-3.5 text-primary" aria-label="Identity verified" />}
          </span>
          <span className="truncate text-xs text-muted">{u.email}</span>
        </div>
      ),
    },
    { key: 'type', label: 'Type', sortable: true, render: (u) => <span className="text-muted">{labelize(u.type)}</span> },
    { key: 'status', label: 'Status', sortable: true, render: (u) => <Status value={u.status} /> },
    { key: 'affiliationName', label: 'Affiliation', render: (u) => <span className="block max-w-48 truncate text-muted">{u.affiliationName ?? '—'}</span> },
    { key: 'country', label: 'Country', sortable: true, render: (u) => <span className="text-muted">{u.country}</span> },
    { key: 'mfa', label: 'MFA', render: (u) => (u.mfa ? <span className="text-xs text-primary">On</span> : <span className="text-xs text-subtle">Off</span>), defaultHidden: true },
    { key: 'createdAt', label: 'Registered', sortable: true, render: (u) => <Mono>{fmtDate(u.createdAt)}</Mono> },
    { key: 'lastActiveAt', label: 'Last active', sortable: true, render: (u) => <Mono>{ago(u.lastActiveAt)}</Mono> },
    { key: 'id', label: 'ID', render: (u) => <Mono>{u.id}</Mono>, defaultHidden: true },
  ]

  return (
    <>
      <PageHeader title="Users" description="Every account across students, host staff and institution staff. Passwords and authentication secrets are never exposed." />
      <DataTable
        id="users"
        columns={columns}
        data={data}
        isLoading={isLoading}
        error={error}
        onRetry={() => mutate()}
        state={t}
        searchPlaceholder="Name, email, ID or affiliation"
        filters={[
          { key: 'type', label: 'Type', options: ['student', 'host', 'institution_staff'].map((v) => ({ value: v, label: labelize(v) })) },
          { key: 'status', label: 'Status', options: STATUSES.map((v) => ({ value: v, label: labelize(v) })) },
          { key: 'country', label: 'Country', options: COUNTRIES.map((c) => ({ value: c, label: c })) },
          { key: 'since', label: 'Registered', options: [{ value: '7', label: 'Last 7 days' }, { value: '30', label: 'Last 30 days' }, { value: '90', label: 'Last 90 days' }] },
        ]}
        onRowClick={(u) => nav(`/admin/users/${u.id}`)}
        selectable={can('users.manage')}
        selected={selected}
        onSelectedChange={setSelected}
        bulkActions={
          <>
            <Button size="sm" variant="outline" onClick={() => setBulk('active')}>
              Reactivate
            </Button>
            <Button size="sm" variant="outline" onClick={() => setBulk('restricted')}>
              Restrict
            </Button>
            <Button size="sm" variant="danger" onClick={() => setBulk('suspended')}>
              <ShieldAlert className="size-3.5" /> Suspend
            </Button>
          </>
        }
      />
      <ConfirmAction
        open={!!bulk}
        onClose={() => setBulk(null)}
        title={`${bulk === 'active' ? 'Reactivate' : bulk === 'restricted' ? 'Restrict' : 'Suspend'} ${selected.size} account${selected.size > 1 ? 's' : ''}`}
        description="All selected accounts are updated together. If any account changed since you loaded it, nothing is applied."
        confirmLabel={`Apply to ${selected.size}`}
        danger={bulk === 'suspended'}
        typeToConfirm={selected.size >= 10 ? `${bulk} ${selected.size}` : undefined}
        pending={action.pending}
        onConfirm={(reason) => bulk ? action.run(bulk, reason) : undefined}
      >
        <ul className="max-h-36 overflow-y-auto rounded-md border border-border text-xs">
          {[...selected.values()].map((u) => (
            <li key={u.id} className="flex justify-between gap-2 border-b border-border/60 px-3 py-1.5 last:border-0">
              <span className="truncate">{u.name}</span>
              <Status value={u.status} />
            </li>
          ))}
        </ul>
      </ConfirmAction>
    </>
  )
}

export function StatusSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Status">
      {STATUSES.map((s) => (
        <option key={s} value={s}>
          {labelize(s)}
        </option>
      ))}
    </Select>
  )
}
