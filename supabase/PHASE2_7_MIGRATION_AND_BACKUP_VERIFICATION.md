# Phase 2.7 migration and backup-verification preparation

**Status: preparation only.** No production DDL, migration, migration-history update, Auth change, storage change, production-data change, or deployment was performed. The original Phase 2 and Phase 3 files remain unchanged. The new forward migration is `20261209040000_phase2_7_initial_application_schema.sql`; its version is later than the live `20261209033010` archive migration.

## Verified target and repository state

The target is Supabase project `stgxmbocnxpchndpdutr`, `adisoftlira's Project`, in `eu-west-1`. The project is `ACTIVE_HEALTHY`, running PostgreSQL 17.12. Live migration history is exactly `20261208095341` (`phase3_schema_foundation_202612080001`), `20261208100556` (`phase3_firestore_import_control`), and `20261209033010` (`archive_phase1_legacy_schema`). None is an alias for the repository's Phase 2 or Phase 3 migration.

The live `public` schema has no Phase 2 application relations. All 27 `phase1_legacy` relations remain present with RLS enabled. No `public.handle_new_user()` function or custom non-internal trigger on `auth.users` exists. Auth has five users and five identities; email is enabled, while the inspected external providers, anonymous sign-in, and phone sign-in are disabled. `storage.buckets` is empty. `pgcrypto` is installed in the `extensions` schema.

The live catalog also reports `migration_control.firestore_import_runs` and `migration_control.firestore_import_ledger` with RLS disabled. They are outside this phase and must not be changed. Their exposure is a separate project-owner security finding.

`public.rls_auto_enable()` is owned by `postgres`, is `SECURITY DEFINER`, and pins `search_path=pg_catalog`. Its EXECUTE ACL includes `PUBLIC`, `anon`, `authenticated`, and `service_role`. Enabled event trigger `ensure_rls` calls it at `ddl_command_end`. Its body enables RLS on newly created `public` tables and catches/logs its own errors rather than aborting the DDL transaction. Do not replace or alter this function in Phase 2.7. A separate approved remediation should revoke unnecessary direct execution, review exception swallowing, and confirm event-trigger behavior with Supabase before changing it.

The repository base reviewed was `origin/main` at `7e2c934c3eae11c97d49e1baef63539f6105ff48`. The original Phase 2 is `20261208230000_initial_application_schema.sql`; the separate Phase 3 file is `20261208234000_phase3_api_security.sql`. The Phase 2.5/2.6 reports already document the earlier audit and overall sequence; this report adds an exact forward migration and a backup gate rather than replacing those records.

## Forward migration and statement-level comparison

The forward migration carries over the original Phase 2 transaction and its schema statements. It preserves the 31 application tables, five `security_invoker` projection views, helper functions, Auth signup trigger integration, profile-privilege guard trigger, updated-at triggers, indexes, 81 literal policies plus policies created by reviewed `DO` blocks, grants, and the final `COMMIT`. It adds no Phase 3 RPCs and performs no data copy.

The forward file changes three original SQL statements and adds one helper function:

1. The original `placement_change_requests` constraint calls `jsonb_object_length(changes)`. PostgreSQL 17 documents `jsonb_object_keys` but has no `jsonb_object_length` function [1]. The forward migration adds immutable, strict `public.jsonb_object_key_count(jsonb)` with a fixed `pg_catalog` search path. It counts keys only for objects, then replaces the unsupported call while preserving the existing object-type and 1–30-key constraint. This adopts the compatible correction observed on the handoff branch without taking that branch's incomplete migration.
2. The signup trigger changes the terms-accepted metadata cast to a case-insensitive exact comparison with `'true'` and defaults all other strings to false. It applies the same change to privacy acceptance. Malformed user metadata can no longer abort signup with a boolean-cast exception.
3. No other original Phase 2 statement is omitted or silently replaced. The original file itself is untouched.

The handoff branch's `20261209034000_initial_application_schema.sql` is not the basis for this artifact. It added the JSON key-count helper but omitted the original `is_platform_admin`, `is_active_user`, signup trigger function and trigger, and profile privilege-protection function/trigger. Its Phase 3 migration also differs from `origin/main`; use the pinned main-branch files as the sources of record.

The migration begins and commits a single transaction, contains no `DROP`, `TRUNCATE`, `DELETE`, or data `UPDATE`, and does not target `phase1_legacy`, `migration_control`, `storage`, `supabase_migrations`, or provider-managed objects. It creates only the fresh Phase 2 public application objects and the explicitly reviewed `auth.users` signup trigger integration. The existing Auth user table, users, identity providers, settings, storage, legacy objects, and data are not copied or changed.

