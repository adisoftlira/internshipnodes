import { test, expect } from '@playwright/test';

const roleProfile = (role) => ({
  uid: `user-${role}`,
  supabaseUid: `user-${role}`,
  displayName: `Test ${role}`,
  email: `${role}@example.test`,
  role,
  status: 'active',
  protectedAdmin: role === 'platformAdmin',
  organizationId: role === 'hostSupervisor' ? 'org-1' : undefined,
  organizationName: role === 'hostSupervisor' ? 'Test Host' : undefined,
  institutionId: ['universityCoordinator', 'institutionAdmin'].includes(role) ? 'institution-1' : undefined,
  institutionName: role === 'universityCoordinator' ? 'Test University' : undefined,
});

async function seedSession(context, role) {
  await context.addInitScript((accountRole) => {
    const now = Math.floor(Date.now() / 1000);
    const userId = `user-${accountRole}`;
    localStorage.setItem('sb-127-auth-token', JSON.stringify({
      access_token: 'e2e-session-token',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: now + 3600,
      refresh_token: 'e2e-refresh-token',
      user: {
        id: userId,
        aud: 'authenticated',
        role: 'authenticated',
        email: `${accountRole}@example.test`,
        app_metadata: { provider: 'email', providers: ['email'] },
        user_metadata: {},
        created_at: new Date().toISOString(),
      },
    }));
  }, role);
}

async function mockBackend(context, { role = null, failFirst = {}, publicImages = {}, publicOrganizations = [], publicInstitutions = [] } = {}) {
  const calls = [];
  const counts = new Map();
  const profile = role ? roleProfile(role) : null;
  await context.route('**/functions/v1/app-api', async (route) => {
    const body = route.request().postDataJSON() || {};
    const action = body.action || '';
    calls.push(action);
    const count = (counts.get(action) || 0) + 1;
    counts.set(action, count);
    if ((failFirst[action] || []).includes(count)) {
      await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Temporary test outage' }) });
      return;
    }
    let data = { records: [], applications: [], placements: [], entries: [], visits: [], assessments: [] };
    if (action === 'getPublicSiteSettings') data = { settings: null };
    if (action === 'getPublicInstitutions') data = { records: publicInstitutions };
    if (action === 'getPublicOrganizations') {
      const query = String(body.q || '').toLocaleLowerCase();
      data = { records: publicOrganizations.filter((item) => `${item.name} ${item.industry || item.type || ''} ${item.town || ''} ${item.region || ''}`.toLocaleLowerCase().includes(query)) };
    }
    if (action === 'getPublicInternshipListings') data = { records: [] };
    if (action === 'getPublicStudentDirectory') data = { records: [] };
    if (action === 'getPublicInsights') data = { totals: { placements: 0, slots: 0, regions: 0 }, byRegion: [], byDistrict: [], byDiscipline: [], byInstitution: [], trends: [] };
    if (action === 'getPublicContent') data = { records: [] };
    if (action === 'getPublicSiteImages') data = { images: publicImages };
    if (action === 'getPublicInternshipDetail') data = { record: { id: body.id || 'demo', title: 'Test placement', host: 'Test host', role: 'Trainee', town: 'Kampala', district: 'Kampala', region: 'Central', discipline: 'ICT', institution: 'Test University', slots: 3, applicationDeadline: null } };
    if (action === 'getPublicInstitutionDetail') data = { institution: publicInstitutions.find((item) => item.id === body.id) || { id: body.id, name: 'Test Institution', town: 'Kampala', region: 'Central', placementCount: 0 }, listings: [] };
    if (action === 'getPublicOrganizationDetail') data = { organization: publicOrganizations.find((item) => item.id === body.id) || { id: body.id, name: 'Test Organisation', town: 'Kampala', region: 'Central', placementCount: 0 }, listings: [] };
    if (action === 'whoAmI' && profile) data = { user: { id: profile.uid, email: profile.email }, profile };
    if (action === 'getMyDashboard') data = { applications: [], placements: [] };
    if (action === 'getMyLogbookWorkspace') data = { role: role || '', placements: [], entries: [], affiliation: role === 'hostSupervisor' ? { id: 'org-1', name: 'Test Host', status: 'verified' } : null };
    if (action === 'getMyPlacementRequests' || action === 'getMySkillWorkspace') data = { records: [] };
    if (action === 'getMyCoordinatorWorkspace') data = { institution: { id: 'institution-1', name: 'Test University', town: 'Kampala', region: 'Central', contactEmail: 'office@example.test', status: 'verified' }, placements: [], nextCursor: null, hasMore: false, scanned: 0, filters: { status: '', course: '', overdue: 'any', from: '', to: '' }, limits: { placementPageSize: 20, placementScanSize: 100, logbookSummaryEntries: 20, skillsSummary: 10, endorsementsPerSkill: 10 } };
    if (action === 'getMyCoordinatorVisits') data = { visits: [], nextCursor: null, hasMore: false, scanned: 0, limit: 20 };
    if (action === 'getMyAssessments') data = { records: [] };
    if (action === 'getMyNotifications') data = { records: [] };
    if (action === 'getMyProfile') data = { profile };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
  });
  return { calls, counts };
}

