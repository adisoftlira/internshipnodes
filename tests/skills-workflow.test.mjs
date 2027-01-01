import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const api = fs.readFileSync('supabase/functions/app-api/index.ts', 'utf8');
const migration = fs.readFileSync('supabase/migrations/20261216180000_skills_workflows.sql', 'utf8');
const skillsPage = fs.readFileSync('src/pages/SkillsPage.tsx', 'utf8');
const e2e = fs.readFileSync('tests/e2e/skills-workflow.spec.mjs', 'utf8');

function section(source, start, end) {
  const from = source.indexOf(start);
  assert.notEqual(from, -1, `missing section start: ${start}`);
  const to = source.indexOf(end, from + start.length);
  assert.notEqual(to, -1, `missing section end: ${end}`);
  return source.slice(from, to);
}

test('students can read, add, edit, submit, and remove only their own eligible skills', () => {
  const getSkills = section(api, "case 'getMySkills':", "case 'saveMySkill':");
  const saveSkill = section(api, "case 'saveMySkill':", "case 'submitMySkill':");
  const submitSkill = section(api, "case 'submitMySkill':", "case 'deleteMySkill':");
  const deleteSkill = section(api, "case 'deleteMySkill':", "case 'getMyAssessments':");
  assert.match(getSkills, /active\('student'\)/);
  assert.match(getSkills, /\.eq\('student_id', actor!\.id\)/);
  assert.match(saveSkill, /\.eq\('student_id', actor!\.id\)/);
  assert.match(saveSkill, /student_id: actor!\.id/);
  assert.match(saveSkill, /status: 'selfReported'/);
  assert.match(saveSkill, /Evidence links must use HTTPS/);
  assert.match(submitSkill, /active\('student'\)/);
  assert.match(submitSkill, /\.eq\('student_id', actor!\.id\)/);
  assert.match(submitSkill, /\.in\('status', \['selfReported', 'changesRequested'\]\)/);
  assert.match(deleteSkill, /\.eq\('student_id', actor!\.id\)/);
  assert.match(deleteSkill, /\.eq\('status', 'selfReported'\)/);
  assert.match(migration, /NEW\.student_id IS DISTINCT FROM auth\.uid\(\)/);
  assert.match(migration, /OLD\.student_id IS DISTINCT FROM auth\.uid\(\)/);
  assert.match(migration, /NEW\.review_feedback IS DISTINCT FROM OLD\.review_feedback/);
  assert.match(migration, /NEW\.reviewed_by IS DISTINCT FROM OLD\.reviewed_by/);
  assert.match(migration, /p\.student_id = NEW\.student_id\s+AND p\.status = 'active'/);
  assert.match(migration, /status = 'selfReported'/);
  assert.match(skillsPage, /window\.confirm\(/);
  assert.match(skillsPage, /Your skill estimate is not a professional certification/);
  assert.match(skillsPage, /Add any discipline or capability that fits your work/);
});

test('host skill access and reviews require the verified assigned supervisor and exact placement', () => {
  const workspace = section(api, "case 'getMySkillWorkspace':", "case 'getMyCoordinatorWorkspace':");
  const hostReview = section(api, "case 'reviewStudentSkill':", "case 'getMySkillWorkspace':");
  const endorse = section(api, "case 'createSkillEndorsement':", "case 'reviewStudentSkill':");
  const functionBody = section(migration, 'CREATE OR REPLACE FUNCTION public.host_review_student_skill(', 'REVOKE ALL ON FUNCTION public.host_review_student_skill');
  assert.match(workspace, /active\('hostSupervisor'\)/);
  assert.match(workspace, /hostOrg\.data\?\.status !== 'verified'/);
  assert.match(workspace, /\.eq\('supervisor_id', actor!\.id\)/);
  assert.match(workspace, /\.eq\('organization_id', actor!\.profile\.organization_id\)/);
  assert.match(workspace, /\.in\('status', \['active', 'completed'\]\)/);
  assert.match(workspace, /\.eq\('status', 'submittedForAssessment'\)/);
  assert.match(hostReview, /rpc\('host_review_student_skill'/);
  assert.match(endorse, /placement\.supervisor_id !== actor!\.id/);
  assert.match(endorse, /!\['active', 'completed'\]\.includes\(String\(placement\.status\)\)/);
  assert.match(endorse, /placement\.organization_id !== actor!\.profile\.organization_id/);
  assert.match(endorse, /skill\.submitted_placement_id !== placementId/);
  assert.match(endorse, /text\(payload\.note, 'Endorsement note', 2000\)/);
  assert.match(functionBody, /v_placement\.supervisor_id <> p_actor/);
  assert.match(functionBody, /v_placement\.organization_id <> v_actor\.organization_id/);
  assert.match(functionBody, /v_placement\.status NOT IN \('active', 'completed'\)/);
  assert.match(functionBody, /v_skill\.student_id = p_actor/);
  assert.match(functionBody, /v_skill\.student_id <> v_placement\.student_id/);
  assert.match(functionBody, /v_skill\.status <> 'submittedForAssessment'/);
  assert.match(functionBody, /v_skill\.submitted_placement_id <> p_placement_id/);
  assert.match(functionBody, /p_status IN \('changesRequested', 'endorsed'\) AND v_note IS NULL/);
  assert.match(migration, /student_id <> auth\.uid\(\)/);
  assert.match(migration, /REVOKE INSERT ON TABLE public\.skill_endorsements FROM authenticated/);
  assert.match(migration, /GRANT INSERT ON TABLE public\.skill_endorsements TO service_role/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.host_review_student_skill.*TO service_role/);
});

test('coordinator skill monitoring stays within verified institution and assigned placement boundaries', () => {
  const selectPolicy = section(migration, 'CREATE POLICY skills_student_select', 'DROP POLICY IF EXISTS endorsements_supervisor_insert');
  const endorsementPolicy = section(migration, 'CREATE POLICY endorsements_related_select', 'CREATE OR REPLACE FUNCTION public.host_review_student_skill');
  const placementDetails = section(api, "case 'getMyCoordinatorPlacementDetails':", "case 'getMyCoordinatorSkillEndorsements':");
  const coordinatorEndorsements = section(api, "case 'getMyCoordinatorSkillEndorsements':", "case 'saveCoordinatorVisit':");
  assert.match(selectPolicy, /JOIN public\.profiles c ON c\.id = auth\.uid\(\)/);
  assert.match(selectPolicy, /pl\.institution_id = c\.institution_id/);
  assert.match(selectPolicy, /i\.status = 'verified'/);
  assert.match(selectPolicy, /c\.role = 'universityCoordinator'/);
  assert.match(endorsementPolicy, /pl\.institution_id = c\.institution_id/);
  assert.match(placementDetails, /active\('universityCoordinator'\)/);
  assert.match(placementDetails, /p\.institution_id !== actor!\.profile\.institution_id/);
  assert.match(placementDetails, /Coordinator access requires a verified institution/);
  assert.match(coordinatorEndorsements, /placement\.institution_id !== actor!\.profile\.institution_id/);
  assert.match(coordinatorEndorsements, /skill\.student_id !== placement\.student_id/);
});

test('Skills migration is additive and installs role-scoped RLS, status guard, and service-only review RPC', () => {
  assert.match(migration, /ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'Professional skills'/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'selfReported'/);
  assert.match(migration, /CREATE INDEX IF NOT EXISTS student_skills_submission_idx/);
  assert.match(migration, /CREATE TRIGGER student_skills_field_guard/);
  assert.match(migration, /CREATE POLICY skills_student_delete[\s\S]*status = 'selfReported'/);
  assert.match(migration, /pl\.supervisor_id = h\.id/);
  assert.match(migration, /pl\.organization_id = h\.organization_id/);
  assert.match(migration, /student_skills\.status = 'submittedForAssessment'/);
  assert.match(migration, /student_skills\.submitted_placement_id = pl\.id/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.host_review_student_skill\(uuid, uuid, uuid, text, text\) FROM PUBLIC, anon, authenticated/);
});

test('Playwright spec covers student portfolio actions and the assigned host endorsement journey', () => {
  assert.match(e2e, /student can add a described skill/);
  assert.match(e2e, /student can remove a self-reported skill only after confirming/);
  assert.match(e2e, /host can endorse only the assigned placement skill/);
  assert.match(e2e, /Updated the report after supervisor feedback/);
  assert.match(e2e, /deleteMySkill/);
});