The Auth trigger is `SECURITY DEFINER` with a fixed declared path (`public, auth`), creates a pending profile, and restricts requested registration roles to host/coordinator or student fallback; user metadata does not grant active status or administrator role [2] [3]. The trigger runs in the same transaction as Auth user insertion, so a real insert/profile constraint or permission failure can fail the signup transaction. The terms/privacy casts are fixed as above. Before future application, the owner must confirm the trigger name and all Auth triggers still match preflight. The schema must be applied before the trigger is installed within the same transaction; the migration's dependency order does this. No Auth provider configuration or existing Auth row is touched.

## Phase 2-to-Phase 3 access window

Phase 2 grants `authenticated` SELECT, INSERT, UPDATE, and DELETE on all 31 application tables. RLS remains the row and operation filter; a grant alone does not bypass RLS. During this intermediate state, however, direct table access is broader than the final Phase 3 contract. The Phase 2 policies also have weaker role-active, affiliation-verification, column-mutation, and workflow-transition checks than the Phase 3 policies. In particular, applications permit direct INSERT/UPDATE under Phase 2 policy, support conversations permit participant updates, assessments permit assessor updates, and public content base-table reads include more columns than Phase 3 intends. The broad profile UPDATE grant is row-scoped by RLS and its trigger blocks protected role/status/affiliation changes, but other profile fields remain directly mutable.

All 31 granted tables are affected. Phase 2 RLS allows authenticated operations as follows; an unlisted operation has no matching policy and is denied by RLS, though service-role/server paths are separate.

- `organizations`, `institutions`: read verified/member/admin rows; creator may insert a pending row; admins may update/delete.
- `profiles`: read/update self or admin rows; admin insert/delete. The trigger blocks self or untrusted changes to role, status, protected-admin flag, and organization/institution affiliation.
- `internship_listings`: read published verified listings or owner/admin scope; admin insert/update/delete.
- `placement_requests`: owner/admin read; eligible host insert; owner update while pending/changes-requested and admin update; no delete policy.
- `placement_change_requests`: owner/admin read; eligible host insert; admin update; no delete policy.
- `applications`: related student/host/coordinator/admin read; eligible student insert and withdraw-only update; admin update; no delete policy. Phase 3 moves application submit/withdraw into server RPCs and revokes direct INSERT/UPDATE.
- `placements`: related party/admin read; admin insert/update; no delete policy.
- `logbook_entries`: student/related staff/admin read; student insert/update within the Phase 2 status checks; assigned supervisor update for review; no delete policy.
- `logbook_reviews`: related reviewer/student/staff/admin read; supervisor insert; no update/delete policy.
- `student_skills`: student/staff/admin read; student insert/update/delete. Phase 3 narrows staff visibility and requires active student role for writes.
- `skill_endorsements`: related student/supervisor/coordinator/admin read; supervisor insert; no update/delete policy.
- `coordinator_visits`: related coordinator/student/admin read; coordinator insert/update and admin update; no delete policy.
- `notifications`: recipient/admin read; recipient update; no insert/delete policy.
- `events`, `resources`, `faqs`, `templates`, `news`, `testimonials`, `site_pages`, `site_settings`: published rows are publicly readable; admin insert/update/delete. Public base-table column privileges are broader until Phase 3 narrows them.
- `enquiries`: admin read/update; anonymous or authenticated insert while new; no delete policy.
- `support_conversations`: host/admin read and update; active host insert; no delete policy. Phase 3 revokes direct UPDATE pending explicit workflow.
- `support_messages`: participant/admin read; scoped sender insert; no update/delete policy.
- `content_reports`: admin read/update; anonymous or authenticated insert while new; no delete policy.
- `audit_logs`: admin read only; no authenticated write policy.
- `weekly_email_subscriptions`: anonymous or authenticated insert while active; no read/update/delete policy.
- `profile_files`: owner/supervisor/admin read; owner insert; admin update; no delete policy.
- `logbook_attachments`: related read and student attachment insert; no update/delete policy.
- `assessments`: student/assessor/coordinator/admin read; assessor update and admin insert; no delete policy. Phase 3 removes direct assessor UPDATE.

Phase 3 also narrows direct public SELECT columns for organizations, institutions, listings, and public-content tables, revokes direct UPDATE on support conversations, revokes direct application INSERT/UPDATE, revokes direct assessment UPDATE, corrects related-record scopes and active/verified checks, and adds server-side workflow functions. Assessment host scope follows `assessments.placement_id` to `placements.organization_id`; it must never reference nonexistent `assessments.organization_id`.

