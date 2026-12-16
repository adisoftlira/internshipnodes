# InternshipNodes seven-workstream audit

Date: 2026-12-16
Repository: `adisoftlira/internshipnodes`
Audit branch: `recovery/seven-workstreams-20261216`
Base: `origin/main` at `2e4c3f5`

## Findings matrix

| Workstream | Repository finding | State on latest `main` | Correction in this PR | Verification |
|---|---|---|---|---|
| Student profiles and consent | Profile editing, profile-picture lifecycle, explicit directory consent, field-level visibility, public projection, and private-file controls are implemented. | Implemented and present in GitHub. The student consent migration was not included in the controlled production migration release set. | Added `20261216090000_student_profile_directory_consent.sql` to the migration file checks and release copy list. | Student directory regression tests pass. Typecheck, lint, build, schema/security suites, and `pnpm test:all` pass. |
| Host organisation profiles | Host profile read/update, scoped logo/cover media, and verified public projection are implemented. | Implemented in GitHub and included in the controlled migration sequence. | No code change required after audit. | Organisation profile and security regression tests pass. |
| Institution profiles | Institution profile read/update, coordinator field restrictions, admin-only protected fields, scoped media, and verified public projection are implemented. | Implemented in GitHub and included in the controlled migration sequence. | No code change required after audit. | Institution profile and security regression tests pass. |
| Administrator verification and badges | Verification decisions use server-side role checks and compare-and-set status. Public verified flags derive from verified status predicates. Green host and blue institution checkmark badges are rendered beside names. | Implemented in GitHub and included in the controlled migration sequence. | No code change required after audit. | Badge, authorization, and schema regression tests pass. |
| WhatsApp contact | The configured contact is normalized server-side, invalid/local formats are rejected, and the floating button uses an encoded `wa.me` destination with mobile-safe positioning. | Implemented in GitHub and deployed with the latest main release observed during audit. | No code change required after audit. | WhatsApp regression tests pass. |
| Social links | Admin input is limited to a supported platform and HTTPS URL. The footer renders accessible platform icons without accompanying text. | Implemented in GitHub and deployed with the latest main release observed during audit. | No code change required after audit. | Social-link regression tests pass. |
| Student skills | Students can create/edit/remove eligible self-reported skills, add categories/descriptions/proficiency/evidence, submit for an active placement, and receive distinct supervisor review/endorsement states. Host and coordinator scope is server-enforced. | Implemented in GitHub and included in the controlled migration sequence. | No code change required after audit. | Skills regression tests, Playwright contract coverage, schema/security tests, typecheck, lint, and build pass. |

## Confirmed defect and root cause

The student profile feature was present in the frontend, Edge Function, migration, and tests. The approved production migration workflow checked and copied the host, institution, badge, and skills migrations, but omitted the student consent migration. A clean production migration run from that workflow could therefore leave the profile columns, public student view, directory policy, and profile-picture constraint unapplied even though the application code depended on them.

The correction is additive. It only adds the missing migration to the workflow’s explicit file checks and temporary release set. It does not reset, truncate, rewrite, or alter production data.

The profile update trace also checked the frontend payload, `PROFILE_FIELDS` mapping, Edge Function allowlists and validators, database update response, public directory projection, and signed profile-picture path. No separate field-name mismatch was found in the current `main` implementation. The previously observed listing date display defect is already corrected in the latest remote `main` lineage and was not duplicated here.

## Test evidence

The following passed on the recovery branch after the correction:

- `pnpm typecheck`
- `pnpm lint`
- `pnpm build`
- `pnpm test:all`
- Seven-workstream focused tests: 29 passing tests
- Schema and security suites: 23 schema tests and 21 security tests passing
- `git diff --check`

## Live verification evidence

Unauthenticated requests to `/`, `/profile`, `/skills`, and `/admin` on `https://aditernship.web.app` returned HTTP 200 through the SPA fallback. The production response included the reviewed security headers and a CSP without `unsafe-inline` or `unsafe-eval`.

The public route checks do not prove authenticated profile writes, uploads, or cross-role authorization in a live account. Those operations require authorized test accounts and were verified through the repository’s server-contract, RLS, and end-to-end test coverage. No live authenticated update is claimed in this record.

## Release status

The feature commits are already merged into `main` through PRs #70–#77. This PR contains the consolidated release-gate correction and its regression test. Production migration and deployment must run from the merged current `main` commit through the existing recovery-gated workflows. The migration workflow requires a successful backup/restore evidence run for the exact main SHA before applying DDL; the production deployment workflow requires that successful migration run and the exact current main SHA.
