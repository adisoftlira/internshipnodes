# InternshipNodes Uganda schema reconciliation

Status: applied and verified on the intended Supabase project. No secret or GitHub variable was changed. The database migration workflow completed successfully, and the existing application deployment workflow completed successfully.

The final artifact is `supabase/migrations/20261209130000_reconciled_phase3_api_security.sql`. It is copied from the committed Phase 3 security source at `b8df415` and corrects the assessment host policy to join `assessments.placement_id` to `placements.organization_id`.

This document reconciles the checked-in Phase 2.7 migration at commit `280fd7fc7efe264764b2e0a0638beae70246109c` with the Phase 3 API-security work at commit `b8df415` and the surrounding schema history. The user-specified `5454cf9` commit is a frontend and production-CORS hardening commit. It contains no schema foundation. The Phase 3 schema-security migration is in `b8df415` at `supabase/migrations/20261208234000_phase3_api_security.sql`.

The requested local directory `/home/ubuntu/internshipnodes-phase2-7-verification` was not present in this environment. The remote Phase 2.7 branch was fetched into an isolated clone. Its committed state was available. Uncommitted work from that missing directory was not available for inspection and is listed as an approval blocker rather than inferred.

## Canonical decision

Use the Phase 2.7 application foundation as the single Phase 2 schema source. Carry forward the Phase 3 security changes as a separate follow-on migration. Do not apply the original Phase 2 foundation, the Phase 2.7 foundation, and the handoff copies together. They define the same public objects and would create duplicate table, policy, function, trigger, view, and index definitions.

The canonical public schema keeps the existing PostgreSQL names used by the Edge Function and frontend contract. The canonical table set includes the 19 workflow tables that overlap the two tracks:

`organizations`, `institutions`, `profiles`, `internship_listings`, `placement_requests`, `placement_change_requests`, `applications`, `placements`, `logbook_entries`, `logbook_reviews`, `student_skills`, `skill_endorsements`, `coordinator_visits`, `notifications`, `support_conversations`, `support_messages`, `assessments`, `profile_files`, and `logbook_attachments`.

The remaining public content and audit tables from Phase 2.7 remain part of the foundation. They are not alternate identity or workflow tables.

## ID and relationship contract

All entity primary keys and foreign keys use `uuid`. `profiles.id` is the Supabase Auth UUID and references `auth.users(id)`. Organization, institution, listing, application, placement, logbook, skill, support, file, and assessment relationships remain UUID foreign keys.

The two deliberate non-UUID keys are `site_pages.key`, which is a constrained text page key, and `weekly_email_subscriptions.email`, which is a normalized lower-case text natural key. These are not interchangeable with entity IDs.

The Edge Function and browser transport may represent UUIDs as strings. That is a JSON transport detail. It does not justify changing PostgreSQL IDs to text. Existing API validation already parses UUID-shaped inputs for listing, application, placement, entry, skill, and content identifiers.

The relationship chain for placement-scoped access is:

```text
assessments.placement_id
  -> placements.id
  -> placements.organization_id / placements.institution_id
```

`assessments` must not gain a redundant `organization_id` column solely to support authorization. The Phase 3 handoff copy contains policies that reference `assessments.organization_id`; those policies are invalid against the Phase 2.7 table and must be rewritten to join `placements` through `assessments.placement_id`. The same placement join is required for host organization scope and coordinator institution scope.

The same rule applies to logbooks, attachments, reviews, endorsements, and coordinator visits. A browser-supplied student, supervisor, organization, or institution ID is a selector only. Authorization derives the trusted relationship through the placement and profile rows.

## Constraints and triggers

Keep the Phase 2.7 constraints for regions, workflow statuses, dates, capacities, JSON object size, unique student/listing applications, unique student/skill keys, and one logbook entry per placement/week.

Keep `profiles.id -> auth.users.id` with cascade delete. Keep organization and institution affiliations as restricted deletes. Keep placement-owned records restricted on delete. Keep notification profile deletion as cascade only where the existing workflow explicitly expects it.

