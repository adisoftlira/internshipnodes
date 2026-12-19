# `app-api` Edge Function

`app-api` is the JSON API for InternshipNodes. It replaces the Phase 1 placeholder with authenticated, validated operations over the Phase 2 PostgreSQL schema. Its endpoint is `POST https://<project-ref>.supabase.co/functions/v1/app-api`.

## Request and response format

Send a JSON object with an `action` and action-specific fields. Authenticated requests must include the Supabase access token in `Authorization: Bearer <access-token>`. Public actions may omit it. The browser also sends the Supabase publishable key in `apikey`.

```json
{"action":"getPublicInternshipListings","pageSize":20,"cursor":"0","region":"Central","q":"design"}
```

Successful responses use `{ "data": ... }`. Errors use `{ "error": "...", "code": "...", "requestId": "..." }`. The API uses HTTP status codes, emits a request ID, disables caching, and never returns raw database error messages. The body limit is 64 KiB. Only JSON POST requests are accepted; OPTIONS is handled for CORS. The default browser origins are the InternshipNodes Firebase Hosting origins and local Vite origins. Set `APP_API_ALLOWED_ORIGINS` to a comma-separated exact origin allowlist for other deployments.

Pagination uses a numeric `cursor` offset and a bounded `pageSize`. Public placement listing supports region and text search. Administrator collection reads use fixed collection, search-column, status, and sort mappings; clients cannot supply SQL identifiers or sort expressions.

## Environment variables

Configure these as Supabase Edge Function secrets or project environment variables. Never use a `VITE_` prefix for server credentials.

| Variable | Required | Purpose |
| --- | --- | --- |
| `SUPABASE_URL` | Yes | Supabase project URL used by the function. |
| `SUPABASE_ANON_KEY` | Yes | Publishable/anon key used to create token-scoped clients and verify Auth sessions. |
| `SUPABASE_SERVICE_ROLE_KEY` | For elevated routes | Server-only key for explicitly authorized operations that cannot use user-scoped RLS. |
| `R2_ACCOUNT_ID` | File routes | Cloudflare account identifier used to validate the R2 configuration. |
| `R2_ACCESS_KEY_ID` | File routes | Server-only R2 access key ID. Use a token scoped to this private bucket with object read/write/delete and list permissions; the API hard-codes reconciliation to `media/`. |
| `R2_SECRET_ACCESS_KEY` | File routes | Server-only R2 secret access key. |
| `R2_BUCKET_NAME` | File routes | Private R2 bucket name. |
| `R2_ENDPOINT` | File routes | HTTPS S3-compatible R2 endpoint. |
| `MEDIA_IMAGE_MAX_BYTES` | No | Optional media-image ceiling in bytes, 1–20971520; defaults to 20 MiB. |
| `APP_API_ALLOWED_ORIGINS` | No | Comma-separated CORS origin allowlist; defaults are Firebase Hosting and local Vite. |
| `BREVO_API_KEY` | Email delivery | Server-only Brevo API key; never expose to frontend, logs, database, or responses. |
| `BREVO_SENDER_NAME` | Email delivery | Verified Brevo sender display name. |
| `BREVO_SENDER_EMAIL` | Email delivery | Verified Brevo sender address. |

The function verifies access tokens with Supabase Auth `getUser(token)`. `supabase/config.toml` sets `verify_jwt = false` because validation is done in the handler. Do not trust user IDs, roles, ownership, organization IDs, or institution IDs supplied in request bodies. The service-role key is created lazily and stays inside the Edge Function runtime.

## Action catalogue and access

All actions are sent through the same `POST` endpoint. The server resolves the role and status from the authenticated `profiles` row. “Admin” means an active `platformAdmin`; “Main Admin” also requires the protected administrator flag.

