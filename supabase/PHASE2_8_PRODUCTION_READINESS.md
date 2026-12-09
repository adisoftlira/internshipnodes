# Phase 2.8 production-readiness verification and approval gate

**Review timestamp:** 2026-12-09T10:33:17+03:00 (2026-12-09T07:33:17Z)
**Decision:** **Not approved for production execution or traffic.**
**Scope:** repository preparation and read-only evidence review only.

## Decision basis

The repository is ready for an owner-led evidence collection step. Production execution remains blocked by four missing proofs: project-specific backup/PITR evidence, the exact GitHub Actions variable value, a live one-file migration dry-run, and an approved traffic-isolation window. The inherited live catalog report records a healthy Supabase project, PostgreSQL 17.12, three remote migration rows, 27 preserved legacy relations, five Auth users, email identities, no storage buckets, and the current `rls_auto_enable()` configuration. Its provider capture timestamp was not retained, so those facts must be recaptured before approval.

The actual production workflow on `origin/main` at `7e2c934c3eae11c97d49e1baef63539f6105ff48` already fails closed. Its job runs only when the ref is `main` and `vars.SUPABASE_PHASE3_MIGRATION_APPLIED == 'true'`. No workflow change was needed to add a missing guard. The value is still unverified because the authorized GitHub read returned HTTP 403.

## Fresh owner-evidence follow-up

The following checks were captured at 2026-12-09T10:33:17+03:00 (2026-12-09T07:33:17Z). They are fresh repository or access checks, not proof of live database state.

| Command or source | Outcome | Evidence class |
|---|---|---|
| `git status --short --branch` and `git log -5 --oneline --decorate` | Clean `prep/phase2-8-production-readiness` at `f51008b`; tracking the pushed branch | Fresh repository evidence |
| `git ls-remote --heads origin main prep/phase2-7-migration-verification prep/phase2-8-production-readiness` | `main=7e2c934`, Phase 2.7=`280fd7f`, Phase 2.8=`f51008b` | Fresh remote-ref evidence |
| `sed -n '1,180p' supabase/config.toml` | Local config names `internshipnodes-local` and PostgreSQL major 15; it does not identify or authenticate to `stgxmbocnxpchndpdutr` | Fresh repository evidence; not target-project evidence |
| `command -v supabase psql docker deno gh` | At the initial capture, only `/usr/bin/gh` was available; Supabase CLI, `psql`, Docker, and Deno were unavailable | Fresh environment evidence at initial capture |
| `gh variable list --repo adisoftlira/internshipnodes --json name,value --jq ...` | HTTP 403 `Resource not accessible by integration` | Fresh GitHub access evidence; guard value unverified |
| `git show origin/main:.github/workflows/firebase-hosting-merge.yml` | Production job remains gated by exact `vars.SUPABASE_PHASE3_MIGRATION_APPLIED == 'true'`; it deploys `app-api` and Firebase Hosting only inside that job | Fresh repository evidence; not variable-value evidence |
| `rg` over `.github`, `supabase`, `functions`, and `src` | Repository evidence includes Firebase Hosting workflows, Firebase Functions source, Supabase `app-api`, Auth, and application callbacks; no live scheduler, queue, webhook, or external-integration inventory was verified | Fresh repository evidence; live dependency state unverified |
| `supabase db push --dry-run --remote=stgxmbocnxpchndpdutr` | After installing the project-scoped Supabase CLI 3.5.0 in the user-local prefix, the command resolved `Target: project stgxmbocnxpchndpdutr` but stopped with `IPv6 is not supported on your current network`; it requested an IPv4 pooler URL and produced no migration plan | Blocked live evidence; no migration was applied |

The three inherited live reports remain useful baselines, but their provider capture timestamps are absent. Their project identity, health, PostgreSQL version, migration rows, catalog state, Auth state, Storage state, and `rls_auto_enable()` findings therefore remain inherited rather than fresh verification. The final decision stays NO-GO until an authorized owner supplies current provider evidence for every required gate.

## Fresh Supabase MCP evidence

