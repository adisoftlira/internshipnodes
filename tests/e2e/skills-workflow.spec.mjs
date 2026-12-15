import { test, expect } from '@playwright/test';

const studentId = '11111111-1111-4111-8111-111111111111';
const placementId = '22222222-2222-4222-8222-222222222222';
const skillId = '33333333-3333-4333-8333-333333333333';

async function seedRole(context, role) {
  await context.addInitScript((accountRole) => {
    const now = Math.floor(Date.now() / 1000);
    localStorage.setItem('sb-127-auth-token', JSON.stringify({
      access_token: 'e2e-session-token', token_type: 'bearer', expires_in: 3600, expires_at: now + 3600,
      refresh_token: 'e2e-refresh-token', user: { id: accountRole === 'student' ? 'user-student' : 'user-hostSupervisor', aud: 'authenticated', role: 'authenticated', email: `${accountRole}@example.test`, app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {}, created_at: new Date().toISOString() },
    }));
  }, role);
}

function studentProfile() {
  return { uid: 'user-student', supabaseUid: 'user-student', displayName: 'Test Student', email: 'student@example.test', role: 'student', status: 'active' };
}

function hostProfile() {
  return { uid: 'user-hostSupervisor', supabaseUid: 'user-hostSupervisor', displayName: 'Test Supervisor', email: 'hostSupervisor@example.test', role: 'hostSupervisor', status: 'active', organizationId: 'org-1', organizationName: 'Test Host' };
}