| Actions | Access and scope |
| --- | --- |
| `whoAmI`, `updateMyProfile`, `getMyDashboard` | Signed-in account only; profile updates are field-allowlisted by role; dashboard rows are limited to the actor’s applications, placements, and notifications. |
| `getPublicInternshipListings`, `getPublicInternshipDetail`, `getPublicInstitutions`, `getPublicInsights`, `getPublicStudentDirectory`, `getPublicContent`, `getPublicSitePage`, `getPublicSiteSettings` | Public published records only. Student directory results require an active student who opted into directory visibility. |
| `submitEnquiry`, `subscribeWeeklyPlacementEmail`, `confirmWeeklyPlacementEmail`, `unsubscribeWeeklyPlacementEmail`, `submitContentReport` | Public submissions with strict field validation; newsletter tokens are SHA-256 checked server-side and subscriber records are never exposed to the caller. |
| `submitApplication`, `withdrawApplication` | Active students only. PostgreSQL RPCs lock the listing and transact the application with slot reservation or release. |
| `getMyLogbookWorkspace`, `saveLogbookDraft`, `submitLogbookEntry` | Active students read their own placement records and create/edit their own draft or returned entries. |
| `reviewLogbookEntry`, `getMySkillWorkspace`, `createSkillEndorsement`, `getMyPublishedListings`, `getMyPlacementRequests`, `submitPlacementRequest`, `createPlacementChangeRequest`, `getMyPlacementChangeRequests` | Active hosts, scoped to verified affiliation and assigned organization/placement. Hosts submit requests; they cannot publish or apply proposed listing changes. |
| `getMySkills`, `saveMySkill`, `addStarterSkills` | Active students; rows are keyed to the authenticated student. |
| `getMyAssessments` | Active student, host, coordinator, or admin. RLS limits records to the student, assigned assessor, verified institution, or administrator. Assessment writes are disabled until a field-safe workflow is designed. |
| `getMyNotifications`, `markNotificationRead` | Active signed-in users; every query and update is scoped to the authenticated recipient. |
| `getMyEmailPreferences`, `updateMyEmailPreference` | Active signed-in users; RLS scopes reads to the actor and the RPC derives `auth.uid()` instead of accepting a profile ID. Only enabled optional categories eligible for the actor's current role can be opted into; mandatory transactional/security categories are not user-configurable. |
| `getMyCoordinatorWorkspace`, `getMyCoordinatorVisits`, `getMyCoordinatorPlacementDetails`, `getMyCoordinatorSkillEndorsements`, `saveCoordinatorVisit` | Active coordinator linked to a verified institution; placement and visit records are institution-scoped. |
| `getMySupportConversations`, `getSupportConversation`, `createHostSupportConversation`, `replySupportConversation` | Active host sees only their own support conversations; active admins can respond and moderate. This is host/admin support messaging, not general messaging. |
| `dashboard`, `adminQueryRecords`, `getAdminSitePages`, `saveSitePage`, `saveSiteSettings`, `savePublicContent`, `deletePublicContent`, `saveNetworkRecord`, `saveInternship`, `deleteInternship`, `reviewPlacementRequest`, `publishPlacementRequest`, `reviewApplication`, `reviewPlacementChangeRequest`, `publishPlacementChangeRequest`, `setUserRole`, `setUserAffiliation`, `setAccountStatus`, `reviewRegistration`, `assignPlacementSupervisor`, `setPlacementStatus`, `resolveEnquiry`, `reviewContentReport` | Active admins. Placement approval and publication use trusted server-side transactions. `setAdminAccess` is Main Admin-only; administrators cannot change their own privileges. |
| `getLogbookAttachmentDownload`, `createLogbookAttachmentUpload`, `completeLogbookAttachmentUpload`, `createProfileUpload`, `completeProfileUpload`, `createProfileDownload` | Active students, assigned verified hosts, owners, and administrators according to the action. R2 access uses five-minute signed URLs; PostgreSQL stores metadata and object keys only. |
| `listMediaAssets`, `listIncompleteMediaUploads`, `listOrphanedMediaObjects`, `createMediaUpload`, `completeMediaUpload`, `cleanupMediaUpload`, `cleanupOrphanedMediaObject`, `getMediaAssetDownload`, `updateMediaAsset`, `deleteMediaAsset`, website image assignment actions | Active platform administrators. Uploads use server-recorded intents, bounded private R2 PUT URLs, server-side byte/signature checks, and server-only finalization. Any active administrator can recover an incomplete intent. Public website delivery requires an active, published, public asset assigned to an approved slot. |
| `getEmailSystemConfiguration`, `upsertEmailCategory`, `upsertEmailTemplate`, `upsertEmailCampaign`, `reviewEmailCampaign`, `previewEmailCampaign`, `launchEmailCampaign`, `getEmailCampaignAnalytics`, `manageEmailSubscriber` | Active platform administrators only. Categories are configurable through the API only as optional categories; mandatory transactional/security categories cannot be reclassified. Template versions are immutable. Campaigns require a separate approval and launch confirmation, safe audience rechecks, and one atomic state/queue transaction. A campaign cannot be cancelled after sending starts. |
| `queueEmailTest`, `verifyOwnEmailDelivery`, `processEmailDeliveries`, `resolveStaleEmailDelivery`, `requestEmailDeliveryRetry` | Active platform administrators only. A controlled test requires the signed-in auth email, verified auth address, and administrator profile email to match; it sends only that administrator's test delivery directly and does not drain the general queue. Stale or network-uncertain processing records remain visible and require provider-log verification before retry; no automatic retry occurs when provider acceptance is unknown. Batch processing uses the shared email delivery ledger and Brevo secrets server-side. |

