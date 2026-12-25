import { test, expect } from '@playwright/test';

function profile() {
  return {
    uid: 'admin-a11y-001',
    supabaseUid: 'admin-a11y-001',
    displayName: 'A11Y Test Admin',
    email: 'a11y-admin@example.test',
    role: 'platformAdmin',
    status: 'active',
    protectedAdmin: true,
  };
}

function dashboardData() {
  const empty = [];
  return {
    users: empty,
    internships: empty,
    applications: empty,
    placements: empty,
    logbookEntries: empty,
    events: empty,
    resources: empty,
    faqs: empty,
    news: empty,
    testimonials: empty,
    templates: empty,
    enquiries: empty,
    auditLogs: empty,
    organizations: empty,
    institutions: empty,
    placementRequests: empty,
    skills: empty,
    siteSettings: null,
    metrics: {},
  };
}

async function seedAdmin(context) {
  await context.addInitScript(() => {
    const now = Math.floor(Date.now() / 1000);
    localStorage.setItem('sb-127-auth-token', JSON.stringify({
      access_token: 'a11y-001-session',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: now + 3600,
      refresh_token: 'a11y-001-refresh',
      user: {
        id: 'admin-a11y-001',
        aud: 'authenticated',
        role: 'authenticated',
        email: 'a11y-admin@example.test',
        app_metadata: { provider: 'email', providers: ['email'] },
        user_metadata: {},
        created_at: new Date().toISOString(),
      },
    }));
  });
}

async function mockApi(context, { failInternships = false, paginatedReports = false } = {}) {
  let reportCalls = 0;
  await context.route('**/functions/v1/app-api', async (route) => {
    const body = route.request().postDataJSON() || {};
    const action = body.action || '';
    if (action === 'getPublicSiteSettings') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { settings: null } }) });
    if (action === 'getPublicSiteImages') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { images: {} } }) });
    if (action === 'getPublicInstitutions') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { records: [] } }) });
    if (action === 'getPublicInsights') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { totals: { placements: 0, slots: 0, regions: 0 }, byRegion: [], byDistrict: [], byDiscipline: [], byInstitution: [], trends: [] } }) });
    if (action === 'getPublicContent') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { records: [] } }) });
    if (action === 'getPublicInternshipListings' && failInternships) return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Test loading failure' }) });
    if (action === 'getPublicInternshipListings') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { records: [] } }) });
    if (action === 'whoAmI') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { user: { id: 'admin-a11y-001', email: 'a11y-admin@example.test' }, profile: profile() } }) });
    if (action === 'dashboard') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { data: dashboardData(), accounts: [] } }) });
    if (action === 'adminQueryRecords') {
      reportCalls += 1;
      const records = [{ id: `report-${reportCalls}`, displayName: `Report ${reportCalls}`, status: 'open', createdAt: new Date().toISOString() }];
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { records, nextCursor: paginatedReports && reportCalls === 1 ? '25' : null, scanned: records.length, total: 26, filteredTotal: 26, pageSize: 25, sortBy: 'created_at', sortDir: 'desc' } }) });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { records: [], applications: [], placements: [], entries: [], visits: [], assessments: [] } }) });
  });
}

test('A11Y-001 removes the route loading status after initial loading completes', async ({ page, context }) => {
  await mockApi(context);
  await page.goto('/');
  await expect(page.locator('main#main')).toBeVisible();
  await expect(page.locator('.route-transition[role="status"]')).toHaveCount(0);
  await expect(page.getByRole('status', { name: 'Loading next page' })).toHaveCount(0);
  await expect(page.getByText('Loading next page…')).toHaveCount(0);
  await expect(page.locator('body').ariaSnapshot()).resolves.not.toContain('Loading next page');
});

test('A11Y-001 exposes the route status during navigation and removes it after completion', async ({ page, context }) => {
  await mockApi(context);
  await page.goto('/');
  const navigation = page.locator('footer').getByRole('link', { name: 'Browse placements', exact: true });
  await navigation.click();
  await expect(page).toHaveURL(/\/internships$/);
  await expect(page.locator('main#main')).toBeVisible();
  await expect(page.locator('.route-chunk-loading[role="status"]')).toHaveCount(0);
  await expect(page.getByText('Loading page…')).toHaveCount(0);
  await expect(page.locator('body').ariaSnapshot()).resolves.not.toContain('Loading page');
});

test('A11Y-001 keeps pagination loading feedback scoped to the active operation', async ({ page, context }) => {
  await seedAdmin(context);
  await mockApi(context, { paginatedReports: true });
  await page.goto('/admin?section=reports');
  await expect(page.getByRole('heading', { name: 'Keep the network moving.' })).toBeVisible();
  await page.getByRole('button', { name: 'Run report' }).click();
  await expect(page.getByRole('button', { name: 'Next page' })).toBeEnabled();
  const routeStatus = page.getByRole('status', { name: 'Loading next page' });
  await expect(routeStatus).toHaveCount(0);
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByRole('button', { name: 'Previous page' })).toBeEnabled();
  await expect(routeStatus).toHaveCount(0);
  await expect(page.getByText('Loading next page…')).toHaveCount(0);
});

test('A11Y-001 removes route loading feedback when the destination reports an error', async ({ page, context }) => {
  await mockApi(context, { failInternships: true });
  await page.goto('/internships');
  await expect(page.getByRole('alert')).toContainText('Published internships could not be loaded');
  await expect(page.locator('.route-transition[role="status"]')).toHaveCount(0);
  await expect(page.getByText('Loading next page…')).toHaveCount(0);
  await expect(page.locator('body').ariaSnapshot()).resolves.not.toContain('Loading next page');
});
