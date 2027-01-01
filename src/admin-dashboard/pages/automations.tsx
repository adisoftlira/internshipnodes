import { Bot, Play } from 'lucide-react'
import { listAutomations, runAutomationNow, setAutomationStatus } from '../api/client'
import { useAction, useApi } from '../lib/hooks'
import { useSession } from '../state/session'
import { Button, Empty, ErrorState, PageHeader, Panel, Skeleton, Status } from '../components/ui'
import { Forbidden } from '../components/shell'
import { fmtDate } from '../lib/utils'

export default function Automations() {
  const { can } = useSession()
  const { data, isLoading, error, mutate } = useApi(['automations'], () => listAutomations())
  const toggle = useAction((id: string, v: number, s: 'active' | 'paused') => setAutomationStatus(id, v, s), { success: 'Automation updated' })
  const runNow = useAction((id: string) => runAutomationNow(id), { success: 'Automation triggered' })
  if (!can('health.read')) return <Forbidden />

  return (
    <>
      <PageHeader title="Workflow automations" description="Scheduled backend jobs and their run state. Controls are enforced server-side." />
      {isLoading && <Skeleton className="h-40 w-full" />}
      {error && <ErrorState error={error} onRetry={() => mutate()} />}
      {data && (
        <Panel title="Automations" bodyClassName="p-0">
          {data.length === 0 ? (
            <Empty title="No automations registered" description="Scheduled jobs reported by the backend will appear here." icon={<Bot className="size-4" />} />
          ) : (
            <ul className="divide-y divide-border">
              {data.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-medium">{a.name}</p>
                    <p className="text-xs text-muted">{a.trigger} · last run {a.lastRunAt ? fmtDate(a.lastRunAt) : 'never'}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Status value={a.status} />
                    <Button size="sm" variant="outline" disabled={!can('automations.manage')} loading={runNow.pending} onClick={() => runNow.run(a.id)}>
                      <Play className="size-3.5" /> Run now
                    </Button>
                    <Button size="sm" variant="ghost" disabled={!can('automations.manage')} loading={toggle.pending} onClick={() => toggle.run(a.id, a.version, a.status === 'active' ? 'paused' : 'active')}>
                      {a.status === 'active' ? 'Pause' : 'Resume'}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}
    </>
  )
}
