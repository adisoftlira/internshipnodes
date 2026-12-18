import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const [migration, contentGrant, api, frontendApi, cvDocumentClient, editor, templates, page, routes, releaseWorkflow, packageJson, productionVerifier, e2e] = await Promise.all([
  readFile(new URL('supabase/migrations/20261218220000_student_cv_documents.sql', root), 'utf8'),
  readFile(new URL('supabase/migrations/20261218230000_student_cv_content_edit_grant.sql', root), 'utf8'),
  readFile(new URL('supabase/functions/app-api/index.ts', root), 'utf8'),
  readFile(new URL('src/lib/api.ts', root), 'utf8'),
  readFile(new URL('src/lib/cvDocuments.ts', root), 'utf8'),
  readFile(new URL('src/components/CvDocumentEditor.tsx', root), 'utf8'),
  readFile(new URL('src/components/CvTemplates.tsx', root), 'utf8'),
  readFile(new URL('src/pages/CvPage.tsx', root), 'utf8'),
  readFile(new URL('src/App.tsx', root), 'utf8'),
  readFile(new URL('.github/workflows/apply-supabase-migrations.yml', root), 'utf8'),
  readFile(new URL('package.json', root), 'utf8').then(JSON.parse),
  readFile(new URL('scripts/verify-production-schema.sh', root), 'utf8'),
  readFile(new URL('tests/e2e/cv-builder-workflow.spec.mjs', root), 'utf8'),
]);

function actionCase(action) {
  const start = api.indexOf(`case '${action}':`);
  assert.notEqual(start, -1, `missing action ${action}`);
  const end = api.indexOf("case '", start + 6);
  return api.slice(start, end === -1 ? api.length : end);
}

test('Phase 1 CV storage is reused and the additive content grant preserves owner-only RLS', () => {
  assert.match(migration, /create table public\.student_cv_documents/i);
  assert.match(migration, /student_id uuid not null default auth\.uid\(\) references public\.profiles\(id\) on delete cascade/i);
  assert.match(migration, /title text not null check \(length\(btrim\(title\)\) between 1 and 120\)/i);
  assert.match(migration, /status text not null default 'draft' check \(status in \('draft', 'ready', 'archived'\)\)/i);
  for (const [section, type] of Object.entries({ personalDetails: 'object', professionalProfile: 'object', education: 'array', workExperience: 'array', skills: 'array', projects: 'array', certifications: 'array', references: 'array' })) {
    assert.match(migration, new RegExp(`jsonb_typeof\\(content -> '${section}'\\) = '${type}'`, 'i'), section);
  }
  assert.match(migration, /alter table public\.student_cv_documents enable row level security/i);
  for (const operation of ['select', 'insert', 'update', 'delete']) {
    const policy = migration.match(new RegExp(`create policy student_cv_documents_${operation}_[\\s\\S]*?;`, 'i'))?.[0] ?? '';
    assert.ok(policy, `missing ${operation} policy`);
    assert.match(policy, /to authenticated/i);
    assert.match(policy, /student_id = \(select auth\.uid\(\)\)/i);
    assert.match(policy, /p\.role = 'student'/i);
    assert.match(policy, /p\.status = 'active'/i);
  }
  assert.match(migration, /grant update \(title\)[\s\S]*?to authenticated/i);
  assert.doesNotMatch(migration, /grant update \([^)]*content/i);
  assert.match(contentGrant, /grant update \(content\) on public\.student_cv_documents to authenticated/i);
  assert.match(contentGrant, /existing owner-only, active-student RLS UPDATE policy remains authoritative/i);
  assert.doesNotMatch(contentGrant, /create policy|alter policy|disable row level security/i);
});

test('production verifier checks the additive migration and least-privilege CV grants', () => {
  assert.match(productionVerifier, /\('20261218220000'\)/);
  assert.match(productionVerifier, /\('20261218230000'\)/);
  assert.match(productionVerifier, /\('student_cv_documents'\)/);
  for (const policy of ['select', 'insert', 'update', 'delete']) assert.match(productionVerifier, new RegExp(`student_cv_documents_${policy}_own_active_student`));
  assert.match(productionVerifier, /has_column_privilege\('anon',[\s\S]*?'content', 'SELECT'\)/);
  assert.match(productionVerifier, /has_column_privilege\('authenticated',[\s\S]*?'content', 'UPDATE'\)/);
  assert.match(productionVerifier, /has_column_privilege\('authenticated',[\s\S]*?'student_id', 'UPDATE'\)/);
  assert.match(productionVerifier, /has_column_privilege\('authenticated',[\s\S]*?'status', 'UPDATE'\)/);
});