async function assertRoutesRender(page, context, paths) {
  await mockBackend(context);
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const path of paths) {
    await page.goto(path, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('main.site-main')).toBeVisible();
    await expect(page.locator('main.site-main')).toContainText(/\S/);
    expect(new URL(page.url()).pathname).toBe(path);
  }
  expect(pageErrors, `unexpected runtime errors: ${pageErrors.join('; ')}`).toEqual([]);
}

test('public information routes render without runtime exceptions', async ({ page, context }) => {
  await assertRoutesRender(page, context, [
    '/', '/about', '/contact', '/terms', '/privacy', '/events', '/resources',
  ]);
});

test('public placement and directory routes render without runtime exceptions', async ({ page, context }) => {
  await assertRoutesRender(page, context, [
    '/internships', '/internships/demo', '/deadlines', '/institutions', '/students', '/insights',
  ]);
});

test('public organisation and institution directories search records, show verification badges, and handle empty results', async ({ page, context }) => {
  const institutions = [
    { id: 'institution-1', name: 'Mbarara Learning Institute', verified: true, town: 'Mbarara', region: 'Western', placementCount: 2 },
    { id: 'institution-2', name: 'Kampala College', verified: false, town: 'Kampala', region: 'Central', placementCount: 0 },
  ];
  const organizations = [
    { id: 'org-1', name: 'Blue River Host', verified: true, industry: 'Technology', town: 'Kampala', region: 'Central', placementCount: 1 },
    { id: 'org-2', name: 'Green Field Works', verified: false, industry: 'Agriculture', town: 'Gulu', region: 'Northern', placementCount: 0 },
  ];
  await mockBackend(context, { publicInstitutions: institutions, publicOrganizations: organizations });
  await page.goto('/institutions');
  await expect(page.getByRole('heading', { name: 'Mbarara Learning Institute' })).toBeVisible();
  await expect(page.locator('.verified-badge--institution')).toHaveCount(1);
  await expect(page.locator('.verified-badge--institution').first()).toHaveAttribute('aria-label', /Verified educational institution/);
  await page.getByRole('searchbox', { name: 'Search institutions' }).fill('Mbarara');
  await expect(page.getByRole('heading', { name: 'Kampala College' })).toHaveCount(0);
  await page.getByRole('link', { name: 'View institution' }).click();
  await expect(page).toHaveURL(/\/institutions\/institution-1$/);
  await expect(page.getByRole('heading', { name: 'Mbarara Learning Institute' })).toBeVisible();

  await page.goto('/organizations');
  await expect(page.getByRole('heading', { name: 'Blue River Host' })).toBeVisible();
  await expect(page.locator('.verified-badge--organization')).toHaveCount(1);
  await expect(page.locator('.verified-badge--organization').first()).toHaveAttribute('aria-label', /Verified host organisation/);
  await page.getByRole('searchbox', { name: 'Search organisations' }).fill('Green Field');
  await expect(page.getByRole('heading', { name: 'Blue River Host' })).toHaveCount(0);
  await page.getByRole('link', { name: 'View organisation' }).click();
  await expect(page).toHaveURL(/\/organizations\/org-2$/);
  await expect(page.getByRole('heading', { name: 'Green Field Works' })).toBeVisible();

  await page.goto('/organizations');
  await page.getByRole('searchbox', { name: 'Search organisations' }).fill('no matching public host');
  await expect(page.getByText('No organisations match your search')).toBeVisible();
});

