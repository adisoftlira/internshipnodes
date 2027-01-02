import { useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Eye, FileText, History, Plus, RotateCcw, Save, Trash2 } from 'lucide-react'
import { callApi } from '../../lib/api'
import { LEGAL_BLOCK_TYPES, LEGAL_DOCUMENT_CATALOG, newLegalBlock, renderLegalBlock, type LegalBlock, type LegalBlockType, type LegalDocument } from '../../lib/legalPolicies'
import { useAction, useApi } from '../lib/hooks'
import { useSession } from '../state/session'
import { Button, Empty, ErrorState, Field, PageHeader, Panel, Select, Skeleton, Status, Tabs, Textarea } from '../components/ui'
import { Forbidden } from '../components/shell'
import { cn, fmtDate } from '../lib/utils'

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


type Part = { heading: LegalBlock | null; body: LegalBlock[] }

/** Splits the block list into parts: each SECTION_HEADING starts a part, and the
 *  blocks that follow it belong to that part until the next heading. */
function toParts(blocks: LegalBlock[]): Part[] {
  const parts: Part[] = []
  let current: Part | null = null
  for (const block of blocks) {
    if (block.type === 'SECTION_HEADING') {
      current = { heading: block, body: [] }
      parts.push(current)
    } else if (current) {
      current.body.push(block)
    } else {
      current = { heading: null, body: [block] }
      parts.push(current)
    }
  }
  return parts
}

function fromParts(parts: Part[]): LegalBlock[] {
  const blocks: LegalBlock[] = []
  for (const part of parts) {
    if (part.heading) blocks.push(part.heading)
    blocks.push(...part.body)
  }
  return blocks
}

