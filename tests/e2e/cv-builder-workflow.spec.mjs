import { test, expect } from '@playwright/test';

const studentId = '11111111-1111-4111-8111-111111111111';
const firstCvId = '22222222-2222-4222-8222-222222222222';
const copiedCvId = '33333333-3333-4333-8333-333333333333';
const updatedAt = '2026-12-18T08:00:00.000Z';

async function seedSession(context, role = 'student', status = 'active') {
  await context.addInitScript(({ accountRole, accountStatus }) => {
    const now = Math.floor(Date.now() / 1000);
    localStorage.setItem('sb-127-auth-token', JSON.stringify({
      access_token: 'e2e-session-token', token_type: 'bearer', expires_in: 3600, expires_at: now + 3600,
      refresh_token: 'e2e-refresh-token', user: {
        id: accountRole === 'student' ? '11111111-1111-4111-8111-111111111111' : `test-${accountRole}`,
        aud: 'authenticated', role: 'authenticated', email: `${accountRole}@example.test`,
        app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {}, created_at: new Date().toISOString(),
      },
    }));
    localStorage.setItem('e2e-account-status', accountStatus);
  }, { accountRole: role, accountStatus: status });
}

function profile(role = 'student', status = 'active') {
  return {
    uid: studentId, supabaseUid: studentId, displayName: 'Test Student', email: 'student@example.test', phone: '+256700000000',
    town: 'Kampala', region: 'Central', course: 'Software Engineering', studyYear: 'Year 3', graduationYear: '2027',
    skillsAndInterests: 'Research, Writing', biography: 'Student profile summary.', role, status,
  };
}

function starterContent() {
  return {
    personalDetails: { fullName: 'Test Student', email: 'student@example.test', phone: '+256700000000', town: 'Kampala', region: 'Central', linkedinUrl: '', portfolioUrl: '', githubUrl: '' },
    professionalProfile: { summary: 'Student profile summary.', targetRole: '' },
    education: [{ id: 'education-1', institution: '', qualification: 'Software Engineering', fieldOfStudy: 'Software Engineering', studyYear: 'Year 3', graduationYear: '2027', details: '' }],
    workExperience: [], skills: ['Research', 'Writing'], projects: [], certifications: [], references: [],
  };
}

async function mockCvApi(context, { role = 'student', status = 'active' } = {}) {
  const calls = [];
  const documents = [];
  await context.route('**/functions/v1/app-api', async (route) => {
    const body = route.request().postDataJSON() || {};
    calls.push(body);
    let data = {};
    if (body.action === 'whoAmI') data = { user: { id: studentId, email: 'student@example.test' }, profile: profile(role, status) };
    if (body.action === 'getMyCvDocuments') data = { documents: documents.map(({ content, ...summary }) => summary) };
    if (body.action === 'createMyCvDocument') {
      const document = { id: firstCvId, title: body.title, status: 'draft', createdAt: updatedAt, updatedAt, content: starterContent() };
      documents.unshift(document);
      data = { document: (({ content, ...summary }) => summary)(document) };
    }
    if (body.action === 'getMyCvDocument') {
      const document = documents.find((item) => item.id === body.cvId);
      if (!document) return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'This CV document is not available.' }) });
      data = { document };
    }
    if (body.action === 'renameMyCvDocument') {
      const document = documents.find((item) => item.id === body.cvId);
      document.title = body.title;
      document.updatedAt = '2026-12-18T08:10:00.000Z';
      const { content, ...summary } = document;
      data = { document: summary };
    }
    if (body.action === 'duplicateMyCvDocument') {
      const source = documents.find((item) => item.id === body.cvId);
      const document = { ...structuredClone(source), id: copiedCvId, title: `${source.title} (copy)`, status: 'draft', createdAt: '2026-12-18T08:15:00.000Z', updatedAt: '2026-12-18T08:15:00.000Z' };
      documents.unshift(document);
      const { content, ...summary } = document;
      data = { document: summary };
    }
    if (body.action === 'deleteMyCvDocument') {
      const index = documents.findIndex((item) => item.id === body.cvId);
      if (index >= 0) documents.splice(index, 1);
      data = { deleted: true };
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
  });
  return { calls, documents };
}

test('active student can create, open, rename, duplicate, and confirm deletion of private CVs', async ({ page, context }) => {
  await seedSession(context);
  const { calls, documents } = await mockCvApi(context);
  await page.goto('/cv');
  await expect(page.getByRole('heading', { name: 'CV Builder' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Start with your first CV' })).toBeVisible();
  await page.getByRole('button', { name: 'Create your first CV' }).click();
  await page.getByLabel('CV name').fill('Software Engineering CV');
  await page.getByRole('button', { name: 'Save and open CV' }).click();
  await expect(page).toHaveURL(`/cv/${firstCvId}`);
  await expect(page.getByRole('heading', { name: 'Software Engineering CV' })).toBeVisible();
  await expect(page.getByText('Test Student', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible();

  await page.getByRole('link', { name: 'My CVs' }).click();
  const originalCard = page.locator('.cv-document-card').filter({ hasText: 'Software Engineering CV' });
  await expect(originalCard).toContainText('Draft');
  await expect(originalCard).toContainText('Last updated');
  await originalCard.getByRole('button', { name: 'Rename' }).click();
  await page.getByLabel('CV name').fill('Software Engineering Internship CV');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByRole('heading', { name: 'Software Engineering Internship CV' })).toBeVisible();
  await page.getByRole('button', { name: 'Duplicate' }).click();
  await expect(page.getByRole('heading', { name: 'Software Engineering Internship CV (copy)' })).toBeVisible();
  expect(documents).toHaveLength(2);

  const copyCard = page.locator('.cv-document-card').filter({ hasText: 'Software Engineering Internship CV (copy)' });
  let confirmationText = '';
  page.once('dialog', async (dialog) => { confirmationText = dialog.message(); await dialog.dismiss(); });
  await copyCard.getByRole('button', { name: 'Delete' }).click();
  expect(confirmationText).toContain('permanently removed');
  expect(documents).toHaveLength(2);
  page.once('dialog', async (dialog) => { await dialog.accept(); });
  await copyCard.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('heading', { name: 'Software Engineering Internship CV (copy)' })).toHaveCount(0);
  expect(documents).toHaveLength(1);
  expect(documents[0].title).toBe('Software Engineering Internship CV');
  expect(calls.map((call) => call.action)).toEqual(expect.arrayContaining([
    'whoAmI', 'getMyCvDocuments', 'createMyCvDocument', 'getMyCvDocument', 'renameMyCvDocument', 'duplicateMyCvDocument', 'deleteMyCvDocument',
  ]));
  expect(calls.find((call) => call.action === 'createMyCvDocument')).not.toHaveProperty('studentId');
});

test('non-student and pending student accounts cannot load the CV document API', async ({ page, context }) => {
  await seedSession(context, 'hostSupervisor');
  const host = await mockCvApi(context, { role: 'hostSupervisor' });
  await page.goto('/cv');
  await expect(page.getByRole('heading', { name: 'Student access required' })).toBeVisible();
  expect(host.calls.map((call) => call.action)).not.toContain('getMyCvDocuments');

  await context.clearCookies();
  await context.addInitScript(() => { localStorage.clear(); });
  await seedSession(context, 'student', 'pending');
  const pending = await mockCvApi(context, { status: 'pending' });
  await page.goto('/cv');
  await expect(page.getByRole('heading', { name: 'CV workspace unavailable' })).toBeVisible();
  expect(pending.calls.map((call) => call.action)).not.toContain('getMyCvDocuments');
});