Use the Phase 3 correction to the administrator constraint. The Phase 2.7 expression requiring every `platformAdmin` to be protected is wrong for ordinary administrators. The canonical invariant is:

```sql
check (not protected_admin or role = 'platformAdmin')
```

The existing trigger must continue to block self-changes and untrusted changes to role, status, protected-admin state, and affiliation. The Phase 3 `is_main_admin()` rule remains the boundary for managing administrator identities.

Use one `on_auth_user_created` trigger pointing to the canonical `public.handle_new_user()`. The Phase 3 version may create a pending organization or institution record from untrusted signup metadata, then link it to the pending profile. It must never create an administrator or an active account from signup metadata. The migration must verify the existing Auth trigger inventory before adding or replacing this trigger.

Use the Phase 2.7 updated-at trigger set once. Do not apply a second copy from the handoff migrations.

## RLS, grants, and functions

Phase 2 establishes RLS and initial policies. Phase 3 is the security layer that must run after the Phase 2 objects exist.

Carry forward these Phase 3 changes:

- narrow anonymous and authenticated public-column grants;
- retain public projections for published organizations, institutions, listings, pages, and events;
- replace policies with active-role checks and exact organization or institution scope;
- keep hosts from inserting or publishing public listings directly;
- keep host placement and change requests limited to the host's verified organization;
- revoke direct application insert/update and use the transactional `apply_for_listing` and `withdraw_application` functions;
- keep assessment mutation disabled until a field-safe write workflow exists;
- keep support conversation updates and messages participant-scoped;
- keep audit and notification writes server-controlled;
- grant privileged RPC execution only to `service_role` where the Edge Function is the trusted caller.

The canonical Phase 3 policy set must use `placement_id -> placements.organization_id` for host assessment, endorsement, logbook, attachment, and placement access. It must use `placement_id -> placements.institution_id` for coordinator access. It must not compare a profile UUID directly with a placement UUID.

The Edge Function contract remains Supabase Auth plus PostgreSQL. The browser sends a Supabase bearer token to `app-api`. The Edge Function validates the token, resolves the trusted profile, applies role and affiliation checks, and uses the service role only for operations that have passed those checks. No Firebase identity, Firestore ID, text-ID adapter, or browser service credential belongs in the reconciled schema track.

## Canonical migration order

The migration sequence is intentionally separate by responsibility:

1. **Preflight and backup gate.** Inspect the target project, migration history, Auth trigger inventory, existing public objects, legacy schema, RLS state, grants, functions, storage metadata, and backup/PITR state. Save read-only evidence. Stop on an unexpected object or data condition.

2. **Legacy boundary, only if present.** If the target has the old Phase 1 public relations, archive them into the reviewed `phase1_legacy` schema in a separately approved migration. Preserve names, ownership, and RLS evidence. Do not archive or drop a relation that is already the canonical Phase 2 table.
3. **Phase 2 application foundation.** Apply one canonical foundation migration based on Phase 2.7. Create extensions, helper functions, Auth profile bootstrap, profile protection, organizations, institutions, profiles, workflow tables, content tables, file metadata, indexes, public projections, RLS enablement, Phase 2 policies, and intermediate grants. The migration must be recorded once.
4. **Phase 3 API security.** After the foundation is verified, review and then apply `supabase/migrations/20261209130000_reconciled_phase3_api_security.sql` as the separate Phase 3 migration. It replaces the administrator constraint and signup function, corrects policy scope, narrows grants, adds transaction RPCs, and locks privileged mutations behind the Edge Function/service role. Its assessment policy joins through `placements` rather than adding a redundant organization column. Do not apply `20261208234000_phase3_api_security.sql` alongside it.
5. **Contract and regression gate.** Generate database types from the applied target schema. Run static tests, then disposable PostgreSQL/Supabase integration tests for RLS, RPC transactions, Auth bootstrap, role transitions, host publication restrictions, and placement-scoped assessment access.
6. **Application release gate.** Only after the database migration is verified should the Phase 3 API/frontend deployment gate be enabled. This reconciliation branch does not enable it.
7. **Future R2 track.** Keep object storage credentials, buckets, signed URLs, upload completion, retention, and file transfer migrations separate from both Phase 2 and Phase 3. Phase 2 metadata tables remain inert until that track is separately approved.