The minimum safe release is to keep user traffic and the existing `app-api` deployment from reaching the new Phase 2 schema until Phase 3 has also passed its separate approval and checks. Phase 2 alone is not an application-ready release. If a controlled maintenance/isolation mechanism is not verified and approved, do not apply Phase 2. Do not silently rewrite the approved Phase 2 grants in this artifact; record and approve any model change separately. Keep GitHub variable `SUPABASE_PHASE3_MIGRATION_APPLIED` false. The current production workflow gates on that variable and, when enabled, deploys `app-api` before Firebase Hosting. The GitHub CLI could not read the variable because the integration returned HTTP 403, so its current value remains unverified. The repository owner must confirm it is exactly `false` before any future release; this preparation did not change it.

## Backup and restore approval gate

There is no project-specific backup evidence in the available MCP project readout. It provides no backup identifier, latest usable restore point, PITR state, retention range, restore test, or RPO/RTO commitment. A healthy database and a general Supabase backup feature do not prove this project has a usable restore point. **Backup verification is a blocker; do not authorize migration execution until the owner supplies the evidence below.**

The project owner must open the target project's Supabase Dashboard and provide a dated, redacted screenshot or official Management API response for project `stgxmbocnxpchndpdutr` showing: plan and whether scheduled daily backups are enabled; backup identifier/type; latest snapshot timestamp and timezone; for PITR, enabled status, earliest and latest recovery points, configured retention window, and exact recovery time available; the project ref shown on the same page; and any warnings or failed backup state. Include the planned restore procedure and estimated downtime, a successful recent restore-test record or an explicit statement that no restore test has been done, acceptable RPO/RTO approved by the owner, and the named operator who can perform recovery.

Supabase documents daily backup retention as 7 days for Pro, 14 for Team, and up to 30 for Enterprise; the Dashboard must establish which plan this project uses and which backup exists [4]. Its general PITR documentation describes recovery within configured earliest/latest points and a worst-case two-minute RPO under normal WAL archiving [5]. These are product-level descriptions, not project evidence or an RTO promise. Restoring PITR into the current project replaces the current database state and causes downtime. A restore-to-new-project path is available on paid plans with physical backups enabled, creates an independent database copy, and requires manual reconfiguration of Auth settings/API keys, Storage objects, Edge Functions, and other project settings [6]. Storage object contents are not included in database backups [4]. The owner must decide and approve either the tested production restore path or a separate-project restore path; do not initiate a restore or PITR add-on change as part of preparation.

## Future preflight and migration selection

Run `scripts/phase2-7-preflight.sql` in a read-only transaction using an authorized role with visibility of the required catalogs and aggregate Auth/storage metadata, after written migration and backup approval. Save its complete output with the change record. The SQL does not select private Auth fields, user data, or migration-control contents. It has an explicit `LIMIT` on every query. Require `current_user = postgres` for the future migration session and confirm `pgcrypto` remains in `extensions`; otherwise stop and review ownership or extension placement. Also recheck project ref, region, health, PostgreSQL version, migration history, Auth provider settings, and backup evidence through the Supabase Dashboard/MCP. Check the GitHub Actions variable separately with `scripts/phase2-7-check-phase3-guard.sh` or the repository settings UI. Any unexpected public object collision, Auth trigger, legacy relation/RLS difference, migration history change, bucket, provider, health/version drift, or guard not exactly `false` is a stop condition.

The Supabase CLI is not installed in this preparation environment, so no project-specific dry-run was run. Do not use `db reset`, `migration up --include-all`, blind `db push`, manual history edits, or a Dashboard SQL-editor paste. For a future reviewed execution, install and pin the team-approved CLI version, authenticate and link explicitly to `stgxmbocnxpchndpdutr`, and first run [7] [8]:

```sh
supabase migration list --remote
supabase db push --dry-run --remote=stgxmbocnxpchndpdutr
```

Inspect the printed target and full planned migration set. Proceed only if the plan names exactly `20261209040000_phase2_7_initial_application_schema.sql` and no other migration, role, seed, vault, or schema operation. If the dry-run includes either original Phase 2/Phase 3 file, any archive/history operation, or anything else, stop. Do not add `--include-all`. After a new explicit written approval, a single operator may run `supabase db push --remote=stgxmbocnxpchndpdutr` with no `--include-all`, after repeating the dry-run immediately beforehand and confirming the same one-file plan. Do not pass `--yes`; interactively confirm the exact project and migration set. This selection method is conditional and untested on this target. The only proof before execution is the immediately preceding CLI plan naming that one migration; if the CLI cannot produce it, stop and obtain an approved one-migration procedure rather than substituting a manual history edit or untracked SQL execution.

