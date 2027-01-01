import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Button, Card, EmptyState, Tag, useToast } from '../components/ui';
import { callApi } from '../lib/api';
import { LEGAL_BLOCK_TYPES, LEGAL_DOCUMENT_CATALOG, newLegalBlock, renderLegalBlock, type LegalBlock, type LegalBlockType, type LegalDocument } from '../lib/legalPolicies';
import { PolicyAcceptanceAdmin } from '../components/PolicyAcceptanceAdmin';
import { useAuth } from '../lib/AuthContext';

function DocumentView({ document }: { document: LegalDocument }) { const headings = document.blocks.filter((block) => block.type === 'SECTION_HEADING'); return <article className="legal-document stack">{headings.length > 1 && <nav aria-label="Table of contents" className="legal-toc"><p className="small"><strong>Contents</strong></p><ol>{headings.map((heading) => <li key={heading.id}>{heading.content}</li>)}</ol></nav>}{document.blocks.map((block) => <div key={block.id}>{renderLegalBlock(block)}</div>)}<p className="muted small">Version {document.version} · Published {new Date(document.publishedAt || document.updatedAt).toLocaleDateString()}</p></article>; }
export function PublicLegalPoliciesPage() {
  const [documents, setDocuments] = useState<LegalDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    void callApi<{ documents: LegalDocument[] }>('getPublishedLegalDocuments')
      .then((result) => { if (active) setDocuments(result.documents); })
      .catch(() => { if (active) setError(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  return <div className="mx-auto max-w-5xl px-4 py-10 md:px-6 md:py-14">
    <header className="max-w-2xl">
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-link">Legal & Policies</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground md:text-4xl">Legal & Policies</h1>
      <p className="mt-3 text-muted-foreground">Published platform policies and notices. Each page shows the exact version currently in force.</p>
    </header>
    {loading && <p className="mt-8 text-sm text-muted-foreground" role="status">Loading published policies…</p>}
    {error && <div className="mt-8 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive" role="alert">Published policies could not be loaded. Refresh the page to try again.</div>}
    {!loading && !error && <div className="mt-8 grid gap-4 sm:grid-cols-2">
      {documents.map((document) => <article className="flex flex-col rounded-xl border border-border bg-card p-5 shadow-sm" key={document.slug}>
        <h2 className="text-lg font-semibold text-card-foreground">{document.title}</h2>
        <p className="mt-2 flex-1 text-sm leading-relaxed text-muted-foreground">{document.description}</p>
        <Link className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-link underline-offset-4 hover:underline" to={`/policies/${document.slug}`}>Read policy <span aria-hidden="true">→</span></Link>
      </article>)}
      {documents.length === 0 && <div className="sm:col-span-2"><EmptyState title="No policies published">Policies will appear here when approved and published.</EmptyState></div>}
    </div>}
  </div>;
}
type RequiredAcceptance = { id: string; documentId: string; version: number; slug: string; workflow: 'registration' | 'academic_services_request' | 'provider_assignment' | 'general' };
export function PublicLegalPolicyPage() {
  const { slug = '' } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const [document, setDocument] = useState<LegalDocument | null>(null);
  const [required, setRequired] = useState<RequiredAcceptance[]>([]);
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState(false);
  const refreshRequired = async () => { if (!user) { setRequired([]); return; } const result = await callApi<{ policies: RequiredAcceptance[] }>('getRequiredPolicyAcceptances'); setRequired(result.policies); };
  useEffect(() => { setMissing(false); setDocument(null); void callApi<{ document: LegalDocument }>('getPublishedLegalDocument', { slug }).then((result) => setDocument(result.document)).catch(() => setMissing(true)); }, [slug]);
  useEffect(() => { void refreshRequired().catch(() => setRequired([])); }, [user?.id, slug]);
  if (missing) return <div className="mx-auto max-w-3xl px-4 py-16 md:px-6"><div className="rounded-xl border border-border bg-card p-8 text-center shadow-sm"><h1 className="text-2xl font-semibold text-foreground">Policy unavailable</h1><p className="mt-2 text-sm text-muted-foreground">This policy is not published or does not exist.</p><Link className="mt-5 inline-flex text-sm font-medium text-link underline-offset-4 hover:underline" to="/policies">View published policies</Link></div></div>;
  if (!document) return <div className="mx-auto max-w-3xl px-4 py-16 md:px-6"><p className="text-sm text-muted-foreground" role="status">Loading policy…</p></div>;
  const action = required.find((policy) => policy.slug === document.slug && policy.version === document.version);
  async function accept() { if (!action) return; setBusy(true); try { await callApi('acceptLegalPolicyVersion', { versionId: action.id, workflow: action.workflow }); await refreshRequired(); toast('Your acknowledgement has been recorded for this exact policy version.'); } catch (error) { toast(error instanceof Error ? error.message : 'The acknowledgement could not be recorded. Review the latest published version and try again.'); } finally { setBusy(false); } }
  return <div className="mx-auto max-w-3xl px-4 py-10 md:px-6 md:py-14">
    <Link className="inline-flex text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" to="/policies">← All legal policies</Link>
    <DocumentView document={document} />
    {action && <section className="mt-8 rounded-xl border border-border bg-card p-5 shadow-sm" aria-labelledby="policy-accept-heading">
      <h2 className="text-lg font-semibold text-foreground" id="policy-accept-heading">Acknowledgement required</h2>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">You are reviewing version {document.version}. Read this exact published version before confirming. Your account and the server-recorded time will be attached to the acknowledgement.</p>
      <Button className="mt-4" type="button" variant="primary" disabled={busy} onClick={() => void accept()}>{busy ? 'Recording…' : `I have reviewed and accept version ${document.version}`}</Button>
    </section>}
  </div>;
}

function BlockEditor({ blocks, setBlocks }: { blocks: LegalBlock[]; setBlocks: (blocks: LegalBlock[]) => void }) { const update = (index: number, patch: Partial<LegalBlock>) => setBlocks(blocks.map((block, itemIndex) => itemIndex === index ? { ...block, ...patch } : block)); const move = (index: number, delta: number) => { const next = [...blocks]; const target = index + delta; if (target < 0 || target >= next.length) return; [next[index], next[target]] = [next[target], next[index]]; setBlocks(next); }; return <div className="stack">{blocks.map((block, index) => <Card className="legal-block-editor" key={block.id}><div className="cluster cluster--between"><strong>{index + 1}. {block.type}</strong><div className="cluster"><Button type="button" size="small" onClick={() => move(index, -1)} disabled={index === 0}>↑</Button><Button type="button" size="small" onClick={() => move(index, 1)} disabled={index === blocks.length - 1}>↓</Button><Button type="button" size="small" onClick={() => setBlocks([...blocks.slice(0, index + 1), { ...block, id: crypto.randomUUID() }, ...blocks.slice(index + 1)])}>Duplicate</Button><Button type="button" size="small" variant="danger" onClick={() => setBlocks(blocks.filter((_, itemIndex) => itemIndex !== index))}>Delete</Button></div></div><label>Block type<select value={block.type} onChange={(event) => update(index, { type: event.target.value as LegalBlockType, href: event.target.value === 'HYPERLINK' ? '' : undefined })}>{LEGAL_BLOCK_TYPES.map((type) => <option key={type}>{type}</option>)}</select></label><label>Content{block.type.endsWith('LIST') || block.type === 'BODY_TEXT' || block.type === 'IMPORTANT_NOTICE' || block.type === 'FOOTER_TEXT' ? <textarea required rows={block.type.endsWith('LIST') ? 5 : 4} value={block.content} onChange={(event) => update(index, { content: event.target.value })} /> : <input required value={block.content} onChange={(event) => update(index, { content: event.target.value })} />}</label>{block.type === 'HYPERLINK' && <label>HTTPS destination<input required type="url" pattern="https://.*" value={block.href || ''} onChange={(event) => update(index, { href: event.target.value })} /></label>}</Card>)}</div>; }
type LegalVersion = LegalDocument & { publishedBy?: string | null; changeSummary?: string; requiresReacceptance?: boolean };
export function AdminLegalPoliciesPage() {
  const toast = useToast();
  const [documents, setDocuments] = useState<LegalDocument[]>([]);
  const [selected, setSelected] = useState<LegalDocument | null>(null);
  const [versions, setVersions] = useState<LegalVersion[]>([]);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [changeSummary, setChangeSummary] = useState('');
  const [materialChange, setMaterialChange] = useState(false);
  const load = async () => {
    const result = await callApi<{ documents: LegalDocument[] }>('listAdminLegalDocuments', { query, status });
    setDocuments(result.documents);
  };
  const loadVersions = async (id: string) => {
    if (!id) { setVersions([]); return; }
    const result = await callApi<{ versions: LegalVersion[] }>('getAdminLegalPolicyVersions', { id });
    setVersions(result.versions);
  };
  useEffect(() => { void load(); }, []);
  const visible = useMemo(() => documents.filter((doc) => !query || `${doc.title} ${doc.slug}`.toLowerCase().includes(query.toLowerCase())).filter((doc) => !status || doc.status === status), [documents, query, status]);
  const openDocument = (document: LegalDocument) => { setSelected(document); setChangeSummary(''); setMaterialChange(false); void loadVersions(document.id); };
  const save = async (nextStatus: 'draft' | 'published' | 'archived') => {
    if (!selected) return;
    setBusy(true);
    try {
      const result = await callApi<{ document: LegalDocument }>('saveLegalDocument', { id: selected.id, title: selected.title, slug: selected.slug, description: selected.description, blocks: selected.blocks, status: nextStatus, changeSummary, materialChange });
      setSelected(result.document);
      toast(nextStatus === 'published' ? 'Policy published as a new immutable version.' : 'Policy saved.');
      await load(); await loadVersions(result.document.id);
    } catch (error) { toast(error instanceof Error ? error.message : 'Policy could not be saved.'); }
    finally { setBusy(false); }
  };
  const unpublish = async (archive = false) => {
    if (!selected) return;
    setBusy(true);
    try { await callApi('unpublishLegalDocument', { id: selected.id, archive }); toast(archive ? 'Policy unpublished and archived.' : 'Policy unpublished.'); await load(); await loadVersions(selected.id); const refreshed = await callApi<{ documents: LegalDocument[] }>('listAdminLegalDocuments'); setSelected(refreshed.documents.find((doc) => doc.id === selected.id) || null); }
    catch (error) { toast(error instanceof Error ? error.message : 'Policy could not be unpublished.'); }
    finally { setBusy(false); }
  };
  const restore = async (version: LegalVersion) => {
    if (!selected) return;
    setBusy(true);
    try { await callApi('restoreLegalDocumentVersion', { id: selected.id, versionId: version.id, changeSummary: changeSummary || `Restore historical version ${version.version}`, materialChange }); toast(`Historical content published as a new version.`); await load(); await loadVersions(selected.id); }
    catch (error) { toast(error instanceof Error ? error.message : 'Historical version could not be restored.'); }
    finally { setBusy(false); }
  };
  const create = () => { setVersions([]); setChangeSummary(''); setMaterialChange(false); setSelected({ id: '', title: LEGAL_DOCUMENT_CATALOG[0][1], slug: LEGAL_DOCUMENT_CATALOG[0][0], description: '', blocks: [newLegalBlock('DOCUMENT_TITLE')], status: 'draft', version: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), publishedAt: null }); };
  return <div className="stack">
    <section className="stack"><div className="section-heading"><div><h2>Legal & Policies</h2><p className="muted small">Structured drafts, immutable publication history and controlled unpublishing. Only current publications are public.</p></div><Button variant="primary" onClick={create}>Create document</Button></div>
      <Card><div className="form-row"><label>Search<input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Title or slug" /></label><label>Status<select value={status} onChange={(event) => setStatus(event.target.value)}><option value="">All statuses</option><option value="draft">Draft</option><option value="published">Published</option><option value="archived">Archived</option></select></label><Button type="button" onClick={() => void load()}>Refresh</Button></div></Card>
      {selected ? <Card className="admin-editor"><div className="cluster cluster--between"><h3>{selected.id ? 'Edit policy' : 'New policy'}</h3><Button size="small" onClick={() => setSelected(null)}>Close</Button></div>
        <div className="form-row"><label>Document title<input required value={selected.title} onChange={(event) => setSelected({ ...selected, title: event.target.value })} /></label><label>Slug<input required pattern="[a-z0-9-]+" value={selected.slug} onChange={(event) => setSelected({ ...selected, slug: event.target.value })} /></label></div>
        <label>Description<textarea required rows={3} value={selected.description} onChange={(event) => setSelected({ ...selected, description: event.target.value })} /></label>
        <BlockEditor blocks={selected.blocks} setBlocks={(blocks) => setSelected({ ...selected, blocks })} />
        <div className="cluster"><select aria-label="New block type" id="new-legal-block-type">{LEGAL_BLOCK_TYPES.map((type) => <option key={type}>{type}</option>)}</select><Button type="button" onClick={() => { const element = document.getElementById('new-legal-block-type') as HTMLSelectElement; setSelected({ ...selected, blocks: [...selected.blocks, newLegalBlock(element.value as LegalBlockType)] }); }}>Add block</Button></div>
        <label>Publication change summary<input maxLength={1000} value={changeSummary} onChange={(event) => setChangeSummary(event.target.value)} placeholder="Summarize what changed in this publication" /></label>
        <label className="check-row"><input type="checkbox" checked={materialChange} onChange={(event) => setMaterialChange(event.target.checked)} /> <span>Material change: require affected users to accept this version again when the policy configuration requires it.</span></label>
        <div className="cluster"><Button type="button" variant="secondary" disabled={busy} onClick={() => void save('draft')}>Save draft</Button><Button type="button" variant="primary" disabled={busy} onClick={() => void save('published')}>Publish new version</Button><Button type="button" variant="danger" disabled={busy} onClick={() => void save('archived')}>Archive</Button>{selected.id && selected.status === 'published' && <Button type="button" variant="danger" disabled={busy} onClick={() => void unpublish()}>Unpublish</Button>}</div>
        <h3>Preview</h3><DocumentView document={selected} />
        {selected.id && <section className="stack"><h3>Published version history</h3>{versions.map((version) => <Card key={version.id}><div className="cluster cluster--between"><strong>Version {version.version} · {new Date(version.publishedAt || version.updatedAt).toLocaleString()}</strong><Button type="button" size="small" disabled={busy} onClick={() => void restore(version)}>Publish this content as a new version</Button></div><p className="muted small">{version.changeSummary || 'No change summary'}{version.requiresReacceptance ? ' · Material change (re-acceptance required where configured)' : ''}</p></Card>)}</section>}
      </Card> : <Card><div className="table-wrap"><table><thead><tr><th>Document</th><th>Status</th><th>Version</th><th>Updated</th><th>Actions</th></tr></thead><tbody>{visible.map((document) => <tr key={document.id}><td><strong>{document.title}</strong><br /><span className="muted small">{document.slug}</span></td><td><Tag tone={document.status === 'published' ? 'success' : 'warning'}>{document.status}</Tag></td><td>{document.version}</td><td>{new Date(document.updatedAt).toLocaleDateString()}</td><td><Button size="small" onClick={() => openDocument(document)}>Edit / history</Button></td></tr>)}</tbody></table></div>{visible.length === 0 && <EmptyState title="No policy records">Create a draft policy or adjust the filters.</EmptyState>}</Card>}
    </section>
    <PolicyAcceptanceAdmin />
  </div>;
}