test('Career and academic support offerings are transparent and prefill the existing enquiry workflow', async ({ page, context }) => {
  await mockBackend(context);
  await page.goto('/resources?service=coursework#coursework-support');
  for (const title of ['Coursework Support', 'Research Proposal Support', 'Dissertation Support', 'Internship Report Support']) {
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
  }
  await expect(page.getByText(/Enquiries are not bookings/).first()).toBeVisible();
  await expect(page.getByText(/We do not complete assignments/)).toBeVisible();
  await page.getByRole('link', { name: 'Ask about Coursework Support' }).click();
  await expect(page).toHaveURL(/service=coursework#connect-heading$/);
  await expect(page.getByLabel('Your message')).toHaveValue(/Coursework Support.*current scope and availability/);
  await expect(page.getByText(/Your message is prefilled with the selected service/)).toBeVisible();
});

test('workspace and guidance routes render without runtime exceptions', async ({ page, context }) => {
  await assertRoutesRender(page, context, [
    '/dashboard', '/organization', '/coordinator', '/assessments', '/logbook',
    '/skills', '/cv', '/cv/11111111-1111-4111-8111-111111111111', '/report', '/unauthorized',
  ]);
});

test('account routes open and close the sign-in modal without runtime exceptions', async ({ page, context }) => {
  await mockBackend(context);
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/profile', { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/\/login\?modal=1/);
  await expect(page.getByRole('dialog', { name: 'Sign in' })).toBeVisible();
  await expect(page.locator('main.site-main')).toContainText('One clear path from learning to work');
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.goto('/notifications', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('main.site-main')).toContainText('Sign in to view notifications');
  await page.locator('main.site-main').getByRole('link', { name: 'Sign in' }).click();
  await expect(page.getByRole('dialog', { name: 'Sign in' })).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page).toHaveURL(/\/notifications$/);
  expect(pageErrors, `unexpected runtime errors: ${pageErrors.join('; ')}`).toEqual([]);
});

test('anonymous homepage renders a published image assignment with its saved alternative text', async ({ page, context }) => {
  await context.route('**/managed-image.svg', (route) => route.fulfill({
    status: 200,
    contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="750"><rect width="1200" height="750" fill="#1d5a3c"/></svg>',
  }));
  await mockBackend(context, { publicImages: { 'home.hero': { src: '/managed-image.svg', altText: 'Managed hero illustration', contentType: 'image/svg+xml' } } });
  await page.goto('/');
  const image = page.locator('.editorial-hero img.home-managed-image--hero');
  await expect(image).toHaveAttribute('alt', 'Managed hero illustration');
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((element) => element.complete && element.naturalWidth > 0)).toBe(true);
  expect(new URL(page.url()).pathname).toBe('/');
});

test('anonymous homepage provides a labeled visual fallback when no assignment exists', async ({ page, context }) => {
  await mockBackend(context);
  await page.goto('/');
  const fallback = page.locator('.editorial-hero img.home-managed-image--hero');
  await expect(fallback).toHaveAttribute('alt', 'Students collaborating on a laptop in a shared study space');
  await expect(fallback).toBeVisible();
  await expect.poll(() => fallback.evaluate((element) => element.complete && element.naturalWidth > 0)).toBe(true);
  await expect(page.locator('.home-hero-photo .editorial-gallery__frame--1 picture source[type="image/webp"]')).toHaveAttribute('srcset', /480w.*960w.*1440w/);
});

