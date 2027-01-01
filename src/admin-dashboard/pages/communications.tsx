import { useState } from 'react'
import { Send } from 'lucide-react'
import { AUDIENCES, createCampaign, listMessages, messageStats } from '../api/client'
import { useAction, useApi, useTableState } from '../lib/hooks'
import { useSession } from '../state/session'
import { DataTable, type Column } from '../components/data-table'
import { Button, Field, Modal, PageHeader, Panel, Select } from '../components/ui'
import { Forbidden } from '../components/shell'
import { fmtDate, labelize } from '../lib/utils'

type MessageRow = { id: string; to: string; subject: string; status: string; at: string }

export default function Communications() {
  const { can } = useSession()
  const t = useTableState({ sort: 'at', dir: 'desc' })
  const { data, isLoading, error, mutate } = useApi(['messages', t.page, t.pageSize, t.search], () => listMessages({ page: t.page, pageSize: t.pageSize, sort: t.sort, search: t.search, filters: {} }))
  const stats = useApi(['message-stats'], () => messageStats())
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [audience, setAudience] = useState(AUDIENCES[0])
  const [channel, setChannel] = useState<'email' | 'in_app'>('email')
  const [body, setBody] = useState('')
  const send = useAction((i: { name: string; audience: string; channel: 'email' | 'in_app'; body: string }) => createCampaign(i), {
    success: 'Campaign queued', onSuccess: () => { setOpen(false); setName(''); setBody('') },
  })
  if (!can('comms.read')) return <Forbidden />

  const columns: Column<MessageRow>[] = [
    { key: 'subject', label: 'Subject', required: true, render: (m) => <span className="font-medium">{m.subject || '(no subject)'}</span> },
    { key: 'to', label: 'Recipient', render: (m) => <span className="text-muted">{m.to}</span> },
    { key: 'status', label: 'Status', render: (m) => <span className="text-muted">{labelize(m.status)}</span> },
    { key: 'at', label: 'Received', render: (m) => <span className="font-mono text-xs">{fmtDate(m.at)}</span> },
  ]

  return (
    <>
      <PageHeader
        title="Communications"
        description="Enquiries received through the public site and outbound campaigns sent through the production backend."
        actions={<Button size="sm" disabled={!can('comms.send')} onClick={() => setOpen(true)}><Send className="size-3.5" /> New campaign</Button>}
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Panel title="Sent" bodyClassName="p-4"><p className="text-2xl font-semibold">{stats.data?.sent ?? '—'}</p></Panel>
        <Panel title="Queued" bodyClassName="p-4"><p className="text-2xl font-semibold">{stats.data?.queued ?? '—'}</p></Panel>
        <Panel title="Failed" bodyClassName="p-4"><p className="text-2xl font-semibold">{stats.data?.failed ?? '—'}</p></Panel>
      </div>
      <DataTable id="messages" columns={columns} data={data} isLoading={isLoading} error={error} onRetry={() => mutate()} state={t} searchPlaceholder="Subject or recipient" emptyTitle="No messages" />
      <Modal open={open} onClose={() => setOpen(false)} title="New campaign" footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button loading={send.pending} disabled={!name.trim() || body.trim().length < 10} onClick={() => send.run({ name: name.trim(), audience, channel, body })}>Queue campaign</Button>
        </div>
      }>
        <div className="flex flex-col gap-3 p-4">
          <Field label="Campaign name"><input className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]" value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Audience">
            <Select value={audience} onChange={(e) => setAudience(e.target.value)}>{AUDIENCES.map((a) => <option key={a} value={a}>{a}</option>)}</Select>
          </Field>
          <Field label="Channel">
            <Select value={channel} onChange={(e) => setChannel(e.target.value as 'email' | 'in_app')}>
              <option value="email">Email</option>
              <option value="in_app">In-app notification</option>
            </Select>
          </Field>
          <Field label="Message" hint="Plain text. Sent exactly as written.">
            <textarea className="min-h-28 w-full rounded-md border border-border bg-surface px-2.5 py-2 text-[13px]" value={body} onChange={(e) => setBody(e.target.value)} />
          </Field>
        </div>
      </Modal>
    </>
  )
}
