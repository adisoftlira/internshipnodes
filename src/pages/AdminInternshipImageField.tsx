import { useEffect, useMemo, useState } from 'react';
import { Button } from '../components/ui';
import { callApi } from '../lib/api';
import { putSignedFile } from '../lib/fileUpload';
import { InternshipImagePreview } from '../components/InternshipImage';

type Asset = { id: string; originalName: string; contentType: string; sizeBytes: number; category: string; altText: string; status: string; storageState?: string };
type PendingUpload = { assetId: string; path: string; uploadUrl: string; fileName: string; contentType: string; size: number };
const messageFor = (error: unknown) => error instanceof Error ? error.message : 'The internship image action could not be completed.';
const selectableAsset = (asset: Asset) => !['profile', 'evidence'].includes(asset.category) && asset.storageState !== 'delete_pending' && asset.storageState !== 'deleted' && asset.status !== 'archived';

export function AdminInternshipImageField({ value, onChange, listingStatus, currentAsset }: { value: string; onChange: (assetId: string, published: boolean) => void; listingStatus: string; currentAsset?: Asset | null }) {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [altText, setAltText] = useState('');
  const [pendingUpload, setPendingUpload] = useState<PendingUpload | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function loadAssets() {
    setLoading(true);
    setError('');
    try {
      const result = await callApi<{ assets: Asset[] }>('listMediaAssets');
      setAssets(result.assets.filter(selectableAsset));
    } catch (cause) { setError(messageFor(cause)); }
    finally { setLoading(false); }
  }
  useEffect(() => { void loadAssets(); }, []);

  const selected = useMemo(() => assets.find((asset) => asset.id === value) ?? (currentAsset?.id === value ? currentAsset : undefined), [assets, currentAsset, value]);
  const displayedAssets = useMemo(() => selected && !assets.some((asset) => asset.id === selected.id) ? [selected, ...assets] : assets, [assets, selected]);
  useEffect(() => {
    let active = true;
    setPreviewUrl('');
    if (selected) {
      void callApi<{ url: string }>('getMediaAssetDownload', { assetId: selected.id })
        .then((result) => { if (active) setPreviewUrl(result.url); })
        .catch((cause) => { if (active) setError(messageFor(cause)); });
    }
    return () => { active = false; };
  }, [selected?.id]);

  async function finalize(pending: PendingUpload) {
    const result = await callApi<{ asset: Asset }>('completeMediaUpload', {
      assetId: pending.assetId,
      ...(pending.path ? { path: pending.path } : {}),
      fileName: pending.fileName,
      contentType: pending.contentType,
      size: pending.size,
      category: 'content',
      folder: 'internship-listings',
      altText: altText.trim(),
      status: 'published',
    });
    setPendingUpload(null);
    setFile(null);
    setAltText('');
    onChange(result.asset.id, result.asset.status === 'published');
    setMessage('Image verified and saved to the Media Library.');
    await loadAssets();
  }

  async function upload() {
    if (!file || !altText.trim()) { setError('Choose an image and enter alternative text before uploading.'); return; }
    if (pendingUpload) { setError('Finish or clean up the previous upload before starting another.'); return; }
    setBusy(true); setError(''); setMessage('');
    try {
      const created = await callApi<{ assetId: string; uploadUrl: string; path: string }>('createMediaUpload', { fileName: file.name, contentType: file.type, size: file.size });
      const pending = { assetId: created.assetId, uploadUrl: created.uploadUrl, path: created.path, fileName: file.name, contentType: file.type, size: file.size };
      setPendingUpload(pending); setUploadProgress(0);
      await putSignedFile(created.uploadUrl, file, setUploadProgress);
      await finalize(pending);
    } catch (cause) { setError(messageFor(cause)); }
    finally { setBusy(false); setUploadProgress(null); }
  }

  async function retryFinalization() {
    if (!pendingUpload) return;
    setBusy(true); setError('');
    try { await finalize(pendingUpload); }
    catch (cause) { setError(messageFor(cause)); }
    finally { setBusy(false); }
  }

  async function retryTransfer() {
    if (!pendingUpload || !file || file.name !== pendingUpload.fileName || file.type !== pendingUpload.contentType || file.size !== pendingUpload.size) {
      setError('Choose the same file again before retrying its temporary upload.'); return;
    }
    setBusy(true); setError(''); setUploadProgress(0);
    try { await putSignedFile(pendingUpload.uploadUrl, file, setUploadProgress); await finalize(pendingUpload); }
    catch (cause) { setError(messageFor(cause)); }
    finally { setBusy(false); setUploadProgress(null); }
  }

  async function cleanupUpload() {
    if (!pendingUpload) return;
    setBusy(true); setError('');
    try {
      await callApi('cleanupMediaUpload', { assetId: pendingUpload.assetId });
      setPendingUpload(null); setFile(null); setAltText('');
      setMessage('Incomplete image upload cleaned up.');
    } catch (cause) { setError(messageFor(cause)); }
    finally { setBusy(false); }
  }

  const cannotPublishSelected = listingStatus === 'published' && selected?.status !== 'published';
  return <section className="form-stack" aria-labelledby="internship-image-title">
    <div><h4 id="internship-image-title">Internship image <span className="muted">(optional)</span></h4><p className="form-hint">Select a Media Library asset or upload through the secure R2 workflow. The image appears on this listing and its details; no image uses the existing host-image or accessible fallback.</p></div>
    <label>Choose a Media Library image<select value={value} disabled={loading || busy} onChange={(event) => { const asset = displayedAssets.find((item) => item.id === event.target.value); onChange(event.target.value, asset?.status === 'published'); setError(''); setMessage(''); }}>{/* The current assignment is merged in so older assets remain editable beyond the list endpoint's 200-item cap. */}<option value="">No internship-specific image</option>{displayedAssets.map((asset) => <option key={asset.id} value={asset.id} disabled={listingStatus === 'published' && asset.status !== 'published'}>{asset.originalName} · {asset.category} · {asset.status}</option>)}</select></label>
    <Button type="button" size="small" variant="quiet" disabled={loading || busy} onClick={() => void loadAssets()}>Refresh Media Library</Button>
    <div aria-live="polite"><InternshipImagePreview src={previewUrl} alt={selected?.altText} fallbackLabel={selected ? 'Loading secure preview…' : 'No internship-specific image selected'} /></div>
    {selected && <div className="cluster"><span className="muted small">Alternative text: {selected.altText || 'not provided'}</span><Button type="button" size="small" variant="quiet" disabled={busy} onClick={() => { onChange('', false); setPreviewUrl(''); setError(''); setMessage('Image will be removed when you save this listing.'); }}>Remove image</Button></div>}
    {cannotPublishSelected && <p className="form-alert" role="alert">Publish this image in the Media Library before assigning it to a published internship.</p>}
    <div className="form-row"><label>Upload or replace image<input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" disabled={busy || Boolean(pendingUpload)} onChange={(event) => { setFile(event.target.files?.[0] ?? null); setError(''); setMessage(''); }} /></label><label>Image alternative text<input maxLength={500} value={altText} disabled={busy || Boolean(pendingUpload)} onChange={(event) => setAltText(event.target.value)} placeholder="Describe the image for screen-reader users" /></label></div>
    <div className="cluster"><Button type="button" variant="secondary" disabled={busy || !file || !altText.trim() || Boolean(pendingUpload)} onClick={() => void upload()}>{busy ? 'Uploading…' : value ? 'Upload replacement' : 'Upload image'}</Button>{file && <span className="muted small">{file.name} · {Math.ceil(file.size / 1024)} KB</span>}</div>
    {uploadProgress !== null && <div role="status"><progress max={100} value={uploadProgress} aria-label="Internship image upload progress" /> {uploadProgress}% uploaded</div>}
    {pendingUpload && <div className="form-hint" role="status"><p>{pendingUpload.fileName} remains recoverable. Retry transfer or finalization after a network error; cleanup is available when the signed URL expires.</p><div className="cluster"><Button type="button" size="small" variant="secondary" disabled={busy} onClick={() => void retryFinalization()}>Retry finalization</Button><Button type="button" size="small" variant="secondary" disabled={busy || !file} onClick={() => void retryTransfer()}>Retry file transfer</Button><Button type="button" size="small" variant="quiet" disabled={busy} onClick={() => void cleanupUpload()}>Clean up incomplete upload</Button></div></div>}
    {error && <p className="form-alert" role="alert">{error}</p>}{message && <p className="form-hint" role="status">{message}</p>}
    <p className="form-hint">Supported: JPEG, PNG, WebP, GIF, or AVIF. Files are checked server-side; the configured maximum is 20 MB. Uploads are administrator-authorized and incomplete uploads remain recoverable in the Media Library.</p>
  </section>;
}
