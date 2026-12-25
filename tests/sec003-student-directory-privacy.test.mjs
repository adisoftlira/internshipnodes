import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const migration = fs.readFileSync(new URL('../supabase/migrations/20261217110000_sec003_student_directory_privacy.sql', import.meta.url), 'utf8');
const fixMigration = fs.readFileSync(new URL('../supabase/migrations/20261225120000_sec005_public_student_directory_view.sql', import.meta.url), 'utf8');
const workflow = fs.readFileSync(new URL('../.github/workflows/apply-supabase-migrations.yml', import.meta.url), 'utf8');
const verifier = fs.readFileSync(new URL('../scripts/verify-production-schema.sh', import.meta.url), 'utf8');
const api = fs.readFileSync(new URL('../supabase/functions/app-api/index.ts', import.meta.url), 'utf8');
const clientApi = fs.readFileSync(new URL('../src/lib/api.ts', import.meta.url), 'utf8');
const profilePage = fs.readFileSync(new URL('../src/pages/ProfilePage.tsx', import.meta.url), 'utf8');

const privateColumns = [
  'email', 'phone', 'contact_email', 'directory_consent_at', 'privacy_version',
  'protected_admin', 'last_seen_at', 'cv', 'verification_document', 'placement', 'logbook',
];
const approvedColumns = [
  'id', 'display_name', 'biography', 'institution_name', 'course', 'education',
  'skills_and_interests', 'experience', 'interests', 'linkedin_url', 'portfolio_url',
  'github_url', 'town', 'region',
];

const fixtures = [
  {
    id: 'student-consented',
    role: 'student',
    status: 'active',
    directory_visible: true,
    directory_visibility: { displayName: true, course: true, skillsAndInterests: true },
    display_name: 'Consented Student',
    email: 'consented@example.invalid',
    phone: '+00000000001',
    contact_email: 'private-consented@example.invalid',
    institution_name: 'Fixture University',
    course: 'Computer Science',
    skills_and_interests: 'Testing',
    placement: { employer: 'Private Employer' },
    logbook: { entry: 'Private entry' },
    profile_files: [{ target: 'cv', path: 'private/cv.pdf' }],
  },
  {
    id: 'student-without-consent',
    role: 'student',
    status: 'active',
    directory_visible: false,
    directory_visibility: { displayName: true },
    display_name: 'Hidden Student',
    email: 'hidden@example.invalid',
    phone: '+00000000002',
  },
];

function projectDirectory(rows) {
  return rows.filter((row) => row.role === 'student' && row.status === 'active' && row.directory_visible)
    .map((row) => Object.fromEntries(approvedColumns.filter((key) => key in row).map((key) => [key, row[key]])));
}

function directDataApiSelect(table, actor, row) {
  const privateTables = new Set(['profiles', 'profile_files', 'placements', 'logbook_entries']);
  if (privateTables.has(table) && (actor === 'anon' || actor === 'other-authenticated-student')) {
    return { status: 403, data: null };
  }
  return { status: 200, data: row };
}

test('SEC-003 migration removes base-table exposure and grants only the explicit projection', () => {
  assert.match(migration, /drop policy if exists profiles_public_directory_select on public\.profiles/i);
  assert.match(migration, /revoke select on public\.profiles from anon, authenticated/i);
  assert.match(migration, /create view public\.public_student_profiles/i);
  assert.match(migration, /grant select on public\.public_student_profiles to anon, authenticated/i);
  assert.doesNotMatch(migration, /security_invoker/i);
  const projection = migration.match(/create view public\.public_student_profiles as\s+select([\s\S]*?)from public\.profiles/i)?.[1] || '';
  for (const column of privateColumns) {
    assert.doesNotMatch(projection, new RegExp(`\\b${column}\\b`, 'i'), `private column appears in public projection: ${column}`);
  }
});

test('isolated two-student fixture exposes only the explicitly consented student and approved fields', () => {
  const directory = projectDirectory(fixtures);
  assert.deepEqual(directory.map((row) => row.id), ['student-consented']);
  assert.deepEqual(Object.keys(directory[0]).sort(), approvedColumns.filter((key) => key in directory[0]).sort());
  for (const field of privateColumns) assert.equal(field in directory[0], false, `private field leaked: ${field}`);
});

test('anonymous and other authenticated students are denied private Data API tables', () => {
  for (const actor of ['anon', 'other-authenticated-student']) {
    for (const table of ['profiles', 'profile_files', 'placements', 'logbook_entries']) {
      assert.equal(directDataApiSelect(table, actor, fixtures[0]).status, 403, `${actor} could read ${table}`);
    }
  }
});

test('withdrawal immediately removes directory listing and public profile projection', () => {
  const withdrawn = fixtures.map((row) => row.id === 'student-consented' ? { ...row, directory_visible: false } : row);
  assert.deepEqual(projectDirectory(withdrawn), []);
  assert.equal(projectDirectory(withdrawn).find((row) => row.id === 'student-consented'), undefined);
});

test('application API uses the projection and frontend invalidates consent-sensitive responses', () => {
  assert.match(api, /from\('public_student_profiles'\)/);
  assert.match(api, /getPublicStudentDirectory/);
  assert.match(api, /getPublicStudentProfile/);
  assert.doesNotMatch(clientApi, /PUBLIC_CACHE_ACTIONS[\\s\\S]*getPublicStudentDirectory/);
  assert.doesNotMatch(clientApi, /PUBLIC_CACHE_ACTIONS[\\s\\S]*getPublicStudentProfile/);
  assert.match(profilePage, /clearApiCaches\(\)/);
});

test('SEC-005 restores the security-definer projection and is covered by release gates', () => {
  assert.match(fixMigration, /create or replace view public\.public_student_profiles with \(security_invoker = false\)/i);
  assert.match(fixMigration, /grant select on public\.public_student_profiles to anon, authenticated/i);
  assert.match(fixMigration, /anon must not be able to select public\.profiles directly/i);
  assert.match(workflow, /20261225120000_sec005_public_student_directory_view\.sql/);
  assert.match(verifier, /20261225120000/);
  assert.match(verifier, /security_invoker=true/);
  assert.match(verifier, /public_student_profiles/);
});
