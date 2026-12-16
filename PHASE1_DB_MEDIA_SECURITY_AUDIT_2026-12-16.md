# InternshipNode Phase 1 Database Integrity and Media Security Audit

**Date:** 2026-12-16
**Repository:** `adisoftlira/internshipnodes`
**Reviewed base:** `51e0c8f82edef6ff4735c8fd4ce6462c73a95679`
**Audit branch requested:** `audit/phase1-db-media-security-20261216`

## Executive summary

The latest `origin/main` and the requested audit branch both resolve to `51e0c8f82edef6ff4735c8fd4ce6462c73a95679`; the branch contained no prior audit commits or edits. The repository was re-fetched before review. The supplementary specification file `/home/ubuntu/upload/pasted_content_2.txt` was not present.

This continuation added a focused, additive hardening migration and application fixes for the confirmed source-level findings:

- tenant-media update policies now repeat their tenant/active-role predicates in `WITH CHECK`, preventing cross-tenant reassignment through PostgreSQL update semantics;
- direct client write privileges are revoked from the five audited metadata tables while existing `SELECT` grants are retained and global default privileges are not changed;
- assigned-host `profile_files` reads are restricted to CV rows, and owner/attachment inserts require actor-scoped private R2 key prefixes;
- `mustInstitutionManager` now calls the active-admin guard for `platformAdmin` instead of returning before status validation;
- managed-media key classification accepts the already-supported `.mp4` and `.webm` containers while continuing to reject private prefixes, traversal, and unsupported extensions;
- the controlled migration workflow, production verifier, package scripts, and static regression suite include the new migration and checks.

No production DDL, catalog query, migration-ledger change, data write, Auth change, storage change, deployment, or live authenticated exploit was performed. The sandbox still lacks `psql`, PostgreSQL, Supabase CLI, Docker, and a disposable Supabase/PostgreSQL target, so replay and effective live-role testing are incomplete.

## Repository and provenance verification

The following read-only repository checks were performed:

```text
git fetch --prune origin '+refs/heads/*:refs/remotes/origin/*'
git rev-parse refs/remotes/origin/main
# 51e0c8f82edef6ff4735c8fd4ce6462c73a95679

git rev-parse refs/remotes/origin/audit/phase1-db-media-security-20261216
# 51e0c8f82edef6ff4735c8fd4ce6462c73a95679

git rev-list --left-right --count origin/main...origin/audit/phase1-db-media-security-20261216
# 0 0
```

The production project reference and prior catalog observations below are carried forward from the supplied investigation notes. They were not re-read from production in this sandbox because no production database URL or connected production-catalog tool was available. No secret value was inspected; in particular, `SUPABASE_DB_URL` was not read.

## Migration ledger mapping

The supplied prior evidence reported 23 production ledger rows. The mapping below is explicit and does not claim clean replay or full schema parity.

