import { useState } from 'react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { getAnalytics } from '../api/client'
import { useApi } from '../lib/hooks'
import { useSession } from '../state/session'
import { ErrorState, PageHeader, Panel, Segmented, Skeleton } from '../components/ui'
import { Forbidden } from '../components/shell'
import { fmtNum } from '../lib/utils'

const RANGES = [
  { id: '7', label: '7 days' },
  { id: '30', label: '30 days' },
  { id: '90', label: '90 days' },
] as const

const SEGMENTS = [
  { id: 'all', label: 'All users' },
  { id: 'student', label: 'Students' },
  { id: 'host', label: 'Hosts' },
  { id: 'institution', label: 'Institutions' },
] as const

export default function Analytics() {
  const { can } = useSession()
  const [range, setRange] = useState<'7' | '30' | '90'>('30')
  const [segment, setSegment] = useState<'all' | 'student' | 'host' | 'institution'>('all')
  const { data, isLoading, error, mutate } = useApi(['analytics', range, segment], () => getAnalytics(Number(range), segment))
  if (!can('analytics.read')) return <Forbidden />

  const series = (data?.series ?? []).map((p) => ({ ...p, label: new Date(p.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) }))

  return (
    <>
      <PageHeader
        title="Analytics"
        description="Registration, activity and supply trends computed from live production records. Empty periods are shown as zero rather than filled with sample data."
        actions={
          <div className="flex flex-wrap gap-2">
            <Segmented label="Date range" value={range} onChange={setRange} options={RANGES as unknown as { id: '7' | '30' | '90'; label: string }[]} />
            <Segmented label="User segment" value={segment} onChange={setSegment} options={SEGMENTS as unknown as { id: 'all' | 'student' | 'host' | 'institution'; label: string }[]} />
          </div>
        }
      />
      {isLoading && <Skeleton className="h-64 w-full" />}
      {error && <ErrorState error={error} onRetry={() => mutate()} />}
      {!isLoading && !error && (
        <div className="flex flex-col gap-4">
          <Panel title="Registrations and activity" description={`Last ${range} days`} bodyClassName="p-4">
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={series} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} stroke="var(--color-muted-foreground)" />
                  <YAxis tick={{ fontSize: 11 }} stroke="var(--color-muted-foreground)" allowDecimals={false} />
                  <Tooltip contentStyle={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', fontSize: 12 }} />
                  <Area type="monotone" dataKey="registrations" name="Registrations" stroke="var(--color-primary)" fill="var(--color-primary-soft)" />
                  <Area type="monotone" dataKey="active" name="Active" stroke="var(--color-accent)" fill="var(--color-accent-soft)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </Panel>
          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title="Users by role" bodyClassName="p-4">
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data?.roles ?? []} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                    <XAxis dataKey="type" tick={{ fontSize: 11 }} stroke="var(--color-muted-foreground)" />
                    <YAxis tick={{ fontSize: 11 }} stroke="var(--color-muted-foreground)" allowDecimals={false} />
                    <Tooltip contentStyle={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', fontSize: 12 }} />
                    <Bar dataKey="n" name="Users" fill="var(--color-primary)" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Panel>
            <Panel title="Application funnel" bodyClassName="p-4">
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data?.funnel ?? []} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                    <XAxis dataKey="stage" tick={{ fontSize: 11 }} stroke="var(--color-muted-foreground)" />
                    <YAxis tick={{ fontSize: 11 }} stroke="var(--color-muted-foreground)" allowDecimals={false} />
                    <Tooltip contentStyle={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', fontSize: 12 }} />
                    <Bar dataKey="n" name="Applications" fill="var(--color-accent)" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Panel>
          </div>
          <Panel title="Supply by category" bodyClassName="p-0">
            {(data?.supply ?? []).length === 0 ? (
              <p className="p-4 text-xs text-muted">No published placements yet.</p>
            ) : (
              <ul className="divide-y divide-border">
                {(data?.supply ?? []).map((s) => (
                  <li key={s.category} className="flex items-center justify-between px-4 py-2.5 text-[13px]">
                    <span>{s.category}</span>
                    <span className="font-mono text-xs text-muted">{fmtNum(s.slots)} placements</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      )}
    </>
  )
}
