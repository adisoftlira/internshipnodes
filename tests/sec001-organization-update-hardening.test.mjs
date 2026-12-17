import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const migration = await readFile(new URL('supabase/migrations/20261217090000_sec001_organization_update_hardening.sql', root), 'utf8');
const hostMigration = await readFile(new URL('supabase/migrations/20261216120000_host_organization_profiles.sql', root), 'utf8');
const api = await readFile(new URL('supabase/functions/app-api/index.ts', root), 'utf8');
const normalized = migration.toLowerCase();

const permittedColumns = ['name', 'type', 'industry', 'town', 'region', 'address', 'website', 'description', 'official_phone', 'contact_email'];
const protectedColumns = ['status', 'verification_note', 'verified_at', 'verified_by', 'created_by', 'registration_number', 'logo_object_key', 'logo_content_type', 'cover_object_key', 'cover_content_type'];

test('SEC-001 revokes broad organization UPDATE and grants only approved profile columns', () => {
  assert.match(normalized, /revoke update on table public\.organizations from anon, authenticated/);
  assert.match(normalized, /grant update \([\s\S]*?contact_email[\s\S]*?\) on public\.organizations to authenticated/);
  assert.doesNotMatch(normalized, /grant update on public\.organizations to authenticated/);
  for (const column of permittedColumns) assert.match(normalized, new RegExp(`\\b${column}\\b`));
  for (const column of protectedColumns) assert.match(normalized, new RegExp(`\\b${column}\\b`));
});

test('host RLS USING and WITH CHECK both enforce active own-organization scope', () => {
  const policy = normalized.match(/create policy organization_member_update[\s\S]*?with check \([\s\S]*?\);/i)?.[0] ?? '';
  assert.match(policy, /using \([\s\S]*?p\.status = 'active'[\s\S]*?p\.role = 'hostsupervisor'[\s\S]*?p\.organization_id = organizations\.id/);
  assert.match(policy, /with check \([\s\S]*?p\.status = 'active'[\s\S]*?p\.role = 'hostsupervisor'[\s\S]*?p\.organization_id = organizations\.id/);
  assert.doesNotMatch(policy, /with check \(status\s*=\s*'verified'\)/);
});

test('protected-field trigger rejects non-admin changes and allows service-role or platform-admin operations', () => {
  assert.match(normalized, /auth\.role\(\) <> 'service_role' and not public\.is_platform_admin\(\)/);
  assert.match(normalized, /new\.status is distinct from old\.status/);
  assert.match(normalized, /new\.verification_note is distinct from old\.verification_note/);
  assert.match(normalized, /new\.verified_at is distinct from old\.verified_at/);
  assert.match(normalized, /new\.verified_by is distinct from old\.verified_by/);
  assert.match(normalized, /new\.created_by is distinct from old\.created_by/);
  assert.match(normalized, /new\.registration_number is distinct from old\.registration_number/);
  assert.match(normalized, /organizations_profile_protected_mutation/);
});

test('migration asserts protected privileges are absent and approved privileges are present', () => {
  assert.match(normalized, /has_table_privilege\('authenticated', 'public\.organizations', 'update'\)/);
  assert.match(normalized, /has_column_privilege\('authenticated', 'public\.organizations', column_name, 'update'\)/);
  assert.match(normalized, /authenticated retains protected update/);
  assert.match(normalized, /authenticated is missing update/);
});

test('legacy host policy is explicitly superseded and Edge Function remains allowlisted', () => {
  assert.match(hostMigration, /create policy organization_member_update/);
  assert.match(api, /updateMyOrganizationProfile/);
  assert.match(api, /allowed: Record<string, string> = \{ name: 'name', type: 'type', industry: 'industry', town: 'town', region: 'region', address: 'address', website: 'website', description: 'description', officialPhone: 'official_phone', contactEmail: 'contact_email' \}/);
  assert.match(api, /Organisation field \$\{key\} is not editable/);
});

test('direct-access threat cases are represented by explicit protected columns and tenant predicates', () => {
  const threatCases = ['status', 'verification_note', 'verified_at', 'verified_by', 'created_by'];
  for (const field of threatCases) assert.match(normalized, new RegExp(`new\\.${field}\\s+is distinct from old\\.${field}`));
  assert.match(normalized, /p\.organization_id = organizations\.id/);
  assert.match(normalized, /p\.status = 'active'/);
  assert.match(normalized, /p\.role = 'hostsupervisor'/);
});
