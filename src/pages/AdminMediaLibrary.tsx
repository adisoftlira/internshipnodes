import { useEffect, useMemo, useState } from 'react';
import { Button, Card, EmptyState, Tag } from '../components/ui';
import { callApi } from '../lib/api';
import { putSignedFile } from '../lib/fileUpload';

type Asset = { id: string; originalName: string; contentType: string; sizeBytes: number; category: string; folder: string; caption?: string | null; altText: string; status: string; createdAt: string };
const categories = ['hero', 'banner', 'logo', 'cover', 'gallery', 'thumbnail', 'profile', 'evidence', 'content', 'other'];
const emptyDraft = { category: 'content', folder: 'general', altText: '', caption: '', status: 'draft' };
const messageFor = (error: unknown) => error instanceof Error ? error.message : 'The media action could not be completed.';

export function AdminMediaLibrary() {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [replaceAssetId, setReplaceAssetId] = useState('');
  const [draft, setDraft] = useState(emptyDraft);
  const [previewUrls, setPreviewUrls] = useState<Record<string, string>>({});

  async function load() {
    setLoading(true); setError('');
    try { const result = await callApi<{ assets: Asset[] }>('listMediaAssets', { search, category: category || undefined }); setAssets(result.assets); }
    catch (cause) { setError(messageFor(cause)); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, [category]);
  useEffect(() => () => Object.values(previewUrls).forEach((url) => URL.revokeObjectURL(url)), [previewUrls]);

  const visible = useMemo(() => { const term = search.trim().toLocaleLowerCase(); return assets.filter((asset) => !term || `${asset.originalName} ${asset.altText} ${asset.caption ?? ''} ${asset.folder} ${asset.category}`.toLocaleLowerCase().includes(term)); }, [assets, search]);
  function chooseFile(next: File | null) { setFile(next); setMessage(''); setError(''); }
  async function upload() {
    if (!file || !draft.altText.trim()) { setError('Choose an image and provide alternative text before uploading.'); return; }
    setBusy(true); setError(''); setMessage('');
    try {
      const created = await callApi<{ assetId: string; uploadUrl: string; path: string }>('createMediaUpload', { fileName: file.name, contentType: file.type, size: file.size });
      await putSignedFile(created.uploadUrl, file);
      await callApi('completeMediaUpload', { assetId: created.assetId, path: created.path, fileName: file.name, contentType: file.type, size: file.size, ...draft, ...(replaceAssetId ? { replaceAssetId } : {}) });
      setFile(null); setReplaceAssetId(''); setDraft(emptyDraft); setMessage('Image uploaded to private R2 storage.'); await load();
    } catch (cause) { setError(messageFor(cause)); }
    finally { setBusy(false); }
  }
  async function preview(asset: Asset) {
    try { const result = await callApi<{ url: string }>('getMediaAssetDownload', { assetId: asset.id }); setPreviewUrls((current) => ({ ...current, [asset.id]: result.url })); }
    catch (cause) { setError(messageFor(cause)); }
  }
  async function update(asset: Asset, changes: Partial<Asset>) {
    try { await callApi('updateMediaAsset', { assetId: asset.id, ...changes }); setMessage('Media metadata updated.'); await load(); }
    catch (cause) { setError(messageFor(cause)); }
  }
  async function remove(asset: Asset) {
    if (!window.confirm(`Delete “${asset.originalName}”? This removes the R2 object and cannot be undone.`)) return;
    try { await callApi('deleteMediaAsset', { assetId: asset.id }); setMessage('Media asset deleted.'); await load(); }
    catch (cause) { setError(messageFor(cause)); }
  }

  return <section className="stack">
    <div><h2>Media library</h2><p className="muted small">Manage marketing and content images in private Cloudflare R2. Files are checked server-side, served through short-lived signed URLs, and never expose storage credentials to the browser.</p></div>
    <Card className="admin-editor stack"><h3>{replaceAssetId ? 'Replace image' : 'Upload image'}</h3><div className="form-row"><label>Image file<input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" onChange={(event) => chooseFile(event.target.files?.[0] ?? null)} /></label><label>Category<select value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })}>{categories.map((item) => <option key={item}>{item}</option>)}</select></label></div><div className="form-row"><label>Folder<input maxLength={80} value={draft.folder} onChange={(event) => setDraft({ ...draft, folder: event.target.value })} /></label><label>Publication status<select value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value })}><option value="draft">Draft · private</option><option value="published">Published · public-ready</option><option value="archived">Archived</option></select></label></div><label>Alternative text<input required maxLength={500} value={draft.altText} onChange={(event) => setDraft({ ...draft, altText: event.target.value })} placeholder="Describe the image for people who cannot see it" /></label><label>Caption <span className="muted">(optional)</span><input maxLength={500} value={draft.caption} onChange={(event) => setDraft({ ...draft, caption: event.target.value })} /></label><div className="cluster"><Button variant="primary" disabled={busy || !file} onClick={() => void upload()}>{busy ? 'Uploading…' : replaceAssetId ? 'Upload replacement' : 'Upload image'}</Button>{replaceAssetId && <Button type="button" variant="quiet" onClick={() => setReplaceAssetId('')}>Cancel replacement</Button>}</div><p className="form-hint">Supported: JPEG, PNG, WebP, GIF, or AVIF · maximum 20 MB. Use private categories such as evidence only when a future protected record references the asset.</p></Card>
    <Card className="stack"><div className="form-row"><label>Search library<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Filename, caption, alt text, folder…" /></label><label>Filter category<select value={category} onChange={(event) => setCategory(event.target.value)}><option value="">All categories</option>{categories.map((item) => <option key={item}>{item}</option>)}</select></label></div>{error && <p className="form-alert" role="alert">{error}</p>}{message && <p className="form-hint" role="status">{message}</p>}{loading ? <p role="status">Loading media…</p> : visible.length ? <div className="grid grid--three">{visible.map((asset) => <Card key={asset.id} className="stack"><div className="media-preview">{previewUrls[asset.id] ? <img src={previewUrls[asset.id]} alt={asset.altText} /> : <button type="button" className="media-preview__button" onClick={() => void preview(asset)}>Load preview</button>}</div><div className="cluster cluster--between"><strong>{asset.originalName}</strong><Tag tone={asset.status === 'published' ? 'success' : asset.status === 'archived' ? 'accent' : 'warning'}>{asset.status}</Tag></div><p className="muted small">{asset.category} · {asset.folder} · {Math.ceil(asset.sizeBytes / 1024)} KB</p><label>Alt text<input maxLength={500} value={asset.altText} onChange={(event) => void update(asset, { altText: event.target.value })} /></label><label>Status<select value={asset.status} onChange={(event) => void update(asset, { status: event.target.value })}><option value="draft">Draft</option><option value="published">Published</option><option value="archived">Archived</option></select></label><div className="cluster"><Button size="small" variant="secondary" onClick={() => { setReplaceAssetId(asset.id); setDraft({ category: asset.category, folder: asset.folder, altText: asset.altText, caption: asset.caption ?? '', status: asset.status }); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Replace</Button><Button size="small" variant="danger" onClick={() => void remove(asset)}>Delete</Button></div></Card>)}</div> : <EmptyState title="No media assets">Upload an image or adjust the search and category filter.</EmptyState>}</Card>
  </section>;
}
