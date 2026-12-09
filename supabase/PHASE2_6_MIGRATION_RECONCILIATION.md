# Phase 2.6 migration reconciliation and controlled execution preparation

**Status:** preparation only. No production DDL, data change, Auth configuration change, migration-history change, Edge Function deployment, or storage configuration change was performed for this phase.

**Target:** Supabase project `stgxmbocnxpchndpdutr`, `eu-west-1`, PostgreSQL 17.12.

## Current live state

A fresh read-only inspection confirmed the target project identity and `ACTIVE_HEALTHY` status. The live migration history contains these entries:

- `20261208095341` — `phase3_schema_foundation_202612080001`
- `20261208100556` — `phase3_firestore_import_control`
- `20261209033010` — `archive_phase1_legacy_schema`

The repository contains a different application track:

- `20261208230000_initial_application_schema.sql`
- `20261208234000_phase3_api_security.sql`

The remote names do not prove that either repository migration ran. The live catalog confirms that `public` has no application relations. The application relations are in `phase1_legacy`, together with the earlier migration-control objects. The catalog also confirms an active `app-api` Edge Function, five Supabase Auth users, email identities, no storage buckets, and 27 legacy application relations. The legacy relations and their foreign-key graph remain preserved.

The available project-management readout does not expose a backup identifier, PITR retention window, or latest usable restore point. No separate backup/PITR inspection endpoint was available in this session. Provider support for backups is not evidence of a usable restore point. Production execution is blocked until the project owner obtains and records a project-specific backup or restore point, its timestamp, retention, restore procedure, and recovery limitations.

The Supabase issue checks are complete. Existing findings include anonymous and authenticated execution of `public.rls_auto_enable()` as a `SECURITY DEFINER` function, disabled leaked-password protection, and legacy performance findings. These findings were not changed in Phase 2.6. The `rls_auto_enable()` finding must be reviewed before any new public API exposure; this phase does not change it.

## Migration-history reconciliation

The three remote entries belong to the earlier schema-foundation, Firestore-import-control, and legacy-archive track. They must remain untouched. They are not aliases for the fresh public application schema, and their timestamps must not be reused.

The repository’s `20261208230000` and `20261208234000` files remain unapplied until the live catalog proves otherwise. Do not insert rows into `supabase_migrations`, do not use a migration-repair command to manufacture an applied status, and do not rename or delete the existing remote entries.

A legitimate reconciliation must use a new forward migration identity that is later than `20261209033010` and describes the approved public-schema change. The exact new version and name must be created in a reviewed change after the backup gate is satisfied. It must contain the reviewed Phase 2 SQL, or an equivalent reviewed forward migration, and it must be the only migration selected for the Phase 2 execution step. The original repository file remains a source review artifact; it is not falsely marked as applied. The Phase 3 file remains a separate later migration.

Before creating that forward migration, the release owner must record the selected migration tool’s dry-run or plan output. The plan must show that it will add only the fresh `public` application schema and the specifically reviewed Auth signup trigger, and will not drop, truncate, alter, or copy objects in `phase1_legacy`, `auth` data, `storage`, `migration_control`, or provider-managed schemas. If the selected tool cannot apply one named migration without also applying the older repository files, stop and use a reviewed baseline/reconciliation workflow rather than `db push`.

The following commands are prohibited against the live project for this phase and for the eventual execution unless separately redesigned and approved:

```text
supabase db reset
supabase db push --include-all
supabase db push                 # not until the history plan proves its exact selected set
manual INSERT/UPDATE/DELETE in supabase_migrations
DROP SCHEMA, DROP TABLE, TRUNCATE, or legacy-schema retirement
```

## Reviewed Phase 2 SQL sequence

The checked-in Phase 2 file was reviewed statement by statement. It contains no `DROP`, `TRUNCATE`, `DELETE`, or `UPDATE` statement, no `CREATE INDEX CONCURRENTLY`, no `REFRESH MATERIALIZED VIEW CONCURRENTLY`, and no external file or data import. The file begins with `BEGIN` and ends with `COMMIT`.

The reviewed order is:

1. Start one transaction.
2. Run `CREATE EXTENSION IF NOT EXISTS pgcrypto`.
3. Create the fixed-search-path helper functions `set_updated_at`, `is_platform_admin`, and `is_active_user`.
4. Create the fresh `public` tables in dependency order, including the foreign keys to `auth.users` and between application tables.
5. Create the Auth signup trigger function and the `auth.users` `on_auth_user_created` trigger. This is a database trigger integration with Auth, not an Auth provider-configuration change. The preflight must prove that no object with this name exists and that the trigger is acceptable to the Auth release owner.
6. Create the profile privilege-protection trigger.
7. Create the updated-at triggers through the reviewed `DO` block.
8. Create application indexes and the five security-invoker public projection views.
9. Enable RLS on every Phase 2 application table.
10. Create the Phase 2 public and authenticated policies.
11. Apply the Phase 2 grants. These include broad authenticated table grants that are intentionally narrowed by Phase 3. No application traffic may be released between Phase 2 and Phase 3 unless the release owner accepts that intermediate state.
12. Commit the transaction.

Phase 2 has no statement that requires a non-transactional execution mode. A syntax, dependency, privilege, duplicate-name, or trigger-creation error should abort the transaction. The runner must still verify the post-run catalog because a client can lose its connection after commit and because migration history and database state can drift independently.

Phase 3 is not part of this execution. Its assessment policy must remain the committed correction: host access is derived through `assessments.placement_id` and the linked `placements.organization_id`. The migration must not reference `assessments.organization_id`, because that column does not exist in the approved schema.

