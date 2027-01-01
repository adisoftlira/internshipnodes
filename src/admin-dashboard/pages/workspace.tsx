import { useState } from 'react'
import { useSession } from '../state/session'
import { Field, KV, PageHeader, Panel, Select, Toggle } from '../components/ui'
import { labelize } from '../lib/utils'

export default function Workspace() {
  const { admin, ws, update } = useSession()
  const [saved, setSaved] = useState(false)

  return (
    <>
      <PageHeader title="My workspace" description="Personal preferences for this administrator account. Stored in this browser only." />
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Account" bodyClassName="p-4">
          <KV items={[
            ['Name', admin.name],
            ['Email', admin.email],
            ['Role', labelize(admin.role)],
            ['Status', labelize(admin.status)],
          ]} />
        </Panel>
        <Panel title="Display" bodyClassName="flex flex-col gap-3 p-4">
          <Field label="Density">
            <Select value={ws.prefs.density} onChange={(e) => { update((w) => ({ ...w, prefs: { ...w.prefs, density: e.target.value as 'comfortable' | 'compact' } })); setSaved(true) }}>
              <option value="comfortable">Comfortable</option>
              <option value="compact">Compact</option>
            </Select>
          </Field>
          <Field label="Default dashboard range">
            <Select value={ws.prefs.dashboardRange} onChange={(e) => { update((w) => ({ ...w, prefs: { ...w.prefs, dashboardRange: e.target.value as '7' | '30' | '90' } })); setSaved(true) }}>
              <option value="7">7 days</option>
              <option value="30">30 days</option>
              <option value="90">90 days</option>
            </Select>
          </Field>
          <Toggle checked={ws.prefs.sidebarCollapsed} onChange={(v) => { update((w) => ({ ...w, prefs: { ...w.prefs, sidebarCollapsed: v } })); setSaved(true) }} label="Collapse sidebar by default" />
          {saved && <p className="text-xs text-muted">Preferences saved in this browser.</p>}
        </Panel>
        <Panel title="Pinned pages" bodyClassName="p-0">
          {ws.pins.length === 0 ? <p className="p-4 text-xs text-muted">Pin pages from the sidebar to reach them quickly.</p> : (
            <ul className="divide-y divide-border">
              {ws.pins.map((p) => <li key={p.href} className="px-4 py-2.5 text-[13px]">{p.label}</li>)}
            </ul>
          )}
        </Panel>
        <Panel title="Recent pages" bodyClassName="p-0">
          {ws.recents.length === 0 ? <p className="p-4 text-xs text-muted">Pages you visit will appear here.</p> : (
            <ul className="divide-y divide-border">
              {ws.recents.map((p) => <li key={p.href} className="px-4 py-2.5 text-[13px]">{p.label}</li>)}
            </ul>
          )}
        </Panel>
      </div>
    </>
  )
}
