import { useState } from 'react'
import { Download } from 'lucide-react'
import { exportAudit, listAudit, securitySignals, verifyAuditChain } from '../api/client'
import type { AuditEvent } from '../api/types'
import { useAction, useApi, useTableState } from '../lib/hooks'
import { useSession } from '../state/session'
import { DataTable, type Column } from '../components/data-table'
import { Button, Drawer, KV, Mono, PageHeader, Panel, Status, Timeline } from '../components/ui'
import { Forbidden } from '../components/shell'
import { fmtDate, labelize } from '../lib/utils'

const SEVERITIES = ['critical', 'warning', 'notice', 'info']

export default function Audit() {
  const { can } = useSession()
  const t = useTableState({ sort: 'at', dir: 'desc' })
  const filters = { severity: t.get('severity'), category: t.get('category') }
  const { data, isLoading, error, mutate } = useApi(
    ['audit', t.page, t.pageSize, t.search, filters],
    () => listAudit({ page: t.page, pageSize: t.pageSize, sort: t.sort, search: t.search, filters }),
  )
  const signals = useApi(['audit-signals'], () => securitySignals())
  const chain = useApi(['audit-chain'], () => verifyAuditChain())
  const [open, setOpen] = useState<AuditEvent | null>(null)
  const exp = useAction((reason: string) => exportAudit({ page: 1, pageSize: 500, sort: t.sort, search: t.search, filters }, reason), {
    success: (rows) => `Exported ${rows.length} audit record${rows.length === 1 ? '' : 's'}`,
  })
  if (!can('audit.read')) return <Forbidden />

  const columns: Column<AuditEvent>[] = [
    { key: 'at', label: 'When', sortable: true, required: true, render: (e) => <Mono>{fmtDate(e.at)}</Mono> },
    { key: 'severity', label: 'Severity', sortable: true, render: (e) => <Status value={e.severity} /> },
    { key: 'action', label: 'Action', sortable: true, render: (e) => <span className="font-medium">{labelize(e.action)}</span> },
    { key: 'actorName', label: 'Actor', sortable: true, render: (e) => <span className="text-muted">{e.actorName}</span> },
    { key: 'resourceType', label: 'Resource', render: (e) => <span className="text-muted">{labelize(e.resourceType)}</span> },
    { key: 'summary', label: 'Summary', render: (e) => <span className="block max-w-72 truncate text-muted">{e.summary}</span> },
    { key: 'id', label: 'ID', render: (e) => <Mono>{e.id}</Mono>, defaultHidden: true },
  ]

  return (
    <>
      <PageHeader
        title="Security & audit"
        description="Append-only administrator audit records from the production API. Every sensitive action is recorded server-side with the acting administrator."
        actions={
          <Button variant="outline" size="sm" loading={exp.pending} onClick={() => exp.run('Audit export requested from the administration dashboard')}>
            <Download className="size-3.5" /> Export
          </Button>
        }
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Panel title="Audit chain" bodyClassName="p-4">
          <p className="text-2xl font-semibold">{chain.data?.ok ? 'Intact' : 'Unverified'}</p>
          <p className="mt-1 text-xs text-muted">{chain.data ? `${chain.data.checked} records checked` : 'Checking…'}</p>
        </Panel>
        <Panel title="Failed sign-ins" bodyClassName="p-4">
          <p className="text-2xl font-semibold">{signals.data?.failedLogins ?? '—'}</p>
          <p className="mt-1 text-xs text-muted">Last 24 hours</p>
        </Panel>
        <Panel title="Suspicious activity" bodyClassName="p-4">
          <p className="text-2xl font-semibold">{signals.data?.suspicious ?? '—'}</p>
          <p className="mt-1 text-xs text-muted">Flagged by the backend</p>
        </Panel>
      </div>
      <DataTable
        id="audit"
        columns={columns}
        data={data}
        isLoading={isLoading}
        error={error}
        onRetry={() => mutate()}
        state={t}
        searchPlaceholder="Action, actor, resource or summary"
        filters={[{ key: 'severity', label: 'Severity', options: SEVERITIES.map((s) => ({ value: s, label: labelize(s) })) }]}
        onRowClick={(e) => setOpen(e)}
        emptyTitle="No audit records"
      />
      <Drawer open={!!open} onClose={() => setOpen(null)} title={open ? labelize(open.action) : ''} subtitle={open && <><Status value={open.severity} /><Mono>{open.id}</Mono></>}>
        {open && (
          <div className="flex flex-col gap-4 p-4">
            <KV items={[
              ['When', fmtDate(open.at)],
              ['Actor', `${open.actorName} (${labelize(open.actorRole)})`],
              ['Resource', `${labelize(open.resourceType)} · ${open.resourceLabel || open.resourceId}`],
              ['Summary', open.summary],
              ['Reason', open.reason ?? '—'],
              ['IP', open.ip],
            ]} />
            <Timeline events={[{ id: open.id, at: open.at, label: labelize(open.action), detail: open.summary, actor: open.actorName }]} />
          </div>
        )}
      </Drawer>
    </>
  )
}