Because no CLI or PostgreSQL client was available here, the exact command selection was not locally simulated. The authoritative CLI reference says `db push --dry-run` prints migrations that would be applied; `--include-all` includes migrations absent from history; the standard push records applied migration history. The dry-run is therefore a mandatory selection proof, not a claim that the command was already tested on this project.

## Post-apply catalog verification and recovery

After a future successful Phase 2 commit, use `scripts/phase2-7-post-apply.sql` read-only. Confirm every expected table, five views, helper function, indexes, constraints, triggers, grants, policies, and RLS flags; confirm the objects are owned by `postgres`, with no unexpected public relations or functions; verify all 27 legacy relations and RLS flags are unchanged; verify migration history gained only the approved Phase 2 entry; confirm the Auth trigger points to `public.handle_new_user`; and confirm storage, Auth identities/settings, `migration_control`, and provider functions were not changed. The separate Phase 3 SQL remains unapplied. Do not generate types before catalog checks pass.

If the migration fails before commit, read the catalog and migration history first; verify transactional rollback and unchanged legacy/Auth/storage state. If the client disconnects, never retry blindly. Determine whether it committed by re-reading both catalog and history. If committed but checks fail, stop application traffic and deployment. Do not drop the schema or edit migration history. Use only the owner-approved restore path or a separately reviewed forward fix with explicit approval.

After successful verification, generate TypeScript types for `public` only, for example with the pinned CLI's `supabase gen types typescript --project-id stgxmbocnxpchndpdutr --schema public` form after verifying it is supported by that pinned CLI. Keep output temporary for review before replacing application types. Never generate or commit `phase1_legacy` types.

## Live RLS verification before Phase 3

Use disposable identities and records only. Do not use actual user data as fixtures. Run each test with real JWTs for a disposable student, host supervisor, university coordinator, ordinary administrator, and protected main administrator. Include at least two organizations and institutions for cross-scope checks. Verify denial as well as success, and inspect returned columns as well as rows.

Test student self-profile access and denial of other profiles; private application/placement/logbook/skill/notification/file boundaries; inability to change role or affiliation; inability to publish a listing, approve a request, or approve the student’s own host request. Test host reads limited to its organization and assigned placements, own pending-request creation, no cross-organization visibility, no listing insertion/publication, and no self-approval of placement or change requests. Test coordinator reads/writes limited to its verified institution and denial across institutions. Test ordinary-admin operational access and inability to grant or modify protected administrator identities; test main-admin-only protected actions. Verify public callers see only approved published rows/columns, and public submissions are limited to enquiries, content reports, and weekly subscriptions. Verify a listing is visible only when its organization is verified. Verify placement and request approval/publishing paths, including that the host cannot approve its own request. Verify assessment host access through the linked placement's organization; do not refer to `assessments.organization_id`.

Static tests in this repository do not replace these real database tests. Phase 3 must receive separate written approval and be applied as a separate migration after Phase 2 catalog checks, public-only types, and Phase 2 RLS testing. Then run the Phase 3 post-apply security tests. Only after that may the owner consider setting `SUPABASE_PHASE3_MIGRATION_APPLIED=true` and deploying `app-api` in a later release.

## Validation performed for this preparation

`pnpm test:database-schema` passed all 23 tests, including Phase 2.7 and existing Phase 2/2.6 tests. `pnpm test:security-bundle` passed all 15 tests after the production build created `dist/assets`. `pnpm typecheck`, `pnpm build`, and `git diff --check` passed. The production build emitted Vite's chunk-size warning for the 558.30 kB JavaScript bundle. No lint script exists in `package.json`. The Supabase CLI, `psql`, Docker, and Deno were unavailable, so no live migration dry-run, PostgreSQL execution, or live RLS test was performed. GitHub API access to the deployment guard variable returned HTTP 403, leaving its value unverified. No production migration, SQL editor operation, deployment, Auth change, storage change, backup creation, or restore was attempted.

## References

[1]: https://www.postgresql.org/docs/17/functions-json.html "PostgreSQL 17 JSON Functions and Operators"
[2]: https://supabase.com/docs/guides/database/functions "Supabase Database Functions"
[3]: https://supabase.com/docs/guides/auth/managing-user-data "Supabase Managing User Data"
[4]: https://supabase.com/docs/guides/platform/backups "Supabase Database Backups"
[5]: https://supabase.com/docs/guides/platform/manage-your-usage/point-in-time-recovery "Supabase Point-in-Time Recovery"
[6]: https://supabase.com/docs/guides/platform/clone-project "Supabase Restore to a New Project"
[7]: https://supabase.com/docs/reference/cli/supabase-db-push "Supabase CLI db push"
[8]: https://supabase.com/docs/guides/deployment/database-migrations "Supabase Deploy Database Migrations"