## Preflight assertions before production execution

Run these checks with a read-only catalog connection and save the results with the change record:

- Confirm the project reference, region, PostgreSQL major version, and `ACTIVE_HEALTHY` status.
- Confirm the three known remote migration rows are unchanged.
- Confirm the intended `public` application relation names are absent, or stop if any are present.
- Confirm all 27 `phase1_legacy` relations still exist with their current dependencies and RLS state.
- Confirm `auth.users` row count and Auth identity-provider state without exporting private identity data.
- Confirm no `storage.buckets` row exists unless a separately approved storage phase has changed that state.
- Confirm no public object name collides with a Phase 2 table, view, function, trigger, policy, index, or constraint.
- Confirm `public.rls_auto_enable()` and other provider or legacy functions are not replaced by the selected migration.
- Confirm the `on_auth_user_created` trigger name and all existing triggers on `auth.users`.
- Confirm the project-specific backup or PITR restore point and the tested recovery limits.
- Confirm `SUPABASE_PHASE3_MIGRATION_APPLIED` remains `false`.

Any failed assertion is a stop condition. Do not resolve a collision by dropping or renaming a live object during this phase.

## Controlled execution and recovery

After written approval, the release owner should execute only the reviewed new Phase 2 forward migration through the selected Supabase migration runner. The operator must capture the migration identifier, start and finish timestamps, tool output, and transaction error if any. The operator must not run Phase 3 in the same change.

If the transaction fails before commit, verify that none of the planned `public` objects remain and that the three remote history rows, `phase1_legacy`, Auth users, storage state, and production data are unchanged. If the client disconnects, do not retry blindly. Re-read the migration history and catalog first to determine whether the transaction committed.

If the migration committed and the post-apply checks fail, stop all application release activity. Do not drop the schema or roll back by destructive SQL. Use the recorded backup/PITR procedure or an approved forward-fix migration after impact assessment. Any recovery that would affect Auth, legacy objects, or production data requires a separate explicit approval.

Because the Phase 2 SQL creates a new application schema rather than copying records, this phase must not export, transform, or import Firestore or legacy application data. `phase1_legacy` remains intact and is not a source for the fresh schema.

## Post-apply catalog checks

The first read-only inspection after a successful Phase 2 commit must verify:

- All expected Phase 2 tables, five views, helper functions, triggers, indexes, constraints, grants, policies, and RLS flags exist in `public`.
- No unexpected relation exists in `public`.
- Every Phase 2 application table has RLS enabled.
- The `auth.users` signup trigger exists once and points to `public.handle_new_user`.
- Security-definer functions have fixed search paths and only the intended execute privileges.
- Public projection views use `security_invoker = true` and expose only reviewed columns.
- `phase1_legacy`, `migration_control`, `auth` data, storage buckets, and provider-managed schemas are unchanged.
- The live database still has no copied legacy or Firestore records in the new public tables.

Generate TypeScript types only from the verified `public` schema after these checks. Do not generate, commit, or use types from `phase1_legacy`.

## Required live RLS test matrix

Use disposable or explicitly approved test records and real role-scoped sessions. Do not use production private content as fixtures. The test record set must cover a student, a host supervisor, a university coordinator, an ordinary administrator, and a protected main administrator, with at least two organizations and two institutions where cross-scope denial matters.

The live test must prove that:

- A student reads and updates only the student’s own profile, private applications, placements, logbooks, skills, notifications, and file metadata.
- A student cannot read another student’s private records, change a role or affiliation, publish a listing, approve a placement request, or approve a request submitted by the student’s own host organization.
- A host reads only organization-scoped applications and placements where the host is the assigned supervisor, and can submit only its own pending requests.
- A host cannot insert or publish an internship listing, approve a placement request, publish a change request, read another organization’s private data, or approve its own request through any direct or indirect path.
- A coordinator reads and writes only records tied to the coordinator’s verified institution and cannot cross institution boundaries.
- An ordinary administrator can perform approved operational administration but cannot grant administrator access or change protected administrator privileges.
- The main administrator can perform the separately protected administrator operation.
- Anonymous users can read only approved published data and submit only the three intended public forms. They cannot read private base-table columns.
- Published placement visibility requires a verified organization.
- Assessment host visibility follows the linked placement organization. No test or policy references `assessments.organization_id`.

These are live PostgreSQL/RLS checks. Static repository tests do not substitute for them.

## Release gates

Phase 3 remains blocked until Phase 2 succeeds, the catalog checks pass, public types are generated from the verified schema, and the live RLS matrix passes. The Edge Function must not be deployed during Phase 2 execution. Cloudflare R2 and Supabase Storage remain outside this phase.

Keep the repository variable `SUPABASE_PHASE3_MIGRATION_APPLIED` set to `false` until the full Phase 3 migration is separately applied and verified. Only then may a later approved release deploy `app-api` and Firebase Hosting through the gated GitHub workflow.

## Evidence limits for this preparation phase

The following were verified read-only: project identity and health, remote migration history, live schemas and relations, installed extensions, project issue checks, legacy trigger and policy catalog, Auth user count/provider shape, storage-bucket state, and repository SQL/source state.

The following were not executed in this phase: PostgreSQL DDL, migration application, migration-history repair, Auth changes, data writes, type generation from live public schema, live RLS tests, Edge Function deployment, Firebase Hosting deployment, and storage configuration. Local Docker, Supabase CLI, PostgreSQL client, and Deno were unavailable. The backup/PITR identifier and latest restore point remain an explicit production gate.
