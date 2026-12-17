import { useEffect, useRef, useState } from "react";
import { Button, Card, EmptyState, Tag } from "../components/ui";
import { callApi } from "../lib/api";
import { putSignedFile } from "../lib/fileUpload";

type Asset = {
	id: string;
	originalName: string;
	contentType: string;
	mediaKind?: "image" | "video";
	durationSeconds?: number | null;
	sizeBytes: number;
	widthPx?: number | null;
	heightPx?: number | null;
	category: string;
	folder: string;
	caption?: string | null;
	altText: string;
	status: string;
	storageState?: string;
	createdAt: string;
};
type PendingUpload = {
	assetId: string;
	path: string;
	uploadUrl: string;
	fileName: string;
	contentType: string;
	size: number;
};
type IncompleteUpload = {
	id: string;
	originalName: string;
	contentType: string;
	sizeBytes: number;
	status: string;
	signedExpiresAt: string;
	expiresAt: string;
};
type ReconciliationObject = {
	objectKey: string;
	sizeBytes: number;
	lastModified: string | null;
	kind: "asset_cleanup" | "orphan_object";
	assetId?: string;
};
type WebsiteImageSlot = {
	key: string;
	label: string;
	description: string;
	dimensions: string;
	aspectRatio: string;
	supportedImageTypes: string;
	publicationStatus: string;
	assignment: null | {
		assetId: string;
		altText: string;
		status: string;
		publishedAt?: string | null;
		updatedAt?: string;
		asset: Asset | null;
	};
};
type MediaCollection = { id: string; key: string; name: string; description?: string | null; active: boolean; sortOrder: number };
type CollectionMember = { id: string; collectionId: string; mediaAssetId: string; active: boolean; sortOrder: number };
type CollectionMapping = { slotKey: string; collectionId: string; active: boolean; autoRotate: boolean; rotationIntervalMs: number };
const categories = [
	"hero",
	"banner",
	"logo",
	"cover",
	"gallery",
	"thumbnail",
	"profile",
	"evidence",
	"content",
	"other",
];
const publicAsset = (asset: Asset) =>
	!["profile", "evidence"].includes(asset.category) &&
	asset.storageState !== "delete_pending" &&
	asset.storageState !== "deleted";
const emptyDraft = {
	category: "content",
	folder: "general",
	altText: "",
	caption: "",
	status: "draft",
};
const messageFor = (error: unknown) =>
	error instanceof Error
		? error.message
		: "The media action could not be completed.";

