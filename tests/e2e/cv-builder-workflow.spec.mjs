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
    personalDetails: { fullName: 'Test Student', email: 'student@example.test', phone: '+256700000000', town: 'Kampala', region: 'Central', linkedinUrl: '', portfolioUrl: '', githubUrl: '', otherLinks: [] },
    professionalProfile: { summary: 'Student profile summary.', targetRole: '' },
    education: [{ id: 'education-1', institution: '', qualification: 'Software Engineering', fieldOfStudy: 'Software Engineering', studyYear: 'Year 3', graduationYear: '2027', details: '' }],
    workExperience: [], skills: ['Research', 'Writing'], projects: [], certifications: [], references: [], referencesAvailableOnRequest: false,
  };
}

function emptyContent() {
  return {
    personalDetails: { fullName: '', email: '', phone: '', town: '', region: '', linkedinUrl: '', portfolioUrl: '', githubUrl: '', otherLinks: [] },
    professionalProfile: { summary: '', targetRole: '' }, education: [], workExperience: [], skills: [], projects: [], certifications: [], references: [], referencesAvailableOnRequest: false,
  };
}

async function mockCvApi(context, { role = 'student', status = 'active', saveDelayMs = 0, failSaveCount = 0 } = {}) {
  const calls = [];
  const documents = [];
  let updateNumber = 0;
  let remainingSaveFailures = failSaveCount;
  let activeSaves = 0;
  let maxConcurrentSaves = 0;
  await context.route('**/functions/v1/app-api', async (route) => {
    const body = route.request().postDataJSON() || {};
    calls.push(body);
    let data = {};
    if (body.action === 'whoAmI') data = { user: { id: studentId, email: 'student@example.test' }, profile: profile(role, status) };
    if (body.action === 'getMyCvDocuments') data = { documents: documents.map(({ content, ...summary }) => summary) };
    if (body.action === 'createMyCvDocument') {
      const content = body.includeProfileDetails === false ? emptyContent() : starterContent();
      const document = { id: firstCvId, title: body.title, status: 'draft', createdAt: updatedAt, updatedAt, content };
      documents.unshift(document);
      data = { document: (({ content: ignoredContent, ...summary }) => summary)(document) };
    }
    if (body.action === 'getMyCvDocument') {
      const document = documents.find((item) => item.id === body.cvId);
      if (!document) return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'This CV document is not available.' }) });
      data = { document };
    }
    if (body.action === 'updateMyCvDocumentContent') {
      const document = documents.find((item) => item.id === body.cvId);
      if (!document) return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'This CV document is not available.' }) });
      activeSaves += 1;
      maxConcurrentSaves = Math.max(maxConcurrentSaves, activeSaves);
      if (saveDelayMs) await new Promise((resolve) => setTimeout(resolve, saveDelayMs));
      if (remainingSaveFailures > 0) {
        remainingSaveFailures -= 1;
        activeSaves -= 1;
        return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Temporary save failure.' }) });
      }
      document.content = structuredClone(body.content);
      updateNumber += 1;
      document.updatedAt = new Date(Date.parse(updatedAt) + updateNumber * 60_000).toISOString();
      data = { document };
      activeSaves -= 1;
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
  return { calls, documents, getMaxConcurrentSaves: () => maxConcurrentSaves };
}

async function createFirstCv(page, title = 'Software Engineering CV') {
  await page.goto('/cv');
  await expect(page.getByRole('heading', { name: 'CV Builder' })).toBeVisible();
  await page.getByRole('button', { name: 'Create your first CV' }).click();
  await page.getByLabel('CV name').fill(title);
  await page.getByRole('button', { name: 'Save and open CV' }).click();
  await expect(page).toHaveURL(`/cv/${firstCvId}`);
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
}