| Ledger version | Ledger name / repository mapping | Status and content comparison |
|---|---|---|
| `20261208095341` | `phase3_schema_foundation_202612080001` | **No matching current file.** Prior evidence recorded a 37,378-byte SQL body creating an older text-ID application schema; MD5 `28224618d88db91b7030fddbdbdf5f14`. It differs from both checked-in initial-schema candidates. Controlled workflow uses a comments-only placeholder, which does not reproduce the original effects. |
| `20261208100556` | `phase3_firestore_import_control` | **No matching current file.** Prior evidence recorded a 1,849-byte private Firestore import-control schema; MD5 `4c1f4eb41b6a16c78e14421331f00c78`. Controlled workflow uses a comments-only placeholder and does not reproduce its effects. |
| `20261209033010` | `archive_phase1_legacy_schema` | **No matching current file.** Prior evidence recorded a 4,391-byte non-no-op archive of 27 legacy tables/functions into `phase1_legacy`; MD5 `cb3c91a105c0a8fe14b3e015ef3a861c`. Controlled workflow uses a comments-only placeholder and does not reproduce its effects. |
| `20261209040000` | `20261209040000_phase2_7_initial_application_schema.sql` | Prior evidence: statement-for-statement match in controlled workflow. |
| `20261209130000` | `20261209130000_reconciled_phase3_api_security.sql` | Prior evidence: statement-for-statement match in controlled workflow. |
| `20261213080000` | `20261213080000_phase1_core_digital_logbook.sql` | Prior evidence: statement-for-statement match in controlled workflow. |
| `20261213090000` | `20261213090000_phase2_university_supervision_assessment.sql` | Prior evidence: statement-for-statement match in controlled workflow. |
| `20261213140000` | `20261213140000_phase1_admin_access_data_integrity.sql` | Prior evidence: statement-for-statement match in controlled workflow. |
| `20261214090000` | `20261214090000_phase3_institution_configuration_analytics.sql` | Prior evidence: statement-for-statement match in controlled workflow. |
| `20261214100000` | `20261214100000_phase4_production_readiness.sql` | Prior evidence: statement-for-statement match in controlled workflow. |
| `20261214110000` | `20261214110000_phase2_admin_operational_workflows.sql` | Prior evidence: statement-for-statement match in controlled workflow. |
| `20261214120000` | `20261214120000_phase2_admin_rpc_privilege_hardening.sql` | Prior evidence: statement-for-statement match in controlled workflow. |
| `20261214150000` | `20261214150000_media_asset_library.sql` | Prior evidence: statement-for-statement match in controlled workflow. |
| `20261214160000` | `20261214160000_public_website_image_assignments.sql` | Prior evidence: statement-for-statement match in controlled workflow. |
| `20261214170000` | `20261214170000_media_storage_lifecycle.sql` | Prior evidence: statement-for-statement match in controlled workflow. |
| `20261214200000` | `20261214200000_media_library_safe_cleanup.sql` | Prior evidence: statement-for-statement match in controlled workflow. |
| `20261215090000` | `20261215090000_homepage_internship_experience_image_slot.sql` | Prior evidence: statement-for-statement match in controlled workflow. |
| `20261215120000` | `20261215120000_media_format_support.sql` | Prior evidence: statement-for-statement match in controlled workflow. |
| `20261216090000` | `20261216090000_student_profile_directory_consent.sql` | Prior evidence: statement-for-statement match in controlled workflow. |
| `20261216120000` | `20261216120000_host_organization_profiles.sql` | Prior evidence: statement-for-statement match in controlled workflow. |
| `20261216150000` | `20261216150000_institution_profiles.sql` | Prior evidence: statement-for-statement match in controlled workflow. |
| `20261216170000` | `20261216170000_verified_account_badges.sql` | Prior evidence: statement-for-statement match in controlled workflow. |
| `20261216180000` | `20261216180000_skills_workflows.sql` | Prior evidence: statement-for-statement match in controlled workflow. |
| `20261216190000` | `20261216190000_phase1_db_media_security_hardening.sql` | **New additive migration in this audit.** Not applied to production. |

The first three ledger rows intentionally have no faithful checked-in replacements. The controlled release sequence substitutes comments-only placeholders for them so their already-recorded history is not replayed. This is a reconciliation aid, not a clean database baseline and not proof that the repository’s complete migration directory can be replayed safely.

