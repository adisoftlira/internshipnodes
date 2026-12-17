# SEC-001 remediation report

## Result

SEC-001 is fixed in the dedicated migration `20261217090000_sec001_organization_update_hardening.sql`.

Authenticated clients no longer retain table-level `UPDATE` on `public.organizations`. They receive column-level UPDATE only for the host profile fields exposed by `updateMyOrganizationProfile`:

```text
name, type, industry, town, region, address,
website, description, official_phone, contact_email
```

The database now enforces the host tenant boundary in both RLS expressions. An active `hostSupervisor` may update only the organisation row linked to that profile. The host policy no longer accepts a resulting `status = 'verified'` as its write condition.

A `BEFORE UPDATE` trigger protects verification, ownership, registration, and organisation media identity fields. Changes to those fields are accepted only for `service_role` or an active platform administrator. The existing Edge Function allowlist remains in place as an application-layer control.

## Root cause

The foundational migrations granted `SELECT, INSERT, UPDATE, DELETE` on every public table to `authenticated`. The host profile migration later granted UPDATE on a narrower column list, but it did not revoke the earlier table-level UPDATE. PostgreSQL therefore continued to authorize direct authenticated updates to protected organisation columns.

The host RLS policy used `WITH CHECK (status = 'verified')`. That expression checked the proposed row rather than administrator authority or preservation of the old status. A host could therefore satisfy the check by setting the resulting row to `verified`.

No organisation-specific protected-field trigger existed. The institution workflow had an equivalent trigger, but its protections did not apply to `public.organizations`.

## Migration behavior

`20261217090000_sec001_organization_update_hardening.sql` runs in one transaction and performs these changes:

1. Revokes UPDATE on `public.organizations` from `anon` and `authenticated`.
2. Grants authenticated UPDATE on only the ten approved profile columns.
3. Replaces `organization_member_update` so both `USING` and `WITH CHECK` require an active `hostSupervisor` whose `profiles.organization_id` equals the organisation row.
4. Creates `prevent_organization_protected_mutation()` as a security-definer trigger function with a fixed search path.
5. Adds the `organizations_profile_protected_mutation` trigger.
6. Protects `status`, `verification_note`, `verified_at`, `verified_by`, `created_by`, `registration_number`, `logo_object_key`, `logo_content_type`, `cover_object_key`, and `cover_content_type`.
7. Fails the migration if authenticated table-level UPDATE remains, an approved profile-column grant is missing, or a protected-column UPDATE privilege remains.

The trusted server path continues to use the service-role client after Edge Function authorization. The existing administrator verification route updates organisation verification fields through that service-role path. The trigger also permits active platform administrators, providing defense in depth for trusted administrator operations.

## Files changed

- `supabase/migrations/20261217090000_sec001_organization_update_hardening.sql` — database grants, RLS policy, trigger, and catalog invariants.
- `tests/sec001-organization-update-hardening.test.mjs` — static regression coverage for grants, RLS, protected fields, trigger bypass rules, API allowlist, and tenant predicates.
- `package.json` — registers `test:sec001-organization-update` and includes it in `test:all`.
- `.github/workflows/apply-supabase-migrations.yml` — includes the remediation migration in the approved production release set.
- `scripts/verify-production-schema.sh` — requires migration version `20261217090000` in the live migration history.
- `supabase/DATABASE_SCHEMA.md` — documents the organisation privilege and trigger model.
- `docs/sec001-remediation-report.md` — this implementation report.

## Security improvements

A direct host request can no longer use the former table-level privilege to address protected columns. Even if a protected update is attempted through another authenticated database client, the explicit grant denies the protected column and the trigger rejects protected-field changes for non-admin callers.

A pending host organisation cannot self-verify through the direct database path. An already verified host organisation cannot alter verification metadata. A host cannot update another organisation because the old-row and proposed-row RLS predicates both require the authenticated profile to own the organisation scope.

The permitted profile workflow remains available through the existing Edge Function. Its service-role update returns private fields only to the server-side request path after the host role and affiliation checks.

## Related broad grants reviewed

The repository still contains broad authenticated grants in the foundational migrations for other application tables. This remediation intentionally changes only `public.organizations`, as requested. The other tables rely on their table-specific RLS policies, later revokes, protected RPCs, or triggers. Expanding the review into a general grant redesign would be a separate security work item.

The organisation-specific broad UPDATE grant was the confirmed SEC-001 path. The new migration also revokes the anonymous organisation UPDATE privilege explicitly and adds release-time privilege assertions so the organisation regression cannot silently recur.

## Validation

The following command completed successfully with exit code 0:

```bash
pnpm test:all
```

This included:

- TypeScript typecheck.
- Production Vite build.
- Biome lint.
- Database schema and migration tests.
- Existing admin, media, API security, workflow, and production-readiness tests.
- The new six-test SEC-001 regression suite.
- Backup and deployment workflow tests.

The following additional checks passed:

```bash
pnpm test:sec001-organization-update
bash -n scripts/verify-production-schema.sh
git diff --check
```

The sandbox has no `psql`, Supabase CLI, Docker runtime, database credentials, isolated Postgres instance, or dedicated test host. The SQL migration and static tests were therefore not executed against live PostgreSQL or PostgREST in this environment. The production workflow retains its required backup, restore-test, live-schema verification, and exact-main-commit gates.

## Release status

The implementation is prepared on branch `fix/sec-001-organization-update-hardening`. Production release must apply the migration from current `main` through `.github/workflows/apply-supabase-migrations.yml`. The deployment workflow then requires a successful migration run for the exact current main commit before building and deploying the Edge Function and Firebase Hosting site.
