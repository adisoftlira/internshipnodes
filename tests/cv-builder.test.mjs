import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const [migration, api, frontendApi, page, routes, releaseWorkflow, packageJson, productionVerifier] = await Promise.all([
  readFile(new URL('supabase/migrations/20261218220000_student_cv_documents.sql', root), 'utf8'),
  readFile(new URL('supabase/functions/app-api/index.ts', root), 'utf8'),
  readFile(new URL('src/lib/api.ts', root), 'utf8'),
  readFile(new URL('src/pages/CvPage.tsx', root), 'utf8'),
  readFile(new URL('src/App.tsx', root), 'utf8'),
  readFile(new URL('.github/workflows/apply-supabase-migrations.yml', root), 'utf8'),
  readFile(new URL('package.json', root), 'utf8').then(JSON.parse),
  readFile(new URL('scripts/verify-production-schema.sh', root), 'utf8'),
]);

function actionCase(action) {
  const start = api.indexOf(`case '${action}':`);
  assert.notEqual(start, -1, `missing action ${action}`);
  const end = api.indexOf("case '", start + 6);
  return api.slice(start, end === -1 ? api.length : end);
}

test('CV document migration models all Phase 1 sections and server-managed ownership metadata', () => {
  assert.match(migration, /create table public\.student_cv_documents/i);
  assert.match(migration, /student_id uuid not null default auth\.uid\(\) references public\.profiles\(id\) on delete cascade/i);
  assert.match(migration, /title text not null check \(length\(btrim\(title\)\) between 1 and 120\)/i);
  assert.match(migration, /status text not null default 'draft' check \(status in \('draft', 'ready', 'archived'\)\)/i);
  for (const [section, type] of Object.entries({ personalDetails: 'object', professionalProfile: 'object', education: 'array', workExperience: 'array', skills: 'array', projects: 'array', certifications: 'array', references: 'array' })) {
    assert.match(migration, new RegExp(`jsonb_typeof\\(content -> '${section}'\\) = '${type}'`, 'i'), section);
  }
  assert.match(migration, /created_at timestamptz not null default now\(\)/i);
  assert.match(migration, /updated_at timestamptz not null default now\(\)/i);
  assert.match(migration, /execute function public\.set_updated_at\(\)/i);
});

test('CV document RLS permits only the active authenticated owner and gives API roles least privilege', () => {
  assert.match(migration, /alter table public\.student_cv_documents enable row level security/i);
  for (const operation of ['select', 'insert', 'update', 'delete']) {
    const policy = migration.match(new RegExp(`create policy student_cv_documents_${operation}_[\\s\\S]*?;`, 'i'))?.[0] ?? '';
    assert.ok(policy, `missing ${operation} policy`);
    assert.match(policy, /to authenticated/i);
    assert.match(policy, /student_id = \(select auth\.uid\(\)\)/i);
    assert.match(policy, /p\.role = 'student'/i);
    assert.match(policy, /p\.status = 'active'/i);
  }
  assert.match(migration, /revoke all privileges on public\.student_cv_documents from anon, authenticated/i);
  assert.match(migration, /grant select \(id, student_id, title, status, content, created_at, updated_at\)[\s\S]*?to authenticated/i);
  assert.match(migration, /grant insert \(title, content\)[\s\S]*?to authenticated/i);
  assert.match(migration, /grant update \(title\)[\s\S]*?to authenticated/i);
  assert.match(migration, /grant delete on public\.student_cv_documents to authenticated/i);
  assert.doesNotMatch(migration, /grant (?:select|insert|update|delete).*student_cv_documents to anon/i);
  assert.doesNotMatch(migration, /grant update \([^)]*(?:student_id|status|content|created_at|updated_at)/i);
  assert.doesNotMatch(migration, /platformAdmin|protected_admin/i);
});

test('production schema verification requires the CV migration, RLS policies, and least-privilege grants', () => {
  assert.match(productionVerifier, /\('20261218220000'\)/);
  assert.match(productionVerifier, /\('student_cv_documents'\)/);
  for (const policy of ['select', 'insert', 'update', 'delete']) assert.match(productionVerifier, new RegExp(`student_cv_documents_${policy}_own_active_student`));
  assert.match(productionVerifier, /has_column_privilege\('anon',[\s\S]*?'content', 'SELECT'\)/);
  assert.match(productionVerifier, /has_column_privilege\('authenticated',[\s\S]*?'student_id', 'UPDATE'\)/);
  assert.match(productionVerifier, /has_column_privilege\('authenticated',[\s\S]*?'status', 'UPDATE'\)/);
});

test('CV API actions require an active student, filter every document lookup by the server-derived actor, and never accept ownership input', () => {
  const list = actionCase('getMyCvDocuments');
  const detail = actionCase('getMyCvDocument');
  const create = actionCase('createMyCvDocument');
  const rename = actionCase('renameMyCvDocument');
  const duplicate = actionCase('duplicateMyCvDocument');
  const remove = actionCase('deleteMyCvDocument');
  for (const [name, source] of Object.entries({ list, detail, create, rename, duplicate, remove })) assert.match(source, /active\('student'\)/, name);
  for (const [name, source] of Object.entries({ list, detail, rename, duplicate, remove })) assert.match(source, /eq\('student_id', actor!\.id\)/, name);
  assert.match(create, /starterCvContent\(actor!\.profile, actor!\.email\)/);
  assert.match(create, /\.insert\(\{ title, content \}\)/);
  assert.doesNotMatch(create, /payload\.(?:studentId|userId|role|status|content)/i);
  assert.match(duplicate, /const copySuffix = ' \(copy\)'[\s\S]*?120 - copySuffix\.length/);
  assert.match(duplicate, /\.insert\(\{ title, content: source\.data\.content \}\)/);
  assert.match(remove, /\.delete\(\)/);
  assert.match(api, /studentCvStarterContent|starterCvContent/);
  for (const section of ['personalDetails', 'professionalProfile', 'education', 'workExperience', 'skills', 'projects', 'certifications', 'references']) assert.match(api, new RegExp(`\\b${section}\\s*[,:]`), section);
  assert.match(frontendApi, /'getMyCvDocuments', 'getMyCvDocument'/);
});

test('CV workspace routes and document controls are registered and included in release checks', () => {
  assert.match(routes, /path="\/cv\/:cvId"/);
  assert.match(page, /Create your first CV/);
  assert.match(page, /Open CV/);
  assert.match(page, /Rename/);
  assert.match(page, /Duplicate/);
  assert.match(page, /window\.confirm\(/);
  assert.match(page, /Last updated/);
  assert.match(releaseWorkflow, /test -f supabase\/migrations\/20261218220000_student_cv_documents\.sql/);
  assert.match(releaseWorkflow, /cp supabase\/migrations\/20261218220000_student_cv_documents\.sql \/tmp\/release-migrations\//);
  assert.match(packageJson.scripts['test:all'], /test:cv-builder/);
});
