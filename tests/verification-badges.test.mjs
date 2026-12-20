import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = process.cwd();
const migration = fs.readFileSync(`${root}/supabase/migrations/20261216170000_verified_account_badges.sql`, 'utf8');
const hostMigration = fs.readFileSync(`${root}/supabase/migrations/20261216120000_host_organization_profiles.sql`, 'utf8');
const api = fs.readFileSync(`${root}/supabase/functions/app-api/index.ts`, 'utf8');
const badge = fs.readFileSync(`${root}/src/components/VerifiedBadge.tsx`, 'utf8');
const styles = fs.readFileSync(`${root}/src/styles.css`, 'utf8');
const publicPage = fs.readFileSync(`${root}/src/pages/PlacementExtensions.tsx`, 'utf8');
const home = fs.readFileSync(`${root}/src/pages/HomePage.tsx`, 'utf8');
const internships = fs.readFileSync(`${root}/src/pages/InternshipsPage.tsx`, 'utf8');
const resources = fs.readFileSync(`${root}/src/pages/ResourcesPage.tsx`, 'utf8');
const admin = fs.readFileSync(`${root}/src/pages/AdminPage.tsx`, 'utf8');
const workflow = fs.readFileSync(`${root}/.github/workflows/apply-supabase-migrations.yml`, 'utf8');

function has(value, expression, message) { assert.match(value, expression, message); }

test('public projections derive badge identity from verified status predicates', () => {
  has(migration, /where status = 'verified'/g);
  has(migration, /true as verified/);
  has(migration, /hostOrganization/);
  has(migration, /educationalInstitution/);
  has(migration, /organization_verified/);
  has(migration, /institution_verified/);
});

test('verification decisions are server protected and stale decisions cannot overwrite newer reviews', () => {
  has(api, /expectedStatus/);
  has(api, /INVALID_STATE.*This verification record changed/);
  has(api, /row\.status === 'rejected' && !row\.verification_note/);
  has(api, /\.eq\('status', 'pending'\).*maybeSingle\(\)/);
  has(api, /verification_approved/);
  has(api, /verification_rejected/);
});

test('badges are proper accessible checkmark symbols and used across public surfaces', () => {
  has(badge, /verified-badge--\$\{kind\}/);
  has(badge, /aria-label/);
  has(badge, /✓/);
  has(badge, /if \(verified !== true\) return null/);
  has(badge, /verified: boolean/);
  has(styles, /verified-badge--organization .*background: #2166d1/);
  has(styles, /verified-badge--institution .*background: #16864a/);
  has(styles, /@media \(max-width: 600px\).*verified-badge__mark/);
  has(publicPage, /VerifiedBadge kind="organization"/);
  has(publicPage, /VerifiedBadge kind="institution"/);
  has(publicPage, /verified=\{record\.organizationVerified === true\}/);
  has(publicPage, /verified=\{item\.verified === true\}/);
  has(home, /VerifiedBadge kind="organization"/);
  has(home, /VerifiedBadge kind="institution"/);
  has(home, /verified=\{item\.organizationVerified === true\}/);
  has(home, /verified=\{partner\.verified === true\}/);
  has(internships, /verified=\{item\.organizationVerified === true\}/);
  has(resources, /verified=\{institution\.verified === true\}/);
});

test('administrator review UI captures reasons and sends compare-and-set status', () => {
  has(admin, /verificationNote/);
  has(admin, /expectedStatus/);
  has(admin, /required for rejection/);
  has(admin, /reviewRegistration.*note/);
});

test('the controlled production migration workflow includes the badge projection migration', () => {
  has(workflow, /test -f supabase\/migrations\/20261216170000_verified_account_badges\.sql/);
  has(workflow, /cp supabase\/migrations\/20261216170000_verified_account_badges\.sql \/tmp\/release-migrations\//);
});

test('the controlled production migration workflow includes the student consent migration', () => {
  has(workflow, /test -f supabase\/migrations\/20261216090000_student_profile_directory_consent\.sql/);
  has(workflow, /cp supabase\/migrations\/20261216090000_student_profile_directory_consent\.sql \/tmp\/release-migrations\//);
});

test('the host profile migration has no trailing comma before the media table close', () => {
  assert.doesNotMatch(hostMigration, /created_at timestamptz not null default now\(\),\n\);/);
});