test('active student can create, open, rename, duplicate, and confirm deletion of private CVs', async ({ page, context }) => {
  await seedSession(context);
  const { calls, documents } = await mockCvApi(context);
  await page.goto('/cv');
  await expect(page.getByRole('heading', { name: 'CV Builder' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Start with your first CV' })).toBeVisible();
  await page.getByRole('button', { name: 'Create your first CV' }).click();
  await expect(page.getByLabel('Copy available details from my profile')).toBeChecked();
  await page.getByLabel('CV name').fill('Software Engineering CV');
  await page.getByRole('button', { name: 'Save and open CV' }).click();
  await expect(page).toHaveURL(`/cv/${firstCvId}`);
  await expect(page.getByRole('heading', { name: 'Software Engineering CV' })).toBeVisible();
  await expect(page.locator('main#main').getByText('Test Student', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Projects/ })).toBeVisible();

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

test('CV editor validates entries, manages repeatable sections, previews live, and persists a partial student CV', async ({ page, context }) => {
  await seedSession(context);
  const { calls, documents } = await mockCvApi(context);
  await createFirstCv(page);

  const email = page.getByLabel('Professional email');
  await email.fill('not-an-email');
  await expect(page.getByText(/Enter a valid email address/)).toBeVisible();
  await email.fill('amina@example.test');
  await expect(page.getByText(/Enter a valid email address/)).toHaveCount(0);

  await page.getByRole('button', { name: /Education/ }).click();
  const educationEntries = page.getByTestId('cv-education-entry');
  await expect(educationEntries).toHaveCount(1);
  await page.getByRole('button', { name: 'Add education' }).click();
  await expect(educationEntries).toHaveCount(2);
  await educationEntries.nth(1).getByLabel('Institution').fill('Makerere University');
  await educationEntries.nth(1).getByLabel('Qualification').fill('Bachelor of Science');
  await educationEntries.nth(1).getByRole('button', { name: 'Move education record 2 up' }).click();
  await expect(educationEntries.first().getByLabel('Institution')).toHaveValue('Makerere University');

  await page.getByRole('button', { name: /Work experience/ }).click();
  await expect(page.getByText(/fine for students and fresh graduates/)).toBeVisible();
  await page.getByRole('button', { name: 'Add experience' }).click();
  const workEntry = page.getByTestId('cv-experience-entry').first();
  await workEntry.getByLabel('Employer or organisation').fill('Community Health Initiative');
  await workEntry.getByLabel('Position').fill('Current Research Assistant');
  await workEntry.getByLabel('I currently work here').check();
  await expect(workEntry.getByLabel('End date')).toHaveCount(0);

  await page.getByRole('button', { name: /Skills/ }).click();
  await page.getByRole('button', { name: 'Add skill' }).first().click();
  await page.getByRole('textbox', { name: /Technical skills item/ }).fill('Data analysis');
  await page.getByRole('button', { name: 'Add skill' }).first().click();
  await page.getByRole('textbox', { name: /Technical skills item/ }).nth(1).fill('Research with R');
  await page.getByRole('button', { name: 'Move Technical skills item up' }).last().click();

  await page.getByRole('button', { name: /Projects/ }).click();
  await page.getByRole('button', { name: 'Add project' }).click();
  const projectEntry = page.getByTestId('cv-project-entry').first();
  await projectEntry.getByLabel('Project name').fill('Accessible Health Data');
  await projectEntry.getByLabel('Your role').fill('Developer');
  await projectEntry.getByLabel('Project link').fill('javascript:alert(1)');
  await expect(page.locator('.cv-preview-paper').getByRole('link', { name: 'Project link' })).toHaveCount(0);
  await projectEntry.getByLabel('Project link').fill('https://example.test/health-data');
  await expect(page.locator('.cv-preview-paper').getByText('Accessible Health Data')).toBeVisible();

  await page.getByRole('button', { name: /Personal information/ }).click();
  await page.getByRole('button', { name: 'Add a link' }).click();
  const personalLink = page.getByTestId('cv-link-entry').last();
  await personalLink.getByLabel('URL').fill('https://example.test/profile');
  await expect(page.locator('.cv-preview-paper').getByRole('link', { name: 'https://example.test/profile' })).toHaveCount(0);

  await page.getByRole('button', { name: /Certifications/ }).click();
  await page.getByRole('button', { name: 'Add certification' }).click();
  await page.getByTestId('cv-certification-entry').first().getByLabel('Certification name').fill('First Aid Certificate');

  await page.getByRole('button', { name: /References/ }).click();
  await page.getByLabel('References available upon request').check();
  await page.getByRole('button', { name: 'Preview CV' }).click();
  const preview = page.getByRole('article', { name: 'Live CV preview' });
  await expect(preview.getByText('Test Student', { exact: true })).toBeVisible();
  await expect(preview.getByRole('heading', { name: 'Education' })).toBeVisible();
  await expect(preview.getByRole('heading', { name: 'Work experience' })).toBeVisible();
  await expect(preview.getByRole('heading', { name: 'Projects' })).toBeVisible();
  await expect(preview.getByRole('heading', { name: 'Certifications' })).toBeVisible();
  await expect(preview.getByRole('heading', { name: 'References' })).toBeVisible();
  await expect(preview.getByText('References available upon request.')).toBeVisible();

  await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible({ timeout: 10_000 });
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PDF' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.pdf$/);
  const pdfBytes = await (await import('node:fs/promises')).readFile(await download.path());
  expect(pdfBytes.subarray(0, 5).toString()).toBe('%PDF-');
  expect(pdfBytes.subarray(-20).toString()).toContain('%%EOF');
  const docxDownloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download DOCX' }).click();
  const docxDownload = await docxDownloadPromise;
  expect(docxDownload.suggestedFilename()).toMatch(/\.docx$/);
  const docxBytes = await (await import('node:fs/promises')).readFile(await docxDownload.path());
  expect(docxBytes.subarray(0, 4).toString()).toBe('PK\u0003\u0004');
  expect(calls.some((call) => call.action === 'updateMyCvDocumentContent')).toBe(true);
  expect(documents[0].content.personalDetails.email).toBe('amina@example.test');
  expect(documents[0].content.education).toHaveLength(2);
  expect(documents[0].content.workExperience[0].isCurrent).toBe(true);
  expect(documents[0].content.skills.filter((skill) => skill.category === 'technical').map((skill) => skill.name)).toEqual(['Research with R', 'Data analysis']);
  expect(documents[0].content.projects[0].name).toBe('Accessible Health Data');
  expect(documents[0].content.referencesAvailableOnRequest).toBe(true);

  await page.reload();
  await expect(page.getByLabel('Professional email')).toHaveValue('amina@example.test');
  await expect(page.getByRole('button', { name: /Education.*2 added/ })).toBeVisible();
  await page.getByRole('button', { name: /Projects/ }).click();
  await expect(page.getByLabel('Project name')).toHaveValue('Accessible Health Data');
});

test('profile details can be omitted and autosaves serialize in-flight writes without losing the latest edit', async ({ page, context }) => {
  await seedSession(context);
  const { calls, documents, getMaxConcurrentSaves } = await mockCvApi(context, { saveDelayMs: 850 });
  await page.goto('/cv');
  await page.getByRole('button', { name: 'Create your first CV' }).click();
  await page.getByLabel('CV name').fill('Blank CV');
  await page.getByLabel('Copy available details from my profile').uncheck();
  await page.getByRole('button', { name: 'Save and open CV' }).click();
  await expect(page).toHaveURL(`/cv/${firstCvId}`);
  await expect(page.getByLabel('Full name')).toHaveValue('');
  expect(calls.find((call) => call.action === 'createMyCvDocument')).toMatchObject({ includeProfileDetails: false });

  await page.getByLabel('Full name').fill('Amina Maliam');
  await expect.poll(() => calls.filter((call) => call.action === 'updateMyCvDocumentContent').length).toBe(1);
  await page.getByLabel('Phone number').fill('+256 701 234 567');
  await expect.poll(() => calls.filter((call) => call.action === 'updateMyCvDocumentContent').length).toBe(2, { timeout: 8_000 });
  await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible({ timeout: 8_000 });
  expect(getMaxConcurrentSaves()).toBe(1);
  expect(documents[0].content.personalDetails.fullName).toBe('Amina Maliam');
  expect(documents[0].content.personalDetails.phone).toBe('+256 701 234 567');
});

test('a failed save keeps the private draft across workspace navigation and retries when reopened', async ({ page, context }) => {
  await seedSession(context);
  const { calls, documents } = await mockCvApi(context, { failSaveCount: 1 });
  await createFirstCv(page);
  await page.getByLabel('Full name').fill('Recovered Student');
  await expect(page.getByRole('status').filter({ hasText: 'Save failed' })).toBeVisible({ timeout: 10_000 });
  const draftValue = await page.evaluate((id) => sessionStorage.getItem(`internshipnodes:cv-editor:draft:${id}`), firstCvId);
  expect(JSON.parse(draftValue).personalDetails.fullName).toBe('Recovered Student');

  await page.getByRole('link', { name: 'My CVs' }).click();
  const card = page.locator('.cv-document-card').filter({ hasText: 'Software Engineering CV' });
  await card.getByRole('link', { name: 'Open CV' }).click();
  await expect(page).toHaveURL(`/cv/${firstCvId}`);
  await expect(page.getByLabel('Full name')).toHaveValue('Recovered Student');
  await expect.poll(() => calls.filter((call) => call.action === 'updateMyCvDocumentContent').length).toBe(2, { timeout: 10_000 });
  await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible({ timeout: 10_000 });
  expect(documents[0].content.personalDetails.fullName).toBe('Recovered Student');
  expect(await page.evaluate((id) => sessionStorage.getItem(`internshipnodes:cv-editor:draft:${id}`), firstCvId)).toBeNull();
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