test('Dashboard sign-in opens the retained popup and closing it preserves the background route', async ({ page, context }) => {
  await mockBackend(context);
  await page.goto('/dashboard');
  await page.locator('.header-actions').getByRole('link', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/login\?modal=1/);
  await expect(page.getByRole('dialog', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Open your workspace' })).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('browser back and forward reopen and close the login popup over its retained page', async ({ page, context }) => {
  await mockBackend(context);
  await page.goto('/internships');
  await page.locator('.header-actions').getByRole('link', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Sign in' })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/internships$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.goForward();
  await expect(page).toHaveURL(/\/login\?modal=1/);
  await expect(page.getByRole('dialog', { name: 'Sign in' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/internships$/);
});

test('direct auth and legacy admin URLs resolve to the login popup without trapping the user', async ({ page, context }) => {
  const { counts } = await mockBackend(context);
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.goto('/login');
  await expect(page).toHaveURL(/\/login\?modal=1/);
  await expect(page.getByRole('dialog', { name: 'Sign in' })).toBeVisible();
  await page.waitForTimeout(300);
  expect(counts.get('getPublicContent') ?? 0).toBeLessThan(4);
  expect(pageErrors).toEqual([]);
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/login\?modal=1/);
  await expect(page.getByRole('dialog', { name: 'Sign in' })).toBeVisible();
});

test('role-aware primary navigation opens only the matching account workspace from another page', async ({ browser }) => {
  const destinations = [
    ['student', 'Student Account menu', 'Student workspace', '/dashboard'],
    ['hostSupervisor', 'For Organisations menu', 'Host workspace', '/organization'],
    ['universityCoordinator', 'For Institutions menu', 'Coordinator workspace', '/coordinator'],
    ['institutionAdmin', 'For Institutions menu', 'Institution configuration', '/institution-admin'],
    ['platformAdmin', null, 'Administration', '/admin'],
  ];
  for (const [role, menuName, destinationLink, destination] of destinations) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await seedSession(context, role);
    await mockBackend(context, { role });
    await page.goto('http://127.0.0.1:4173/internships');
    const navigation = page.getByRole('navigation', { name: 'Main navigation' });
    const mobileMenu = page.getByRole('button', { name: 'Open menu' });
    if (await mobileMenu.isVisible()) await mobileMenu.click();
    if (role === 'student') {
      await expect(navigation.getByRole('link', { name: 'CV Builder' })).toBeVisible();
      await expect(navigation.getByRole('button', { name: 'For Organisations menu' })).toBeVisible();
    } else {
      await expect(navigation.getByRole('link', { name: 'CV Builder' })).toHaveCount(0);
      await expect(navigation.getByRole('button', { name: 'Student Account menu' })).toHaveCount(0);
    }
    if (menuName) await navigation.getByRole('button', { name: menuName }).click();
    await navigation.getByRole('link', { name: destinationLink }).click();
    expect(new URL(page.url()).pathname).toBe(destination);
    await context.close();
  }
});

test('active roles redirect away from the login popup to their own workspace', async ({ browser }) => {
  const destinations = [
    ['student', '/dashboard'],
    ['hostSupervisor', '/organization'],
    ['universityCoordinator', '/coordinator'],
    ['institutionAdmin', '/institution-admin'],
    ['platformAdmin', '/admin'],
  ];
  for (const [role, destination] of destinations) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await seedSession(context, role);
    await mockBackend(context, { role });
    await page.goto('http://127.0.0.1:4173/login?modal=1');
    await expect.poll(() => new URL(page.url()).pathname).toBe(destination);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await context.close();
  }
});

test('wrong-role direct workspace navigation shows an access explanation', async ({ page, context }) => {
  await seedSession(context, 'student');
  await mockBackend(context, { role: 'student' });
  await page.goto('/organization');
  await expect(page.getByRole('heading', { name: 'Host-supervisor access required' })).toBeVisible();
  await page.goto('/coordinator');
  await expect(page.getByRole('heading', { name: 'Coordinator access required' })).toBeVisible();
  await page.goto('/admin');
  await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible();
});

test('desktop dropdowns support hover, click, keyboard, outside click, and route closure', async ({ page, context }) => {
  await mockBackend(context);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const career = page.getByRole('button', { name: 'Career support menu' });
  const academic = page.getByRole('button', { name: 'Academic support menu' });
  await career.hover();
  await expect(career).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: /^Career support/ })).toBeVisible();
  await academic.hover();
  await expect(career).toHaveAttribute('aria-expanded', 'false');
  await expect(academic).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('link', { name: 'Coursework Support' }).click();
  await expect(page).toHaveURL(/\/support\/coursework$/);
  await expect(academic).toHaveAttribute('aria-expanded', 'false');
  await career.click();
  await expect(career).toHaveAttribute('aria-expanded', 'true');
  await page.locator('main.site-main').click({ position: { x: 8, y: 180 } });
  await expect(career).toHaveAttribute('aria-expanded', 'false');
  await career.hover();
  await page.keyboard.press('Escape');
  await expect(career).toHaveAttribute('aria-expanded', 'false');
  await expect(career).toBeFocused();
});

test('mobile menu uses taps and closes on Escape, outside click, and route selection', async ({ page, context }) => {
  await mockBackend(context);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/');
  const menu = page.getByRole('button', { name: 'Open menu' });
  const career = page.getByRole('button', { name: 'Career support menu' });
  const academic = page.getByRole('button', { name: 'Academic support menu' });
  await menu.click();
  await expect(page.getByRole('button', { name: 'Close menu' })).toHaveAttribute('aria-expanded', 'true');
  await career.click();
  await expect(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: /^Career support/ })).toBeVisible();
  await academic.click();
  await expect(career).toHaveAttribute('aria-expanded', 'false');
  await expect(academic).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(academic).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('button', { name: 'Close menu' })).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Open menu' })).toHaveAttribute('aria-expanded', 'false');

  await menu.click();
  await career.click();
  await page.locator('main.site-main').click({ position: { x: 8, y: 180 } });
  await expect(page.getByRole('button', { name: 'Open menu' })).toHaveAttribute('aria-expanded', 'false');
  await menu.click();
  await page.getByRole('button', { name: 'For Organisations menu' }).click();
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Organisation directory' }).click();
  await expect(page).toHaveURL(/\/organizations$/);
  await expect(page.getByRole('button', { name: 'Open menu' })).toHaveAttribute('aria-expanded', 'false');
});

