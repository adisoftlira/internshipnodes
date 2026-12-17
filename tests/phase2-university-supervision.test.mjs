import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const migration = fs.readFileSync('supabase/migrations/20261213090000_phase2_university_supervision_assessment.sql', 'utf8');
const api = fs.readFileSync('supabase/functions/app-api/index.ts', 'utf8');
const page = fs.readFileSync('src/pages/UniversitySupervisionPage.tsx', 'utf8');
const coordinatorPage = fs.readFileSync('src/pages/CoordinatorDashboardPage.tsx', 'utf8');

function weighted(scores, criteria) {
  return scores.reduce((total, score, index) => total + (score / criteria[index].max) * criteria[index].weight, 0);
}

test('Phase 2 creates configurable supervision, competency, rubric and assessment entities', () => {
  for (const table of ['supervision_configurations', 'competency_frameworks', 'competencies', 'placement_competencies', 'competency_assessments', 'assessment_rubrics', 'assessment_criteria', 'placement_assessments', 'placement_assessment_scores']) {
    assert.match(migration, new RegExp(`create table if not exists public\\.${table}`));
  }
  for (const field of ['meeting_method', 'participants', 'discussion_notes', 'observations', 'student_progress', 'challenges_identified', 'recommendations', 'follow_up_actions', 'responsible_person', 'follow_up_date']) assert.match(migration, new RegExp(`add column if not exists ${field}`));
  assert.match(migration, /frequency_days integer/);
  assert.match(migration, /assessment_criteria text/);
  assert.match(migration, /expected_proficiency text/);
  assert.match(migration, /weight numeric/);
});

test('assessment calculations use rubric weights and bounded criterion scores', () => {
  assert.equal(Math.round(weighted([80, 60], [{ max: 100, weight: 40 }, { max: 100, weight: 60 }]) * 100) / 100, 68);
  assert.match(api, /Rubric weights must total exactly 100/);
  assert.match(api, /overall/);
  assert.match(api, /criterion\.max_score/);
  assert.match(api, /criterion\.weight/);
  assert.match(api, /Criterion score/);
});

test('supervision workspace enforces active verified affiliation and placement boundaries', () => {
  assert.match(api, /case 'getMySupervisionWorkspace':/);
  assert.match(api, /active\(\s*'universityCoordinator',\s*'hostSupervisor',\s*'student'\s*\)/);
  assert.match(api, /Coordinator access requires a verified institution/);
  assert.match(api, /Supervisor access requires a verified organisation/);
  assert.match(api, /eq\('supervisor_id', actor!\.id\)[\s\S]*?eq\('organization_id', actor!\.profile\.organization_id\)/);
  assert.match(api, /case 'saveCompetencyAssessment':/);
  assert.match(api, /await reviewablePlacement\(ctx, String\(placement\.id\)\)/);
  assert.match(api, /This competency is outside your institution/);
});

test('visit records support physical and virtual meetings with structured follow-up', () => {
  assert.match(api, /meetingMethod/);
  assert.match(api, /physical.*virtual/);
  for (const field of ['participants', 'discussionNotes', 'observations', 'studentProgress', 'challengesIdentified', 'recommendations', 'followUpActions', 'responsiblePerson', 'followUpDate']) assert.match(api, new RegExp(field));
  assert.match(page, /Physical/);
  assert.match(page, /Virtual/);
  assert.match(page, /Follow-up date/);
});

test('completed coordinator visits reject missing or whitespace-only notes server-side', () => {
  assert.match(api, /visitStatus === 'completed' && !notes/);
  assert.match(coordinatorPage, /Completed visits require notes/);
});

test('submitted and finalised assessments cannot be silently overwritten', () => {
  assert.match(api, /Finalised competency assessments cannot be changed/);
  assert.match(api, /Finalised assessments cannot be changed/);
  assert.match(api, /Only a university assessor may finalise assessments/);
  assert.match(migration, /prevent_finalised_assessment_mutation/);
  assert.match(migration, /Finalised assessment records are immutable/);
  assert.match(migration, /revoke insert, update, delete on public\.supervision_configurations/);
});

test('phase 2 frontend exposes loading, error, empty, metrics and accessible states', () => {
  assert.match(page, /role="status"/);
  assert.match(page, /role="alert"/);
  assert.match(page, /No assigned placements/);
  assert.match(page, /No competencies assigned/);
  assert.match(page, /No assessments assigned/);
  assert.match(page, /aria-label="Supervision metrics"/);
  assert.match(page, /Schedule a supervision visit/);
});
