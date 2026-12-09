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
| `APP_API_ALLOWED_ORIGINS` | No | Comma-separated CORS origin allowlist; defaults are Firebase Hosting and local Vite. |

The function verifies access tokens with Supabase Auth `getUser(token)`. `supabase/config.toml` sets `verify_jwt = false` because validation is done in the handler. Do not trust user IDs, roles, ownership, organization IDs, or institution IDs supplied in request bodies. The service-role key is created lazily and stays inside the Edge Function runtime.

## Action catalogue and access

All actions are sent through the same `POST` endpoint. The server resolves the role and status from the authenticated `profiles` row. “Admin” means an active `platformAdmin`; “Main Admin” also requires the protected administrator flag.

| Actions | Access and scope |
| --- | --- |
| `whoAmI`, `updateMyProfile`, `getMyDashboard` | Signed-in account only; profile updates are field-allowlisted by role; dashboard rows are limited to the actor’s applications, placements, and notifications. |
| `getPublicInternshipListings`, `getPublicInternshipDetail`, `getPublicInstitutions`, `getPublicInsights`, `getPublicStudentDirectory`, `getPublicContent`, `getPublicSitePage`, `getPublicSiteSettings` | Public published records only. Student directory results require an active student who opted into directory visibility. |
| `submitEnquiry`, `subscribeWeeklyPlacementEmail`, `submitContentReport` | Public submissions with strict field validation; reports may identify a signed-in actor. |
| `submitApplication`, `withdrawApplication` | Active students only. PostgreSQL RPCs lock the listing and transact the application with slot reservation or release. |
| `getMyLogbookWorkspace`, `saveLogbookDraft`, `submitLogbookEntry` | Active students read their own placement records and create/edit their own draft or returned entries. |
| `reviewLogbookEntry`, `getMySkillWorkspace`, `createSkillEndorsement`, `getMyPublishedListings`, `getMyPlacementRequests`, `submitPlacementRequest`, `createPlacementChangeRequest`, `getMyPlacementChangeRequests` | Active hosts, scoped to verified affiliation and assigned organization/placement. Hosts submit requests; they cannot publish or apply proposed listing changes. |
| `getMySkills`, `saveMySkill`, `addStarterSkills` | Active students; rows are keyed to the authenticated student. |
| `getMyAssessments` | Active student, host, coordinator, or admin. RLS limits records to the student, assigned assessor, verified institution, or administrator. Assessment writes are disabled until a field-safe workflow is designed. |
| `getMyNotifications`, `markNotificationRead` | Active signed-in users; every query and update is scoped to the authenticated recipient. |
| `getMyCoordinatorWorkspace`, `getMyCoordinatorVisits`, `getMyCoordinatorPlacementDetails`, `getMyCoordinatorSkillEndorsements`, `saveCoordinatorVisit` | Active coordinator linked to a verified institution; placement and visit records are institution-scoped. |
| `getMySupportConversations`, `getSupportConversation`, `createHostSupportConversation`, `replySupportConversation` | Active host sees only their own support conversations; active admins can respond and moderate. This is host/admin support messaging, not general messaging. |
| `dashboard`, `adminQueryRecords`, `getAdminSitePages`, `saveSitePage`, `saveSiteSettings`, `savePublicContent`, `deletePublicContent`, `saveNetworkRecord`, `saveInternship`, `deleteInternship`, `reviewPlacementRequest`, `publishPlacementRequest`, `reviewApplication`, `reviewPlacementChangeRequest`, `publishPlacementChangeRequest`, `setUserRole`, `setUserAffiliation`, `setAccountStatus`, `reviewRegistration`, `assignPlacementSupervisor`, `setPlacementStatus`, `resolveEnquiry`, `reviewContentReport` | Active admins. Placement approval and publication use trusted server-side transactions. `setAdminAccess` is Main Admin-only; administrators cannot change their own privileges. |
| `getLogbookAttachmentDownload`, `createLogbookAttachmentUpload`, `completeLogbookAttachmentUpload`, `createProfileUpload`, `completeProfileUpload`, `createProfileDownload` | Return HTTP 501 `FILE_STORAGE_PHASE4`. No file is transferred or authorized in Phase 3. |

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

## Phase 4 boundary

Profile documents, CVs, and logbook attachments remain unavailable. Phase 3 does not create storage buckets, signed URLs, Supabase Storage dependencies, R2 configuration, or file object credentials. Phase 4 must define storage policy, object ownership, upload/download authorization, metadata completion, size/type rules, retention, and tests before enabling those workflows.