Fresh read-only Supabase MCP evidence was collected at 2026-12-09T10:41:13+03:00 through 2026-12-09T10:42:02+03:00 for project `stgxmbocnxpchndpdutr`. The project list and project detail both identify `adisoftlira's Project`, region `eu-west-1`, status `ACTIVE_HEALTHY`, database version `17.12.0.000`, and PostgreSQL engine 17.

The complete live migration history is exactly:

- `20261208095341` — `phase3_schema_foundation_202612080001`
- `20261208100556` — `phase3_firestore_import_control`
- `20261209033010` — `archive_phase1_legacy_schema`

The Phase 2.7 version `20261209040000` is absent. The public relation inventory returned no `public` tables or views. All 27 `phase1_legacy` relations are present, owned by `postgres`, and have RLS enabled. `migration_control.firestore_import_runs` and `migration_control.firestore_import_ledger` are present, owned by `postgres`, and have RLS disabled. The live catalog reported zero rows for the listed legacy and migration-control tables.

Fresh SQL checks also confirmed five Auth users, five Auth identities, the `email` provider only, and no Storage buckets. Installed extensions include `pgcrypto` 1.3 and `uuid-ossp` 1.1 in `extensions`, plus the provider-managed extensions. There are no public application indexes, constraints, policies, or table grants because the proposed public application schema is absent. Legacy and migration-control indexes and constraints remain present.

`public.rls_auto_enable()` is fresh-verified as owned by `postgres`, `SECURITY DEFINER`, `search_path=pg_catalog`, and executable by `PUBLIC`, `anon`, `authenticated`, and `service_role`. Its body catches all exceptions and writes a log entry instead of aborting the DDL. Fresh event-trigger evidence shows enabled `ensure_rls` on `ddl_command_end`, owned by `postgres`, calling `rls_auto_enable()`. The Supabase issue check independently reports this as an anonymous and authenticated SECURITY DEFINER execution warning. The same issue check reports a critical RLS-disabled finding for both `migration_control` tables, a warning that leaked-password protection is disabled, and an informational no-policy finding for `phase1_legacy.admin_accounts`. These findings are recorded only; none was changed.

The active Supabase Edge Function inventory contains `app-api`, status `ACTIVE`, version 100, with `verify_jwt=false`. This verifies the live Edge Function only. Firebase Hosting, Firebase Functions, Firestore consumers, schedulers, queues, webhooks, email callbacks, administrative tools, and external integrations remain unverified live dependencies.

The fresh Supabase evidence does not complete the approval gate. The backup/PITR status is not exposed by the connected Supabase MCP operations, and the GitHub variable read still returns HTTP 403. Supabase CLI 3.5.0 is installed, but the exact dry-run stopped before printing a plan because this network has no IPv6 support; an authorized IPv4 pooler URL is required. The owner must still supply those three proofs, plus the named traffic-isolation operator and approved window.

## Approval-gate matrix

