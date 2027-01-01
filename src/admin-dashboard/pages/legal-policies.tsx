import { useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Eye, FileText, History, Plus, RotateCcw, Save, Trash2 } from 'lucide-react'
import { callApi } from '../../lib/api'
import { LEGAL_BLOCK_TYPES, LEGAL_DOCUMENT_CATALOG, newLegalBlock, renderLegalBlock, type LegalBlock, type LegalBlockType, type LegalDocument } from '../../lib/legalPolicies'
import { useAction, useApi } from '../lib/hooks'
import { useSession } from '../state/session'
import { Button, Empty, ErrorState, Field, PageHeader, Panel, Select, Skeleton, Status, Tabs, Textarea } from '../components/ui'
import { Forbidden } from '../components/shell'
import { fmtDate } from '../lib/utils'

type Tab = 'documents' | 'editor' | 'acceptance'

type LegalVersion = LegalDocument & {
  publishedBy?: string | null
  changeSummary?: string
  requiresReacceptance?: boolean
}

const BLOCK_LABELS: Record<LegalBlockType, string> = {
  DOCUMENT_TITLE: 'Document title',
  SECTION_HEADING: 'Section heading',
  SUBHEADING: 'Subheading',
  BODY_TEXT: 'Paragraph',
  BULLET_LIST: 'Bulleted list',
  NUMBERED_LIST: 'Numbered clauses',
  IMPORTANT_NOTICE: 'Important notice',
  FOOTER_TEXT: 'Footer note',
  HYPERLINK: 'Reference link',
}

const MULTILINE: LegalBlockType[] = ['BODY_TEXT', 'BULLET_LIST', 'NUMBERED_LIST', 'IMPORTANT_NOTICE', 'FOOTER_TEXT']

/** Renders the document exactly as the public policy page does. */
function DocumentPreview({ document, showToc }: { document: LegalDocument; showToc: boolean }) {
  const headings = document.blocks.filter((block) => block.type === 'SECTION_HEADING')
  return (
    <article className="rounded-lg border border-border bg-surface p-5 md:p-7">
      <p className="text-[11px] font-semibold tracking-[0.14em] text-subtle uppercase">Public preview</p>
      <div className="mt-3 flex flex-col gap-3 text-[14px] leading-relaxed text-foreground [&_h1]:text-2xl [&_h1]:font-semibold [&_h2]:mt-4 [&_h2]:text-lg [&_h2]:font-semibold [&_h3]:mt-2 [&_h3]:text-base [&_h3]:font-semibold [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5 [&_a]:text-primary [&_a]:underline">
        {showToc && headings.length > 1 && (
          <nav aria-label="Table of contents" className="rounded-md border border-border bg-raised p-3">
            <p className="text-xs font-semibold text-muted">Contents</p>
            <ol className="mt-1.5 flex list-decimal flex-col gap-1 pl-5 text-[13px] text-muted">
              {headings.map((heading) => <li key={heading.id}>{heading.content}</li>)}
            </ol>
          </nav>
        )}
        {document.blocks.map((block) => <div key={block.id}>{renderLegalBlock(block)}</div>)}
      </div>
      <p className="mt-5 border-t border-border pt-3 text-xs text-muted">
        Version {document.version || 'draft'} · Published {document.publishedAt ? fmtDate(document.publishedAt) : 'not yet'}
      </p>
    </article>
  )
}

