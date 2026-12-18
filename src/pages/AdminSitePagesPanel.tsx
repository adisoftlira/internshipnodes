import { useEffect, useState, type FormEvent } from 'react';
import { Button, Card } from '../components/ui';
import { callApi } from '../lib/api';
import { sitePageDefaults, sitePageKeys, sitePageLabels, type SitePage, type SitePageKey, type SitePageStatus } from '../lib/siteContent';

const pageFields = (key: SitePageKey) => {
  const common = [{ name: 'eyebrow', label: 'Eyebrow' }, { name: 'title', label: 'Page heading' }, { name: 'description', label: 'Introduction', multiline: true }];
  if (key === 'home') return [{ ...common[0], label: 'Eyebrow' }, { ...common[1], label: 'Main heading' }, common[2], { name: 'announcement', label: 'Optional announcement', multiline: true }];
  const body = { name: 'body', label: 'Page copy', multiline: true };
  if (key === 'cv') return [...common, body, { name: 'checklist', label: 'CV checklist · one item per line', multiline: true }];
  if (key === 'report') return [...common, body, { name: 'chapters', label: 'Report chapters · one chapter per line', multiline: true }, { name: 'chapterGuidance', label: 'Chapter instructions · one per line, aligned to the chapter list', multiline: true }];
  return [...common, body];
};

function normalizePage(key: SitePageKey, page?: Partial<SitePage> | null): SitePage {
  return { ...sitePageDefaults[key], ...page, status: page?.status ?? 'draft' };
}

export function AdminSitePagesPanel() {
  const [key, setKey] = useState<SitePageKey>('home');
  const [pages, setPages] = useState<Record<SitePageKey, SitePage>>(() => Object.fromEntries(sitePageKeys.map((pageKey) => [pageKey, normalizePage(pageKey)])) as Record<SitePageKey, SitePage>);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    callApi<{ pages: { key: SitePageKey; page: Partial<SitePage> | null }[] }>('getAdminSitePages')
      .then((result) => {
        if (!active) return;
        setPages(Object.fromEntries(sitePageKeys.map((pageKey) => {
          const saved = result.pages.find((item) => item.key === pageKey)?.page;
          return [pageKey, normalizePage(pageKey, saved)];
        })) as Record<SitePageKey, SitePage>);
      })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Site pages could not be loaded.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const current = pages[key];
  function update(field: string, value: string) {
    setPages((existing) => ({ ...existing, [key]: { ...existing[key], [field]: value } }));
    setMessage('');
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (current.status === 'published' && !window.confirm(`Publish the updated ${sitePageLabels[key]} content to the public site?`)) return;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const common = { eyebrow: current.eyebrow, title: current.title, description: current.description, status: current.status };
      const data = key === 'home'
        ? { ...common, announcement: current.announcement ?? '' }
        : key === 'cv'
          ? { ...common, body: current.body ?? '', checklist: current.checklist ?? '', status: current.status }
          : key === 'report'
            ? { ...common, body: current.body ?? '', chapters: current.chapters ?? '', chapterGuidance: current.chapterGuidance ?? '', status: current.status }
            : { ...common, body: current.body ?? '' };
      const { page } = await callApi<{ page: SitePage }>('saveSitePage', { key, data });
      setPages((existing) => ({ ...existing, [key]: normalizePage(key, page) }));
      setMessage(current.status === 'published' ? 'Page content published.' : 'Draft saved. It is not visible publicly until published.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Site page could not be saved.');
    } finally { setSaving(false); }
  }

  return <section className="stack">
    <div><h2>Edit public pages</h2><p className="muted small">Edit text for the homepage, About/Contact, Terms, Privacy, and report guidance. The CV Builder is a student workspace. Page layout, navigation structure, forms, and workflow rules are not editable here.</p></div>
    <Card className="stack">
      <label htmlFor="site-page-key">Page<select id="site-page-key" value={key} onChange={(event) => { setKey(event.target.value as SitePageKey); setError(''); setMessage(''); }}>
        {sitePageKeys.map((pageKey) => <option value={pageKey} key={pageKey}>{sitePageLabels[pageKey]}{pages[pageKey].status === 'published' ? ' · Published' : ' · Draft'}</option>)}
      </select></label>
      {loading ? <p role="status" className="form-hint">Loading saved page content…</p> : <form className="form-stack" onSubmit={save}>
        {pageFields(key).map((field) => <label key={field.name}>{field.label}{field.multiline
          ? <textarea rows={field.name === 'body' ? 12 : field.name === 'chapterGuidance' ? 8 : 5} maxLength={field.name === 'body' ? 10000 : field.name === 'announcement' ? 500 : field.name === 'checklist' ? 3000 : field.name === 'chapters' ? 4000 : field.name === 'chapterGuidance' ? 7000 : 1000} required={!['announcement', 'chapterGuidance'].includes(field.name)} value={String(current[field.name as keyof SitePage] ?? '')} onChange={(event) => update(field.name, event.target.value)} />
          : <input required maxLength={field.name === 'title' ? 180 : 80} value={String(current[field.name as keyof SitePage] ?? '')} onChange={(event) => update(field.name, event.target.value)} />}</label>)}
        {key !== 'home' && <p className="form-hint">Page copy is plain text. Separate paragraphs with a blank line. A line starting with “## ” becomes a section heading. HTML is displayed as text.</p>}
        {key === 'report' && <p className="form-hint">Keep the report chapter and instruction line counts aligned. Instructions match chapters by line order.</p>}
        <label htmlFor="site-page-status">Publication status<select id="site-page-status" value={current.status ?? 'draft'} onChange={(event) => update('status', event.target.value as SitePageStatus)}><option value="draft">Draft · private</option><option value="published">Published · public</option><option value="archived">Archived · hidden</option></select></label>
        {error && <p className="form-alert" role="alert">{error}</p>}{message && <p className="notice-card" role="status">{message}</p>}
        <Button type="submit" variant="primary" disabled={saving}>{saving ? 'Saving…' : 'Save page'}</Button>
      </form>}
    </Card>
    <Card><p className="form-hint">Only active platform administrators can save pages. Published reads expose an allowlisted set of public text fields; every create or update is recorded in the administrative audit log.</p></Card>
  </section>;
}
