import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDown, ArrowUp, Eye, History, Plus, RotateCcw, Save, Trash2 } from 'lucide-react'
import {
  deleteSiteAnnouncement,
  deleteSiteFeature,
  deleteSiteNavigationItem,
  deleteSiteSection,
  listSiteAnnouncements,
  listSiteContentVersions,
  listSiteFeatures,
  listSiteNavigation,
  listSitePages,
  listSiteSections,
  reorderSiteSections,
  restoreSiteContentVersion,
  saveSiteAnnouncement,
  saveSiteFeature,
  saveSiteNavigationItem,
  saveSitePage,
  saveSiteSection,
  type SiteAnnouncementRecord,
  type SiteContentVersionRecord,
  type SiteFeatureRecord,
  type SiteNavigationRecord,
  type SitePageRecord,
  type SiteSectionRecord,
} from '../api/cms'
import { useAction, useApi } from '../lib/hooks'
import { useSession } from '../state/session'
import { Button, Empty, ErrorState, Field, Modal, PageHeader, Panel, Select, Skeleton, Status, Tabs, Textarea } from '../components/ui'
import { Forbidden } from '../components/shell'
import { MediaSlotPicker } from '../components/media-slot-picker'
import { ago, fmtDate } from '../lib/utils'

const DEFAULT_NAV_HREF = '/internships'
const PAGE_KEYS = ['home', 'about', 'contact', 'features', 'how-it-works', 'help', 'terms', 'privacy', 'cv', 'report'] as const
const PAGE_LABELS: Record<string, string> = {
  home: 'Homepage', about: 'About', contact: 'Contact', features: 'Features', 'how-it-works': 'How it works',
  help: 'Help centre', terms: 'Terms of Service', privacy: 'Privacy Policy', cv: 'CV Builder', report: 'Report guidance',
}

type Tab = 'overview' | 'pages' | 'sections' | 'features' | 'announcements' | 'navigation' | 'history'

/** Strips anything that is not a small allowlist of formatting tags. */
export function sanitizeRichText(html: string): string {
  const allowed = new Set(['P', 'BR', 'STRONG', 'B', 'EM', 'I', 'U', 'H2', 'H3', 'UL', 'OL', 'LI', 'A', 'BLOCKQUOTE'])
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html')
  const root = doc.body.firstElementChild
  if (!root) return ''
  const walk = (node: Element) => {
    for (const child of Array.from(node.children)) {
      if (!allowed.has(child.tagName)) {
        child.replaceWith(...Array.from(child.childNodes))
        continue
      }
      for (const attr of Array.from(child.attributes)) {
        const keep = child.tagName === 'A' && attr.name === 'href' && /^(https:\/\/|\/)/.test(attr.value)
        if (!keep) child.removeAttribute(attr.name)
      }
      if (child.tagName === 'A') { child.setAttribute('rel', 'noopener noreferrer'); child.setAttribute('target', '_blank') }
      walk(child)
    }
  }
  walk(root)
  return root.innerHTML
}

function RichText({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (ref.current && ref.current.innerHTML !== value) ref.current.innerHTML = value
  }, [value])
  const exec = (command: string, arg?: string) => {
    ref.current?.focus()
    document.execCommand(command, false, arg)
    onChange(sanitizeRichText(ref.current?.innerHTML ?? ''))
  }
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-muted">{label}</span>
      <div className="flex flex-wrap gap-1 rounded-t-md border border-b-0 border-border bg-raised p-1">
        <Button type="button" size="sm" variant="ghost" onClick={() => exec('formatBlock', 'h2')}>H2</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => exec('formatBlock', 'h3')}>H3</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => exec('formatBlock', 'p')}>Paragraph</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => exec('bold')}><strong>B</strong></Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => exec('italic')}><em>I</em></Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => exec('insertUnorderedList')}>• List</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => exec('insertOrderedList')}>1. List</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => { const href = window.prompt('Link address (https:// or /path)'); if (href && /^(https:\/\/|\/)/.test(href)) exec('createLink', href) }}>Link</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => exec('removeFormat')}>Clear</Button>
      </div>
      <div
        ref={ref}
        contentEditable
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        onInput={(event) => onChange(sanitizeRichText((event.target as HTMLDivElement).innerHTML))}
        className="min-h-40 rounded-b-md border border-border bg-surface px-3 py-2 text-[13px] leading-relaxed outline-none [&_h2]:mt-3 [&_h2]:text-base [&_h2]:font-semibold [&_h3]:mt-2 [&_h3]:font-semibold [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_a]:text-primary [&_a]:underline"
      />
    </div>
  )
}