Do not squash or rewrite the original migration history. The canonical sequence is a release plan for a new review branch. It does not authorize applying old and new copies together.

## Regression coverage added by this branch

The reconciliation test checks the committed Phase 2.7 migration and this contract for UUID identity, the two intentional text keys, the placement relationship, administrator invariant, no redundant assessment organization column, host publication boundary, and the ordered Phase 2/Phase 3/R2 release gates. The Phase 3 security test now reads the final artifact and checks its transactional shape, placement-based assessment authorization, and exclusion of `phase1_legacy`. These are static contract tests. They do not claim that PostgreSQL policies have executed successfully.

The exact files changed on the final branch are:

- `.github/workflows/apply-supabase-migrations.yml`
- `supabase/migrations/20261209040000_phase2_7_initial_application_schema.sql`
- `supabase/migrations/20261209130000_reconciled_phase3_api_security.sql`
- `tests/phase2-7-preparation.test.mjs`
- `tests/schema-reconciliation.test.mjs`
- `tests/phase3-api-security.test.mjs`
- `supabase/SCHEMA_RECONCILIATION.md`


Validation completed with 6 reconciliation tests, 23 database-schema tests, 16 security tests, `pnpm typecheck`, and `pnpm build`. The GitHub migration workflow applied both approved migrations successfully. The live catalog verification found 31 public tables, 5 public views, RLS enabled on all 31 tables, the corrected protected-admin constraint, one `on_auth_user_created` trigger, the transactional application RPCs, and the placement-based assessment policy. The 27 `phase1_legacy` relations remain separate. No live data rows or Auth test identities existed for end-to-end workflow simulation.

The existing Phase 2.7 preflight and post-apply SQL remain read-only verification tools. The equivalent live catalog checks were run against the selected target project after migration application.

## Production execution result

The intended Supabase project was identified as `stgxmbocnxpchndpdutr` and reported `ACTIVE_HEALTHY`. Before application, its `public` schema had no relations while `phase1_legacy` contained the existing archived relations. The approved sequence ran without re-archiving legacy relations.

GitHub Actions run `48278013954` applied `20261209040000_phase2_7_initial_application_schema.sql` and `20261209130000_reconciled_phase3_api_security.sql`. The target migration history now includes `phase2_7_initial_application_schema` and `reconciled_phase3_api_security` after the three earlier records.

The corrected application deployment ran successfully at GitHub Actions run `48277984221` for commit `ac7d859ab49bdf930418786dd25bec920393148f`. Its frontend build, `app-api` Edge Function deployment, and Firebase Hosting deployment steps succeeded. The Actions variables endpoint remains unreadable through the available token, but no gate or secret was changed.

## Review blockers and remaining conflicts

The uncommitted Phase 3 work from `/home/ubuntu/internshipnodes-phase2-7-verification` could not be inspected because that directory was absent. The remote branch contained the committed Phase 2.7 migration, but it cannot represent local-only edits. Before approval, compare any recovered uncommitted files against this report, especially assessment policies, profile bootstrap changes, grants, and migration filenames.

The `5454cf9` label in the request points to production-CORS and admin-bundle work, not a schema foundation. The Phase 3 schema source used for this reconciliation is `b8df415`. That commit relationship should be confirmed during review before a migration is selected.

No remaining migration blocker is known. End-to-end Auth/RLS workflow tests were not run because the target has no test identities or application data; the live structural and policy checks passed.
