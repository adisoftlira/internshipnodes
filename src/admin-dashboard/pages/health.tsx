import { RefreshCw } from 'lucide-react'
import { getHealth } from '../api/client'
import { useApi } from '../lib/hooks'
import { useSession } from '../state/session'
import { Button, ErrorState, KV, PageHeader, Panel, Skeleton, Status } from '../components/ui'
import { Forbidden } from '../components/shell'
import { fmtDate, labelize } from '../lib/utils'

type HealthPayload = Record<string, unknown>

function asRows(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) return value as Record<string, unknown>[]
  if (value && typeof value === 'object') return Object.entries(value as Record<string, unknown>).map(([k, v]) => ({ name: k, value: v }))
  return []
}

export default function Health() {
  const { can } = useSession()
  const { data, isLoading, error, mutate } = useApi(['health'], () => getHealth())
  if (!can('health.read')) return <Forbidden />

  const payload = (data ?? {}) as HealthPayload
  const checks = asRows(payload.checks ?? payload.services ?? payload.components)
  const jobs = asRows(payload.jobs ?? payload.queues ?? payload.workers)
  const summary = Object.entries(payload).filter(([, v]) => typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean')

  return (
    <>
      <PageHeader
        title="Platform health"
        description="Live operational health reported by the production backend. Values are read from the API on every visit; nothing is simulated."
        actions={<Button variant="outline" size="sm" onClick={() => mutate()}><RefreshCw className="size-3.5" /> Refresh</Button>}
      />
      {isLoading && <Skeleton className="h-40 w-full" />}
      {error && <ErrorState error={error} onRetry={() => mutate()} />}
      {!isLoading && !error && (
        <div className="flex flex-col gap-4">
          <Panel title="Reported status" bodyClassName="p-4">
            {summary.length === 0 ? (
              <p className="text-xs text-muted">The backend returned no scalar health fields.</p>
            ) : (
              <KV items={summary.map(([k, v]) => [labelize(k), String(v)])} />
            )}
          </Panel>
          <Panel title="Service checks" bodyClassName="p-0">
            {checks.length === 0 ? (
              <p className="p-4 text-xs text-muted">No per-service checks were returned.</p>
            ) : (
              <ul className="divide-y divide-border">
                {checks.map((c, i) => (
                  <li key={i} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px]">
                    <span className="font-medium">{String(c.name ?? c.service ?? c.id ?? `Check ${i + 1}`)}</span>
                    <Status value={String(c.status ?? c.state ?? 'unknown')} />
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="Background jobs" bodyClassName="p-0">
            {jobs.length === 0 ? (
              <p className="p-4 text-xs text-muted">No background job telemetry was returned.</p>
            ) : (
              <ul className="divide-y divide-border">
                {jobs.map((j, i) => (
                  <li key={i} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px]">
                    <span className="font-medium">{String(j.name ?? j.id ?? `Job ${i + 1}`)}</span>
                    <span className="text-xs text-muted">{String(j.status ?? j.state ?? '')}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <p className="text-xs text-muted">Last read {fmtDate(new Date().toISOString())}.</p>
        </div>
      )}
    </>
  )
}
