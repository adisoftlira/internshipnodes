import { useState } from 'react'
import { FileText, Save } from 'lucide-react'
import { getSettings, listContent, publishContent, saveContentDraft, updateSettings } from '../api/client'
import type { ContentItem } from '../api/types'
import { useAction, useApi } from '../lib/hooks'
import { useSession } from '../state/session'
import { Button, Empty, ErrorState, Field, Modal, PageHeader, Panel, Skeleton, Status } from '../components/ui'
import { Forbidden } from '../components/shell'
import { fmtDate, labelize } from '../lib/utils'

export default function Content() {
  const { can } = useSession()
  const content = useApi(['content'], () => listContent())
  const settings = useApi(['settings'], () => getSettings())
  const [edit, setEdit] = useState<ContentItem | null>(null)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [note, setNote] = useState('')
  const [patch, setPatch] = useState('')
  const save = useAction((id: string, v: number, t: string, b: string, n: string) => saveContentDraft(id, v, t, b, n), {
    success: 'Draft saved', onSuccess: () => setEdit(null),
  })
  const publish = useAction((id: string, v: number) => publishContent(id, v), { success: 'Content published' })
  const saveSettings = useAction((p: Record<string, unknown>, r: string) => updateSettings(p, r), { success: 'Settings saved' })
  if (!can('content.read')) return <Forbidden />

  const openEdit = (c: ContentItem) => { setEdit(c); setTitle(c.title); setBody(c.body); setNote('') }

  return (
    <>
      <PageHeader title="Content & configuration" description="Public content records and site settings stored in the production database." />
      {content.isLoading && <Skeleton className="h-40 w-full" />}
      {content.error && <ErrorState error={content.error} onRetry={() => content.mutate()} />}
      {content.data && (
        <Panel title="Content records" bodyClassName="p-0">
          {content.data.length === 0 ? (
            <Empty title="No content records" description="Public content items will appear here once created." icon={<FileText className="size-4" />} />
          ) : (
            <ul className="divide-y divide-border">
              {content.data.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-medium">{c.title}</p>
                    <p className="text-xs text-muted">{labelize(c.type)} · updated {fmtDate(c.updatedAt)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Status value={c.status} />
                    <Button size="sm" variant="outline" disabled={!can('content.publish')} onClick={() => openEdit(c)}>Edit</Button>
                    <Button size="sm" disabled={!can('content.publish') || c.status === 'published'} loading={publish.pending} onClick={() => publish.run(c.id, c.version)}>Publish</Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}
      <div className="mt-4">
        <Panel title="Site settings" description="Stored as a JSON object in the production settings record." bodyClassName="p-4">
          {settings.isLoading && <Skeleton className="h-24 w-full" />}
          {settings.error && <ErrorState error={settings.error} onRetry={() => settings.mutate()} />}
          {settings.data && (
            <div className="flex flex-col gap-3">
              <textarea
                className="min-h-40 w-full rounded-md border border-border bg-surface px-2.5 py-2 font-mono text-[12px]"
                value={patch || JSON.stringify(settings.data, null, 2)}
                onChange={(e) => setPatch(e.target.value)}
                spellCheck={false}
              />
              <div className="flex items-center gap-2">
                <Button size="sm" loading={saveSettings.pending} disabled={!can('content.publish') || !patch.trim()} onClick={() => {
                  try { saveSettings.run(JSON.parse(patch), 'Settings updated from the administration dashboard') } catch { /* invalid JSON handled by the button state */ }
                }}>
                  <Save className="size-3.5" /> Save settings
                </Button>
                <span className="text-xs text-muted">Invalid JSON is rejected before it reaches the API.</span>
              </div>
            </div>
          )}
        </Panel>
      </div>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit ? `Edit — ${edit.title}` : ''} footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setEdit(null)}>Cancel</Button>
          <Button loading={save.pending} disabled={!title.trim() || note.trim().length < 3} onClick={() => edit && save.run(edit.id, edit.version, title, body, note)}>Save draft</Button>
        </div>
      }>
        <div className="flex flex-col gap-3 p-4">
          <Field label="Title"><input className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
          <Field label="Body"><textarea className="min-h-32 w-full rounded-md border border-border bg-surface px-2.5 py-2 text-[13px]" value={body} onChange={(e) => setBody(e.target.value)} /></Field>
          <Field label="Change note" hint="Recorded with the draft revision."><input className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        </div>
      </Modal>
    </>
  )
}