test('CV API actions require an active student, derive ownership from the authenticated actor, and validate saved content', () => {
  const list = actionCase('getMyCvDocuments');
  const detail = actionCase('getMyCvDocument');
  const create = actionCase('createMyCvDocument');
  const save = actionCase('updateMyCvDocumentContent');
  const rename = actionCase('renameMyCvDocument');
  const duplicate = actionCase('duplicateMyCvDocument');
  const remove = actionCase('deleteMyCvDocument');
  for (const [name, source] of Object.entries({ list, detail, create, save, rename, duplicate, remove })) assert.match(source, /active\('student'\)/, name);
  for (const [name, source] of Object.entries({ list, detail, rename, duplicate, remove, save })) assert.match(source, /eq\('student_id', actor!\.id\)/, name);
  assert.match(create, /starterCvContent\(actor!\.profile, actor!\.email, payload\.includeProfileDetails !== false\)/);
  assert.match(create, /\.insert\(\{ title, content \}\)/);
  assert.doesNotMatch(create, /payload\.(?:studentId|userId|role|status)/i);
  assert.match(save, /uuid\(payload\.cvId, 'CV document ID'\)/);
  assert.match(save, /validatedCvContent\(payload\.content\)/);
  assert.match(save, /\.update\(\{ content \}\)[\s\S]*?\.eq\('student_id', actor!\.id\)/);
  assert.match(save, /cvDocumentDetailDto\(data as Dict\)/);
  assert.doesNotMatch(save, /payload\.(?:studentId|userId|ownerId|role)/i);
  assert.match(api, /function validatedCvContent\(value: unknown\): Dict/);
  assert.match(api, /payload\.includeProfileDetails !== undefined && typeof payload\.includeProfileDetails !== 'boolean'/);
  assert.match(api, /value\.length > max/);
  assert.match(api, /source\.skills\.length > 100/);
  assert.match(api, /contentBytes > 48 \* 1024/);
  assert.match(duplicate, /const copySuffix = ' \(copy\)'[\s\S]*?120 - copySuffix\.length/);
  assert.match(duplicate, /\.insert\(\{ title, content: source\.data\.content \}\)/);
  assert.match(remove, /\.delete\(\)/);
  for (const section of ['personalDetails', 'professionalProfile', 'education', 'workExperience', 'skills', 'projects', 'certifications', 'references']) assert.match(api, new RegExp(`\\b${section}\\s*[,:]`), section);
  assert.match(frontendApi, /'getMyCvDocuments', 'getMyCvDocument'/);
  assert.match(cvDocumentClient, /updateMyCvDocumentContent/);
  assert.doesNotMatch(frontendApi.slice(frontendApi.indexOf('const READ_ACTIONS'), frontendApi.indexOf('const PUBLIC_CACHE_ACTIONS')), /updateMyCvDocumentContent/);
});

test('CV editor, preview, autosave and profile-copy control are wired without removing Phase 1 workspace actions', () => {
  assert.match(routes, /path="\/cv\/:cvId"/);
  for (const control of ['Create your first CV', 'Open CV', 'Rename', 'Duplicate', 'window.confirm', 'Last updated']) assert.ok(page.includes(control), `missing Phase 1 control: ${control}`);
  assert.match(page, /Copy available details from my profile/);
  assert.match(page, /CvDocumentEditor/);
  assert.match(editor, /moveSkillWithinCategory/);
  assert.match(editor, /isValidWebUrl\(item\.url\)/);
  for (const action of ['Preview CV', 'Professional email', 'Add education', 'Add experience', 'Add skill', 'Add project', 'Add certification', 'Add reference', 'Retry save']) assert.ok(e2e.includes(action) || page.includes(action) || editor.includes(action), `expected editor workflow for ${action}`);
  assert.match(releaseWorkflow, /test -f supabase\/migrations\/20261218220000_student_cv_documents\.sql/);
  assert.match(releaseWorkflow, /test -f supabase\/migrations\/20261218230000_student_cv_content_edit_grant\.sql/);
  assert.match(releaseWorkflow, /cp supabase\/migrations\/20261218230000_student_cv_content_edit_grant\.sql \/tmp\/release-migrations\//);
  assert.match(packageJson.scripts['test:all'], /test:cv-builder/);
});

test('Phase 3 templates, switching, preview and document exports are implemented', () => {
  for (const label of ['Classic Professional', 'Modern Professional', 'Graduate CV']) assert.match(templates, new RegExp(label));
  for (const id of ["'classic'", "'modern'", "'graduate'"]) assert.match(templates, new RegExp(id));
  assert.match(templates, /TemplatePicker/);
  assert.match(templates, /downloadCvPdf/);
  assert.match(templates, /downloadCvDocx/);
  assert.match(editor, /Download PDF/);
  assert.match(editor, /Download DOCX/);
  assert.match(editor, /content\.template/);
  assert.match(api, /CV template/);
  assert.match(api, /template,\n\s+personalDetails/);
});