Pinned source permalinks for the reviewed base include the [controlled migration workflow](https://github.com/adisoftlira/internshipnodes/blob/51e0c8f82edef6ff4735c8fd4ce6462c73a95679/.github/workflows/apply-supabase-migrations.yml), [production verifier](https://github.com/adisoftlira/internshipnodes/blob/51e0c8f82edef6ff4735c8fd4ce6462c73a95679/scripts/verify-production-schema.sh), [media lifecycle source](https://github.com/adisoftlira/internshipnodes/blob/51e0c8f82edef6ff4735c8fd4ce6462c73a95679/supabase/functions/app-api/media-lifecycle.ts), and [application API source](https://github.com/adisoftlira/internshipnodes/blob/51e0c8f82edef6ff4735c8fd4ce6462c73a95679/supabase/functions/app-api/index.ts).

## Prior production catalog and security observations

These are prior read-only observations supplied for this continuation, not newly verified live claims:

- Project ref: `stgxmbocnxpchndpdutr`; it was the only connected project previously listed and was identified as production.
- The prior ledger read had 23 rows. No data rows were queried or changed.
- The audited public media/file tables were owned by `postgres`, had RLS enabled but not FORCE RLS, and exposed broad `anon`/`authenticated` DML grants on `organization_media`, `institution_media`, `profile_files`, `logbook_attachments`, and `media_assets`. `media_upload_intents` had no direct client privileges. No explicit column ACLs or public sequences were found for the audited tables. Public-schema default ACLs were broad and were not changed here.
- `organization_media_owner_update` and `institution_media_manager_update` used tenant-scoped `USING` predicates but `WITH CHECK (true)`. With UPDATE grants, that is a cross-tenant reassignment defect under PostgreSQL RLS semantics. No authenticated exploit was run.
- `profile_files` owner INSERT checked self-ownership but not the stored `object_key`; assigned-host SELECT did not filter file kind. The API signs the stored key without validating its prefix. This made a plausible key-reuse path for an assigned host to obtain a verification-document key under a CV authorization path, conditional on application state. No live exploit was run.
- Frontend routes use `src/lib/api.ts`; no direct frontend `.from(...)` calls for audited tables were found. The app API uses a service-role client for controlled reads/writes and performs actor/affiliation checks. R2 objects are signed server-side and uploaded objects are verified before metadata finalization.
- `public_student_profiles` is a `security_invoker=true` view. Media lifecycle SECURITY DEFINER RPCs are restricted to `service_role` and `postgres`; their relevant search paths were fixed. General helper functions have broader EXECUTE grants and require separate catalog/ACL review.

## Implemented fixes

### Database hardening

[`20261216190000_phase1_db_media_security_hardening.sql`](https://github.com/adisoftlira/internshipnodes/blob/51e0c8f82edef6ff4735c8fd4ce6462c73a95679/supabase/migrations/20261216190000_phase1_db_media_security_hardening.sql) is transactional and additive. It:

1. Replaces both tenant-media UPDATE policies with matching tenant/active-role predicates in `USING` and `WITH CHECK`.
2. Revokes `INSERT`, `UPDATE`, `DELETE`, and `TRUNCATE` from `anon` and `authenticated` on `organization_media`, `institution_media`, `profile_files`, `logbook_attachments`, and `media_assets`. Existing SELECT grants are retained; global default ACLs are untouched.
3. Replaces `files_owner_select` so an assigned host can read only `kind = 'cv'`; owners and platform admins retain their intended scopes.
4. Replaces `files_owner_insert` so the caller owns the row and its key matches `profiles/<auth.uid()>/<record>/<object>.<supported extension>`.
5. Replaces `attachments_student_insert` so the entry belongs to the caller and the key matches the caller-scoped `logbook/` prefix.

The migration deliberately does not alter `media_upload_intents` direct privileges, FORCE RLS, global defaults, production migration history, legacy schemas, or data.

### Application hardening

- `mustInstitutionManager` now calls `admin(actor)` for platform administrators before returning. That restores the normal active-role/status check used by administrative actions.
- `isManagedMediaObjectKey` now accepts `.mp4` and `.webm` in addition to the supported image extensions. It continues to require the exact randomized `media/<UUID>/<UUID>/<UUID>.<extension>` shape, so `profiles/`, `logbook/`, traversal, and unsupported extensions remain unmanaged.
- The workflow’s explicit file gate and copy list include the new migration. The production verifier requires migration version `20261216190000`, the new policies, and absence of direct client write privileges on the audited media tables.

## Media flow and security comparison

The intended profile/logbook flow is: authenticated browser request → `app-api` authorization and file validation → signed R2 PUT using a scoped key → server-side object verification → service-role metadata insert. Download flow is: authenticated browser request → `app-api` actor/affiliation check → lookup of the authorized metadata row → short-lived signed R2 URL. The public Media Library flow is admin-only for metadata and uses published assignment rows plus short-lived signed URLs for delivery.

The API architecture is preserved. The database migration is defense in depth for accidental or future direct clients; it does not move service-role writes into direct browser writes. Host CV delivery remains application-authorized and now has a database policy that does not expose verification documents through the host’s assigned-placement scope. This database policy cannot validate an object’s R2 bytes; the API’s existing object verification remains required.

The video fix is limited to cleanup/deletion/orphan classification. Existing validators and database media-format support already accept MP4/WebM; the classifier previously treated those managed keys as unmanaged, which could make lifecycle cleanup reject or misclassify supported videos. No video generation, storage mutation, or production cleanup was performed.

## Six-persona access matrix

The matrix below is the required review matrix. “Static” means inferred from checked-in policy/API contracts; “live untested” means no real JWT/Auth identity and no executed database test in this environment.

| Persona | Intended audited-media behavior | Evidence status |
|---|---|---|
| Anonymous/public caller | Read only public verified organization/institution media through approved public projections/API behavior; no private file, upload-intent, or metadata write access. | Static; live untested |
| Student | Read own profile files and related logbook attachments; create own profile/logbook uploads through the API; cannot read other users’ private files or write metadata directly. | Static; live untested |
| Host supervisor | Read assigned-placement CVs only; no verification-document read, no cross-organization media access, and no direct metadata writes. | Static; live untested |
| University coordinator | Institution/placement-scoped operational reads and institution media through the API; no cross-institution access and no direct metadata writes. | Static; live untested |
| Institution administrator | Active institution-scoped institution profile/media management through the API; platform-admin-only fields remain protected; inactive accounts must be denied. | Static; live untested |
| Platform administrator / protected Main Administrator | Active platform-admin checks are required; can perform authorized administrative media workflows, while protected-admin operations additionally require the existing Main Administrator guard. | Static; live untested |

This matrix is not a claim of effective live RLS isolation. The repository has no disposable six-role Auth fixture, two-institution/two-organization seed, or trusted Main Admin bootstrap. The actual live test must use isolated identities and records and verify both success and denial, including cross-tenant reassignment, private key reuse, inactive platform-admin institution actions, and host verification-document denial.

## Regression coverage and exact results

New static coverage is in [`tests/phase1-db-media-security.test.mjs`](https://github.com/adisoftlira/internshipnodes/blob/51e0c8f82edef6ff4735c8fd4ce6462c73a95679/tests/phase1-db-media-security.test.mjs). It covers tenant `WITH CHECK` predicates, direct-write revocation, CV-only host reads, private key-prefix checks, active platform-admin enforcement, and MP4/WebM managed-key classification.

The exact requested full command passed:

```text
pnpm test:all
```

Results:

- TypeScript typecheck: passed.
- Vite production build: passed; emitted the repository’s existing large-bundle warning profile, with the main JS chunk approximately 303 kB and no build failure.
- Biome lint: passed; 64 files checked, no fixes.
- Database/schema/reconciliation tests: 23 passed.
- Phase 1 admin integrity: 7 passed.
- New Phase 1 DB/media security suite: 5 passed.
- Phase 2.1 oversight: 6 passed.
- Phase 2 supervision: 6 passed.
- Phase 2 admin operations: 11 passed.
- Skills workflow: 5 passed.
- Phase 3 institution/reporting: 10 passed.
- Phase 3 admin bulk: 3 passed.
- Phase 3 operational health: 4 passed.
- Media suite: 26 passed.
- Phase 4 readiness: 7 passed.
- Backup workflow and target validation: 10 passed, plus 9 Python checks passed.
- API efficiency: 8 passed.
- Security bundle: 21 passed.

Focused commands also passed independently:

```text
pnpm test:phase1-db-media-security   # 5 passed
pnpm test:media                      # 26 passed
```

These are source-contract/static/mock tests. They are not PostgreSQL replay, production catalog verification, JWT-based RLS tests, or R2 integration tests.

## Production and replay actions not done

No production action was performed. Specifically, this audit did not:

- read or print `SUPABASE_DB_URL` or any secret;
- connect to production or query its catalogs;
- execute DDL, change the production migration ledger, alter policies, write rows/fixtures, or deploy;
- run `supabase db push`, a production dry-run, SQL-editor statements, or any migration-history repair;
- run `db reset`, `--include-all`, or a blind migration replay;
- create Auth users, modify providers, change storage, or run an authenticated exploit;
- perform a clean migration replay in an isolated disposable PostgreSQL/Supabase environment;
- claim effective live six-role RLS or cross-tenant isolation verification.

The exact blockers are that the supplementary task file was absent, no `psql`, PostgreSQL, Supabase CLI, Docker, or disposable non-production database was available, and no authorized production catalog connection was provided in this sandbox. The repository’s prior notes also state that local Supabase seeds are disabled and no documented safe full clean-replay recipe exists.

## Effects, rollback, and release conditions

The new migration is additive but changes effective access: direct client metadata writes are removed, and two update policies plus three file policies are replaced. Existing service-role/API paths are intended to remain functional. Before any release, the owner must validate the exact current production catalog, privileges, policy definitions, table owners, RLS flags, and application dependency on direct SELECT grants.

Before production execution, obtain explicit human approval and verified recovery evidence. The existing workflow requires a successful recent backup/restore-test run tied to the exact main SHA and an explicit recovery confirmation. Do not execute this audit migration from the audit branch. Merge only after review, re-fetch current main, inspect the exact migration plan, and obtain production approval.

If the migration has not run, rollback is simply to avoid applying the new file or revert the unmerged commit. If it has run, do not rewrite migration history or edit an applied migration; use a separately reviewed forward migration to restore a deliberately approved prior policy/grant state after understanding the dependency. Storage objects and database rows are not deleted by this migration.

## Incomplete Definition of Done

The following DoD items remain incomplete and are explicitly not claimed:

1. **Isolated clean migration replay:** incomplete. No disposable PostgreSQL/Supabase target or CLI was available.
2. **Full effective schema/security parity:** incomplete. Prior evidence identified three ledger bodies with no matching current files, and the current full migration directory is not proven safe for clean replay. Production catalog/security comparison was not re-executed in this sandbox.
3. **Live six-role and cross-tenant authenticated testing:** incomplete. No isolated Auth identities, two-organization/two-institution fixtures, trusted Main Admin bootstrap, or executed JWT tests were available.

The focused source fixes and regression checks are complete; production application, deployment, and human approval remain intentionally outside this task execution.
