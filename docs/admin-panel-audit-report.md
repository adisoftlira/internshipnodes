# InternshipNodes Admin Panel Audit Report

Audit date: 2026-12-13
Repository: `adisoftlira/internshipnodes`
Audited production commit: `7a2f02066ce2a082a7a06d59656909de841797e5`
Deployment evidence: GitHub Actions production run [#49091608595](https://github.com/adisoftlira/internshipnodes/actions/runs/49091608595), successful
Scope: Read-only repository, workflow, test, and live Supabase schema audit

## Executive conclusion

The production frontend and `app-api` Edge Function deployed successfully for commit `7a2f020`. The live Supabase schema is behind that code. The production project does not expose the Phase 4 tables or the Phase 2 supervision and assessment tables that the deployed code references. The last successful migration workflow run was [#49088704999](https://github.com/adisoftlira/internshipnodes/actions/runs/49088704999) at commit `c5e8a2e`, before Phase 4 and PR #26. The deployment workflow deploys the function and frontend but does not apply migrations.

This mismatch is the highest-priority finding. Calls that use missing tables can fail at runtime. It affects institution supervision and assessment workflows, Phase 4 notification preferences and delivery state, integration and data-exchange contracts, and related reports. The deployment gate variable allowed deployment, but it did not prove that the live migration was applied.

The admin UI is a single platform-administrator workspace. It provides useful controls for accounts, affiliations, listings, applications, placement requests, placements, content, site pages, settings, enquiries, support, reports, and audit records. It does not provide complete control over the newer logbook, assessment, notification, integration, data-exchange, or institution-governance capabilities. Several list views are deliberately capped without pagination, so administrators cannot manage all records from their dedicated module.

No authentication bypass was confirmed in the checked-in code. Platform-admin and Main Administrator checks are enforced in the Edge Function and database policies. Some controls are shown to ordinary platform administrators even though the server correctly rejects them, which creates a misleading workflow rather than a privilege escalation.

## Evidence and systems inspected

The audit inspected:

- `src/App.tsx` and `src/components/AppShell.tsx` for routes, navigation, and role destinations.
- `src/components/ProtectedAdminRoute.tsx` for the platform-admin route guard.
- `src/pages/AdminPage.tsx`, `src/pages/AdminWorkflowQueues.tsx`, and `src/pages/AdminSitePagesPanel.tsx` for every admin section, control, form, filter, export, and queue.
- All admin-facing page components and API call sites under `src/pages` and `src/lib`.
- `supabase/functions/app-api/index.ts`, including action dispatch, `adminDashboard`, `adminQuery`, authorization helpers, storage/R2 workflows, and server-side mutations.
- Supabase migrations for the application schema, digital logbook, supervision and assessment, institution analytics, and Phase 4 production readiness.
- `.github/workflows/firebase-hosting-merge.yml` and `.github/workflows/apply-supabase-migrations.yml`.
- Existing tests under `tests`, including security, schema, phase, API-efficiency, and Playwright navigation coverage.
- Live Supabase project `stgxmbocnxpchndpdutr` through the read-only project and table inventory tools.

The local source tree matched `origin/main` at the audited commit. No source, migration, secret, deployment, or production-data changes were made during this audit.

## Production deployment and schema evidence

The merge of PR #26 created commit `7a2f020`. Production run #49091608595 passed these steps:

- production readiness checks;
- deployment configuration verification;
- frontend build;
- Supabase `app-api` deployment;
- Firebase Hosting deployment.

The production workflow only runs `supabase functions deploy app-api` and Firebase Hosting deployment. It does not run `supabase db push`.

The last successful migration workflow run was #49088704999 at `c5e8a2e`. No migration workflow run exists after the Phase 4 merge or PR #26 merge.

The live public schema inventory returned these existing examples: `logbook_entries`, `coordinator_visits`, `assessments`, `logbook_daily_records`, `logbook_weekly_reports`, institution configuration and report-template tables, but it did not return:

- `supervision_configurations`, `competency_frameworks`, `competencies`, `placement_competencies`, `competency_assessments`, `assessment_rubrics`, `assessment_criteria`, `placement_assessments`, or `placement_assessment_scores`;
- `notification_preferences`, `notification_deliveries`, `integration_endpoints`, `integration_deliveries`, `data_exchange_jobs`, or `api_rate_limit_events`.

The repository migrations create those missing relations. The live inventory is direct production evidence, while the exact data-plane behavior of each affected endpoint still requires authenticated request checks.

## Admin capability inventory

| Area | Existing production UI capability | Backend/API capability | Audit status |
|---|---|---|---|
| Admin access | `/admin/*` route for active `platformAdmin` profiles | `admin()` requires active `platformAdmin`; `mainAdmin()` additionally requires `protected_admin` | Access boundary implemented; real-account test still required |
| Main-admin access management | Grant/revoke administrator buttons; protected identities displayed | `setAdminAccess` requires Main Administrator and confirmed email; self-change and protected changes are blocked | Server protection works; UI does not hide controls ordinary admins cannot use |
| User accounts | Search loaded profiles; grant/revoke admin; role changes; affiliation linking; suspend/reactivate | `setAdminAccess`, `setUserRole`, `setUserAffiliation`, `setAccountStatus`, registration review | Missing institution-admin assignment and richer auth lifecycle controls |
| Registration review | Approve/reject pending host and university registrations | `reviewRegistration` verifies linked affiliation before activation | Works for the two surfaced roles; institution-admin registration is not handled |
| Organisations/institutions | Create, edit, verify, reject, archive through status field | `saveNetworkRecord` validates role, status, URLs and audits changes | Basic management works; no dedicated archive/unarchive workflow or history view |
| Host requests | Search, start review, request changes, reject, approve, publish | RPC-backed review and publish actions | End-to-end path exists |
| Listings | Create, edit, publish, archive, delete, search | Server validates verified host, capacity and publication state | Basic path exists; list is capped and delete is irreversible |
| Applications | Review, shortlist, reject, accept | RPC-backed review; acceptance creates placement | Basic path exists; no bulk actions or application detail/history view |
| Placements | Assign supervisor and mark active placement completed | Server checks active supervisor and verified matching organisation | Cannot cancel/archive from UI; cannot unassign a supervisor |
| Logbooks | Legacy `logbook_entries` review queue can return an entry | Legacy review action plus newer daily/weekly review actions exist | New daily/weekly admin inspection is absent from the admin panel |
| Supervision/assessments | No platform-admin section | API supports coordinator and assessment workflows; Phase 2 tables are missing live | Missing admin oversight and live schema dependency |
| Skills | Read student skills and supervisor endorsements | Data loaded by admin dashboard | Read-only; no moderation, correction, or export workflow |
| Notifications | No platform-admin notification queue or delivery view | User preferences and delivery writes exist in code | Phase 4 tables absent live; no admin operations UI |
| Support | Read conversations, open messages, reply | Admin read and reply path | No close, assign, escalate, or SLA/status management control |
| Content reports | Review, dismiss, or archive reported item | Server maps reports to supported tables and audits action | Basic moderation works; no evidence/history/bulk workflow |
| Public content | Create, edit, publish, archive, delete events/resources/FAQs/templates/news/testimonials | Validated table mapping and audit entries | Basic CMS works; no version history or scheduled publishing |
| Site pages | Edit allowlisted text for seven pages; draft/publish/archive | Server allowlists fields and audits save | Works for text; layout/navigation/forms are intentionally not configurable |
| Site settings | Edit JSON-backed settings, social links, WhatsApp settings, publish status | Server validation and RPC save path | Works in code; JSON editor is powerful and hard to review |
| Enquiries | Change new/in-progress/resolved status | Server compare-and-set update and audit | Basic workflow works; no notes, assignment, or reply history |
| Reports/search | Server filters, cursor paging, visible-page CSV export | `adminQueryRecords` supports a bounded collection list | Read/export only; collection coverage and complete exports are limited |
| Audit log | View recent audit entries | Audit entries written for many admin mutations | No search, date filtering, pagination, or export in the dedicated audit view |
| Platform settings/operations | Site-facing content/settings only | Phase 4 schema includes operational contracts | No admin UI for rate limits, integrations, bulk jobs, notification delivery, backups, or migrations |

## Findings by severity

### Critical: deployed code is ahead of the live Supabase schema

**Affected modules:** Phase 2 supervision and assessments; Phase 4 notifications, integrations, bulk exchange, and rate-limit telemetry.

**Expected behavior:** Every deployed API action should operate against the relations and functions required by its checked-in migration set.

**Actual behavior:** The live project table inventory lacks the Phase 2 supervision/assessment relations and all Phase 4 relations listed above. The production deployment succeeded because the deployment workflow checks a repository variable and deploys code; it does not apply migrations.

**Root cause:** The migration workflow was last run at `c5e8a2e`, before Phase 4 and PR #26. The `SUPABASE_PHASE4_MIGRATION_APPLIED=true` variable is a release gate, not a migration executor or proof of live schema state.

**Impact:** Affected API requests can return internal errors or database relation errors. The admin panel has no visibility into most of these workflows, so failures may appear outside the admin workspace.

**Correction:** Stop treating the gate variable as migration evidence. Apply the reviewed migration sequence through the controlled workflow, inspect migration history and live catalog, run authenticated RLS and endpoint checks, then retain the gate only after those checks pass. Do not use destructive reset or blind include-all migration commands.

### High: the admin dashboard does not manage the new logbook model

**Affected files:** `src/pages/AdminPage.tsx:351-365`; `supabase/functions/app-api/index.ts:37-50, 718-877`.

**Expected behavior:** Administrators should be able to inspect the current daily and weekly logbook records, see workflow state, and use the permitted return/escalation controls without signing on behalf of supervisors.

**Actual behavior:** The dashboard loads only the legacy `logbook_entries` collection. The admin collection map has no `logbook_daily_records`, `logbook_weekly_reports`, `logbook_attendance`, or `logbook_configurations`. The UI has no daily/weekly record or attendance view. The backend contains newer review actions, but there is no admin surface that calls them.

**Correction:** Add a read-only admin logbook queue that uses the current tables, with explicit return/escalation rules, pagination, student/placement filters, and links to the owning placement. Keep supervisor sign-off restrictions server-side.

### High: assessments, visits, and institution governance are not available from the platform admin workspace

**Affected modules:** `placement_assessments`, `placement_assessment_scores`, `coordinator_visits`, institution configuration, report templates, and governance logs.

**Expected behavior:** A platform-level administrator should be able to inspect platform health and support institutional workflows, while institution-scoped managers retain institution boundaries.

**Actual behavior:** The platform admin workspace has no assessment, visit, institution-configuration, report-template, or governance sections. Some institution/coordinator pages exist for their own roles, but there is no platform-admin oversight or troubleshooting view. The relevant Phase 2 relations are also absent from live production.

**Correction:** Define the platform-admin read and intervention boundary. Add institution-scoped or platform-wide oversight views with explicit filters and RLS-backed server actions. Do not bypass institution scope by exposing raw service-role data to the browser.

### High: user management cannot assign the `institutionAdmin` role

**Affected files:** `src/pages/AdminPage.tsx:207-216`; `supabase/functions/app-api/index.ts:2086-2093`.

**Expected behavior:** A Main Administrator should be able to assign every supported administrative role through the approved workflow.

**Actual behavior:** The backend accepts `institutionAdmin`, but the UI role selector offers only `student`, `hostSupervisor`, and `universityCoordinator`. The platform admin cannot assign institution-admin access from the panel.

**Correction:** Add institution-admin role selection only when a verified institution is linked. Add tests for assignment, removal, cross-institution isolation, and rejection of unverified affiliations.

### High: primary admin lists are not complete management views

**Affected files:** `src/pages/AdminPage.tsx:152-159, 368-373, 483`; `supabase/functions/app-api/index.ts:2295-2348`.

**Expected behavior:** Search, filters, and management actions should cover all records or clearly provide pagination and complete retrieval.

**Actual behavior:** The backend dashboard loads at most 200 profiles and 500 rows for most major collections. The UI footer states that list views load the latest 100 records per collection and that search applies only to the loaded set. Users, listings, applications, placements, enquiries, and other records can be absent from the dedicated management sections. The dashboard calculates some status breakdowns and derived counts from truncated snapshots even when the database count is exact.

**Correction:** Replace dashboard snapshots with count queries plus server-paginated collection endpoints. Add cursor pagination, stable ordering, filters, and explicit total/loaded counts. Calculate derived metrics from bounded aggregate queries rather than truncated rows.

### High: placement controls do not cover the full lifecycle

**Affected files:** `src/pages/AdminPage.tsx:356-364`; `supabase/functions/app-api/index.ts:2136-2146`.

**Expected behavior:** Administrators should be able to manage valid placement lifecycle transitions, including cancellation, archival, supervisor reassignment, and correction.

**Actual behavior:** The UI offers supervisor assignment and “Mark completed” for active placements. The backend accepts `completed`, `cancelled`, and `archived`, but the UI never exposes the latter two. The supervisor select contains “Not assigned,” but the change handler returns when no supervisor is selected, so an existing assignment cannot be cleared.

**Correction:** Define and validate a placement state machine. Expose only valid transitions with reason fields, confirmation, audit records, and explicit unassign/reassign behavior.

### Medium: ordinary admins see actions that only Main Administrators can use

**Affected files:** `src/pages/AdminPage.tsx:243-253, 372`; `supabase/functions/app-api/index.ts:2103-2121`.

**Expected behavior:** The UI should match the actor’s effective permissions.

**Actual behavior:** Ordinary platform admins can see protected-account reactivation and administrator grant/revoke controls. The server correctly rejects protected-admin and `setAdminAccess` operations unless the actor is a Main Administrator. This is not a confirmed privilege bypass, but it produces predictable failed actions and unclear feedback.

**Correction:** Expose a server-derived `isMainAdmin` capability or a dedicated permission response. Hide or disable Main Administrator controls for ordinary admins and explain the distinction.

### Medium: support management stops at reply

**Affected files:** `src/pages/AdminWorkflowQueues.tsx:35-63`; `supabase/functions/app-api/index.ts:1837-1865`.

**Expected behavior:** Administrators should be able to assign, close, reopen, prioritize, and track support conversations.

**Actual behavior:** The panel lists conversations, opens messages, and replies. It does not provide close, reopen, assignment, escalation, priority, or response-time metadata. The status changes automatically based on the sender role.

**Correction:** Add an explicit support state machine, ownership, internal notes, priority/SLA fields, and audit history if support is a platform responsibility.

### Medium: reports and exports are bounded to a narrow, incomplete surface

**Affected files:** `src/pages/AdminPage.tsx:433-466`; `supabase/functions/app-api.ts:37-50, 2349-2390`.

**Expected behavior:** Administrative reporting should identify scope, completeness, and available data domains.

**Actual behavior:** CSV export contains only the visible 25-row page. The report selector excludes content reports, support conversations, host change requests, skills, notifications, assessments, visits, institution configuration, and Phase 4 operational tables. The dashboard audit view is also limited to its loaded slice.

**Correction:** Add export jobs or explicit paged exports with row counts, filters, authorization scope, and audit entries. Add only the collections approved for each admin role.

### Medium: the audit-log view lacks investigation controls

**Affected files:** `src/pages/AdminPage.tsx:469-471`; `supabase/functions/app-api.ts:47, 2295-2348`.

**Expected behavior:** Security and operations staff should be able to search audit history by actor, action, target, and time range.

**Actual behavior:** The dedicated view displays the dashboard’s recent audit rows and sorts them in the browser. There is no server-side filter, pagination, date range, export, or event detail view.

**Correction:** Add a paginated audit query with actor/action/target/date filters and a protected export path. Keep sensitive payload fields excluded.

### Medium: admin-specific automated coverage is shallow

**Evidence:** `tests/e2e/navigation.spec.mjs` tests that `/admin` reaches authentication and that role navigation works. It does not sign in a real platform administrator or exercise admin API actions. Security tests inspect source and migration patterns. No live RLS matrix or authenticated browser workflow ran.

**Correction:** Add a seeded non-production admin test environment with platform-admin and Main Administrator identities, two institutions, two hosts, and representative records. Test every mutation and negative permission path through the browser and API.

### Low: stale or confusing workflow copy remains

**Affected file:** `src/pages/AdminPage.tsx:298`.

**Actual behavior:** The overview says reports and placement data will return after a fresh PostgreSQL backend is implemented, while the current application already uses PostgreSQL and displays those datasets.

**Correction:** Replace the stale Phase 1 cleanup note with an accurate data-source and limitation message.

### Low: section state is not synchronized after navigation

**Affected file:** `src/pages/AdminPage.tsx:91-94, 476`.

**Actual behavior:** The initial section can come from `?section=`, but clicking sidebar buttons changes local state without updating the URL. Browser refresh and back/forward navigation do not preserve the selected section consistently.

**Correction:** Make section state URL-driven and preserve search/filter state where practical.

## Capabilities that work correctly in the checked-in code

- The admin route requires an active `platformAdmin` profile. Unauthenticated and unauthorized users are blocked.
- The Edge Function derives identity from verified Supabase Auth and the trusted profile row. It does not trust a browser-supplied role.
- Main Administrator actions are server-gated through `protected_admin` and cannot be self-applied.
- Protected administrator identities cannot be changed through ordinary admin role or affiliation actions.
- Listing publication checks verified host affiliation and capacity rules.
- Placement-request review and publication use server RPCs and audit records.
- Application review is server-authorized and acceptance creates placement state through the backend.
- Supervisor assignment checks active role, matching verified host organisation, and placement linkage.
- Site page fields are allowlisted and public reads expose a projection.
- Public content and site settings are validated server-side and audited.
- R2 profile and logbook file workflows keep credentials server-side and verify object metadata.
- Existing security regression tests cover authentication, role checks, RLS declarations, protected-admin invariants, content privacy, support scope, notifications, and R2 access.

These are repository-level conclusions. The live schema mismatch means a code path can be correctly protected and still fail because its required table or function is absent.

## Capabilities missing or incomplete

The following capabilities are absent from the current platform-admin experience or require explicit product decisions:

- Assignment of `institutionAdmin` through the admin UI.
- Complete user lifecycle actions such as invite, email verification assistance, password reset, email change, delete/retention handling, and account history.
- Paginated all-record management for users, listings, applications, placements, enquiries, and affiliations.
- Daily/weekly logbook, attendance, supervision visit, and assessment oversight.
- Notification delivery queue, preference administration, suppression, retry, and provider failure views.
- Integration endpoint and delivery management.
- Bulk import/export job management.
- Support assignment, priority, closure, escalation, and SLA tracking.
- Audit-log search, filtering, detail, pagination, and export.
- Bulk actions for review queues.
- Placement cancellation, archival, and supervisor unassignment from the UI.
- Content/page version history, preview, scheduled publishing, and rollback.
- Operational settings for migrations, rate limits, backups, and release health.

Some items may intentionally belong to a separate operations console. If so, the admin panel should link to that ownership boundary instead of implying that platform administrators can control the whole platform.

## Phased remediation plan

### Phase 0: restore production schema alignment

1. Apply the reviewed migration sequence to the production Supabase project through the controlled workflow.
2. Verify migration history, required tables, functions, indexes, RLS policies, and triggers.
3. Run authenticated endpoint smoke tests for Phase 2 and Phase 4 actions.
4. Re-run the production deployment only after schema checks pass.
5. Change the release gate process so the variable cannot be treated as migration proof.

### Phase 1: close access and data-integrity gaps

1. Add the `institutionAdmin` management path with verified-institution requirements.
2. Hide Main Administrator controls from ordinary admins.
3. Define and enforce placement lifecycle transitions, including cancellation, archival, and unassignment.
4. Add server-paginated management endpoints and remove derived metrics based on truncated dashboard snapshots.
5. Add authenticated negative tests for every role and cross-institution boundary.

### Phase 2: complete operational workflows

1. Add daily/weekly logbook and assessment oversight with explicit non-signing admin permissions.
2. Add notification, integration, and data-exchange operational queues after the live Phase 4 schema exists.
3. Expand support management with ownership, state, priority, and audit history.
4. Add audit search, filters, pagination, detail, and protected export.

### Phase 3: improve management usability

1. Add bulk review actions with per-row results and audit records.
2. Add content/page preview, version history, scheduled publish, and rollback.
3. Synchronize admin section state with URLs.
4. Replace stale copy and add consistent empty, loading, failure, and retry states.
5. Add a production-like browser test suite using non-production accounts and fixtures.

## Required live-environment checks

Before any remediation claim is marked complete:

1. Confirm the live Supabase migration history contains the Phase 2 supervision/assessment migration and Phase 4 production-readiness migration.
2. Confirm the missing table list above exists with expected columns, indexes, functions, triggers, and RLS enabled.
3. Test `getMySupervisionWorkspace`, assessment actions, daily/weekly logbook actions, notification preference actions, and any Phase 4 functions with authenticated fixtures.
4. Test platform-admin, Main Administrator, institution-admin, coordinator, host, and student identities across two institutions.
5. Verify that ordinary platform administrators cannot grant/revoke administrator access or change protected identities.
6. Verify that institution boundaries hold for reads, writes, reports, exports, support, assessments, and private files.
7. Test all admin mutation transitions with stale-record and duplicate-submit cases.
8. Compare admin dashboard totals with direct aggregate queries over the same time range. Check that no count depends on a truncated snapshot.
9. Exercise browser workflows for every admin section, including loading, error, empty, pagination, filters, confirmation, retry, success, and audit feedback.
10. Confirm the deployed Edge Function revision and Firebase Hosting release both correspond to the intended commit after the schema is aligned.

## Validation performed

Sequential checks completed successfully against the production-equivalent source:

- `pnpm typecheck`
- `pnpm lint`
- `pnpm build`
- `pnpm test:all`
- `pnpm test:e2e` — 23 passed, 1 expected skip
- Existing security, schema, Phase 2, Phase 3, Phase 4, and API-efficiency suites passed.

The Playwright suite covers public and authentication/navigation behavior. It does not exercise a real authenticated admin session. No production data was modified. No migration was applied. No browser mutation test was run against the live Supabase project.

## Final status

The admin panel is suitable for basic platform administration of legacy/current core records, and its primary authorization boundary is present in code. It is not a complete control plane for the deployed platform. The live database schema mismatch is a release-blocking defect. The next action should be schema alignment and authenticated live verification before implementing the functional and usability phases above.


## Phase 0 verification record

Verification date: 2026-12-13. The live project was independently re-checked after the original audit.

### Live production evidence

- Supabase project `stgxmbocnxpchndpdutr` is `ACTIVE_HEALTHY` in `eu-west-1` on PostgreSQL `17.12.0.000`.
- Authoritative remote migration history contains `20261208095341`, `20261208100556`, `20261209033010`, `20261209040000`, `20261209130000`, `20261213080000`, and `20261214090000`.
- The exact pending migrations are `20261213090000_phase2_university_supervision_assessment.sql` and `20261214100000_phase4_production_readiness.sql`. The earlier `20261208230000` and `20261208234000` files are superseded by the applied forward/reconciled versions and are intentionally excluded from the controlled release set.
- A bounded production catalog query returned none of the fifteen Phase 2 and Phase 4 tables required by the deployed code.
- A second bounded catalog query confirmed that representative pending functions, indexes, triggers, and policies are absent, including `prevent_finalised_assessment_mutation`, `prevent_approved_logbook_mutation`, `placement_assessments_scope_idx`, `api_rate_limit_window_idx`, `supervision_configuration_institution_select`, and `notification_preferences_owner_select`.
- The deployed `app-api` content SHA-256 is `3ad84ee47c7b544a2076616692d568f2166bc633753a88eae4293d5cc12887f3`, which exactly matches `origin/main:supabase/functions/app-api/index.ts`.
- Supabase Security Advisor checks completed. Existing warnings include publicly executable security-definer helpers, disabled leaked-password protection, RLS initialization-plan performance warnings, and unindexed legacy foreign keys. These findings were not changed by Phase 0.

### Migration safety review

Both pending migrations are wrapped in `begin`/`commit` and contain no table drops, truncates, data deletes, broad data updates, or migration-history edits. They use additive tables, guarded column additions, indexes, RLS enablement, narrowly scoped grants and revokes, foreign keys, and trigger functions.

The execution dependency order is:

1. Existing remote history through `20261214090000_phase3_institution_configuration_analytics` remains the baseline.
2. Apply `20261213090000_phase2_university_supervision_assessment.sql`. It depends on existing `institutions`, `profiles`, `placements`, `coordinator_visits`, `set_updated_at()`, and `is_platform_admin()`.
3. Apply `20261214100000_phase4_production_readiness.sql`. It depends on the Phase 1 logbook tables, existing `notifications`, `profiles`, `institutions`, `placements`, `logbook_entries`, and `assessments`, plus the shared timestamp helper.
4. Verify migration history, tables, columns, foreign keys, indexes, functions, triggers, RLS, policies, and grants before any application deployment.

The Phase 2 review found cascading deletes on newly created configuration and relationship tables, restricted deletes where assessment history must remain, defaults on newly created rows, unique scope constraints, and database immutability guards. The Phase 4 review found HTTPS-only integration endpoints, hashed integration secrets only, bounded retry counters, dedupe indexes, owner/institution-scoped policies, and immutable approved-logbook guards. No existing production row is rewritten by either migration.

### Recovery blocker

No verified recoverable backup or tested logical dump is available in the session. The Supabase organization is on the Free plan. Supabase's current backup documentation states that daily backups are automatically available for Pro, Team, and Enterprise projects, that Free projects should maintain their own off-site exports, and that PITR is a paid add-on. The connector exposed no backup artifact, recovery point, or completed dump for this project. Production DDL was therefore not applied.

### Release-control correction

The controlled migration workflow now includes the missing Phase 2 migration in the exact sequence before Phase 3 and Phase 4. It requires an explicit `recovery_confirmed` dispatch input, requires `SUPABASE_DB_URL`, restores the migration directory through an exit trap, and runs the live schema verifier after `supabase db push`.

The production deployment workflow no longer relies on `SUPABASE_PHASE3_MIGRATION_APPLIED` or `SUPABASE_PHASE4_MIGRATION_APPLIED` as proof of schema state. It now fails closed unless `SUPABASE_DB_URL` is configured and runs `scripts/verify-production-schema.sh` before building or deploying. That verifier checks the six required migration versions, fifteen required tables, RLS enablement, four required functions, required triggers, indexes, and RLS policies.

### Phase 0 status

Status: blocked before production migration by the missing verified recovery path. No SQL write, migration application, secret change, function deployment, or production hosting deployment was performed during this Phase 0 run. Authenticated endpoint and negative-authorization checks remain pending until a recovery path is documented and the migrations are applied and catalog-verified.