function Preview({ heading, body, ctaLabel, ctaHref }: { heading?: string | null; body?: string | null; ctaLabel?: string | null; ctaHref?: string | null }) {
  return (
    <div className="rounded-lg border border-dashed border-border-strong bg-surface p-4">
      <p className="mb-2 font-mono text-[10px] tracking-wider text-subtle uppercase">Preview</p>
      {heading && <h3 className="text-lg font-semibold">{heading}</h3>}
      <div className="mt-2 text-[13px] leading-relaxed text-muted [&_h2]:mt-3 [&_h2]:text-base [&_h2]:font-semibold [&_h3]:font-semibold [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_a]:text-primary [&_a]:underline" dangerouslySetInnerHTML={{ __html: sanitizeRichText(body ?? '') }} />
      {ctaLabel && ctaHref && <span className="mt-3 inline-flex rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground">{ctaLabel}</span>}
    </div>
  )
}

function VersionHistory({ entityType, entityId, onRestored }: { entityType: string; entityId: string; onRestored: () => void }) {
  const versions = useApi(['versions', entityType, entityId], () => listSiteContentVersions(entityType, entityId))
  const restore = useAction((id: string) => restoreSiteContentVersion(id), { success: 'Previous version restored', onSuccess: onRestored })
  if (versions.isLoading) return <Skeleton className="h-20 w-full" />
  if (versions.error) return <ErrorState error={versions.error} onRetry={() => versions.mutate()} />
  const rows: SiteContentVersionRecord[] = versions.data ?? []
  if (!rows.length) return <p className="text-xs text-muted">No saved versions yet. Saving a section records a version.</p>
  return (
    <ul className="divide-y divide-border">
      {rows.map((v) => (
        <li key={v.id} className="flex items-center justify-between gap-3 py-2">
          <div className="min-w-0">
            <p className="text-[13px]">Version {v.version}</p>
            <p className="truncate text-xs text-muted">{fmtDate(v.createdAt)}{v.changeSummary ? ` · ${v.changeSummary}` : ''}</p>
          </div>
          <Button size="sm" variant="outline" loading={restore.pending} onClick={() => restore.run(v.id)}>
            <RotateCcw className="size-3.5" /> Restore
          </Button>
        </li>
      ))}
    </ul>
  )
}

