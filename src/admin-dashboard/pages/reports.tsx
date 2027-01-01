import { useState } from 'react'
import { Download, FileText } from 'lucide-react'
import { DATASETS, exportReport, listReports, runReport, saveReport, type DatasetKey } from '../api/client'
import { useAction, useApi } from '../lib/hooks'
import { useSession } from '../state/session'
import { Button, Empty, ErrorState, Field, PageHeader, Panel, Select, Skeleton } from '../components/ui'
import { Forbidden } from '../components/shell'
import { fmtNum } from '../lib/utils'

const KEYS = Object.keys(DATASETS) as DatasetKey[]

export default function Reports() {
  const { can } = useSession()
  const [dataset, setDataset] = useState<DatasetKey>('users')
  const [range, setRange] = useState('30')
  const [status, setStatus] = useState('')
  const [name, setName] = useState('')
  const saved = useApi(['reports'], () => listReports())
  const [result, setResult] = useState<{ rows: Record<string, unknown>[]; total: number } | null>(null)
  const [runError, setRunError] = useState<unknown>(null)
  const run = useAction(async (d: DatasetKey, f: string[], r: number, s?: string) => {
    setRunError(null)
    try {
      const out = await runReport(d, f, r, s)
      setResult(out as { rows: Record<string, unknown>[]; total: number })
      return out
    } catch (e) { setRunError(e); throw e }
  }, { success: (r) => `${r.total} rows` })
  const exp = useAction((n: string, d: DatasetKey, f: string[], r: number, s: string | undefined) => exportReport(n, d, f, r, s, 'Report export requested from the administration dashboard'), {
    success: (r) => `Exported ${r.total} rows`,
  })
  const save = useAction((n: string, d: DatasetKey, f: string[], r: number) => saveReport({ name: n, dataset: d, fields: f, rangeDays: r, status: undefined } as never), { success: 'Report saved' })
  if (!can('reports.export')) return <Forbidden />

  const fields = [...DATASETS[dataset].fields]
  const rows = result?.rows ?? []

  return (
    <>
      <PageHeader title="Report studio" description="Build a report from live production records, preview the rows, then export or save the definition." />
      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        <Panel title="Report definition" bodyClassName="flex flex-col gap-3 p-4">
          <Field label="Dataset">
            <Select value={dataset} onChange={(e) => setDataset(e.target.value as DatasetKey)}>
              {KEYS.map((k) => <option key={k} value={k}>{DATASETS[k].label}</option>)}
            </Select>
          </Field>
          <Field label="Date range">
            <Select value={range} onChange={(e) => setRange(e.target.value)}>
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
              <option value="90">Last 90 days</option>
            </Select>
          </Field>
          <Field label="Status filter" hint="Leave blank to include every status.">
            <Select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All statuses</option>
              <option value="active">Active</option>
              <option value="pending">Pending</option>
              <option value="published">Published</option>
              <option value="suspended">Suspended</option>
            </Select>
          </Field>
          <Field label="Report name" hint="Used when saving or exporting.">
            <input className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Active students — January" />
          </Field>
          <div className="flex flex-wrap gap-2 pt-1">
            <Button loading={run.pending} onClick={() => run.run(dataset, fields, Number(range), status || undefined)}>Run report</Button>
            <Button variant="outline" loading={exp.pending} disabled={!name.trim()} onClick={() => exp.run(name.trim(), dataset, fields, Number(range), status || undefined)}>
              <Download className="size-3.5" /> Export
            </Button>
            <Button variant="ghost" loading={save.pending} disabled={!name.trim()} onClick={() => save.run(name.trim(), dataset, fields, Number(range))}>Save</Button>
          </div>
          <p className="text-xs text-muted">Fields: {fields.join(', ')}</p>
        </Panel>
        <Panel title="Preview" description={result ? `${fmtNum(result.total)} rows` : 'Run a report to see rows'} bodyClassName="p-0">
          {runError ? <ErrorState error={runError} onRetry={() => run.run(dataset, fields, Number(range), status || undefined)} /> : null}
          {!result && !runError && <Empty title="No report run yet" description="Choose a dataset and press Run report." icon={<FileText className="size-4" />} />}
          {result && rows.length === 0 && <Empty title="No matching records" description="The selected dataset has no rows for these filters." />}
          {result && rows.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12px]">
                <thead className="border-b border-border text-muted">
                  <tr>{fields.map((f) => <th key={f} className="whitespace-nowrap px-3 py-2 font-medium">{f}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rows.slice(0, 100).map((r: Record<string, unknown>, i: number) => (
                    <tr key={i}>{fields.map((f) => <td key={f} className="max-w-56 truncate px-3 py-1.5">{String(r[f] ?? '')}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
      <div className="mt-4">
        <Panel title="Saved reports" bodyClassName="p-0">
          {saved.isLoading ? <Skeleton className="h-20 w-full" /> : (saved.data ?? []).length === 0 ? (
            <Empty title="No saved reports" description="Saved report definitions will appear here." />
          ) : (
            <ul className="divide-y divide-border">
              {(saved.data ?? []).map((r) => (
                <li key={r.id} className="flex items-center justify-between px-4 py-2.5 text-[13px]">
                  <span className="font-medium">{r.name}</span>
                  <span className="text-xs text-muted">{r.dataset}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  )
}
