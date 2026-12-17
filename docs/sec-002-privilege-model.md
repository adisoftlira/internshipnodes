# SEC-002 privilege model

SEC-002 corrects the historical `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated` exposure. The correction is forward-only in migration `20261217100000_sec_002_least_privilege_grants.sql`; earlier migrations are preserved unchanged.

## Role matrix

| Role | Direct Data API reads | Direct Data API writes | Explicit exceptions |
|---|---|---|---|
| `anon` | Public projection views and allow-listed public content columns | `enquiries`, `content_reports`, `weekly_email_subscriptions` inserts only | No private table reads or sensitive mutations |
| `authenticated` student | Own/RLS-scoped profile, application, placement, logbook, skills, notifications and related workflow reads | Own profile fields, own skills, logbook entry creation/update, notification preference/read updates, permitted support/request/visit writes | Application create/withdraw only through restricted RPCs |
| `authenticated` host supervisor | RLS-scoped organization, placement, logbook, support and assigned student workflow reads | Own organization/profile fields, placement requests, logbook/support/visit operations allowed by RLS | Assessment and skill-review mutations use restricted server/RPC paths |
| `authenticated` university coordinator | RLS-scoped institution, placement, supervision, assessment and configuration reads | Institution profile fields and coordinator visit operations allowed by RLS | Placement and assessment mutations remain server/admin controlled |
| `authenticated` platform administrator | RLS-scoped operational/admin reads | Only explicit allow-listed profile/organization/institution fields and workflow operations | Sensitive admin mutations use `service_role` or restricted `SECURITY DEFINER` RPCs |
| `service_role` | Server-side only | Controlled server-side and RPC-backed mutations | Never exposed to browser clients |

All API-role table and sequence privileges are revoked before the allow-list is applied. Public-schema default privileges are revoked for `anon` and `authenticated`, including the standard `postgres` owner path, so future tables and sequences do not silently inherit API access.

## Sensitive boundaries

Direct authenticated DML is not granted on `applications`; `apply_for_listing(uuid)` and `withdraw_application(uuid)` are the only authenticated application transaction entry points. Audit history, media lifecycle tables, integration/job tables, placement history, internal support notes, and assessment/admin mutation paths remain closed to direct API-role writes.

RLS policies continue to enforce row ownership, active-role status, organization/institution scope, and cross-role relationship rules. Column grants are used for profile and organization/institution self-service writes, excluding protected role, status, affiliation, verification, and audit fields.

## Automated controls

`scripts/inventory-public-security.mjs` inventories public tables, views, and RLS policies and fails on blanket authenticated DML or unsafe default privileges. `tests/security-grants.test.mjs` verifies the forward-only migration and an isolated fixture covering permitted operations, denied operations, cross-role access, RPC-only mutations, and direct Supabase Data API expectations. The fixture contains no production identifiers or data.