export default function WebsiteCms() {
  const { can } = useSession()
  const [tab, setTab] = useState<Tab>('overview')
  const [pageKey, setPageKey] = useState<string>('home')
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<SiteSectionRecord | null>(null)
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [dirty, setDirty] = useState(false)
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const [historyFor, setHistoryFor] = useState<SiteSectionRecord | null>(null)
  const [featureEdit, setFeatureEdit] = useState<SiteFeatureRecord | null>(null)
  const [featureDraft, setFeatureDraft] = useState<Record<string, string>>({})
  const [announcementEdit, setAnnouncementEdit] = useState<SiteAnnouncementRecord | null>(null)
  const [announcementDraft, setAnnouncementDraft] = useState<Record<string, string>>({})
  const [navEdit, setNavEdit] = useState<SiteNavigationRecord | null>(null)
  const [navDraft, setNavDraft] = useState<Record<string, string>>({})
  const [pageEdit, setPageEdit] = useState<SitePageRecord | null>(null)
  const [pageDraft, setPageDraft] = useState<Record<string, string>>({})

  const pages = useApi(['cms-pages'], listSitePages)
  const sections = useApi(['cms-sections', pageKey], () => listSiteSections(pageKey))
  const allSections = useApi(['cms-sections-all'], () => listSiteSections())
  const features = useApi(['cms-features'], listSiteFeatures)
  const announcements = useApi(['cms-announcements'], listSiteAnnouncements)
  const navigation = useApi(['cms-navigation'], listSiteNavigation)

  const saveSection = useAction((id: string | null, data: Record<string, unknown>, note: string) => saveSiteSection(id, data, note), {
    success: 'Section saved', onSuccess: () => { setDirty(false); setSavedAt(new Date().toISOString()) },
  })
  const removeSection = useAction((id: string) => deleteSiteSection(id), { success: 'Section deleted', onSuccess: () => setEditing(null) })
  const reorder = useAction((ids: string[]) => reorderSiteSections(pageKey, ids), { success: 'Section order updated' })
  const saveFeature = useAction((id: string | null, data: Record<string, unknown>) => saveSiteFeature(id, data), { success: 'Feature saved', onSuccess: () => setFeatureEdit(null) })
  const removeFeature = useAction((id: string) => deleteSiteFeature(id), { success: 'Feature deleted' })
  const saveAnnouncement = useAction((id: string | null, data: Record<string, unknown>) => saveSiteAnnouncement(id, data), { success: 'Announcement saved', onSuccess: () => setAnnouncementEdit(null) })
  const removeAnnouncement = useAction((id: string) => deleteSiteAnnouncement(id), { success: 'Announcement deleted' })
  const saveNav = useAction((id: string | null, data: Record<string, unknown>) => saveSiteNavigationItem(id, data), { success: 'Navigation item saved', onSuccess: () => setNavEdit(null) })
  const removeNav = useAction((id: string) => deleteSiteNavigationItem(id), { success: 'Navigation item deleted' })
  const savePage = useAction((key: string, data: Record<string, unknown>) => saveSitePage(key, data), { success: 'Page saved', onSuccess: () => setPageEdit(null) })

  const openSection = useCallback((section: SiteSectionRecord) => {
    setEditing(section)
    setDraft({
      sectionKey: section.sectionKey, label: section.label, heading: section.heading ?? '', body: section.body ?? '',
      imageSlot: section.imageSlot ?? '', ctaLabel: section.ctaLabel ?? '', ctaHref: section.ctaHref ?? '',
      sortOrder: String(section.sortOrder), status: section.status,
    })
    setDirty(false)
    setSavedAt(null)
  }, [])

  // Debounced autosave of the open section draft.
  useEffect(() => {
    if (!editing || !dirty) return
    const timer = setTimeout(() => {
      saveSection.run(editing.id, { ...draft, pageKey: editing.pageKey, sortOrder: Number(draft.sortOrder) || 0 }, 'Autosaved draft')
    }, 1200)
    return () => clearTimeout(timer)
  }, [draft, dirty, editing]) // eslint-disable-line react-hooks/exhaustive-deps

  const sectionRows = sections.data ?? []
  const filteredSections = useMemo(() => sectionRows.filter((s) => !query || `${s.label} ${s.sectionKey} ${s.heading ?? ''}`.toLowerCase().includes(query.toLowerCase())), [sectionRows, query])
  const all = allSections.data ?? []
  const publishedCount = all.filter((s) => s.status === 'published').length
  const draftCount = all.filter((s) => s.status === 'draft').length
  const recent = [...all].sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? ''))).slice(0, 5)
  const needsAttention = all.filter((s) => s.status === 'published' && (!s.heading || !s.body))

  if (!can('content.read')) return <Forbidden />

  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'pages', label: 'Website pages', count: pages.data?.length },
    { id: 'sections', label: 'Page sections', count: all.length },
    { id: 'features', label: 'Features & services', count: features.data?.length },
    { id: 'announcements', label: 'Announcements', count: announcements.data?.length },
    { id: 'navigation', label: 'Navigation & footer', count: navigation.data?.length },
    { id: 'history', label: 'Content history' },
  ]

  return (
    <>
      <PageHeader
        title="Website content"
        description="Edit the public website — pages, sections, features, announcements and navigation — without a code change or redeployment. Drafts stay private until published."
        actions={<Link to={'/'} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-xs text-muted hover:text-foreground"><Eye className="size-3.5" /> View live site</Link>}
      />
      <Tabs tabs={tabs} value={tab} onChange={setTab} className="mb-4" />

      {tab === 'overview' && (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border md:grid-cols-4">
            {[
              ['Published sections', publishedCount],
              ['Drafts', draftCount],
              ['Published features', (features.data ?? []).filter((f) => f.status === 'published').length],
              ['Needs attention', needsAttention.length],
            ].map(([label, value]) => (
              <div key={String(label)} className="flex flex-col gap-1 bg-surface px-3 py-3">
                <span className="text-xs text-muted">{label}</span>
                <span className="font-mono text-xl">{value}</span>
              </div>
            ))}
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title="Recently updated" bodyClassName="p-0">
              {allSections.isLoading ? <Skeleton className="h-32 w-full" /> : recent.length === 0 ? (
                <Empty title="No sections yet" description="Create a section on any page to start managing its content." />
              ) : (
                <ul className="divide-y divide-border">
                  {recent.map((s) => (
                    <li key={s.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-medium">{s.label}</p>
                        <p className="text-xs text-muted">{PAGE_LABELS[s.pageKey] ?? s.pageKey} · {ago(s.updatedAt ?? '')}</p>
                      </div>
                      <Status value={s.status} />
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
            <Panel title="Content requiring attention" bodyClassName="p-0">
              {needsAttention.length === 0 ? (
                <Empty title="Nothing needs attention" description="Published sections all have a heading and body." />
              ) : (
                <ul className="divide-y divide-border">
                  {needsAttention.map((s) => (
                    <li key={s.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-medium">{s.label}</p>
                        <p className="text-xs text-muted">{PAGE_LABELS[s.pageKey] ?? s.pageKey} · missing heading or body</p>
                      </div>
                      <Button size="sm" variant="outline" onClick={() => { setPageKey(s.pageKey); setTab('sections'); openSection(s) }}>Fix</Button>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>
        </div>
      )}

      {tab === 'pages' && (
        <Panel title="Website pages" description="Page-level heading, introduction and publication status." bodyClassName="p-0">
          {pages.isLoading && <Skeleton className="h-40 w-full" />}
          {pages.error && <ErrorState error={pages.error} onRetry={() => pages.mutate()} />}
          {pages.data && (
            <ul className="divide-y divide-border">
              {pages.data.map((p) => (
                <li key={p.key} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="text-[13px] font-medium">{PAGE_LABELS[p.key] ?? p.key}</p>
                    <p className="truncate text-xs text-muted">{p.title || 'No heading set'}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Status value={p.status ?? 'draft'} />
                    <Button size="sm" variant="outline" disabled={!can('content.publish')} onClick={() => {
                      setPageEdit(p)
                      setPageDraft({ eyebrow: p.eyebrow ?? '', title: p.title ?? '', description: p.description ?? '', body: p.body ?? '', status: p.status ?? 'draft' })
                    }}>Edit</Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}

      {tab === 'sections' && (
        <div className="grid gap-4 lg:grid-cols-[20rem_minmax(0,1fr)]">
          <Panel title="Sections" bodyClassName="p-3">
            <div className="mb-3 flex flex-col gap-2">
              <Select aria-label="Page" value={pageKey} onChange={(e) => { setPageKey(e.target.value); setEditing(null) }}>
                {PAGE_KEYS.map((k) => <option key={k} value={k}>{PAGE_LABELS[k]}</option>)}
              </Select>
              <input className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]" placeholder="Search sections" value={query} onChange={(e) => setQuery(e.target.value)} />
              <Button size="sm" variant="outline" disabled={!can('content.publish')} onClick={() => {
                const blank: SiteSectionRecord = { id: '', pageKey, sectionKey: `section-${Date.now().toString(36)}`, label: 'New section', heading: '', body: '', imageSlot: '', ctaLabel: '', ctaHref: '', sortOrder: (sectionRows.at(-1)?.sortOrder ?? 0) + 10, status: 'draft' }
                setEditing(blank)
                setDraft({ sectionKey: blank.sectionKey, label: blank.label, heading: '', body: '', imageSlot: '', ctaLabel: '', ctaHref: '', sortOrder: String(blank.sortOrder), status: 'draft' })
                setDirty(true)
              }}><Plus className="size-3.5" /> New section</Button>
            </div>
            {sections.isLoading && <Skeleton className="h-40 w-full" />}
            {sections.error && <ErrorState error={sections.error} onRetry={() => sections.mutate()} />}
            {!sections.isLoading && filteredSections.length === 0 && <Empty title="No sections on this page" description="Create a section to publish content here." />}
            <ul className="flex flex-col gap-1">
              {filteredSections.map((s, index) => (
                <li key={s.id} className="flex items-center gap-1">
                  <button onClick={() => openSection(s)} className={`flex min-w-0 flex-1 flex-col rounded-md px-2 py-1.5 text-left hover:bg-raised ${editing?.id === s.id ? 'bg-raised' : ''}`}>
                    <span className="truncate text-[13px]">{s.label}</span>
                    <span className="truncate text-[11px] text-muted">{s.sectionKey} · {s.status}</span>
                  </button>
                  <Button size="icon" variant="ghost" aria-label="Move up" disabled={index === 0 || !can('content.publish')} onClick={() => {
                    const ids = filteredSections.map((x) => x.id)
                    ;[ids[index - 1], ids[index]] = [ids[index], ids[index - 1]]
                    reorder.run(ids)
                  }}><ArrowUp className="size-3.5" /></Button>
                  <Button size="icon" variant="ghost" aria-label="Move down" disabled={index === filteredSections.length - 1 || !can('content.publish')} onClick={() => {
                    const ids = filteredSections.map((x) => x.id)
                    ;[ids[index + 1], ids[index]] = [ids[index], ids[index + 1]]
                    reorder.run(ids)
                  }}><ArrowDown className="size-3.5" /></Button>
                </li>
              ))}
            </ul>
          </Panel>

          <Panel
            title={editing ? (editing.id ? `Edit section — ${editing.label}` : 'New section') : 'Select a section'}
            description={editing ? `${PAGE_LABELS[editing.pageKey] ?? editing.pageKey} · ${dirty ? 'Unsaved changes' : savedAt ? `Saved ${ago(savedAt)}` : 'Saved'}` : 'Choose a section on the left to edit its content.'}
            action={editing ? (
              <div className="flex gap-2">
                {editing.id && <Button size="sm" variant="ghost" onClick={() => setHistoryFor(editing)}><History className="size-3.5" /> History</Button>}
                {editing.id && <Button size="sm" variant="ghost" loading={removeSection.pending} onClick={() => { if (window.confirm('Delete this section? This cannot be undone.')) removeSection.run(editing.id) }}><Trash2 className="size-3.5" /></Button>}
              </div>
            ) : undefined}
            bodyClassName="p-4"
          >
            {!editing ? <Empty title="No section selected" description="Pick a section from the list, or create a new one." /> : (
              <div className="flex flex-col gap-3">
                <div className="grid gap-3 md:grid-cols-2">
                  <Field label="Section label"><input className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]" value={draft.label ?? ''} onChange={(e) => { setDraft({ ...draft, label: e.target.value }); setDirty(true) }} /></Field>
                  <Field label="Section key" hint="Lowercase letters, numbers and hyphens."><input className="h-8 w-full rounded-md border border-border bg-surface px-2.5 font-mono text-[12px]" value={draft.sectionKey ?? ''} onChange={(e) => { setDraft({ ...draft, sectionKey: e.target.value }); setDirty(true) }} /></Field>
                </div>
                <Field label="Heading"><input className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]" value={draft.heading ?? ''} onChange={(e) => { setDraft({ ...draft, heading: e.target.value }); setDirty(true) }} /></Field>
                <RichText label="Body" value={draft.body ?? ''} onChange={(v) => { setDraft({ ...draft, body: v }); setDirty(true) }} />
                <div className="grid gap-3 md:grid-cols-2">
                  <Field label="Button label"><input className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]" value={draft.ctaLabel ?? ''} onChange={(e) => { setDraft({ ...draft, ctaLabel: e.target.value }); setDirty(true) }} /></Field>
                  <Field label="Button link" hint="A site path such as /internships, or an https:// address."><input className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]" value={draft.ctaHref ?? ''} onChange={(e) => { setDraft({ ...draft, ctaHref: e.target.value }); setDirty(true) }} /></Field>
                </div>
                <div className="grid gap-3 md:grid-cols-3">
                  <MediaSlotPicker value={draft.imageSlot ?? ''} onChange={(slotKey) => { setDraft({ ...draft, imageSlot: slotKey }); setDirty(true) }} />
                  <Field label="Order"><input type="number" min={0} className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]" value={draft.sortOrder ?? '0'} onChange={(e) => { setDraft({ ...draft, sortOrder: e.target.value }); setDirty(true) }} /></Field>
                  <Field label="Status">
                    <Select value={draft.status ?? 'draft'} onChange={(e) => { setDraft({ ...draft, status: e.target.value }); setDirty(true) }}>
                      <option value="draft">Draft — private</option>
                      <option value="published">Published — live</option>
                      <option value="archived">Archived — hidden</option>
                    </Select>
                  </Field>
                </div>
                <Preview heading={draft.heading} body={draft.body} ctaLabel={draft.ctaLabel} ctaHref={draft.ctaHref} />
                <div className="flex flex-wrap items-center gap-2">
                  <Button loading={saveSection.pending} disabled={!can('content.publish')} onClick={() => saveSection.run(editing.id || null, { ...draft, pageKey: editing.pageKey, sortOrder: Number(draft.sortOrder) || 0 }, 'Saved from the content editor')}>
                    <Save className="size-3.5" /> Save draft
                  </Button>
                  <Button variant="outline" loading={saveSection.pending} disabled={!can('content.publish')} onClick={() => saveSection.run(editing.id || null, { ...draft, pageKey: editing.pageKey, sortOrder: Number(draft.sortOrder) || 0, status: 'published' }, 'Published from the content editor')}>
                    Publish
                  </Button>
                  {editing.id && <Button variant="ghost" disabled={!can('content.publish')} onClick={() => saveSection.run(editing.id, { ...draft, pageKey: editing.pageKey, sortOrder: Number(draft.sortOrder) || 0, status: 'draft' }, 'Unpublished')}>Unpublish</Button>}
                  <span className="text-xs text-muted">Drafts autosave and never change the public site until published.</span>
                </div>
              </div>
            )}
          </Panel>
        </div>
      )}

      {tab === 'features' && (
        <Panel title="Features & services" description="Entries shown on the public Features page. Publishing a description does not enable any functionality." bodyClassName="p-0"
          action={<Button size="sm" variant="outline" disabled={!can('content.publish')} onClick={() => { setFeatureEdit({ id: '', name: '', category: 'general', description: '', icon: '', imageSlot: '', linkLabel: '', linkHref: '', sortOrder: (features.data?.at(-1)?.sortOrder ?? 0) + 10, status: 'draft' }); setFeatureDraft({ name: '', category: 'general', description: '', icon: '', imageSlot: '', linkLabel: '', linkHref: '', sortOrder: String((features.data?.at(-1)?.sortOrder ?? 0) + 10), status: 'draft' }) }}><Plus className="size-3.5" /> New feature</Button>}>
          {features.isLoading && <Skeleton className="h-40 w-full" />}
          {features.error && <ErrorState error={features.error} onRetry={() => features.mutate()} />}
          {features.data && features.data.length === 0 && <Empty title="No features yet" description="Add a feature entry to show it on the public Features page." />}
          <ul className="divide-y divide-border">
            {(features.data ?? []).map((f) => (
              <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-[13px] font-medium">{f.name}</p>
                  <p className="truncate text-xs text-muted">{f.category} · {f.description}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Status value={f.status} />
                  <Button size="sm" variant="outline" disabled={!can('content.publish')} onClick={() => { setFeatureEdit(f); setFeatureDraft({ name: f.name, category: f.category, description: f.description, icon: f.icon ?? '', imageSlot: f.imageSlot ?? '', linkLabel: f.linkLabel ?? '', linkHref: f.linkHref ?? '', sortOrder: String(f.sortOrder), status: f.status }) }}>Edit</Button>
                  <Button size="sm" variant="ghost" disabled={!can('content.publish')} onClick={() => { if (window.confirm(`Delete “${f.name}”?`)) removeFeature.run(f.id) }}><Trash2 className="size-3.5" /></Button>
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {tab === 'announcements' && (
        <Panel title="Announcements" description="Short notices shown on the public site while published and within their dates." bodyClassName="p-0"
          action={<Button size="sm" variant="outline" disabled={!can('content.publish')} onClick={() => { setAnnouncementEdit({ id: '', title: '', body: '', tone: 'info', linkLabel: '', linkHref: '', startsAt: '', endsAt: '', status: 'draft' }); setAnnouncementDraft({ title: '', body: '', tone: 'info', linkLabel: '', linkHref: '', startsAt: '', endsAt: '', status: 'draft' }) }}><Plus className="size-3.5" /> New announcement</Button>}>
          {announcements.isLoading && <Skeleton className="h-32 w-full" />}
          {announcements.error && <ErrorState error={announcements.error} onRetry={() => announcements.mutate()} />}
          {announcements.data && announcements.data.length === 0 && <Empty title="No announcements" description="Create one to show a notice on the public site." />}
          <ul className="divide-y divide-border">
            {(announcements.data ?? []).map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-[13px] font-medium">{a.title}</p>
                  <p className="truncate text-xs text-muted">{a.body}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Status value={a.status} />
                  <Button size="sm" variant="outline" disabled={!can('content.publish')} onClick={() => { setAnnouncementEdit(a); setAnnouncementDraft({ title: a.title, body: a.body, tone: a.tone, linkLabel: a.linkLabel ?? '', linkHref: a.linkHref ?? '', startsAt: a.startsAt ?? '', endsAt: a.endsAt ?? '', status: a.status }) }}>Edit</Button>
                  <Button size="sm" variant="ghost" disabled={!can('content.publish')} onClick={() => { if (window.confirm('Delete this announcement?')) removeAnnouncement.run(a.id) }}><Trash2 className="size-3.5" /></Button>
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {tab === 'navigation' && (
        <Panel title="Navigation & footer" description="Header and footer links. Published items appear on the public site." bodyClassName="p-0"
          action={<Button size="sm" variant="outline" disabled={!can('content.publish')} onClick={() => { setNavEdit({ id: '', area: 'header', groupLabel: '', label: '', href: DEFAULT_NAV_HREF, sortOrder: 0, status: 'draft' }); setNavDraft({ area: 'header', groupLabel: '', label: '', href: DEFAULT_NAV_HREF, sortOrder: '0', status: 'draft' }) }}><Plus className="size-3.5" /> New link</Button>}>
          {navigation.isLoading && <Skeleton className="h-32 w-full" />}
          {navigation.error && <ErrorState error={navigation.error} onRetry={() => navigation.mutate()} />}
          {navigation.data && navigation.data.length === 0 && <Empty title="No navigation items" description="Add header or footer links to manage them here." />}
          <ul className="divide-y divide-border">
            {(navigation.data ?? []).map((n) => (
              <li key={n.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-[13px] font-medium">{n.label}</p>
                  <p className="truncate font-mono text-xs text-muted">{n.area}{n.groupLabel ? ` · ${n.groupLabel}` : ''} · {n.href}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Status value={n.status} />
                  <Button size="sm" variant="outline" disabled={!can('content.publish')} onClick={() => { setNavEdit(n); setNavDraft({ area: n.area, groupLabel: n.groupLabel ?? '', label: n.label, href: n.href, sortOrder: String(n.sortOrder), status: n.status }) }}>Edit</Button>
                  <Button size="sm" variant="ghost" disabled={!can('content.publish')} onClick={() => { if (window.confirm('Delete this link?')) removeNav.run(n.id) }}><Trash2 className="size-3.5" /></Button>
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {tab === 'history' && (
        <Panel title="Content history" description="Every saved section records a version. Open a section to restore an earlier version." bodyClassName="p-0">
          {allSections.isLoading && <Skeleton className="h-40 w-full" />}
          <ul className="divide-y divide-border">
            {[...all].sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? ''))).map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-medium">{s.label}</p>
                  <p className="text-xs text-muted">{PAGE_LABELS[s.pageKey] ?? s.pageKey} · updated {fmtDate(s.updatedAt ?? '')}</p>
                </div>
                <Button size="sm" variant="outline" onClick={() => setHistoryFor(s)}><History className="size-3.5" /> Versions</Button>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <Modal open={!!historyFor} onClose={() => setHistoryFor(null)} title={historyFor ? `Version history — ${historyFor.label}` : ''}>
        {historyFor && <div className="p-4"><VersionHistory entityType="section" entityId={historyFor.id} onRestored={() => { setHistoryFor(null); void allSections.mutate(); void sections.mutate() }} /></div>}
      </Modal>

      <Modal open={!!featureEdit} onClose={() => setFeatureEdit(null)} title={featureEdit?.id ? 'Edit feature' : 'New feature'} footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setFeatureEdit(null)}>Cancel</Button>
          <Button loading={saveFeature.pending} onClick={() => featureEdit && saveFeature.run(featureEdit.id || null, { ...featureDraft, sortOrder: Number(featureDraft.sortOrder) || 0 })}>Save</Button>
        </div>
      }>
        <div className="flex flex-col gap-3 p-4">
          <Field label="Name"><input className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]" value={featureDraft.name ?? ''} onChange={(e) => setFeatureDraft({ ...featureDraft, name: e.target.value })} /></Field>
          <Field label="Category"><input className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]" value={featureDraft.category ?? ''} onChange={(e) => setFeatureDraft({ ...featureDraft, category: e.target.value })} /></Field>
          <Field label="Description"><Textarea rows={4} value={featureDraft.description ?? ''} onChange={(e) => setFeatureDraft({ ...featureDraft, description: e.target.value })} /></Field>
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Icon"><input className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]" value={featureDraft.icon ?? ''} onChange={(e) => setFeatureDraft({ ...featureDraft, icon: e.target.value })} /></Field>
            <MediaSlotPicker value={featureDraft.imageSlot ?? ''} onChange={(slotKey) => setFeatureDraft({ ...featureDraft, imageSlot: slotKey })} />
            <Field label="Link label"><input className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]" value={featureDraft.linkLabel ?? ''} onChange={(e) => setFeatureDraft({ ...featureDraft, linkLabel: e.target.value })} /></Field>
            <Field label="Link"><input className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]" value={featureDraft.linkHref ?? ''} onChange={(e) => setFeatureDraft({ ...featureDraft, linkHref: e.target.value })} /></Field>
            <Field label="Order"><input type="number" className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]" value={featureDraft.sortOrder ?? '0'} onChange={(e) => setFeatureDraft({ ...featureDraft, sortOrder: e.target.value })} /></Field>
            <Field label="Status"><Select value={featureDraft.status ?? 'draft'} onChange={(e) => setFeatureDraft({ ...featureDraft, status: e.target.value })}><option value="draft">Draft</option><option value="published">Published</option><option value="archived">Archived</option></Select></Field>
          </div>
        </div>
      </Modal>

      <Modal open={!!announcementEdit} onClose={() => setAnnouncementEdit(null)} title={announcementEdit?.id ? 'Edit announcement' : 'New announcement'} footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setAnnouncementEdit(null)}>Cancel</Button>
          <Button loading={saveAnnouncement.pending} onClick={() => announcementEdit && saveAnnouncement.run(announcementEdit.id || null, { ...announcementDraft, startsAt: announcementDraft.startsAt || undefined, endsAt: announcementDraft.endsAt || undefined })}>Save</Button>
        </div>
      }>
        <div className="flex flex-col gap-3 p-4">
          <Field label="Title"><input className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]" value={announcementDraft.title ?? ''} onChange={(e) => setAnnouncementDraft({ ...announcementDraft, title: e.target.value })} /></Field>
          <Field label="Message"><Textarea rows={4} value={announcementDraft.body ?? ''} onChange={(e) => setAnnouncementDraft({ ...announcementDraft, body: e.target.value })} /></Field>
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Tone"><Select value={announcementDraft.tone ?? 'info'} onChange={(e) => setAnnouncementDraft({ ...announcementDraft, tone: e.target.value })}><option value="info">Info</option><option value="success">Success</option><option value="warning">Warning</option></Select></Field>
            <Field label="Status"><Select value={announcementDraft.status ?? 'draft'} onChange={(e) => setAnnouncementDraft({ ...announcementDraft, status: e.target.value })}><option value="draft">Draft</option><option value="published">Published</option><option value="archived">Archived</option></Select></Field>
            <Field label="Link label"><input className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]" value={announcementDraft.linkLabel ?? ''} onChange={(e) => setAnnouncementDraft({ ...announcementDraft, linkLabel: e.target.value })} /></Field>
            <Field label="Link"><input className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]" value={announcementDraft.linkHref ?? ''} onChange={(e) => setAnnouncementDraft({ ...announcementDraft, linkHref: e.target.value })} /></Field>
            <Field label="Starts"><input type="date" className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]" value={(announcementDraft.startsAt ?? '').slice(0, 10)} onChange={(e) => setAnnouncementDraft({ ...announcementDraft, startsAt: e.target.value })} /></Field>
            <Field label="Ends"><input type="date" className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]" value={(announcementDraft.endsAt ?? '').slice(0, 10)} onChange={(e) => setAnnouncementDraft({ ...announcementDraft, endsAt: e.target.value })} /></Field>
          </div>
        </div>
      </Modal>

      <Modal open={!!navEdit} onClose={() => setNavEdit(null)} title={navEdit?.id ? 'Edit navigation link' : 'New navigation link'} footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setNavEdit(null)}>Cancel</Button>
          <Button loading={saveNav.pending} onClick={() => navEdit && saveNav.run(navEdit.id || null, { ...navDraft, sortOrder: Number(navDraft.sortOrder) || 0 })}>Save</Button>
        </div>
      }>
        <div className="flex flex-col gap-3 p-4">
          <Field label="Area"><Select value={navDraft.area ?? 'header'} onChange={(e) => setNavDraft({ ...navDraft, area: e.target.value })}><option value="header">Header</option><option value="footer">Footer</option></Select></Field>
          <Field label="Group" hint="Optional column heading for footer links."><input className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]" value={navDraft.groupLabel ?? ''} onChange={(e) => setNavDraft({ ...navDraft, groupLabel: e.target.value })} /></Field>
          <Field label="Label"><input className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]" value={navDraft.label ?? ''} onChange={(e) => setNavDraft({ ...navDraft, label: e.target.value })} /></Field>
          <Field label="Link"><input className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]" value={navDraft.href ?? ''} onChange={(e) => setNavDraft({ ...navDraft, href: e.target.value })} /></Field>
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Order"><input type="number" className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]" value={navDraft.sortOrder ?? '0'} onChange={(e) => setNavDraft({ ...navDraft, sortOrder: e.target.value })} /></Field>
            <Field label="Status"><Select value={navDraft.status ?? 'draft'} onChange={(e) => setNavDraft({ ...navDraft, status: e.target.value })}><option value="draft">Draft</option><option value="published">Published</option><option value="archived">Archived</option></Select></Field>
          </div>
        </div>
      </Modal>

      <Modal open={!!pageEdit} onClose={() => setPageEdit(null)} title={pageEdit ? `Edit page — ${PAGE_LABELS[pageEdit.key] ?? pageEdit.key}` : ''} size="lg" footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setPageEdit(null)}>Cancel</Button>
          <Button loading={savePage.pending} onClick={() => pageEdit && savePage.run(pageEdit.key, pageDraft)}>Save page</Button>
        </div>
      }>
        <div className="flex flex-col gap-3 p-4">
          <Field label="Eyebrow"><input className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]" value={pageDraft.eyebrow ?? ''} onChange={(e) => setPageDraft({ ...pageDraft, eyebrow: e.target.value })} /></Field>
          <Field label="Page heading"><input className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]" value={pageDraft.title ?? ''} onChange={(e) => setPageDraft({ ...pageDraft, title: e.target.value })} /></Field>
          <Field label="Introduction"><Textarea rows={3} value={pageDraft.description ?? ''} onChange={(e) => setPageDraft({ ...pageDraft, description: e.target.value })} /></Field>
          <RichText label="Page body" value={pageDraft.body ?? ''} onChange={(v) => setPageDraft({ ...pageDraft, body: v })} />
          <Field label="Publication status"><Select value={pageDraft.status ?? 'draft'} onChange={(e) => setPageDraft({ ...pageDraft, status: e.target.value })}><option value="draft">Draft — private</option><option value="published">Published — public</option><option value="archived">Archived — hidden</option></Select></Field>
        </div>
      </Modal>
    </>
  )
}
