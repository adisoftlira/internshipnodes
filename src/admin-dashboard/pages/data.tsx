import { Database, ShieldCheck } from 'lucide-react'
import { getGovernance } from '../api/client'
import { useApi } from '../lib/hooks'
import { useSession } from '../state/session'
import { Empty, ErrorState, PageHeader, Panel, Skeleton } from '../components/ui'
import { Forbidden } from '../components/shell'

export default function DataGov() {
  const { can } = useSession()
  const { data, isLoading, error, mutate } = useApi(['governance'], () => getGovernance())
  if (!can('data.read')) return <Forbidden />

  return (
    <>
      <PageHeader title="Data governance" description="Import history, duplicate candidates and retention policy reported by the production backend." />
      {isLoading && <Skeleton className="h-40 w-full" />}
      {error && <ErrorState error={error} onRetry={() => mutate()} />}
      {data && (
        <div className="flex flex-col gap-4">
          <Panel title="Imports" bodyClassName="p-0">
            {data.imports.length === 0 ? <Empty title="No imports recorded" description="Bulk import runs will appear here." icon={<Database className="size-4" />} /> : (
              <ul className="divide-y divide-border">
                {data.imports.map((i, n) => (
                  <li key={n} className="flex items-center justify-between px-4 py-2.5 text-[13px]">
                    <span>{String((i as Record<string, unknown>).name ?? `Import ${n + 1}`)}</span>
                    <span className="text-xs text-muted">{String((i as Record<string, unknown>).status ?? '')}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="Duplicate candidates" bodyClassName="p-0">
            {data.duplicates.length === 0 ? <Empty title="No duplicate candidates" description="Records flagged as possible duplicates will appear here." icon={<ShieldCheck className="size-4" />} /> : (
              <ul className="divide-y divide-border">
                {data.duplicates.map((d, n) => (
                  <li key={n} className="px-4 py-2.5 text-[13px]">{String((d as Record<string, unknown>).label ?? `Group ${n + 1}`)}</li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="Retention" bodyClassName="p-0">
            {data.retention.length === 0 ? <Empty title="No retention rules reported" description="Retention policy entries will appear here." /> : (
              <ul className="divide-y divide-border">
                {data.retention.map((r, n) => (
                  <li key={n} className="px-4 py-2.5 text-[13px]">{String((r as Record<string, unknown>).name ?? `Rule ${n + 1}`)}</li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      )}
    </>
  )
}