| Gate | Status | Evidence and timestamp | Required decision or evidence |
|---|---|---|---|
| Project ref `stgxmbocnxpchndpdutr`, region `eu-west-1`, health `ACTIVE_HEALTHY` | Verified from inherited live report; recapture required | `PHASE2_7...md`, reviewed at 2026-12-09T10:19:29+03:00; original provider capture time absent | Owner recaptures ref, region, health, and project name through the authorized provider interface |
| PostgreSQL version | Verified from inherited live report; recapture required | PostgreSQL 17.12 in `PHASE2_7...md`; original provider capture time absent | Confirm the same major version in the new preflight evidence |
| Remote migration history | Blocked for fresh verification | Inherited rows: `20261208095341`, `20261208100556`, `20261209033010`; no current CLI/catalog connection | Save fresh read-only history output and prove all three rows are unchanged |
| `20261209040000_phase2_7_initial_application_schema.sql` unapplied | Blocked for fresh verification | Inherited report says the public application relations are absent; no current live connection | Run the preflight and show all 36 proposed relations absent |
| 27 `phase1_legacy` relations and RLS preserved | Verified from inherited live report; recapture required | Inherited report says 27 relations remain with RLS enabled | Save the complete bounded inventory and compare it with the inherited baseline |
| Auth users, identities, providers, and triggers | Verified from inherited live report; recapture required | Five users and five email identities; no custom `auth.users` trigger before the proposed migration | Recheck counts/provider shape and all non-internal Auth triggers without exporting private fields |
| Storage and provider-managed schemas unchanged | Verified from inherited live report; recapture required | `storage.buckets` empty; `migration_control` state recorded | Re-run preservation queries and attach output |
| Backup/PITR | **Requires owner evidence** | No project-specific backup ID, restore point, retention, restore test, or RPO/RTO was available | Owner supplies dated Dashboard/Management API evidence and an approved restore procedure. Do not create or restore a backup in this task |
| GitHub `SUPABASE_PHASE3_MIGRATION_APPLIED` | **Blocked** | `gh variable list --repo adisoftlira/internshipnodes` returned HTTP 403 during this review | Owner confirms the value is exactly `false`; do not change it |
| Migration dry-run selection | **Blocked** | Supabase CLI 3.5.0 reached `stgxmbocnxpchndpdutr` but stopped because IPv6 is unsupported; no migration plan was printed | Run the exact dry-run with an authorized IPv4 pooler URL and show only `20261209040000_phase2_7_initial_application_schema.sql`; stop on any extra operation |
| Phase 2-to-Phase 3 traffic isolation | **Requires owner evidence** | Current workflow deploys `app-api` before Firebase Hosting when the guard is true; live `app-api` was recorded active | Owner inventories and isolates all live entry points before any Phase 2 application |
| `rls_auto_enable()` | Verified from inherited live catalog; remediation not approved | `SECURITY DEFINER`, owner `postgres`, `search_path=pg_catalog`, EXECUTE to `PUBLIC`, `anon`, `authenticated`, `service_role`; `ensure_rls` invokes it and swallows/logs errors | Do not alter in Phase 2. Approve a separate least-privilege change and make post-apply catalog verification mandatory |
| Phase 2 / Phase 3 separation | Verified statically | Forward migration is Phase 2 only; Phase 3 remains a separate file and assessment scope uses `placement_id -> placements.organization_id` | Keep Phase 3 unapplied and keep traffic isolated until its own approval |
| Public-only type generation | Requires future evidence | Repository instructions require generation only after verified `public` catalog | Generate types only after Phase 2 post-apply and before Phase 3; do not generate them in preparation |
| Live RLS matrix | **Blocked** | No live database session or disposable fixtures were available | Run the role matrix with disposable identities and record both allowed and denied results |

## Migration selection and safe execution boundary

The proposed runner is `supabase db push --dry-run --remote=stgxmbocnxpchndpdutr`. The required proof is a plan containing exactly `20261209040000_phase2_7_initial_application_schema.sql` and no original Phase 2 file, Phase 3 file, archive/history operation, seed, role, vault, or other operation. If the CLI selects anything else, stop. Do not use `db reset`, `--include-all`, a blind `db push`, Dashboard SQL, or manual migration-history edits.

The new scripts [`phase2-8-preflight.sql`](../scripts/phase2-8-preflight.sql) and [`phase2-8-post-apply.sql`](../scripts/phase2-8-post-apply.sql) are read-only. They return absent expected objects, unexpected objects, exact-history differences, all 27 legacy relations, Auth and storage metadata, helper/event-trigger state, functions and ACLs, all expected RLS flags, policies, grants, indexes, constraints, triggers, and preservation inventories. They do not provide Dashboard-only evidence or run a live dry-run.

## Traffic-isolation procedure for the eventual owner-led window