test('student can add a described skill, link evidence, and submit it for assigned-placement assessment', async ({ page, context }) => {
  await seedRole(context, 'student');
  let records = [];
  const calls = [];
  await context.route('**/functions/v1/app-api', async (route) => {
    const body = route.request().postDataJSON() || {};
    const action = body.action || '';
    calls.push({ action, payload: body });
    let data = {};
    if (action === 'whoAmI') data = { user: { id: 'user-student', email: 'student@example.test' }, profile: studentProfile() };
    if (action === 'getMySkills') data = { records: [...records], placements: [{ id: placementId, title: 'Clinical data placement' }] };
    if (action === 'saveMySkill') {
      const record = { id: skillId, name: body.name, category: body.category, description: body.description, evidenceUrl: body.evidenceUrl || null, practicePercent: body.practicePercent, status: 'selfReported', endorsements: [] };
      records = [record, ...records.filter((item) => item.id !== skillId)];
      data = { skill: record };
    }
    if (action === 'submitMySkill') {
      records = records.map((item) => item.id === body.skillUid ? { ...item, status: 'submittedForAssessment' } : item);
      data = { skill: { id: body.skillUid, status: 'submittedForAssessment' } };
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
  });

  await page.goto('/skills');
  await expect(page.getByRole('heading', { name: 'Skills portfolio' })).toBeVisible();
  await page.getByLabel('Skill name').fill('Data analysis');
  await page.getByLabel('Category').fill('Technical skills');
  await page.getByLabel('How have you applied or practised this skill?').fill('Created a quality-check report for placement records.');
  await page.getByLabel('Project or internship activity link (optional · HTTPS)').fill('https://example.test/project');
  await page.getByLabel('Your self-reported proficiency').fill('65');
  await page.getByRole('button', { name: 'Add skill to portfolio' }).click();
  await expect(page.getByRole('heading', { name: 'Data analysis' })).toBeVisible();
  await expect(page.getByText('Self-reported', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('How have you applied or practised this skill?').fill('Updated the report after supervisor feedback.');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Updated the report after supervisor feedback.')).toBeVisible();
  await page.getByRole('combobox', { name: 'Placement for Data analysis' }).selectOption(placementId);
  await page.getByRole('button', { name: 'Submit for assessment' }).click();
  await expect(page.getByText('Submitted for assessment')).toBeVisible();
  expect(calls.some(({ action }) => action === 'saveMySkill')).toBe(true);
  expect(calls.some(({ action, payload }) => action === 'submitMySkill' && payload.placementId === placementId)).toBe(true);
});

test('student can remove a self-reported skill only after confirming the action', async ({ page, context }) => {
  await seedRole(context, 'student');
  let records = [{ id: skillId, name: 'Team communication', category: 'Communication', description: '', evidenceUrl: null, practicePercent: 25, status: 'selfReported', reviewFeedback: null, endorsements: [] }];
  const calls = [];
  await context.route('**/functions/v1/app-api', async (route) => {
    const body = route.request().postDataJSON() || {};
    const action = body.action || '';
    calls.push({ action, payload: body });
    let data = {};
    if (action === 'whoAmI') data = { user: { id: 'user-student', email: 'student@example.test' }, profile: studentProfile() };
    if (action === 'getMySkills') data = { records: [...records], placements: [] };
    if (action === 'deleteMySkill') { records = []; data = { id: skillId, removed: true }; }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
  });

  await page.goto('/skills');
  await expect(page.getByRole('heading', { name: 'Team communication' })).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByRole('heading', { name: 'Your portfolio is ready to grow' })).toBeVisible();
  expect(calls.some(({ action, payload }) => action === 'deleteMySkill' && payload.skillUid === skillId)).toBe(true);
});


test('host can endorse only the assigned placement skill with an observation note', async ({ page, context }) => {
  await seedRole(context, 'hostSupervisor');
  let status = 'submittedForAssessment';
  const calls = [];
  await context.route('**/functions/v1/app-api', async (route) => {
    const body = route.request().postDataJSON() || {};
    const action = body.action || '';
    calls.push({ action, payload: body });
    let data = { records: [] };
    if (action === 'whoAmI') data = { user: { id: 'user-hostSupervisor', email: 'host@example.test' }, profile: hostProfile() };
    if (action === 'getMyLogbookWorkspace') data = { role: 'hostSupervisor', affiliation: { id: 'org-1', name: 'Test Host', status: 'verified', town: 'Kampala', region: 'Central', contactEmail: 'host@example.test' }, placements: [{ id: placementId, studentUid: studentId, studentName: 'Assigned Student', studentCourse: 'Public Health', supervisorUid: 'user-hostSupervisor', status: 'active', internshipTitle: 'Community data placement', startDate: '2026-01-01', endDate: '2026-06-01' }], entries: [] };
    if (action === 'getMyOrganizationProfile') data = { organization: { id: 'org-1', name: 'Test Host', status: 'verified', type: 'Health services', town: 'Kampala', region: 'Central', contactEmail: 'host@example.test' } };
    if (action === 'getMyPlacementRequests') data = { records: [] };
    if (action === 'getMySkillWorkspace') data = { records: status === 'submittedForAssessment' ? [{ studentUid: studentId, studentName: 'Assigned Student', placementId, placementTitle: 'Community data placement', skillId, name: 'Data analysis', category: 'Technical skills', description: 'Built a placement reporting sheet.', evidenceUrl: 'https://example.test/report', status, practicePercent: 65, endorsedForPlacement: false }] : [] };
    if (action === 'getMyPublishedListings') data = { listings: [] };
    if (action === 'getMySupportConversations') data = { conversations: [] };
    if (action === 'getMyPlacementChangeRequests') data = { records: [] };
    if (action === 'reviewStudentSkill') { status = body.status; data = { id: skillId, status }; }
    if (action === 'createSkillEndorsement') { status = 'endorsed'; data = { id: skillId, status, endorsementId: '55555555-5555-4555-8555-555555555555' }; }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
  });

  await page.goto('/organization');
  await expect(page.getByRole('heading', { name: 'Skill assessments' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Assigned Student', exact: true })).toBeVisible();
  await page.getByLabel('Feedback / observation note').fill('Reviewed the reporting sheet during the assigned placement.');
  await page.getByRole('button', { name: 'Endorse observed skill' }).click();
  await expect(page.getByRole('heading', { name: 'No skills awaiting assessment' })).toBeVisible();
  expect(calls.some(({ action, payload }) => action === 'createSkillEndorsement' && payload.placementId === placementId && payload.skillId === skillId && payload.studentUid === studentId && payload.note.includes('assigned placement'))).toBe(true);
});
