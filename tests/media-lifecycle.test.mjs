import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyMediaObject,
  cleanupUploadIntent,
  deleteMediaAssetLifecycle,
  isManagedMediaObjectKey,
  MEDIA_ORPHAN_GRACE_MS,
  MediaLifecycleStepError,
} from '../supabase/functions/app-api/media-lifecycle.ts';

const actorId = '11111111-1111-4111-8111-111111111111';
const assetId = '22222222-2222-4222-8222-222222222222';
const objectId = '33333333-3333-4333-8333-333333333333';
const mediaKey = `media/${actorId}/${assetId}/${objectId}.jpg`;
const oldObject = { key: mediaKey, lastModified: new Date(Date.now() - MEDIA_ORPHAN_GRACE_MS - 1).toISOString() };

test('managed-key checks exclude private prefixes, traversal, and non-image files', () => {
  assert.equal(isManagedMediaObjectKey(mediaKey), true);
  assert.equal(isManagedMediaObjectKey(`profiles/${actorId}/${assetId}/${objectId}.jpg`), false);
  assert.equal(isManagedMediaObjectKey(`logbook/${actorId}/${assetId}/${objectId}.jpg`), false);
  assert.equal(isManagedMediaObjectKey(`media/${actorId}/${assetId}/../${objectId}.jpg`), false);
  assert.equal(isManagedMediaObjectKey(`media/${actorId}/${assetId}/${objectId}.pdf`), false);
});

test('orphan classification protects recent objects, active assets, and incomplete intents', () => {
  const now = Date.now();
  assert.equal(classifyMediaObject({ key: mediaKey, lastModified: new Date(now - 5_000).toISOString() }, {}, now), 'recent');
  assert.equal(classifyMediaObject(oldObject, { assetState: 'active' }, now), 'active_asset');
  assert.equal(classifyMediaObject(oldObject, { assetState: 'delete_pending' }, now), 'delete_pending_asset');
  assert.equal(classifyMediaObject(oldObject, { assetState: 'deleted' }, now), 'deleted_asset');
  assert.equal(classifyMediaObject(oldObject, { intentStatus: 'pending' }, now), 'upload_intent');
  assert.equal(classifyMediaObject(oldObject, { intentStatus: 'cleanup_pending' }, now), 'upload_intent');
  assert.equal(classifyMediaObject(oldObject, { intentStatus: 'completed' }, now), 'orphan');
  assert.equal(classifyMediaObject({ ...oldObject, lastModified: null }, {}, now), 'recent');
});

test('incomplete upload cleanup preserves recoverability after R2 failure and succeeds on retry', async () => {
  let status = 'pending';
  let objectExists = true;
  let failDelete = true;
  let removals = 0;
  const steps = {
    markCleanupPending: async () => { status = 'cleanup_pending'; },
    deleteObject: async () => {
      if (failDelete) throw new Error('temporary R2 outage');
      objectExists = false;
    },
    removeIntent: async () => { status = 'removed'; removals += 1; },
  };

  await assert.rejects(cleanupUploadIntent(assetId, mediaKey, steps), (error) => error instanceof MediaLifecycleStepError && error.phase === 'storage');
  assert.equal(status, 'cleanup_pending');
  assert.equal(objectExists, true);
  assert.equal(removals, 0);

  failDelete = false;
  await cleanupUploadIntent(assetId, mediaKey, steps);
  assert.equal(status, 'removed');
  assert.equal(objectExists, false);
  assert.equal(removals, 1);
});

test('asset deletion retries after R2 failure without purging metadata early', async () => {
  let storageState = 'active';
  let rowExists = true;
  let objectExists = true;
  let failDelete = true;
  const steps = {
    markDeletePending: async () => { if (!rowExists) return false; storageState = 'delete_pending'; return true; },
    deleteObject: async () => {
      if (failDelete) throw new Error('temporary R2 outage');
      objectExists = false;
    },
    removeAsset: async () => { rowExists = false; return true; },
  };

  await assert.rejects(deleteMediaAssetLifecycle(assetId, mediaKey, steps), (error) => error instanceof MediaLifecycleStepError && error.phase === 'storage');
  assert.equal(storageState, 'delete_pending');
  assert.equal(rowExists, true);
  assert.equal(objectExists, true);

  failDelete = false;
  assert.equal(await deleteMediaAssetLifecycle(assetId, mediaKey, steps), true);
  assert.equal(rowExists, false);
  assert.equal(objectExists, false);
});

test('asset metadata remains retryable if R2 deletion succeeds but database purge fails', async () => {
  let rowExists = true;
  let objectExists = true;
  let failPurge = true;
  const steps = {
    markDeletePending: async () => rowExists,
    deleteObject: async () => { objectExists = false; },
    removeAsset: async () => {
      if (failPurge) throw new Error('temporary database outage');
      rowExists = false;
      return true;
    },
  };

  await assert.rejects(deleteMediaAssetLifecycle(assetId, mediaKey, steps), (error) => error instanceof MediaLifecycleStepError && error.phase === 'metadata');
  assert.equal(objectExists, false);
  assert.equal(rowExists, true);

  failPurge = false;
  assert.equal(await deleteMediaAssetLifecycle(assetId, mediaKey, steps), true);
  assert.equal(objectExists, false);
  assert.equal(rowExists, false);
});

test('a referenced asset is blocked before any storage deletion', async () => {
  let state = 'active';
  let deleteCalls = 0;
  const referencedError = new Error('MEDIA_ASSET_REFERENCED');
  await assert.rejects(deleteMediaAssetLifecycle(assetId, mediaKey, {
    markDeletePending: async () => { throw referencedError; },
    deleteObject: async () => { deleteCalls += 1; },
    removeAsset: async () => true,
  }), referencedError);
  assert.equal(state, 'active');
  assert.equal(deleteCalls, 0);
});

test('concurrent asset cleanup tolerates an already-removed object and metadata row', async () => {
  let objectExists = true;
  let rowExists = true;
  const steps = {
    markDeletePending: async () => true,
    deleteObject: async () => { objectExists = false; },
    removeAsset: async () => {
      if (!rowExists) return false;
      rowExists = false;
      return true;
    },
  };
  const results = await Promise.all([
    deleteMediaAssetLifecycle(assetId, mediaKey, steps),
    deleteMediaAssetLifecycle(assetId, mediaKey, steps),
  ]);
  assert.deepEqual(results, [true, true]);
  assert.equal(objectExists, false);
  assert.equal(rowExists, false);
});