function SectionEditor({ blocks, onChange }: { blocks: LegalBlock[]; onChange: (blocks: LegalBlock[]) => void }) {
  const update = (index: number, patch: Partial<LegalBlock>) => onChange(blocks.map((block, i) => (i === index ? { ...block, ...patch } : block)))
  const move = (index: number, delta: number) => {
    const target = index + delta
    if (target < 0 || target >= blocks.length) return
    const next = [...blocks]
    ;[next[index], next[target]] = [next[target], next[index]]
    onChange(next)
  }
  const remove = (index: number) => onChange(blocks.filter((_, i) => i !== index))
  const duplicate = (index: number) => onChange([...blocks.slice(0, index + 1), { ...blocks[index], id: crypto.randomUUID() }, ...blocks.slice(index + 1)])

  if (blocks.length === 0) {
    return <Empty title="No sections yet" description="Add a section heading, then write the clauses beneath it." icon={<FileText className="size-4" />} />
  }

  return (
    <div className="flex flex-col gap-3">
      {blocks.map((block, index) => (
        <div key={block.id} className="rounded-lg border border-border bg-surface p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted">
              {index + 1}. {BLOCK_LABELS[block.type]}
            </span>
            <div className="flex items-center gap-1">
              <Button type="button" size="sm" variant="ghost" aria-label="Move up" disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp className="size-3.5" /></Button>
              <Button type="button" size="sm" variant="ghost" aria-label="Move down" disabled={index === blocks.length - 1} onClick={() => move(index, 1)}><ArrowDown className="size-3.5" /></Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => duplicate(index)}>Duplicate</Button>
              <Button type="button" size="sm" variant="ghost" aria-label="Remove section" onClick={() => remove(index)}><Trash2 className="size-3.5" /></Button>
            </div>
          </div>
          <div className="mt-2 grid gap-2 md:grid-cols-[220px_1fr]">
            <Field label="Section type">
              <Select
                value={block.type}
                onChange={(event) => update(index, { type: event.target.value as LegalBlockType, href: event.target.value === 'HYPERLINK' ? '' : undefined })}
              >
                {LEGAL_BLOCK_TYPES.map((type) => <option key={type} value={type}>{BLOCK_LABELS[type]}</option>)}
              </Select>
            </Field>
            <Field label={block.type === 'SECTION_HEADING' ? 'Heading text' : 'Content'} hint={block.type.endsWith('LIST') ? 'One item per line.' : undefined}>
              {MULTILINE.includes(block.type) ? (
                <Textarea
                  rows={block.type === 'BODY_TEXT' ? 4 : 3}
                  value={block.content}
                  onChange={(event) => update(index, { content: event.target.value })}
                />
              ) : (
                <input
                  className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]"
                  value={block.content}
                  onChange={(event) => update(index, { content: event.target.value })}
                />
              )}
            </Field>
          </div>
          {block.type === 'HYPERLINK' && (
            <Field label="Destination" hint="Must be an HTTPS address.">
              <input
                className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]"
                type="url"
                value={block.href ?? ''}
                onChange={(event) => update(index, { href: event.target.value })}
              />
            </Field>
          )}
        </div>
      ))}
    </div>
  )
}