function LegalWizard({
  selected, setSelected, versions, canPublish, busy, onSave, onRestore, onUnpublish, onClose,
}: {
  selected: LegalDocument
  setSelected: (doc: LegalDocument) => void
  versions: LegalVersion[]
  canPublish: boolean
  busy: boolean
  onSave: (status: 'draft' | 'published' | 'archived', summary: string, material: boolean) => Promise<void>
  onRestore: (version: LegalVersion, summary: string, material: boolean) => Promise<void>
  onUnpublish: (archive: boolean) => Promise<void>
  onClose: () => void
}) {
  const [step, setStep] = useState<'meta' | 'parts' | 'review'>('meta')
  const [partIndex, setPartIndex] = useState(0)
  const [changeSummary, setChangeSummary] = useState('')
  const [materialChange, setMaterialChange] = useState(false)
  const [showToc, setShowToc] = useState(true)
  const [newBodyType, setNewBodyType] = useState<LegalBlockType>('BODY_TEXT')

  const parts = useMemo(() => toParts(selected.blocks), [selected.blocks])
  const totalSteps = parts.length + 2 // meta + parts + review
  const currentStepNumber = step === 'meta' ? 1 : step === 'parts' ? partIndex + 2 : totalSteps
  const part = parts[partIndex]

  const setParts = (next: Part[]) => setSelected({ ...selected, blocks: fromParts(next) })

  const updatePart = (patch: Partial<Part>) => {
    const next = parts.map((p, i) => (i === partIndex ? { ...p, ...patch } : p))
    setParts(next)
  }

  const updateBody = (index: number, patch: Partial<LegalBlock>) => {
    if (!part) return
    updatePart({ body: part.body.map((b, i) => (i === index ? { ...b, ...patch } : b)) })
  }

  const addPart = () => {
    const heading = newLegalBlock('SECTION_HEADING')
    heading.content = 'New section'
    const next = [...parts, { heading, body: [newLegalBlock('BODY_TEXT')] }]
    setParts(next)
    setPartIndex(next.length - 1)
    setStep('parts')
  }

  const removePart = (index: number) => {
    const next = parts.filter((_, i) => i !== index)
    setParts(next)
    setPartIndex(Math.max(0, Math.min(partIndex, next.length - 1)))
  }

  const movePart = (index: number, delta: number) => {
    const target = index + delta
    if (target < 0 || target >= parts.length) return
    const next = [...parts]
    ;[next[index], next[target]] = [next[target], next[index]]
    setParts(next)
    if (partIndex === index) setPartIndex(target)
    else if (partIndex === target) setPartIndex(index)
  }

  const goNext = () => {
    if (step === 'meta') { setStep(parts.length ? 'parts' : 'review'); setPartIndex(0); return }
    if (step === 'parts') {
      if (partIndex < parts.length - 1) setPartIndex(partIndex + 1)
      else setStep('review')
    }
  }

  const goBack = () => {
    if (step === 'review') { setStep(parts.length ? 'parts' : 'meta'); setPartIndex(Math.max(0, parts.length - 1)); return }
    if (step === 'parts') {
      if (partIndex > 0) setPartIndex(partIndex - 1)
      else setStep('meta')
    }
  }

  const canNext = step === 'meta'
    ? Boolean(selected.title.trim() && selected.slug.trim())
    : step === 'parts'
      ? Boolean(part?.heading?.content.trim())
      : false

  return (
    <div className="mt-4 flex flex-col gap-4">
      <Panel bodyClassName="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[13px] font-medium">{selected.id ? selected.title : 'New document'}</p>
            <p className="text-xs text-muted">
              Step {currentStepNumber} of {totalSteps}
              {step === 'meta' ? ' · Document details' : step === 'parts' ? ` · Part ${partIndex + 1} of ${parts.length}` : ' · Review and publish'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="ghost" onClick={onClose}>Close</Button>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5" aria-hidden>
          {Array.from({ length: totalSteps }).map((_, i) => (
            <span key={i} className={cn('h-1.5 flex-1 min-w-6 rounded-full', i < currentStepNumber ? 'bg-primary' : 'bg-raised')} />
          ))}
        </div>
      </Panel>

      {step === 'meta' && (
        <Panel title="Document details" description="The title, address and introduction shown at the top of the public policy page." bodyClassName="p-4">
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
              <Textarea rows={4} value={selected.description} onChange={(event) => setSelected({ ...selected, description: event.target.value })} />
            </Field>
          </div>
        </Panel>
      )}

      {step === 'parts' && part && (
        <Panel
          title={`Part ${partIndex + 1} of ${parts.length}`}
          description="Edit this section's heading and its content, then continue to the next part."
          bodyClassName="p-4"
          action={
            <div className="flex items-center gap-1">
              <Button size="sm" variant="ghost" aria-label="Move this part up" disabled={partIndex === 0} onClick={() => movePart(partIndex, -1)}><ArrowUp className="size-3.5" /></Button>
              <Button size="sm" variant="ghost" aria-label="Move this part down" disabled={partIndex === parts.length - 1} onClick={() => movePart(partIndex, 1)}><ArrowDown className="size-3.5" /></Button>
              <Button size="sm" variant="ghost" aria-label="Remove this part" onClick={() => removePart(partIndex)}><Trash2 className="size-3.5" /></Button>
            </div>
          }
        >
          <div className="flex flex-col gap-3">
            <Field label="Section heading">
              <input
                className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-[14px] font-medium"
                value={part.heading?.content ?? ''}
                onChange={(event) => updatePart({ heading: { ...(part.heading ?? newLegalBlock('SECTION_HEADING')), content: event.target.value } })}
              />
            </Field>
            {part.body.map((block, index) => (
              <div key={block.id} className="rounded-lg border border-border bg-surface p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted">{BLOCK_LABELS[block.type]}</span>
                  <div className="flex items-center gap-1">
                    <Button size="sm" variant="ghost" aria-label="Move block up" disabled={index === 0} onClick={() => { const next = [...part.body]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; updatePart({ body: next }) }}><ArrowUp className="size-3.5" /></Button>
                    <Button size="sm" variant="ghost" aria-label="Move block down" disabled={index === part.body.length - 1} onClick={() => { const next = [...part.body]; [next[index + 1], next[index]] = [next[index], next[index + 1]]; updatePart({ body: next }) }}><ArrowDown className="size-3.5" /></Button>
                    <Button size="sm" variant="ghost" aria-label="Remove block" onClick={() => updatePart({ body: part.body.filter((_, i) => i !== index) })}><Trash2 className="size-3.5" /></Button>
                  </div>
                </div>
                <div className="mt-2 grid gap-2 md:grid-cols-[200px_1fr]">
                  <Field label="Content type">
                    <Select value={block.type} onChange={(event) => updateBody(index, { type: event.target.value as LegalBlockType, href: event.target.value === 'HYPERLINK' ? '' : undefined })}>
                      {LEGAL_BLOCK_TYPES.filter((type) => type !== 'SECTION_HEADING' && type !== 'DOCUMENT_TITLE').map((type) => <option key={type} value={type}>{BLOCK_LABELS[type]}</option>)}
                    </Select>
                  </Field>
                  <Field label="Content" hint={block.type.endsWith('LIST') ? 'One item per line.' : undefined}>
                    {MULTILINE.includes(block.type) ? (
                      <Textarea rows={block.type === 'BODY_TEXT' ? 5 : 3} value={block.content} onChange={(event) => updateBody(index, { content: event.target.value })} />
                    ) : (
                      <input className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]" value={block.content} onChange={(event) => updateBody(index, { content: event.target.value })} />
                    )}
                  </Field>
                </div>
                {block.type === 'HYPERLINK' && (
                  <Field label="Destination" hint="Must be an HTTPS address.">
                    <input className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]" type="url" value={block.href ?? ''} onChange={(event) => updateBody(index, { href: event.target.value })} />
                  </Field>
                )}
              </div>
            ))}
            <div className="flex flex-wrap items-center gap-2">
              <Select aria-label="New content type" value={newBodyType} onChange={(event) => setNewBodyType(event.target.value as LegalBlockType)}>
                {LEGAL_BLOCK_TYPES.filter((type) => type !== 'SECTION_HEADING' && type !== 'DOCUMENT_TITLE').map((type) => <option key={type} value={type}>{BLOCK_LABELS[type]}</option>)}
              </Select>
              <Button size="sm" variant="outline" onClick={() => updatePart({ body: [...part.body, newLegalBlock(newBodyType)] })}>
                <Plus className="size-3.5" /> Add content block
              </Button>
            </div>
          </div>
        </Panel>
      )}

      {step === 'parts' && !part && (
        <Panel bodyClassName="p-0">
          <Empty title="No sections yet" description="Add the first section to start writing this policy." icon={<FileText className="size-4" />} action={<Button size="sm" variant="primary" onClick={addPart}><Plus className="size-3.5" /> Add section</Button>} />
        </Panel>
      )}

      {step === 'review' && (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
          <div className="flex flex-col gap-4">
            <Panel title="Review the whole document" description="Check the full text below. Publishing creates a new immutable version; drafts stay private." bodyClassName="p-4">
              <div className="flex flex-col gap-3">
                <Field label="Change summary" hint="Recorded against the published version.">
                  <input className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]" value={changeSummary} onChange={(event) => setChangeSummary(event.target.value)} placeholder="What changed in this version" />
                </Field>
                <label className="flex items-start gap-2 text-[13px] text-muted">
                  <input type="checkbox" className="mt-0.5" checked={materialChange} onChange={(event) => setMaterialChange(event.target.checked)} />
                  <span>Material change — accounts configured to re-accept on material changes will be asked to accept this version again.</span>
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="outline" loading={busy} disabled={!canPublish || !selected.title.trim() || !selected.slug.trim()} onClick={() => void onSave('draft', changeSummary, materialChange)}>
                    <Save className="size-3.5" /> Save draft
                  </Button>
                  <Button variant="primary" loading={busy} disabled={!canPublish || changeSummary.trim().length < 3} onClick={() => void onSave('published', changeSummary, materialChange)}>
                    Publish new version
                  </Button>
                  {selected.id && selected.status === 'published' && (
                    <Button variant="outline" loading={busy} disabled={!canPublish} onClick={() => void onUnpublish(false)}>Unpublish</Button>
                  )}
                  {selected.id && (
                    <Button variant="ghost" loading={busy} disabled={!canPublish} onClick={() => void onUnpublish(true)}>Archive</Button>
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
                        <Button size="sm" variant="outline" loading={busy} disabled={!canPublish} onClick={() => void onRestore(version, changeSummary || `Restored version ${version.version}`, materialChange)}>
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
              <span className="flex items-center gap-1.5 text-xs font-medium text-muted"><Eye className="size-3.5" /> Public preview</span>
              <label className="flex items-center gap-1.5 text-xs text-muted">
                <input type="checkbox" checked={showToc} onChange={(event) => setShowToc(event.target.checked)} /> Table of contents
              </label>
            </div>
            <DocumentPreview document={selected} showToc={showToc} />
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" disabled={step === 'meta'} onClick={goBack}>Back</Button>
          {step !== 'review' && (
            <Button variant="primary" size="sm" disabled={!canNext} onClick={goNext}>Next</Button>
          )}
        </div>
        <div className="flex items-center gap-2">
          {step === 'parts' && (
            <Button variant="ghost" size="sm" onClick={addPart}><Plus className="size-3.5" /> Add another section</Button>
          )}
          {step !== 'review' && (
            <Button variant="ghost" size="sm" onClick={() => setStep('review')}>Skip to review</Button>
          )}
        </div>
      </div>
    </div>
  )
}

export default function LegalPolicies() {
  const { can } = useSession()
  const [tab, setTab] = useState<Tab>('documents')
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [selected, setSelected] = useState<LegalDocument | null>(null)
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
    setTab('editor')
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
        <LegalWizard
          selected={selected}
          setSelected={setSelected}
          versions={versions}
          canPublish={can('content.publish')}
          busy={save.pending || unpublish.pending || restore.pending}
          onSave={async (nextStatus, summary, material) => {
            if (nextStatus === 'published' && summary.trim().length < 3) return
            const result = await save.run(selected, nextStatus, summary, material)
            if (result?.document) {
              setSelected({ ...result.document })
              if (result.document.id) await loadVersions(result.document.id)
            }
          }}
          onRestore={async (version, summary, material) => {
            if (!selected.id) return
            await restore.run(selected.id, version.id, summary, material)
            await loadVersions(selected.id)
          }}
          onUnpublish={async (archive) => {
            if (!selected.id) return
            await unpublish.run(selected.id, archive)
            await loadVersions(selected.id)
          }}
          onClose={() => setTab('documents')}
        />
      )}

      {tab === 'acceptance' && <div className="mt-4"><AcceptancePanel /></div>}
    </>
  )
}
