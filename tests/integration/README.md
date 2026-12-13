# Live RLS/RBAC integration tests

`rls-rbac.integration.test.mjs` is the live end-to-end security suite for the canonical Supabase schema. It uses real Auth password sessions, the publishable/anon key, PostgreSQL RLS, and the deployed `app-api` Edge Function. It does not use the service-role key and it never creates, updates, or deletes fixture data.

## Required isolated test project

Run this suite only against a disposable or dedicated Supabase project after the reviewed migrations have been applied. The project must contain two verified institutions and the fixture identities described below. Never point the suite at production. The fixture password accounts should be dedicated test accounts with no administrator privileges beyond the explicitly provisioned `platformAdmin` test identity.

Copy `tests/integration/rls-rbac.fixture.example.json` to an untracked location such as `tests/integration/rls-rbac.fixture.json`, replace every placeholder, and set:

```bash
export SUPABASE_TEST_URL="https://<test-project>.supabase.co"
export SUPABASE_TEST_ANON_KEY="<publishable-or-anon-key>"
export SUPABASE_RLS_FIXTURE="$PWD/tests/integration/rls-rbac.fixture.json"
pnpm test:integration:rls
```

For GitHub Actions, store the fixture JSON itself in the repository secret `SUPABASE_RLS_FIXTURE_JSON` and set `SUPABASE_TEST_URL` and `SUPABASE_TEST_ANON_KEY` as repository or environment secrets. The test accepts `SUPABASE_RLS_FIXTURE_JSON` directly, so CI does not need to materialize a credential file.

The suite signs in these accounts:

| Fixture identity | Required trusted profile state | Purpose |
| --- | --- | --- |
| `studentA` | active student in Institution A | own-record access and cross-institution denial |
| `coordinatorA` | active `universityCoordinator`, verified Institution A | institution-scoped placement/logbook/analytics access |
| `institutionAdminA` | active `institutionAdmin`, verified Institution A | configuration/report scope and direct-write denial |
| `unverifiedCoordinator` | inactive or institution-unverified coordinator | affiliation boundary |
| `platformAdmin` | active `platformAdmin` | explicit institution selection and report scope |

The records section must contain one placement and one configuration/template set in each institution, plus an active and retired configuration in Institution A. The IDs are supplied by the fixture file so the suite can assert both positive access and zero-row cross-tenant access without privileged discovery.

## Assertions covered

The suite verifies:

1. Students can read their own placement but cannot read another institution’s placement, logbook entries, daily records, assessments, or report exports.
2. Coordinators and institution administrators receive only rows belonging to their verified institution.
3. Unverified or inactive affiliation cannot read institution rows or call institution analytics.
4. Platform administrators must supply an explicit `institutionId`; a scoped request returns only that institution’s data.
5. A client cannot forge `role`, `userId`, or institution scope in an Edge Function request.
6. Cross-institution analytics and report generation return `403`.
7. Authenticated clients cannot directly insert Phase 3 programmes or report exports because writes remain server-only.
8. Published and retired configuration versions cannot be rewritten or deleted through the authenticated client.
9. Anonymous clients cannot read private placement, logbook, audit, configuration, or export data.

A successful empty result is intentional for denied `select` queries: PostgreSQL RLS commonly filters rows rather than returning an error. Mutation tests require a database permission/RLS error. Edge Function tests assert the HTTP status and do not inspect raw database errors.

## CI policy

The test module skips as one explicit skipped test when the URL, anon key, and either fixture variable are absent, so the regular source/security suite remains deterministic without live credentials. A protected CI environment should run `pnpm test:integration:rls` as a separate job with repository secrets and an isolated database fixture. Do not add the service-role key to CI variables for this suite.

## Provisioning and cleanup

Provision the identities and records through the approved Supabase administrative process or a reviewed, idempotent seed migration. Do not add provisioning or cleanup to the test runner: destructive fixture lifecycle code could accidentally target a non-test project. After a migration change, re-run the suite against a fresh restored test project and record the migration version, project ref, fixture revision, and test run URL in the release evidence.
