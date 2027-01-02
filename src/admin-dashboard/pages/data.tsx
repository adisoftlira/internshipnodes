import { useState } from 'react'
import { Database, ShieldCheck, Upload } from 'lucide-react'
import { commitImport, getGovernance, validateImport, type ImportPreviewRow } from '../api/client'
import { useAction, useApi } from '../lib/hooks'
import { useSession } from '../state/session'
import { Button, Empty, ErrorState, Field, PageHeader, Panel, Select, Skeleton, Textarea } from '../components/ui'
import { Forbidden } from '../components/shell'

export default function DataGov() {
  const { can } = useSession()
  const { data, isLoading, error, mutate } = useApi(['governance'], () => getGovernance())
  const [csv, setCsv] = useState('')
  const [kind, setKind] = useState<'organization' | 'institution'>('organization')
  const [preview, setPreview] = useState<ImportPreviewRow[] | null>(null)
  const validate = useAction((text: string) => validateImport(text), { success: (rows) => `${rows.filter((r) => r.ok).length} of ${rows.length} rows ready` })
  const commit = useAction((rows: ImportPreviewRow[]) => commitImport('import.csv', rows, kind), {
    success: (r) => `Imported ${r.imported} record${r.imported === 1 ? '' : 's'}`,
    onSuccess: () => { setPreview(null); setCsv('') },
  })
  if (!can('data.read')) return <Forbidden />

  return (
    <>
      <PageHeader title="Data governance" description="Import history, duplicate candidates and retention policy reported by the production backend." />
      {isLoading && <Skeleton className="h-40 w-full" />}
      {error && <ErrorState error={error} onRetry={() => mutate()} />}
      {data && (
        <div className="flex flex-col gap-4">
          {can('data.manage') && (
            <Panel title="Bulk import" description="CSV with columns: name, type, town, region, contactEmail." bodyClassName="p-4 gap-3">
              <Field label="Import type">
                <Select value={kind} onChange={(e) => setKind(e.target.value as 'organization' | 'institution')}>
                  <option value="organization">Host organisations</option>
                  <option value="institution">Institutions</option>
                </Select>
              </Field>
              <Field label="CSV content" hint="First row is the header. Records are created as pending for review.">
                <Textarea value={csv} onChange={(e) => { setCsv(e.target.value); setPreview(null) }} placeholder={'name,type,town,region,contactEmail\nAcme Ltd,technology,Kampala,Central,hello@acme.example'} />
              </Field>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" loading={validate.pending} disabled={csv.trim().length < 10} onClick={async () => { const rows = await validate.run(csv); if (rows) setPreview(rows) }}>
                  <Upload className="size-3.5" /> Validate CSV
                </Button>
                {preview && (
                  <Button variant="primary" loading={commit.pending} disabled={!preview.some((r) => r.ok)} onClick={() => commit.run(preview.filter((r) => r.ok))}>
                    Import {preview.filter((r) => r.ok).length} valid row{preview.filter((r) => r.ok).length === 1 ? '' : 's'}
                  </Button>
                )}
              </div>
              {preview && (
                <ul className="max-h-48 overflow-y-auto rounded-md border border-border text-xs">
                  {preview.map((r) => (
                    <li key={r.row} className="flex justify-between gap-2 border-b border-border/60 px-3 py-1.5 last:border-0">
                      <span>Row {r.row}</span>
                      <span className={r.ok ? 'text-primary' : 'text-danger'}>{r.message}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          )}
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