`getSavedEvents` is not an API action. Saved event bookmarks remain browser-local because the schema has no saved-events table. The UI must not report a database save for those bookmarks.

## Database and authorization design

The function prefers token-scoped Supabase clients and RLS for ordinary reads and writes. Service-role queries perform explicit server-side role, ownership, affiliation, and institution checks. Service-role calls are limited to approved administrative transitions, trusted notification/audit writes, and data enrichment that is needed to build the existing frontend DTOs.

The Phase 3 migration narrows anonymous and authenticated column grants on public content and organization records, corrects application/placement/logbook/coordinator/support/assessment RLS, prevents direct application insertion and withdrawal, and adds atomic RPCs for applications and administrative publishing. It removes assessor update access because the current assessment screen is read-only. Do not weaken RLS to make a UI request pass.

## Release sequence

1. Follow [`../PHASE2_6_MIGRATION_RECONCILIATION.md`](../PHASE2_6_MIGRATION_RECONCILIATION.md) to reconcile the live history, obtain backup/PITR evidence, and apply only the reviewed Phase 2 forward migration after explicit approval.
2. Inspect the resulting public schema and run the live role-based RLS matrix. Do not run `supabase db reset`, `supabase db push --include-all`, a blind `supabase db push`, or manual migration-history edits.
3. Apply `supabase/migrations/20261208234000_phase3_api_security.sql` as a separate reviewed migration only after Phase 2 and its checks pass.
4. Configure the Edge Function variables listed above. Keep `SUPABASE_SERVICE_ROLE_KEY` in Supabase secrets only.
5. Run `deno check supabase/functions/app-api/index.ts`, project tests, typecheck, and production build.
6. Deploy `app-api` only after Phase 3 migration application is confirmed. The GitHub production job is gated by repository variable `SUPABASE_PHASE3_MIGRATION_APPLIED=true`; set it only after the migration and live checks are complete. Then rerun the production workflow.

The existing CI workflow also deploys Firebase Hosting. The release gate prevents a main-branch push from deploying an incompatible frontend/function pair before the migration is ready.

## Private R2 file storage

Create a private Cloudflare R2 bucket and configure its CORS policy for only the deployed Firebase origin(s) and approved local development origin(s). Allow `PUT` and the `Content-Type` request header; allow `GET` only if a browser workflow fetches signed downloads. Keep public access disabled. Set `R2_ENDPOINT` to `https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com`; the function checks that the HTTPS host matches the account ID and rejects custom domains or paths. Add the five `R2_*` values as Supabase Edge Function secrets without committing, logging, or printing them. The application never receives R2 credentials. Because browsers PUT directly to these short-lived signed URLs, Firebase Hosting's `connect-src` must include `https://*.r2.cloudflarestorage.com`; keep R2 CORS limited to the deployed app origin.

For Media Library images, the server issues a 2-minute signed PUT only after checking the active administrator and validated metadata. Completion verifies the R2 object type and length, reads at most the declared capped size, validates its signature and bounded structure, and stores dimensions when available. `MEDIA_IMAGE_MAX_BYTES` may lower the 20 MiB platform/database ceiling but cannot raise it. Upload finalization and replacement are transactional. A cleanup intent is retained until the R2 object is removed; storage or database failures leave a retryable state.

Deleting an asset first checks every `website_image_assignments` reference. The API reports the affected slot keys and asks an administrator to replace or unassign them. The database also locks the asset during assignment writes and deletion, so a concurrent assignment cannot race with cleanup. After references are cleared, the API hides the asset, deletes the R2 key idempotently, then purges its metadata. A storage failure leaves `delete_pending`; a metadata failure leaves the hidden row for a safe retry.

Orphan reconciliation lists at most 100 objects per request from the `media/` prefix. It accepts only keys shaped as `media/<admin UUID>/<asset UUID>/<object UUID>.<supported image extension>`, cross-checks media assets and upload intents, and requires an object to be at least 24 hours old. Active assets, incomplete intents, recent objects, and all `profiles/` and `logbook/` keys are protected. Reconciliation does not run automatically; an administrator reviews and confirms each candidate. The additive migration `supabase/migrations/20261214200000_media_library_safe_cleanup.sql` updates assignment race guards and deletion RPCs. It is in the existing backup-gated migration workflow.

R2 setup requires server-side values `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, and `R2_ENDPOINT`, with the endpoint `https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com`. Use a private bucket and a token scoped to that bucket with object read/write/delete and list permissions; the API always lists with the `media/` prefix. Do not grant access to unrelated buckets. Keep `SUPABASE_SERVICE_ROLE_KEY` and all R2 values in Supabase Edge Function secrets. The browser may contain only `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, and an optional `VITE_SUPABASE_APP_API_URL`. Do not expose secrets through `VITE_` variables, Git, CI logs, or browser storage.

