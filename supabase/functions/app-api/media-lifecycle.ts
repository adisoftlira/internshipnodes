export const MEDIA_ORPHAN_GRACE_MS = 24 * 60 * 60 * 1000;

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const MANAGED_MEDIA_OBJECT_KEY = new RegExp(`^media/${UUID}/${UUID}/${UUID}\\.(?:jpg|jpeg|png|webp|gif|avif|mp4|webm)$`, 'i');

export type MediaObjectClassification =
  | 'unmanaged'
  | 'recent'
  | 'active_asset'
  | 'delete_pending_asset'
  | 'deleted_asset'
  | 'upload_intent'
  | 'orphan';

export function isManagedMediaObjectKey(key: unknown): key is string {
  return typeof key === 'string' && MANAGED_MEDIA_OBJECT_KEY.test(key);
}

export function classifyMediaObject(
  object: { key: unknown; lastModified: string | null | undefined },
  records: { assetState?: string | null; intentStatus?: string | null },
  nowMs = Date.now(),
): MediaObjectClassification {
  if (!isManagedMediaObjectKey(object.key)) return 'unmanaged';
  const modifiedAt = object.lastModified ? Date.parse(object.lastModified) : Number.NaN;
  if (!Number.isFinite(modifiedAt) || nowMs - modifiedAt < MEDIA_ORPHAN_GRACE_MS) return 'recent';

  if (records.assetState === 'active') return 'active_asset';
  if (records.assetState === 'delete_pending') return 'delete_pending_asset';
  if (records.assetState === 'deleted') return 'deleted_asset';
  if (records.assetState) return 'active_asset';
  if (records.intentStatus && records.intentStatus !== 'completed') return 'upload_intent';
  return 'orphan';
}

export class MediaLifecycleStepError extends Error {
  readonly phase: 'storage' | 'metadata';
  readonly original: unknown;

  constructor(phase: 'storage' | 'metadata', original: unknown) {
    super(phase === 'storage' ? 'Media storage cleanup failed.' : 'Media metadata cleanup failed.');
    this.phase = phase;
    this.original = original;
    this.name = 'MediaLifecycleStepError';
  }
}

export async function cleanupUploadIntent(
  uploadId: string,
  objectKey: string,
  steps: {
    markCleanupPending: (id: string) => Promise<void>;
    deleteObject: (key: string) => Promise<void>;
    removeIntent: (id: string) => Promise<void>;
  },
): Promise<void> {
  await steps.markCleanupPending(uploadId);
  try {
    await steps.deleteObject(objectKey);
  } catch (error) {
    throw new MediaLifecycleStepError('storage', error);
  }
  try {
    await steps.removeIntent(uploadId);
  } catch (error) {
    throw new MediaLifecycleStepError('metadata', error);
  }
}

export async function deleteMediaAssetLifecycle(
  assetId: string,
  objectKey: string,
  steps: {
    markDeletePending: (id: string) => Promise<boolean>;
    deleteObject: (key: string) => Promise<void>;
    removeAsset: (id: string) => Promise<boolean>;
  },
): Promise<boolean> {
  const marked = await steps.markDeletePending(assetId);
  if (!marked) return false;
  try {
    await steps.deleteObject(objectKey);
  } catch (error) {
    throw new MediaLifecycleStepError('storage', error);
  }
  try {
    // A concurrent retry may already have purged the row after both requests
    // successfully deleted the same idempotent R2 key.
    await steps.removeAsset(assetId);
  } catch (error) {
    throw new MediaLifecycleStepError('metadata', error);
  }
  return true;
}