1. Create a change record naming the Phase 2 migration, the approved backup/PITR evidence, the operator, the maintenance window, and rollback authority.
2. Confirm the repository variable is exactly `false`. Leave the production workflow blocked. Do not change the variable as part of Phase 2.
3. Inventory every browser entry point through Firebase Hosting, Supabase Auth, the active `app-api` Edge Function, and any Firebase Functions or Firestore consumers still enabled outside the current workflow. Check scheduled jobs, webhooks, email integrations, admin tools, background workers, and third-party callbacks. The repository contains Firebase Functions source, but this review did not verify whether those functions or schedules are live.
4. Use an owner-approved maintenance mechanism to stop new application traffic to the proposed schema. The mechanism must cover Hosting, `app-api`, scheduled jobs, integrations, and background consumers. Do not disable or modify a live service during this preparation task.
5. Capture evidence that traffic is isolated: Hosting release state, function invocation or gateway state, scheduler state, queue depth, webhook pause state, and a timestamped smoke check showing no production request reaches the Phase 2 schema.
6. Re-run the preflight and the exact CLI dry-run immediately before execution. Proceed only when both outputs match the approved baseline.
7. Apply Phase 2 alone. Run post-apply catalog checks. Do not deploy the Edge Function, Firebase Hosting, or Phase 3 in this window.
8. If any check fails, keep traffic isolated, preserve logs, and use only the pre-approved restore or forward-fix path. Do not drop objects or edit migration history.
9. After Phase 2 approval, generate types from verified `public` only. Run the live RLS matrix. Apply Phase 3 separately, run its post-apply checks, and obtain a new release approval before changing the guard to `true` and deploying.
10. Roll back isolation only after the release owner signs the catalog, RLS, and deployment evidence. Record the exact release sequence and timestamps.

## `rls_auto_enable()` least-privilege proposal

This phase does not change the function or event trigger. In a separate reviewed change, the owner should confirm whether the event-trigger owner can invoke the function without direct API-role execution. If confirmed, revoke direct `EXECUTE` from `PUBLIC`, `anon`, and `authenticated`, retain only the minimum owner/event-trigger privilege required by Supabase, and verify that `service_role` does not need direct invocation. Preserve the fixed `pg_catalog` search path and owner review.

The current function catches and logs exceptions. The remediation review should decide whether swallowing an RLS-enable failure can leave a new table exposed. If the provider supports it, replace silent failure with an explicitly tested failure path that aborts unsafe DDL, or add an equivalent provider-supported control. Test event-trigger behavior on a disposable project before production. After any approved change, verify ownership, `SECURITY DEFINER`, fixed path, ACL, event-trigger linkage, and RLS flags from the catalog. No Phase 2 approval is valid without the independent post-apply RLS catalog check.

## Live RLS test plan

Use disposable identities for a student, host supervisor, university coordinator, ordinary administrator, and protected main administrator. Use at least two organizations and two institutions. Test success and denial for cross-user and cross-organization access. Cover student profile ownership, private records, public/private visibility, placement publication, placement-request approval, host self-approval prevention, verified-organization publication, coordinator institution scope, administrator privilege boundaries, and assessment host access through the linked placement organization. The assessment test must use `assessments.placement_id -> placements.organization_id`; no test may reference `assessments.organization_id`.

Run this matrix only after Phase 2 catalog checks. Do not use production private data, generate types, or run live RLS tests in this preparation branch.

## Validation performed

At 2026-12-09T10:19:29+03:00, all 38 existing static tests passed: database schema, Phase 2.6 reconciliation, Phase 2.7 preparation, frontend security, and Phase 3 API security. The six new Phase 2.8 gate tests also passed, for 44 tests in the combined run. The repository has no lint script. `pnpm typecheck`, `pnpm build`, and `git diff --check` passed. The production build emitted Vite's existing chunk-size warning for the 558.30 kB JavaScript bundle.

No production DDL or DML, migration execution, migration-history edit, backup creation or restore, Auth/provider change, storage change, secret or variable change, Edge Function or Hosting deployment, traffic change, type generation, or live RLS test was performed.

## Approval decision required

The release owner must keep the decision **blocked** until the missing matrix items are evidenced. The minimum approval packet is: dated project identity/health/version and exact migration history; complete preflight output; project-specific backup/PITR and restore evidence; GitHub owner confirmation that the guard is exactly `false`; the one-file CLI dry-run output; the traffic-isolation record; and a named operator’s approval for the Phase 2-only execution window. A later Phase 3 approval must be separate.
