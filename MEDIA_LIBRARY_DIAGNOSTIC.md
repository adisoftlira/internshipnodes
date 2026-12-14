# InternshipNodes Media Library lifecycle diagnostic

**The lifecycle changes are on `fix/media-library-upload-deletion-lifecycle-20261214`, but they are not verified end to end.** The branch is based on current `main` at SHA `09ff083692d350431be74901e18224125f283709`. `pnpm test:all` passes, including typecheck, production build, lint, and all repository test groups. A real upload, retrieval, and deletion still require a non-production Supabase project and R2 bucket. This sandbox has no such target. The branch was not deployed or used for production operations.

## Root causes and evidence

The earlier immediate browser retry had a configuration cause: the R2 bucket CORS rule did not allow the Firebase origins. The previous release updated it for `https://aditernship.web.app` and `https://aditernship.firebaseapp.com`. It allows `PUT` and `GET` with the `Content-Type` header. Cloudflare requires the browser origin, method, and request headers to match the bucket CORS policy [1] [2]. CORS did not cause the lifecycle defects below.

The current-main code also had lifecycle defects. A successful incomplete-upload cleanup left a `failed` intent in the database rather than removing it. The library continued to show that intent. Both listing and cleanup restricted intents to the original uploader, so a different authorized administrator could not recover it. A failed URL-signing attempt retained a future signed expiry even though no URL had been issued. The branch now expires signing failures immediately, lets any active platform administrator list and recover intents, waits until a signed PUT expires, and removes an intent only after R2 cleanup succeeds.

Asset deletion previously removed public slot assignments before deleting the object. This could silently break active website image references. A successful object deletion then left a `deleted` metadata row that the library no longer listed. The branch now reports the referencing slot keys and blocks deletion until an administrator replaces or unassigns them. Database row locks and an assignment trigger prevent a concurrent assignment from racing with deletion. The server deletes the R2 object before purging metadata; either failure leaves a retryable state.

There was no orphan reconciliation path. The branch adds an admin-only scan limited to managed `media/` keys, cross-checks asset and intent records, and protects objects younger than 24 hours. The scan never lists `profiles/` or `logbook/` objects. The cleanup endpoint repeats the key, age, and database checks before deletion.

Incomplete-upload recovery and orphan reconciliation both paginate 100 records per request, so older failures remain reachable. Repeated finalization for a completed intent returns the existing asset rather than creating a duplicate.

## Validation status

`git diff --check` passed. `pnpm test:all` exited successfully after running typecheck, production build, lint, and all repository test groups. The Media Library suite passed 23 of 23 tests. It covers valid and invalid image structures, MIME and size rejection, admin-only route contracts, idempotent finalization, paginated recovery, strict media-key classification, private-prefix separation, referenced-asset blocking, concurrent cleanup, and simulated R2/database failures followed by successful retries.

`deno check --no-lock supabase/functions/app-api/index.ts` reports 13 TypeScript diagnostics. The same diagnostics appear when checking `origin/main`; the changed lifecycle routes introduce none. The repository TypeScript check and production build both pass.

GitHub Actions on current `main` SHA `09ff083692d350431be74901e18224125f283709` show successful backup/restore, migration, and deployment runs [3] [4] [5]. The backup log recorded `restore_test=passed`, `restore_catalog=passed`, and `restore_row_counts=passed`. The migration log recorded `production schema verification passed`. The deployment log recorded successful `app-api` deployment. These runs validate the previous main release, not this branch. An earlier readiness run failed on an R2 signed-URL-expiry assertion. The later current-main migration and deployment runs passed [6] [4] [5].

No safe end-to-end target is attached to this environment. It has no R2 or Supabase environment variables or non-example environment file. The Supabase CLI, PostgreSQL, and Docker are also absent. The backup workflow uses a separate restore-test database, but it is not a Media Library staging setup. The GitHub Actions secret and variable inventory request returned HTTP 403. A prior one-time production synthetic-image attempt failed before the CORS update; its R2 object was removed, but its failed intent remains recorded. This branch did not modify that record. Real upload, signed retrieval, deletion, and staging partial-failure recovery are outstanding.

## Safe configuration and staging steps

Use these browser variables only:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`
- Optional `VITE_SUPABASE_APP_API_URL`
- `VITE_SUPABASE_ANON_KEY` is a supported fallback in the existing client, but prefer the publishable-key name.

Set these in the Supabase Edge Function secret store, never in browser variables, Firebase config, or `VITE_*` values:

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `R2_ACCOUNT_ID`
- `R2_ACCESS_KEY_ID`
- `R2_SECRET_ACCESS_KEY`
- `R2_BUCKET_NAME`
- `R2_ENDPOINT`, exactly `https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com`
- Optional `MEDIA_IMAGE_MAX_BYTES`, an integer from `1` through `20971520`
- Optional `APP_API_ALLOWED_ORIGINS`, a comma-separated list of exact origins

Create a separate non-production Supabase project and private R2 bucket. Use a bucket-scoped R2 token with object read, write, delete, and list permissions. The reconciliation code always supplies the `media/` prefix. Configure bucket CORS for only the staging app origin. Allow `PUT` and the `Content-Type` header for uploads. Add `GET` only if the staging browser workflow fetches signed downloads. Keep public bucket access disabled.

Apply `20261214200000_media_library_safe_cleanup.sql` only through the existing backup-gated migration workflow on current `main`, after a successful recoverability test for the exact commit. Do not reset the database, alter migration history by hand, deploy this branch directly to production, or test cleanup against production objects.

The staging acceptance test should use a synthetic supported image and an active platform-admin test account. Verify that upload progress completes, the API finalizes only after server-side content validation, the signed preview retrieves the expected bytes, and deletion removes both the R2 key and database asset row. Assign the asset to a website slot first and confirm deletion is blocked with that slot named; then unassign or replace the slot and retry. Simulate R2 deletion failure and database purge failure, verify each row remains recoverable, then retry to completion. Confirm that a profile or logbook key is never listed or deleted.

## References

[1]: https://developers.cloudflare.com/r2/buckets/cors/ "Cloudflare R2 bucket CORS"
[2]: https://developers.cloudflare.com/r2/api/s3/presigned-urls/ "Cloudflare R2 presigned URLs"
[3]: https://github.com/adisoftlira/internshipnodes/actions/runs/49384285191 "Current-main backup and restore validation"
[4]: https://github.com/adisoftlira/internshipnodes/actions/runs/49385535732 "Current-main migration and schema verification"
[5]: https://github.com/adisoftlira/internshipnodes/actions/runs/49385615014 "Current-main production deployment"
[6]: https://github.com/adisoftlira/internshipnodes/actions/runs/49364395665 "Historical failed deployment readiness check"