The Media Library's public delivery still requires an active, published, `is_public` asset assigned to a published approved website slot; `profile` and `evidence` categories are never publicly delivered. Generic library previews are admin-only signed downloads. Profile documents and logbook evidence remain in their separate metadata tables: CVs allow PDF/Word up to 8 MiB, verification documents PDF/JPEG/PNG up to 10 MiB, and logbook attachments PDF/Word/JPEG/PNG up to 8 MiB. Their existing owner, verified host-placement, and administrator authorization remains unchanged; image-byte parsing is scoped only to Media Library images and does not interfere with those non-image files.

## Phase 4 controls

The Phase 4 migration adds `notification_preferences`, `notification_deliveries`, `integration_endpoints`, `integration_deliveries`, and `data_exchange_jobs`. Notification preferences are account-scoped and the API exposes `getMyNotificationPreferences` and `updateMyNotificationPreferences`. The notification helper honors in-app preferences, supports dedupe keys, and records in-app delivery status. Email dispatch remains an external worker concern and must honor the stored preferences and delivery state.

The Edge Function also applies a best-effort per-instance limiter of 60 anonymous or 120 authenticated requests per minute per action. It is not a replacement for a durable gateway limit when the function runs across multiple instances. Integration endpoint metadata requires HTTPS and stores only a secret hash; provider secrets and signing keys belong in the approved secret manager, never in browser variables or the database. Data exchange jobs record validation counts and failure status so imports/exports cannot be reported as successful without an explicit job result.

## Phase 1 email foundation

The additive email foundation reuses `weekly_email_subscriptions` for account-free newsletter addresses and `notification_deliveries` as the single delivery ledger. New newsletter requests record consent and remain `pending_confirmation`; legacy `active` records are marked `legacy_unverified` for double-opt-in purposes, and delivery consumers must require both `status = 'active'` and `double_opt_in_status = 'confirmed'`. The confirmation and unsubscribe actions validate one-time token hashes; Phase 1 does not generate/send those tokens or provide a delivery worker. Subscriber/suppression/event tables have no anonymous Data API access. User preferences cover only optional categories. `account_transactional` and `account_security` are mandatory and cannot be disabled through newsletter unsubscribe or preference RPCs. The existing notification `email_enabled` setting is documented as an optional-email master switch only. Email categories, template metadata, and campaign metadata are manageable by active platform administrators; Main Administrator controls remain unchanged. No email bodies, API keys, sender credentials, or provider secrets are stored in these tables.


## Phase 2 Brevo delivery

Transactional account notifications are enqueued in the existing `notification_deliveries` ledger with `channel = 'email'` and `email_category_key = 'account_transactional'`. The `app-api` Edge Function atomically claims queued/retryable rows through the service-only `claim_notification_email_delivery` RPC, validates the recipient and active suppression state, sends through Brevo, and records only a bounded provider message ID and safe failure code. Brevo acceptance is recorded as `sent`; provider webhooks update delivery state and suppression records. Unmatched signed events remain pending until a matching provider message ID is attached.

Configure `BREVO_API_KEY`, `BREVO_SENDER_NAME`, and `BREVO_SENDER_EMAIL` as Supabase Edge Function secrets. They are read only inside `brevo.ts`; they are never accepted from request payloads, returned to clients, written to database rows, or included in logs. Explicit transient HTTP responses (408/425/429/5xx) retry with bounded exponential backoff up to five attempts. A network exception has an uncertain provider outcome, remains in processing for provider-log review, and is not automatically retried. Invalid configuration, invalid recipients, active provider/admin suppressions, and permanent provider failures do not retry. Newsletter recipients require confirmed double opt-in and remain distinct from transactional recipients.

Transactional event notifications enqueue into the shared ledger and immediately kick one bounded `processEmailDeliveryBatch` pass in the same Edge Function request. The pass uses the service-only claim RPC, processing leases, suppression checks, bounded retries for explicit transient responses, and provider status transitions; failures never roll back the originating business action. Campaign preview and worker sends use the same pinned-template renderer. Campaign queue insertion and the transition to `sending` commit atomically through the service-only `launch_email_campaign_with_deliveries` RPC; cancelled or non-sending campaigns are refused by the worker. The service-only `request_email_delivery_retry_atomic` RPC reopens a partially failed campaign and queues one explicitly requested retry together. For a controlled post-deployment test, an authenticated platform administrator may use `queueEmailTest` only for their own verified profile email; the test does not drain the general queue. Live sending must not be used during migration or dry-run testing.