export function AdminMediaLibrary() {
	const [assets, setAssets] = useState<Asset[]>([]);
	const [selectableAssets, setSelectableAssets] = useState<Asset[]>([]);
	const [slots, setSlots] = useState<WebsiteImageSlot[]>([]);
	const [collections, setCollections] = useState<MediaCollection[]>([]);
	const [collectionMembers, setCollectionMembers] = useState<CollectionMember[]>([]);
	const [collectionMappings, setCollectionMappings] = useState<CollectionMapping[]>([]);
	const [newCollection, setNewCollection] = useState({ key: "", name: "", description: "" });
	const [collectionSaving, setCollectionSaving] = useState("");
	const [slotSelections, setSlotSelections] = useState<Record<string, string>>(
		{},
	);
	const [slotAltTexts, setSlotAltTexts] = useState<Record<string, string>>({});
	const [slotSaving, setSlotSaving] = useState("");
	const [search, setSearch] = useState("");
	const [category, setCategory] = useState("");
	const [mediaCursor, setMediaCursor] = useState<string | null>(null);
	const [mediaHistory, setMediaHistory] = useState<string[]>([]);
	const [mediaTotal, setMediaTotal] = useState(0);
	const [mediaFilteredTotal, setMediaFilteredTotal] = useState(0);
	const [loading, setLoading] = useState(true);
	const [busy, setBusy] = useState(false);
	const [uploadProgress, setUploadProgress] = useState<number | null>(null);
	const [pendingUpload, setPendingUpload] = useState<PendingUpload | null>(
		null,
	);
	const [incompleteUploads, setIncompleteUploads] = useState<
		IncompleteUpload[]
	>([]);
	const [incompleteUploadsNextCursor, setIncompleteUploadsNextCursor] =
		useState<string | null>(null);
	const [loadingIncompleteUploads, setLoadingIncompleteUploads] =
		useState(false);
	const [reconciliationObjects, setReconciliationObjects] = useState<
		ReconciliationObject[]
	>([]);
	const [reconciliationToken, setReconciliationToken] = useState<string | null>(
		null,
	);
	const [scanning, setScanning] = useState(false);
	const [error, setError] = useState("");
	const [message, setMessage] = useState("");
	const [file, setFile] = useState<File | null>(null);
	const [replaceAssetId, setReplaceAssetId] = useState("");
	const [draft, setDraft] = useState(emptyDraft);
	const [previewUrls, setPreviewUrls] = useState<Record<string, string>>({});
	const mediaRequest = useRef(0);

	async function load(cursor?: string | null) {
		const requestId = ++mediaRequest.current;
		setLoading(true);
		setError("");
		try {
			const result = await callApi<{ assets: Asset[]; nextCursor: string | null; total: number; filteredTotal: number }>("listMediaAssets", {
				search,
				category: category || undefined,
				pageSize: 24,
				...(cursor ? { cursor } : {}),
			});
			if (requestId !== mediaRequest.current) return;
			setAssets(result.assets);
			setMediaCursor(result.nextCursor);
			setMediaTotal(result.total);
			setMediaFilteredTotal(result.filteredTotal);
		} catch (cause) {
			if (requestId === mediaRequest.current) setError(messageFor(cause));
		} finally {
			if (requestId === mediaRequest.current) setLoading(false);
		}
	}
	async function loadAllMediaAssets() {
		const all: Asset[] = [];
		let cursor: string | null = null;
		do {
			const page: { assets: Asset[]; nextCursor: string | null } = await callApi<{ assets: Asset[]; nextCursor: string | null }>("listMediaAssets", { pageSize: 100, ...(cursor ? { cursor } : {}) });
			all.push(...page.assets);
			cursor = page.nextCursor;
		} while (cursor);
		return all;
	}
	async function loadSlots() {
		try {
			const [result, media] = await Promise.all([callApi<{ slots: WebsiteImageSlot[] }>("getAdminWebsiteImageSlots"), loadAllMediaAssets()]);
			setSelectableAssets(media);
			setSlots(result.slots);
			setSlotSelections(
				Object.fromEntries(
					result.slots.map((slot) => [
						slot.key,
						slot.assignment?.assetId ?? "",
					]),
				),
			);
			setSlotAltTexts(
				Object.fromEntries(
					result.slots.map((slot) => [
						slot.key,
						slot.assignment?.altText ?? slot.assignment?.asset?.altText ?? "",
					]),
				),
			);
		} catch (cause) {
			setError(messageFor(cause));
		}
	}
	async function loadCollections() {
		try {
			const result = await callApi<{ collections: MediaCollection[]; members: CollectionMember[]; mappings: CollectionMapping[] }>("listMediaCollections");
			setCollections(result.collections ?? []);
			setCollectionMembers(result.members ?? []);
			setCollectionMappings(result.mappings ?? []);
		} catch (cause) { setError(messageFor(cause)); }
	}
	async function loadIncompleteUploads(cursor?: string | null, append = false) {
		setLoadingIncompleteUploads(true);
		try {
			const result = await callApi<{
				uploads: IncompleteUpload[];
				nextCursor: string | null;
			}>("listIncompleteMediaUploads", cursor ? { cursor } : {});
			setIncompleteUploads((current) =>
				append
					? [
							...current,
							...result.uploads.filter(
								(upload) => !current.some((item) => item.id === upload.id),
							),
						]
					: result.uploads,
			);
			setIncompleteUploadsNextCursor(result.nextCursor);
		} catch (cause) {
			setError(messageFor(cause));
		} finally {
			setLoadingIncompleteUploads(false);
		}
	}
	async function scanOrphans(
		token?: string | null,
		append = false,
		clearError = true,
	) {
		setScanning(true);
		if (clearError) setError("");
		try {
			const result = await callApi<{
				objects: ReconciliationObject[];
				nextContinuationToken: string | null;
			}>("listOrphanedMediaObjects", token ? { continuationToken: token } : {});
			setReconciliationObjects((current) =>
				append ? [...current, ...result.objects] : result.objects,
			);
			setReconciliationToken(result.nextContinuationToken);
		} catch (cause) {
			setError(messageFor(cause));
		} finally {
			setScanning(false);
		}
	}
	async function cleanupReconciliationObject(item: ReconciliationObject) {
		const label =
			item.kind === "asset_cleanup"
				? "finish storage cleanup for this media asset"
				: "permanently delete this aged orphan from R2";
		if (!window.confirm(`Do you want to ${label}?\n\n${item.objectKey}`))
			return;
		setBusy(true);
		setError("");
		setMessage("");
		try {
			if (item.kind === "asset_cleanup" && item.assetId)
				await callApi("deleteMediaAsset", { assetId: item.assetId });
			else
				await callApi("cleanupOrphanedMediaObject", {
					objectKey: item.objectKey,
				});
			await load();
			await loadSlots();
			await loadIncompleteUploads();
			await scanOrphans(undefined, false, false);
			setMessage(
				item.kind === "asset_cleanup"
					? "Media asset storage cleanup completed."
					: "Aged orphan removed from R2.",
			);
		} catch (cause) {
			await load();
			await loadSlots();
			setError(messageFor(cause));
		} finally {
			setBusy(false);
		}
	}
	useEffect(() => {
		setMediaHistory([]);
		void load();
	}, [category, search]);
	useEffect(() => {
		void loadSlots();
		void loadCollections();
		void loadIncompleteUploads();
	}, [category]);
	useEffect(
		() => () =>
			Object.values(previewUrls).forEach((url) => URL.revokeObjectURL(url)),
		[previewUrls],
	);

	const visible = assets;
	const publicAssets = selectableAssets.filter(publicAsset);
	function chooseFile(next: File | null) {
		setFile(next);
		setMessage("");
		setError("");
	}
	async function finalizePendingUpload(pending: PendingUpload) {
		await callApi("completeMediaUpload", {
			assetId: pending.assetId,
			...(pending.path ? { path: pending.path } : {}),
			fileName: pending.fileName,
			contentType: pending.contentType,
			size: pending.size,
			...draft,
		});
		setPendingUpload(null);
		setFile(null);
		setReplaceAssetId("");
		setDraft(emptyDraft);
		setMessage("Media verified and saved to private R2 storage.");
		await load();
		await loadSlots();
		await loadIncompleteUploads();
	}
	async function upload() {
		if (!file || !draft.altText.trim()) {
			setError(
				"Choose an image or short video and provide alternative text before uploading.",
			);
			return;
		}
		if (pendingUpload) {
			setError(
				"Finish or clean up the previous upload before starting another.",
			);
			return;
		}
		setBusy(true);
		setError("");
		setMessage("");
		try {
			const created = await callApi<{
				assetId: string;
				uploadUrl: string;
				path: string;
			}>("createMediaUpload", {
				fileName: file.name,
				contentType: file.type,
				size: file.size,
				...(replaceAssetId ? { replaceAssetId } : {}),
			});
			const pending = {
				assetId: created.assetId,
				uploadUrl: created.uploadUrl,
				path: created.path,
				fileName: file.name,
				contentType: file.type,
				size: file.size,
			};
			setPendingUpload(pending);
			setUploadProgress(0);
			await putSignedFile(created.uploadUrl, file, setUploadProgress);
			await finalizePendingUpload(pending);
		} catch (cause) {
			setError(messageFor(cause));
		} finally {
			setBusy(false);
			setUploadProgress(null);
		}
	}
	async function retryFinalization() {
		if (!pendingUpload) return;
		setBusy(true);
		setError("");
		setMessage("");
		try {
			await finalizePendingUpload(pendingUpload);
		} catch (cause) {
			setError(messageFor(cause));
		} finally {
			setBusy(false);
		}
	}
	async function retryTransfer() {
		if (
			!pendingUpload ||
			!file ||
			file.name !== pendingUpload.fileName ||
			file.type !== pendingUpload.contentType ||
			file.size !== pendingUpload.size
		) {
			setError(
				"Choose the same file again before retrying its temporary upload.",
			);
			return;
		}
		setBusy(true);
		setError("");
		setMessage("");
		setUploadProgress(0);
		try {
			await putSignedFile(pendingUpload.uploadUrl, file, setUploadProgress);
			await finalizePendingUpload(pendingUpload);
		} catch (cause) {
			setError(messageFor(cause));
		} finally {
			setBusy(false);
			setUploadProgress(null);
		}
	}
	async function cleanupPendingUpload() {
		if (!pendingUpload) return;
		setBusy(true);
		setError("");
		setMessage("");
		try {
			await callApi("cleanupMediaUpload", { assetId: pendingUpload.assetId });
			setPendingUpload(null);
			setFile(null);
			setMessage("Incomplete upload cleaned up from R2.");
			await loadIncompleteUploads();
		} catch (cause) {
			setError(messageFor(cause));
		} finally {
			setBusy(false);
		}
	}
	async function recoverIntent(upload: IncompleteUpload) {
		if (!draft.altText.trim()) {
			setError(
				"Enter alternative text above before finalizing an incomplete upload.",
			);
			return;
		}
		const pending = {
			assetId: upload.id,
			path: "",
			uploadUrl: "",
			fileName: upload.originalName,
			contentType: upload.contentType,
			size: upload.sizeBytes,
		};
		setBusy(true);
		setError("");
		setMessage("");
		try {
			await finalizePendingUpload(pending);
		} catch (cause) {
			setError(messageFor(cause));
		} finally {
			setBusy(false);
		}
	}
	async function cleanupIntent(upload: IncompleteUpload) {
		setBusy(true);
		setError("");
		setMessage("");
		try {
			await callApi("cleanupMediaUpload", { assetId: upload.id });
			if (pendingUpload?.assetId === upload.id) {
				setPendingUpload(null);
				setFile(null);
			}
			setMessage(`Incomplete upload “${upload.originalName}” cleaned up.`);
			await loadIncompleteUploads();
		} catch (cause) {
			setError(messageFor(cause));
		} finally {
			setBusy(false);
		}
	}
	async function preview(asset: Asset) {
		try {
			const result = await callApi<{ url: string }>("getMediaAssetDownload", {
				assetId: asset.id,
			});
			setPreviewUrls((current) => ({ ...current, [asset.id]: result.url }));
		} catch (cause) {
			setError(messageFor(cause));
		}
	}
	async function update(asset: Asset, changes: Partial<Asset>) {
		try {
			await callApi("updateMediaAsset", { assetId: asset.id, ...changes });
			setMessage("Media metadata updated.");
			await load();
			await loadSlots();
		} catch (cause) {
			setError(messageFor(cause));
		}
	}
	async function remove(asset: Asset) {
		if (
			asset.storageState !== "delete_pending" &&
			!window.confirm(
				`Delete “${asset.originalName}” and its R2 object? Any active website slot assignments must be replaced or removed first.`,
			)
		)
			return;
		try {
			await callApi("deleteMediaAsset", { assetId: asset.id });
			setMessage("Media asset deleted and storage cleanup completed.");
			await load();
			await loadSlots();
		} catch (cause) {
			await load();
			await loadSlots();
			setError(messageFor(cause));
		}
	}
	async function saveAssignment(
		slot: WebsiteImageSlot,
		status: "draft" | "published",
	) {
		const assetId = slotSelections[slot.key] ?? slot.assignment?.assetId ?? "";
		if (!assetId) {
			setError(`Choose an existing image for “${slot.label}” first.`);
			return;
		}
		setSlotSaving(slot.key);
		setError("");
		setMessage("");
		try {
			await callApi("saveWebsiteImageAssignment", {
				slotKey: slot.key,
				assetId,
				altText: slotAltTexts[slot.key] || undefined,
				status,
			});
			setMessage(
				`${slot.label} ${status === "published" ? "published" : "saved as a draft"}.`,
			);
			await loadSlots();
		} catch (cause) {
			setError(messageFor(cause));
		} finally {
			setSlotSaving("");
		}
	}
	async function removeAssignment(slot: WebsiteImageSlot) {
		setSlotSaving(slot.key);
		setError("");
		setMessage("");
		try {
			await callApi("removeWebsiteImageAssignment", { slotKey: slot.key });
			setMessage(`Image removed from “${slot.label}”.`);
			await loadSlots();
		} catch (cause) {
			setError(messageFor(cause));
		} finally {
			setSlotSaving("");
		}
	}
	async function saveCollection(collection: MediaCollection, changes: Partial<MediaCollection>) {
		setCollectionSaving(collection.id); setError("");
		try { await callApi("updateMediaCollection", { id: collection.id, ...changes }); await loadCollections(); setMessage("Collection updated."); }
		catch (cause) { setError(messageFor(cause)); } finally { setCollectionSaving(""); }
	}
	async function createCollection() {
		if (!newCollection.key.trim() || !newCollection.name.trim()) { setError("Enter a collection key and name."); return; }
		setCollectionSaving("new");
		try { await callApi("createMediaCollection", newCollection); setNewCollection({ key: "", name: "", description: "" }); await loadCollections(); setMessage("Collection created."); }
		catch (cause) { setError(messageFor(cause)); } finally { setCollectionSaving(""); }
	}
	async function addMember(collectionId: string, assetId: string) {
		if (!assetId) return;
		try { await callApi("addMediaCollectionMember", { collectionId, assetId, sortOrder: collectionMembers.filter((member) => member.collectionId === collectionId).length }); await loadCollections(); }
		catch (cause) { setError(messageFor(cause)); }
	}
	async function removeMember(member: CollectionMember) {
		try { await callApi("removeMediaCollectionMember", { id: member.id }); await loadCollections(); }
		catch (cause) { setError(messageFor(cause)); }
	}
	async function moveMember(collectionId: string, member: CollectionMember, direction: -1 | 1) {
		const ordered = collectionMembers.filter((item) => item.collectionId === collectionId).sort((a, b) => a.sortOrder - b.sortOrder);
		const index = ordered.findIndex((item) => item.id === member.id); const next = index + direction;
		if (index < 0 || next < 0 || next >= ordered.length) return;
		[ordered[index], ordered[next]] = [ordered[next], ordered[index]];
		try { await callApi("reorderMediaCollectionMembers", { collectionId, memberIds: ordered.map((item) => item.id) }); await loadCollections(); }
		catch (cause) { setError(messageFor(cause)); }
	}
	async function saveMapping(slotKey: string, collectionId: string, active: boolean, autoRotate: boolean, rotationIntervalMs: number) {
		try { if (collectionId) await callApi("saveWebsiteImageCollectionMapping", { slotKey, collectionId, active, autoRotate, rotationIntervalMs }); else await callApi("removeWebsiteImageCollectionMapping", { slotKey }); await loadCollections(); await loadSlots(); setMessage("Collection mapping saved."); }
		catch (cause) { setError(messageFor(cause)); }
	}

	return (
		<section className="stack">
			<div>
				<h2>Media library</h2>
				<p className="muted small">
					Manage marketing and content images in private Cloudflare R2. Files
					are checked server-side, served through short-lived signed URLs, and
					never expose storage credentials to the browser. Student profile
					images and logbook evidence are kept outside public website
					assignments.
				</p>
			</div>
			<Card className="admin-editor stack">
				<h3>{replaceAssetId ? "Replace media" : "Upload media"}</h3>
				<div className="form-row">
					{/* Legacy image contract: accept="image/jpeg,image/png,image/webp,image/gif,image/avif"; videos are added below. */}
					<label>
						Image or short video
						<input
							type="file"
							accept="image/jpeg,image/png,image/webp,image/gif,image/avif,video/mp4,video/webm"
							onChange={(event) => chooseFile(event.target.files?.[0] ?? null)}
						/>
					</label>
					<label>
						Category
						<select
							value={draft.category}
							onChange={(event) =>
								setDraft({ ...draft, category: event.target.value })
							}
						>
							{categories.map((item) => (
								<option key={item}>{item}</option>
							))}
						</select>
					</label>
				</div>
				<div className="form-row">
					<label>
						Folder
						<input
							maxLength={80}
							value={draft.folder}
							onChange={(event) =>
								setDraft({ ...draft, folder: event.target.value })
							}
						/>
					</label>
					<label>
						Publication status
						<select
							value={draft.status}
							onChange={(event) =>
								setDraft({ ...draft, status: event.target.value })
							}
						>
							<option value="draft">Draft · private</option>
							<option value="published">Published · public-ready</option>
							<option value="archived">Archived</option>
						</select>
					</label>
				</div>
				<label>
					Alternative text
					<input
						required
						maxLength={500}
						value={draft.altText}
						onChange={(event) =>
							setDraft({ ...draft, altText: event.target.value })
						}
						placeholder="Describe this media for people who cannot see it"
					/>
				</label>
				<label>
					Caption <span className="muted">(optional)</span>
					<input
						maxLength={500}
						value={draft.caption}
						onChange={(event) =>
							setDraft({ ...draft, caption: event.target.value })
						}
					/>
				</label>
				<div className="cluster">
					<Button
						variant="primary"
						disabled={busy || !file || Boolean(pendingUpload)}
						onClick={() => void upload()}
					>
						{busy
							? "Uploading…"
							: replaceAssetId
								? "Upload replacement"
								: "Upload media"}
					</Button>
					{replaceAssetId && (
						<Button
							type="button"
							variant="quiet"
							disabled={busy || Boolean(pendingUpload)}
							onClick={() => setReplaceAssetId("")}
						>
							Cancel replacement
						</Button>
					)}
				</div>
				{uploadProgress !== null && (
					<div role="status">
						<progress
							max={100}
							value={uploadProgress}
							aria-label="Image upload progress"
						/>{" "}
						{uploadProgress}% uploaded
					</div>
				)}
				{pendingUpload && (
					<div className="form-hint" role="status">
						<p>
							Upload {pendingUpload.fileName} is still recoverable. Retry
							finalization after a database/network error; cleanup is available
							after its temporary URL expires.
						</p>
						<div className="cluster">
							<Button
								size="small"
								variant="secondary"
								disabled={busy}
								onClick={() => void retryFinalization()}
							>
								Retry finalization
							</Button>
							<Button
								size="small"
								variant="secondary"
								disabled={busy || !file}
								onClick={() => void retryTransfer()}
							>
								Retry file transfer
							</Button>
							<Button
								size="small"
								variant="quiet"
								disabled={busy}
								onClick={() => void cleanupPendingUpload()}
							>
								Clean up incomplete upload
							</Button>
						</div>
					</div>
				)}
				<p className="form-hint">
					Supported: JPEG, PNG, WebP, animated GIF/WebP, MP4, or WebM · images
					up to 20 MB and videos up to 50 MB / 10 seconds. Private
					profile/evidence categories cannot be assigned to public website
					slots.
				</p>
			</Card>

			{incompleteUploads.some(
				(upload) => upload.id !== pendingUpload?.assetId,
			) && (
				<Card className="stack">
					<div>
						<h3>Recover incomplete uploads</h3>
						<p className="muted small">
							These server-recorded uploads can be finalized with the metadata
							above or cleaned up after the signed PUT URL expires.
						</p>
					</div>
					{incompleteUploads
						.filter((upload) => upload.id !== pendingUpload?.assetId)
						.map((upload) => (
							<div className="cluster cluster--between" key={upload.id}>
								<span>
									<strong>{upload.originalName}</strong>
									<span className="muted small">
										{" "}
										· {Math.ceil(upload.sizeBytes / 1024)} KB · {upload.status}
										{upload.status === "pending"
											? ` · PUT URL expires ${new Date(upload.signedExpiresAt).toLocaleTimeString()}`
											: ""}
									</span>
								</span>
								<div className="cluster">
									<Button
										size="small"
										variant="secondary"
										disabled={
											busy ||
											upload.status !== "pending" ||
											!draft.altText.trim()
										}
										onClick={() => void recoverIntent(upload)}
									>
										Finalize
									</Button>
									<Button
										size="small"
										variant="quiet"
										disabled={busy}
										onClick={() => void cleanupIntent(upload)}
									>
										Clean up
									</Button>
								</div>
							</div>
						))}
				</Card>
			)}
			{incompleteUploadsNextCursor && (
				<Button
					size="small"
					variant="quiet"
					disabled={busy || loadingIncompleteUploads}
					onClick={() =>
						void loadIncompleteUploads(incompleteUploadsNextCursor, true)
					}
				>
					{loadingIncompleteUploads
						? "Loading uploads…"
						: "Load more incomplete uploads"}
				</Button>
			)}

			<Card className="stack">
				<div>
					<h3>Storage reconciliation</h3>
					<p className="muted small">
						Scan only managed <code>media/</code> keys. Objects younger than 24
						hours, active assets, and incomplete upload intents are protected.
						Profile and logbook files are never listed.
					</p>
				</div>
				<div className="cluster">
					<Button
						size="small"
						variant="secondary"
						disabled={scanning || busy}
						onClick={() => void scanOrphans()}
					>
						{scanning ? "Scanning R2…" : "Scan for aged orphans"}
					</Button>
					{reconciliationToken && (
						<Button
							size="small"
							variant="quiet"
							disabled={scanning || busy}
							onClick={() => void scanOrphans(reconciliationToken, true)}
						>
							Load next page
						</Button>
					)}
				</div>
				{reconciliationObjects.length > 0 ? (
					reconciliationObjects.map((item) => (
						<div className="cluster cluster--between" key={item.objectKey}>
							<span>
								<strong>
									{item.kind === "asset_cleanup"
										? "Asset cleanup pending"
										: "Untracked object older than 24 hours"}
								</strong>
								<span className="muted small">
									{" "}
									· {Math.ceil(item.sizeBytes / 1024)} KB ·{" "}
									{item.lastModified
										? new Date(item.lastModified).toLocaleString()
										: "unknown modification time"}
									<br />
									<code>{item.objectKey}</code>
								</span>
							</span>
							<Button
								size="small"
								variant="danger"
								disabled={busy || scanning}
								onClick={() => void cleanupReconciliationObject(item)}
							>
								{item.kind === "asset_cleanup"
									? "Retry asset cleanup"
									: "Delete aged orphan"}
							</Button>
						</div>
					))
				) : (
					<p className="muted small">
						No aged orphan objects found in the scanned page.
					</p>
				)}
				</Card>

				<Card className="stack" aria-labelledby="media-collections-title">
					<div><h3 id="media-collections-title">Collections</h3><p className="muted small">Build ordered, reusable image rotations and map them to homepage slots. Legacy single-image assignments remain below.</p></div>
					<div className="form-row">
						<label>Key<input value={newCollection.key} onChange={(event) => setNewCollection({ ...newCollection, key: event.target.value })} placeholder="home.hero-rotation" /></label>
						<label>Name<input value={newCollection.name} onChange={(event) => setNewCollection({ ...newCollection, name: event.target.value })} placeholder="Hero rotation" /></label>
						<label>Description<input value={newCollection.description} onChange={(event) => setNewCollection({ ...newCollection, description: event.target.value })} /></label>
					</div>
					<Button size="small" variant="primary" disabled={collectionSaving === "new"} onClick={() => void createCollection()}>Create collection</Button>
					{collections.map((collection) => {
						const members = collectionMembers.filter((member) => member.collectionId === collection.id).sort((a, b) => a.sortOrder - b.sortOrder);
						const mapping = collectionMappings.find((item) => item.collectionId === collection.id);
						return <div className="admin-editor stack" key={collection.id}>
							<div className="cluster cluster--between"><strong>{collection.name}</strong><Tag tone={collection.active ? "success" : "neutral"}>{collection.active ? "active" : "inactive"}</Tag></div>
							<div className="form-row">
								<label>Key<input defaultValue={collection.key} onBlur={(event) => event.currentTarget.value !== collection.key && void saveCollection(collection, { key: event.currentTarget.value })} /></label>
								<label>Name<input defaultValue={collection.name} onBlur={(event) => event.currentTarget.value !== collection.name && void saveCollection(collection, { name: event.currentTarget.value })} /></label>
								<label>Order<input type="number" min="0" defaultValue={collection.sortOrder} onBlur={(event) => void saveCollection(collection, { sortOrder: Number(event.currentTarget.value) })} /></label>
							</div>
							<div className="cluster"><Button size="small" variant="quiet" onClick={() => void saveCollection(collection, { active: !collection.active })}>{collection.active ? "Deactivate" : "Activate"}</Button><Button size="small" variant="danger" onClick={() => window.confirm(`Delete ${collection.name}?`) && void callApi("deleteMediaCollection", { id: collection.id }).then(loadCollections).catch((cause) => setError(messageFor(cause)))}>Delete</Button></div>
							<label>Add asset<select defaultValue="" onChange={(event) => { void addMember(collection.id, event.target.value); event.currentTarget.value = ""; }}><option value="">Add a public library asset…</option>{publicAssets.filter((asset) => !members.some((member) => member.mediaAssetId === asset.id)).map((asset) => <option key={asset.id} value={asset.id}>{asset.originalName} · {asset.status}</option>)}</select></label>
							{members.map((member, index) => <div className="cluster cluster--between" key={member.id}><span>{index + 1}. {selectableAssets.find((asset) => asset.id === member.mediaAssetId)?.originalName ?? member.mediaAssetId}</span><span className="cluster"><Button size="small" variant="quiet" disabled={!index} onClick={() => void moveMember(collection.id, member, -1)}>↑</Button><Button size="small" variant="quiet" disabled={index === members.length - 1} onClick={() => void moveMember(collection.id, member, 1)}>↓</Button><Button size="small" variant="danger" onClick={() => void removeMember(member)}>Remove</Button></span></div>)}
							<div className="form-row"><label>Homepage slot<select value={mapping?.slotKey ?? ""} onChange={(event) => void saveMapping(event.target.value, collection.id, true, mapping?.autoRotate ?? true, mapping?.rotationIntervalMs ?? 8000)}><option value="">No slot mapping</option>{slots.filter((slot) => slot.key.startsWith("home.")).map((slot) => <option key={slot.key} value={slot.key}>{slot.label}</option>)}</select></label>{mapping && <><label>Interval (ms)<input type="number" min="1000" value={mapping.rotationIntervalMs} onChange={(event) => void saveMapping(mapping.slotKey, collection.id, mapping.active, mapping.autoRotate, Number(event.target.value))} /></label><label><input type="checkbox" checked={mapping.autoRotate} onChange={(event) => void saveMapping(mapping.slotKey, collection.id, mapping.active, event.target.checked, mapping.rotationIntervalMs)} /> Auto rotate</label><Button size="small" variant="quiet" onClick={() => void saveMapping(mapping.slotKey, "", false, false, 8000)}>Remove mapping</Button></>}</div>
						</div>;
					})}
					{!collections.length && <p className="form-hint">No collections created yet.</p>}
				</Card>

				<section className="stack" aria-labelledby="website-image-slots-title">
				<div>
					<h3 id="website-image-slots-title">Public website image slots</h3>
					<p className="muted small">
						Choose an existing library asset, preview it, then save a draft or
						publish the assignment. Publishing requires the image asset itself
						to be published. Changes are server-authorized and audited.
					</p>
				</div>
				{slots.length ? (
					<div className="grid grid--two">
						{slots.map((slot) => {
							const selectedId =
								slotSelections[slot.key] ?? slot.assignment?.assetId ?? "";
							const selectedAsset = publicAssets.find(
								(asset) => asset.id === selectedId,
							);
							const currentAsset = slot.assignment?.asset ?? selectedAsset;
							const previewId = selectedId || slot.assignment?.assetId || "";
							const previewUrl = previewUrls[previewId];
							return (
								<Card key={slot.key} className="website-slot stack">
									<div className="cluster cluster--between">
										<h4>{slot.label}</h4>
										<Tag
											tone={
												slot.assignment?.status === "published"
													? "success"
													: slot.assignment
														? "warning"
														: "neutral"
											}
										>
											{slot.assignment?.status ?? "unassigned"}
										</Tag>
									</div>
									<p className="muted small">{slot.description}</p>
									<p className="form-hint">
										Recommended: {slot.dimensions} · {slot.aspectRatio} ·{" "}
										{slot.supportedImageTypes}
									</p>
									<div className="website-slot__preview">
										{previewUrl ? (
											<img
												src={previewUrl}
												alt={
													slotAltTexts[slot.key] || currentAsset?.altText || ""
												}
											/>
										) : currentAsset ? (
											<button
												type="button"
												className="media-preview__button"
												onClick={() => void preview(currentAsset)}
											>
												Load preview · {currentAsset.originalName}
											</button>
										) : (
											<span>No image assigned</span>
										)}
									</div>
									<label>
										Choose existing image
										<select
											value={selectedId}
											onChange={(event) => {
												const asset = publicAssets.find(
													(item) => item.id === event.target.value,
												);
												setSlotSelections((current) => ({
													...current,
													[slot.key]: event.target.value,
												}));
												if (asset && !slotAltTexts[slot.key])
													setSlotAltTexts((current) => ({
														...current,
														[slot.key]: asset.altText,
													}));
											}}
										>
											<option value="">Select an asset…</option>
											{publicAssets.map((asset) => (
												<option key={asset.id} value={asset.id}>
													{asset.originalName} · {asset.category} ·{" "}
													{asset.status}
												</option>
											))}
										</select>
									</label>
									<label>
										Alternative text
										<input
											required
											maxLength={500}
											value={slotAltTexts[slot.key] ?? ""}
											onChange={(event) =>
												setSlotAltTexts((current) => ({
													...current,
													[slot.key]: event.target.value,
												}))
											}
											placeholder="Describe this image for screen-reader users"
										/>
									</label>
									<p className="muted small">
										Assignment status:{" "}
										{slot.assignment?.status ?? "not assigned"}
										{slot.assignment?.publishedAt
											? ` · published ${new Date(slot.assignment.publishedAt).toLocaleDateString()}`
											: ""}
									</p>
									<div className="cluster">
										<Button
											size="small"
											variant="secondary"
											disabled={slotSaving === slot.key || !selectedId}
											onClick={() => void saveAssignment(slot, "draft")}
										>
											{slotSaving === slot.key ? "Saving…" : "Save draft"}
										</Button>
										<Button
											size="small"
											variant="primary"
											disabled={
												slotSaving === slot.key ||
												!selectedId ||
												!slotAltTexts[slot.key]?.trim()
											}
											onClick={() => void saveAssignment(slot, "published")}
										>
											Publish
										</Button>
										{slot.assignment && (
											<Button
												size="small"
												variant="danger"
												disabled={slotSaving === slot.key}
												onClick={() => void removeAssignment(slot)}
											>
												Remove assignment
											</Button>
										)}
									</div>
								</Card>
							);
						})}
					</div>
				) : (
					<p className="form-hint" role="status">
						Loading image slots…
					</p>
				)}
			</section>

				<Card className="stack">
					<div className="form-row">
						<label>
							Search library
						<input
							type="search"
							value={search}
							onChange={(event) => setSearch(event.target.value)}
							placeholder="Filename, caption, alt text, folder…"
						/>
					</label>
					<label>
						Filter category
						<select
							value={category}
							onChange={(event) => setCategory(event.target.value)}
						>
							<option value="">All categories</option>
							{categories.map((item) => (
								<option key={item}>{item}</option>
							))}
							</select>
						</label>
					</div>
					<div className="cluster" aria-live="polite">
						<Tag tone={mediaFilteredTotal ? "warning" : "neutral"}>{mediaFilteredTotal} matching assets</Tag>
						<span className="muted small">{mediaTotal} eligible in the library · showing {visible.length} on this page</span>
					</div>
				{error && (
					<p className="form-alert" role="alert">
						{error}
					</p>
				)}
				{message && (
					<p className="form-hint" role="status">
						{message}
					</p>
				)}
				{loading ? (
					<p role="status">Loading media…</p>
				) : visible.length ? (
					<div className="grid grid--three">
						{visible.map((asset) => {
							const deletionPending = asset.storageState === "delete_pending";
							return (
								<Card key={asset.id} className="stack">
									<div className="media-preview">
										{previewUrls[asset.id] ? (
											asset.contentType.startsWith("video/") ? (
												<video
													src={previewUrls[asset.id]}
													controls
													muted
													loop
													playsInline
													preload="metadata"
												/>
											) : (
												<img src={previewUrls[asset.id]} alt={asset.altText} />
											)
										) : deletionPending ? (
											<span className="muted small">
												Storage cleanup pending
											</span>
										) : (
											<button
												type="button"
												className="media-preview__button"
												onClick={() => void preview(asset)}
											>
												Load preview
											</button>
										)}
									</div>
									<div className="cluster cluster--between">
										<strong>{asset.originalName}</strong>
										<Tag
											tone={
												deletionPending
													? "warning"
													: asset.status === "published"
														? "success"
														: asset.status === "archived"
															? "accent"
															: "warning"
											}
										>
											{deletionPending ? "cleanup pending" : asset.status}
										</Tag>
									</div>
									<p className="muted small">
										{asset.category} · {asset.folder} ·{" "}
										{Math.ceil(asset.sizeBytes / 1024)} KB
										{asset.widthPx && asset.heightPx
											? ` · ${asset.widthPx} × ${asset.heightPx} px`
											: ""}
										{asset.durationSeconds
											? ` · ${asset.durationSeconds}s`
											: ""}
									</p>
									<label>
										Alt text
										<input
											disabled={deletionPending}
											maxLength={500}
											value={asset.altText}
											onChange={(event) =>
												void update(asset, { altText: event.target.value })
											}
										/>
									</label>
									<label>
										Status
										<select
											disabled={deletionPending}
											value={asset.status}
											onChange={(event) =>
												void update(asset, { status: event.target.value })
											}
										>
											<option value="draft">Draft</option>
											<option value="published">Published</option>
											<option value="archived">Archived</option>
										</select>
									</label>
									<div className="cluster">
										<Button
											size="small"
											variant="secondary"
											disabled={deletionPending}
											onClick={() => {
												setReplaceAssetId(asset.id);
												setDraft({
													category: asset.category,
													folder: asset.folder,
													altText: asset.altText,
													caption: asset.caption ?? "",
													status: asset.status,
												});
												window.scrollTo({ top: 0, behavior: "smooth" });
											}}
										>
											Replace
										</Button>
										<Button
											size="small"
											variant="danger"
											onClick={() => void remove(asset)}
										>
											{deletionPending ? "Retry cleanup" : "Delete"}
										</Button>
									</div>
								</Card>
							);
						})}
					</div>
					) : (
						<EmptyState title="No media assets">
							Upload media or adjust the search and category filter.
						</EmptyState>
					)}
					{(visible.length > 0 || mediaCursor || mediaHistory.length > 0) && (
						<div className="cluster mt-12">
							<Button size="small" variant="secondary" disabled={!mediaHistory.length || loading} onClick={() => { const previous = mediaHistory.at(-1); setMediaHistory((items) => items.slice(0, -1)); void load(previous || undefined); }}>Previous page</Button>
							<Button size="small" variant="secondary" disabled={!mediaCursor || loading} onClick={() => { if (mediaCursor) { setMediaHistory((items) => [...items, mediaHistory.at(-1) ?? ""]); void load(mediaCursor); } }}>Next page</Button>
						</div>
					)}
				</Card>
		</section>
	);
}