test('region filters synchronize with direct URLs and browser history', async ({ page, context }) => {
  await mockBackend(context);
  await page.goto('/internships?region=Central');
  const region = page.getByRole('combobox', { name: 'Region', exact: true });
  await expect(region).toHaveValue('Central');
  await region.selectOption('Eastern');
  await expect(page).toHaveURL(/region=Eastern/);
  await page.goBack();
  await expect(region).toHaveValue('Central');
  await page.goForward();
  await expect(region).toHaveValue('Eastern');
});

test('public insight transient failures recover through bounded automatic retries', async ({ page, context }) => {
  const { counts } = await mockBackend(context, { failFirst: { getPublicInsights: [1, 2] } });
  await page.goto('/insights');
  await expect(page.getByText('Published placements', { exact: true })).toBeVisible();
  expect(counts.get('getPublicInsights')).toBe(3);
});

test('unconfigured login explains the disabled action instead of appearing inert', async ({ page }) => {
  await page.goto('http://127.0.0.1:4174/login?modal=1');
  await expect(page.getByRole('dialog', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Account sign-in is temporarily unavailable');
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeDisabled();
});

test('unknown direct paths recover to the home route', async ({ page, context }) => {
  await mockBackend(context);
  await page.goto('/not-a-real-route');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: /One clear path from learning to work/i })).toBeVisible();
});


test('homepage hero and primary navigation stay usable across phone, tablet, desktop, and ultrawide widths', async ({ page, context }) => {
  await mockBackend(context);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('.editorial-hero img.home-managed-image--hero')).toHaveAttribute('loading', 'eager');
  await expect(page.locator('.editorial-hero img.home-managed-image--hero')).toHaveAttribute('fetchpriority', 'high');
  await expect.poll(() => page.locator('.editorial-hero img.home-managed-image--hero').evaluate((image) => image.complete && image.naturalWidth > 0)).toBe(true);
  const sizes = [375, 768, 1024, 1366, 1440, 1920, 2560];
  for (const width of sizes) {
    await page.setViewportSize({ width, height: 950 });
    const geometry = await page.evaluate(() => {
      const hero = document.querySelector('.editorial-hero');
      const heroImage = document.querySelector('.home-managed-image--hero');
      const heroRect = hero?.getBoundingClientRect();
      const imageRect = heroImage?.getBoundingClientRect();
      return {
        scrollWidth: document.documentElement.scrollWidth,
        viewportWidth: window.innerWidth,
        heroWidth: heroRect?.width ?? 0,
        imageWidth: imageRect?.width ?? 0,
        imageHeight: imageRect?.height ?? 0,
      };
    });
    expect(geometry.scrollWidth, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(geometry.viewportWidth);
    expect(geometry.heroWidth, `homepage hero should remain visible at ${width}px`).toBeGreaterThan(280);
    expect(geometry.heroWidth).toBeLessThanOrEqual(geometry.viewportWidth);
    expect(geometry.imageWidth).toBeGreaterThan(0);
    expect(geometry.imageHeight).toBeGreaterThan(0);
    if (width > 1120) expect(geometry.imageWidth / geometry.imageHeight, `hero aspect ratio at ${width}px`).toBeGreaterThan(1.3);
    const menuButton = page.getByRole('button', { name: 'Open menu' });
    const navigation = page.getByRole('navigation', { name: 'Main navigation' });
    if (width <= 1120) {
      await expect(menuButton).toBeVisible();
      await expect(navigation).toBeHidden();
      if (width === 375) {
        await menuButton.click();
        await expect(navigation).toBeVisible();
        await page.getByRole('button', { name: 'Career support menu' }).click();
        await expect(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: /^Career support/ })).toBeVisible();
        const panel = await page.locator('#primary-menu-panel-career-support').boundingBox();
        expect(panel).not.toBeNull();
        expect(panel.x).toBeGreaterThanOrEqual(0);
        expect(panel.x + panel.width).toBeLessThanOrEqual(width);
        await page.getByRole('button', { name: 'Close menu' }).click();
      }
    } else {
      await expect(menuButton).toBeHidden();
      await expect(navigation).toBeVisible();
    }
  }
});


test('homepage presents student, host, institution, career, academic, and directory entry points', async ({ page, context }) => {
  await mockBackend(context);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Find your next placement.' })).toBeVisible();
  await expect(page.locator('.home-audience-card')).toHaveCount(3);
  await expect(page.getByRole('link', { name: 'Find placements', exact: true }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Browse organisations' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Browse institutions' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Explore career support' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Explore academic support' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Search organisation directory' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Search institution directory' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Create a student account' })).toBeVisible();
});