function AcceptancePanel() {
  const overview = useApi(['legal-acceptance'], () => callApi<{
    outstanding: Array<{ userId: string; displayName: string; email: string; role: string; documentId: string; policyTitle: string; versionId: string; workflow: string }>
    acceptances: Array<{ acceptedAt: string; workflow: string; user: { displayName: string; email: string; role: string } | null; documentId: string; versionId: string; acceptanceMethod: string }>
    requirements: Array<{ documentId: string; title: string; workflow: string; required: boolean; requireReacceptanceOnMaterialChange: boolean; affectedRoles: string[]; materialChangeDescription?: string | null }>
  }>('adminLegalAcceptanceOverview'))

  if (overview.isLoading) return <Skeleton className="h-40 w-full" />
  if (overview.error) return <ErrorState error={overview.error} onRetry={() => overview.mutate()} />
  const data = overview.data
  if (!data) return null

  return (
    <div className="flex flex-col gap-4">
      <Panel title="Acknowledgement requirements" description="Choose which roles must accept a policy, and whether a material change requires them to accept it again." bodyClassName="p-0">
        <ul className="divide-y divide-border">
          {data.requirements.map((rule) => (
            <li key={rule.documentId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="text-[13px] font-medium">{rule.title}</p>
                <p className="text-xs text-muted">
                  {rule.workflow.replaceAll('_', ' ')} · {rule.required ? 'Acceptance required' : 'Notice only'}
                  {rule.requireReacceptanceOnMaterialChange ? ' · re-accept on material change' : ''}
                  {rule.affectedRoles.length ? ` · ${rule.affectedRoles.join(', ')}` : ''}
                </p>
              </div>
              <Status value={rule.required ? 'active' : 'draft'} label={rule.required ? 'Required' : 'Notice only'} />
            </li>
          ))}
        </ul>
      </Panel>
      <Panel title={`Outstanding acknowledgements (${data.outstanding.length})`} bodyClassName="p-0">
        {data.outstanding.length === 0 ? (
          <Empty title="Nothing outstanding" description="Every affected account has accepted the current published version." />
        ) : (
          <ul className="divide-y divide-border">
            {data.outstanding.slice(0, 50).map((row) => (
              <li key={`${row.userId}:${row.documentId}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                <span className="text-[13px]">{row.displayName || row.email}</span>
                <span className="text-xs text-muted">{row.policyTitle} · {row.workflow.replaceAll('_', ' ')}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel title={`Acceptance history (${data.acceptances.length})`} bodyClassName="p-0">
        {data.acceptances.length === 0 ? (
          <Empty title="No acceptances recorded" description="Acceptances appear here once users confirm a published version." />
        ) : (
          <ul className="divide-y divide-border">
            {data.acceptances.slice(0, 50).map((row, index) => (
              <li key={`${row.documentId}:${row.versionId}:${row.acceptedAt}:${index}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                <span className="text-[13px]">{row.user?.displayName || row.user?.email || 'Account removed'}</span>
                <span className="text-xs text-muted">{fmtDate(row.acceptedAt)} · {row.workflow.replaceAll('_', ' ')}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  )
}

export default function LegalPolicies() {
  const { can } = useSession()
  const [tab, setTab] = useState<Tab>('documents')
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [selected, setSelected] = useState<LegalDocument | null>(null)
  const [changeSummary, setChangeSummary] = useState('')
  const [materialChange, setMaterialChange] = useState(false)
  const [showToc, setShowToc] = useState(true)
  const [newBlockType, setNewBlockType] = useState<LegalBlockType>('SECTION_HEADING')
  const [versions, setVersions] = useState<LegalVersion[]>([])

  const documents = useApi(['legal-documents'], () => callApi<{ documents: LegalDocument[] }>('listAdminLegalDocuments', { query: '', status: '' }))

  const loadVersions = async (id: string) => {
    if (!id) { setVersions([]); return }
    try {
      const result = await callApi<{ versions: LegalVersion[] }>('getAdminLegalPolicyVersions', { id })
      setVersions(result.versions)
    } catch { setVersions([]) }
  }

  useEffect(() => { if (selected?.id) void loadVersions(selected.id) }, [selected?.id])

  const save = useAction(
    (doc: LegalDocument, nextStatus: 'draft' | 'published' | 'archived', summary: string, material: boolean) =>
      callApi<{ document: LegalDocument }>('saveLegalDocument', {
        id: doc.id || undefined,
        title: doc.title,
        slug: doc.slug,
        description: doc.description,
        blocks: doc.blocks,
        status: nextStatus,
        changeSummary: summary,
        materialChange: material,
      }),
    { success: 'Policy saved' },
  )

  const unpublish = useAction((id: string, archive: boolean) => callApi('unpublishLegalDocument', { id, archive }), { success: 'Policy unpublished' })
  const restore = useAction(
    (id: string, versionId: string, summary: string, material: boolean) =>
      callApi('restoreLegalDocumentVersion', { id, versionId, changeSummary: summary, materialChange: material }),
    { success: 'Historical version published as a new version' },
  )

  const visible = useMemo(() => {
    const rows = documents.data?.documents ?? []
    return rows
      .filter((doc) => !query || `${doc.title} ${doc.slug}`.toLowerCase().includes(query.toLowerCase()))
      .filter((doc) => !statusFilter || doc.status === statusFilter)
  }, [documents.data, query, statusFilter])

  if (!can('content.read')) return <Forbidden />

  const openDocument = (doc: LegalDocument) => {
    setSelected({ ...doc })
    setChangeSummary('')
    setMaterialChange(false)
    setTab('editor')
  }

  const createDocument = () => {
    const [slug, title] = LEGAL_DOCUMENT_CATALOG[0]
    setSelected({
      id: '', title, slug, description: '', blocks: [newLegalBlock('DOCUMENT_TITLE')],
      status: 'draft', version: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      publishedAt: null,
    })
    setVersions([])
    setChangeSummary('')
    setMaterialChange(false)
    setTab('editor')
  }

  const runSave = async (nextStatus: 'draft' | 'published' | 'archived') => {
    if (!selected) return
    if (nextStatus === 'published' && changeSummary.trim().length < 3) return
    const result = await save.run(selected, nextStatus, changeSummary, materialChange)
    if (result?.document) {
      setSelected({ ...result.document })
      if (result.document.id) await loadVersions(result.document.id)
    }
  }

  return (
    <>
      <PageHeader
        title="Legal & policies"
        description="Draft, review and publish the platform's legal documents. Published versions are immutable and kept as history."
        actions={<Button variant="primary" disabled={!can('content.publish')} onClick={createDocument}><Plus className="size-3.5" /> New document</Button>}
      />
      <p className="mt-3 rounded-md border border-border bg-raised px-3 py-2 text-xs text-muted">
        Drafts are working text, not legal advice. Have a qualified adviser review a policy before you publish it.
      </p>
      <Tabs
        tabs={[
          { id: 'documents', label: 'Documents', count: documents.data?.documents.length },
          { id: 'editor', label: 'Editor' },
          { id: 'acceptance', label: 'Acknowledgements' },
        ]}
        value={tab}
        onChange={(next) => setTab(next as Tab)}
      />

      {tab === 'documents' && (
        <div className="mt-4 flex flex-col gap-4">
          <Panel bodyClassName="p-3">
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Search">
                <input
                  className="h-8 w-56 rounded-md border border-border bg-surface px-2.5 text-[13px]"
                  placeholder="Title or slug"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </Field>
              <Field label="Status">
                <Select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                  <option value="">All statuses</option>
                  <option value="draft">Draft</option>
                  <option value="published">Published</option>
                  <option value="archived">Archived</option>
                </Select>
              </Field>
              <Button size="sm" variant="outline" onClick={() => { setQuery(''); setStatusFilter('') }}>Clear</Button>
            </div>
          </Panel>
          <Panel title={`Documents (${visible.length})`} bodyClassName="p-0">
            {documents.isLoading && <Skeleton className="h-32 w-full" />}
            {documents.error && <ErrorState error={documents.error} onRetry={() => documents.mutate()} />}
            {documents.data && visible.length === 0 && (
              <Empty
                title={(documents.data?.documents.length ?? 0) === 0 ? 'No legal documents yet' : 'No documents match these filters'}
                description={(documents.data?.documents.length ?? 0) === 0 ? 'Create a document to start drafting a policy.' : 'Clear the search or status filter to see all documents.'}
                icon={<FileText className="size-4" />}
              />
            )}
            {visible.length > 0 && (
              <ul className="divide-y divide-border">
                {visible.map((doc) => (
                  <li key={doc.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-medium">{doc.title}</p>
                      <p className="text-xs text-muted">
                        {doc.slug} · version {doc.version} · updated {fmtDate(doc.updatedAt)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Status value={doc.status} />
                      <Button size="sm" variant="outline" onClick={() => openDocument(doc)}>Open</Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      )}

      {tab === 'editor' && !selected && (
        <div className="mt-4">
          <Panel bodyClassName="p-0">
            <Empty title="No document open" description="Choose a document from the Documents tab, or create a new one." icon={<FileText className="size-4" />} />
          </Panel>
        </div>
      )}

      {tab === 'editor' && selected && (
        <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
          <div className="flex flex-col gap-4">
            <Panel
              title={selected.id ? `Edit — ${selected.title}` : 'New document'}
              description="Drafts stay private until published. Publishing creates a new immutable version."
              bodyClassName="p-4"
            >
              <div className="grid gap-3 md:grid-cols-2">
                <Field label="Document title">
                  <input className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]" value={selected.title} onChange={(event) => setSelected({ ...selected, title: event.target.value })} />
                </Field>
                <Field label="Slug" hint="Lowercase letters, numbers and hyphens.">
                  <input className="h-8 w-full rounded-md border border-border bg-surface px-2.5 font-mono text-[12px]" value={selected.slug} onChange={(event) => setSelected({ ...selected, slug: event.target.value })} />
                </Field>
                <Field label="Version">
                  <input className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]" value={selected.version} readOnly />
                </Field>
              </div>
              <div className="mt-3">
                <Field label="Introduction" hint="Shown under the title on the public page.">
                  <Textarea rows={3} value={selected.description} onChange={(event) => setSelected({ ...selected, description: event.target.value })} />
                </Field>
              </div>
            </Panel>

            <Panel
              title="Sections"
              description="Headings, clauses, lists and notices in the order they appear publicly."
              bodyClassName="p-4"
              action={
                <div className="flex items-center gap-2">
                  <Select
                    aria-label="New section type"
                    value={newBlockType}
                    onChange={(event) => setNewBlockType(event.target.value as LegalBlockType)}
                  >
                    {LEGAL_BLOCK_TYPES.map((type) => <option key={type} value={type}>{BLOCK_LABELS[type]}</option>)}
                  </Select>
                  <Button size="sm" variant="outline" onClick={() => setSelected({ ...selected, blocks: [...selected.blocks, newLegalBlock(newBlockType)] })}>
                    <Plus className="size-3.5" /> Add
                  </Button>
                </div>
              }
            >
              <SectionEditor blocks={selected.blocks} onChange={(blocks) => setSelected({ ...selected, blocks })} />
            </Panel>

            <Panel title="Publication" bodyClassName="p-4">
              <div className="flex flex-col gap-3">
                <Field label="Change summary" hint="Recorded against the published version.">
                  <input className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]" value={changeSummary} onChange={(event) => setChangeSummary(event.target.value)} placeholder="What changed in this version" />
                </Field>
                <label className="flex items-start gap-2 text-[13px] text-muted">
                  <input type="checkbox" className="mt-0.5" checked={materialChange} onChange={(event) => setMaterialChange(event.target.checked)} />
                  <span>Material change — accounts configured to re-accept on material changes will be asked to accept this version again.</span>
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="outline" loading={save.pending} disabled={!can('content.publish') || !selected.title.trim() || !selected.slug.trim()} onClick={() => void runSave('draft')}>
                    <Save className="size-3.5" /> Save draft
                  </Button>
                  <Button variant="primary" loading={save.pending} disabled={!can('content.publish') || changeSummary.trim().length < 3} onClick={() => void runSave('published')}>
                    Publish new version
                  </Button>
                  {selected.id && selected.status === 'published' && (
                    <Button variant="outline" loading={unpublish.pending} disabled={!can('content.publish')} onClick={() => void unpublish.run(selected.id, false)}>
                      Unpublish
                    </Button>
                  )}
                  {selected.id && (
                    <Button variant="ghost" loading={unpublish.pending} disabled={!can('content.publish')} onClick={() => void unpublish.run(selected.id, true)}>
                      Archive
                    </Button>
                  )}
                </div>
              </div>
            </Panel>

            {selected.id && (
              <Panel title="Version history" description="Published versions are kept permanently. Restoring one publishes it as a new version." bodyClassName="p-0">
                {versions.length === 0 ? (
                  <Empty title="No published versions yet" description="Publish this document to create its first version." icon={<History className="size-4" />} />
                ) : (
                  <ul className="divide-y divide-border">
                    {versions.map((version) => (
                      <li key={version.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                        <div className="min-w-0">
                          <p className="text-[13px] font-medium">Version {version.version}</p>
                          <p className="text-xs text-muted">
                            {fmtDate(version.publishedAt || version.updatedAt)}
                            {version.changeSummary ? ` · ${version.changeSummary}` : ''}
                            {version.requiresReacceptance ? ' · material change' : ''}
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          loading={restore.pending}
                          disabled={!can('content.publish')}
                          onClick={() => void restore.run(selected.id, version.id, changeSummary || `Restored version ${version.version}`, materialChange)}
                        >
                          <RotateCcw className="size-3.5" /> Restore
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            )}
          </div>

          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-medium text-muted"><Eye className="size-3.5" /> Preview</span>
              <label className="flex items-center gap-1.5 text-xs text-muted">
                <input type="checkbox" checked={showToc} onChange={(event) => setShowToc(event.target.checked)} /> Table of contents
              </label>
            </div>
            <DocumentPreview document={selected} showToc={showToc} />
          </div>
        </div>
      )}

      {tab === 'acceptance' && <div className="mt-4"><AcceptancePanel /></div>}
    </>
  )
}
