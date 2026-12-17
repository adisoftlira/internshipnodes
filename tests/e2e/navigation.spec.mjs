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
  institutionId: role === 'universityCoordinator' ? 'institution-1' : undefined,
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

async function mockBackend(context, { role = null, failFirst = {}, publicImages = {} } = {}) {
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
    if (action === 'getPublicInstitutions') data = { records: [] };
    if (action === 'getPublicInternshipListings') data = { records: [] };
    if (action === 'getPublicStudentDirectory') data = { records: [] };
    if (action === 'getPublicInsights') data = { totals: { placements: 0, slots: 0, regions: 0 }, byRegion: [], byDistrict: [], byDiscipline: [], byInstitution: [], trends: [] };
    if (action === 'getPublicContent') data = { records: [] };
    if (action === 'getPublicSiteImages') data = { images: publicImages };
    if (action === 'getPublicInternshipDetail') data = { record: { id: body.id || 'demo', title: 'Test placement', host: 'Test host', role: 'Trainee', town: 'Kampala', district: 'Kampala', region: 'Central', discipline: 'ICT', institution: 'Test University', slots: 3, applicationDeadline: null } };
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

test('workspace and guidance routes render without runtime exceptions', async ({ page, context }) => {
  await assertRoutesRender(page, context, [
    '/dashboard', '/organization', '/coordinator', '/assessments', '/logbook',
    '/skills', '/cv', '/report', '/unauthorized',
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
  await expect(page.locator('main.site-main')).toContainText('Attachment that builds careers across Uganda');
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

test('role-aware Workspace navigation opens the correct workspace from another page', async ({ browser }) => {
  const destinations = [
    ['student', '/dashboard'],
    ['hostSupervisor', '/organization'],
    ['universityCoordinator', '/coordinator'],
    ['platformAdmin', '/admin'],
  ];
  for (const [role, destination] of destinations) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await seedSession(context, role);
    await mockBackend(context, { role });
    await page.goto('http://127.0.0.1:4173/internships');
    await expect(page.locator('.reference-dock')).toBeVisible();
    await page.locator('.reference-dock').getByRole('link', { name: 'Workspace' }).click();
    expect(new URL(page.url()).pathname).toBe(destination);
    await context.close();
  }
});

test('active roles redirect away from the login popup to their own workspace', async ({ browser }) => {
  const destinations = [
    ['student', '/dashboard'],
    ['hostSupervisor', '/organization'],
    ['universityCoordinator', '/coordinator'],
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

test('mobile navigation opens, follows a destination, and closes after navigation', async ({ page, context }) => {
  test.skip((page.viewportSize()?.width ?? 1280) > 600, 'mobile menu is only rendered at the mobile breakpoint');
  await mockBackend(context);
  await page.goto('/');
  const menu = page.getByRole('button', { name: 'Open menu' });
  await menu.click();
  await expect(page.getByRole('button', { name: 'Close menu' })).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('button', { name: 'Open Students menu' }).click();
  await page.getByRole('link', { name: 'Application deadlines' }).click();
  await expect(page).toHaveURL(/\/deadlines$/);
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
  await expect(page.getByRole('heading', { name: /Attachment that builds careers across Uganda/i })).toBeVisible();
});


test('homepage photos and quick navigation stay usable across phone, tablet, desktop, and ultrawide widths', async ({ page, context }) => {
  await mockBackend(context);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('.editorial-hero img.home-managed-image--hero')).toHaveAttribute('loading', 'eager');
  await expect(page.locator('.editorial-hero img.home-managed-image--hero')).toHaveAttribute('fetchpriority', 'high');
  const featureGallery = page.locator('.lifecycle-feature__image .editorial-gallery');
  await featureGallery.scrollIntoViewIfNeeded();
  await expect(featureGallery.locator('.editorial-gallery__frame--1 img')).toHaveAttribute('loading', 'lazy');
  await expect(featureGallery.locator('.editorial-gallery__frame--1 img')).toHaveAttribute('alt', 'Colleagues learning together during a workplace project');
  await page.locator('.site-main img.home-managed-image').evaluateAll((images) => images.forEach((image) => { image.loading = 'eager'; }));
  await expect.poll(() => page.locator('.site-main img.home-managed-image').evaluateAll((images) => images.every((image) => image.complete && image.naturalWidth > 0))).toBe(true);
  await page.evaluate(() => window.scrollTo(0, 0));
  const sizes = [320, 360, 375, 768, 1024, 1366, 1440, 1920, 2560];
  const dock = page.getByRole('navigation', { name: 'Quick navigation' });
  for (const width of sizes) {
    await page.setViewportSize({ width, height: 950 });
    const geometry = await page.evaluate(() => {
      const hero = document.querySelector('.editorial-hero');
      const search = document.querySelector('.hero-search');
      const dock = document.querySelector('.reference-dock');
      const heroImage = document.querySelector('.home-managed-image--hero');
      const heroRect = hero?.getBoundingClientRect();
      const searchRect = search?.getBoundingClientRect();
      const dockRect = dock?.getBoundingClientRect();
      const imageRect = heroImage?.getBoundingClientRect();
      return {
        scrollWidth: document.documentElement.scrollWidth,
        viewportWidth: window.visualViewport?.width ?? window.innerWidth,
        dockPosition: dock ? getComputedStyle(dock).position : '',
        searchBottom: searchRect?.bottom ?? 0,
        dockLeft: dockRect?.left ?? 0,
        dockTop: dockRect?.top ?? 0,
        dockWidth: dockRect?.width ?? 0,
        dockBottom: dockRect?.bottom ?? 0,
        heroWidth: heroRect?.width ?? 0,
        imageWidth: imageRect?.width ?? 0,
        imageHeight: imageRect?.height ?? 0,
      };
    });
    expect(geometry.scrollWidth, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(geometry.viewportWidth);
    expect(geometry.dockPosition).toBe('fixed');
    expect(geometry.dockTop, `quick navigation overlaps hero search at ${width}px`).toBeGreaterThan(geometry.searchBottom);
    expect(Math.abs(geometry.dockLeft + geometry.dockWidth / 2 - geometry.viewportWidth / 2)).toBeLessThanOrEqual(2);
    expect(950 - geometry.dockBottom).toBeGreaterThanOrEqual(13);
    expect(geometry.heroWidth, `homepage container should use available width at ${width}px`).toBeGreaterThan(width > 1800 ? 1450 : width * 0.78);
    expect(geometry.imageWidth).toBeGreaterThan(0);
    expect(geometry.imageHeight).toBeGreaterThan(0);
    if (width >= 1024) expect(geometry.imageWidth / geometry.imageHeight, `hero aspect ratio at ${width}px`).toBeGreaterThan(1.3);
    await page.screenshot({ path: `/tmp/internshipnodes-homepage-${width}.png`, fullPage: true, animations: 'disabled' });
  }

  const studentCard = page.locator('.door--green');
  await expect(studentCard).toBeVisible();
  await expect(studentCard.getByRole('link')).toBeVisible();
  await expect(studentCard.getByRole('region', { name: 'Student opportunity gallery' })).toBeVisible();
  await expect(studentCard.locator('.home-photo-caption')).toHaveText('Find your next opportunity');
  await studentCard.locator('.editorial-gallery').scrollIntoViewIfNeeded();
  await expect(studentCard.locator('.editorial-gallery__frame--1 img')).toHaveAttribute('alt', 'Students collaborating while exploring opportunities');
  await expect(page.getByRole('link', { name: /Explore the digital logbook/ })).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 950 });
  await studentCard.hover();
  await expect.poll(() => studentCard.locator('.editorial-gallery__frame--1 .home-managed-image--tile').evaluate((image) => getComputedStyle(image).transform)).not.toBe('none');
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(studentCard.locator('.home-photo-caption')).toBeVisible();
  await expect(dock.getByRole('link', { name: 'Internships' })).toBeVisible();
});
