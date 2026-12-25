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
    await expect(page.locator('main#main')).toBeVisible();
    await expect(page.locator('main#main')).toContainText(/\S/);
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
  await expect(page.getByRole('link', { name: /Mbarara Learning Institute/ })).toBeVisible();
  await expect(page.getByRole('img', { name: /Verified educational institution/ })).toHaveCount(1);
  await page.getByRole('textbox', { name: 'Search' }).fill('Mbarara');
  await page.getByRole('textbox', { name: 'Search' }).press('Enter');
  await expect(page).toHaveURL(/q=Mbarara/);
  await expect(page.getByRole('link', { name: /Kampala College/ })).toHaveCount(0);
  await page.getByRole('link', { name: /Mbarara Learning Institute/ }).click();
  await expect(page).toHaveURL(/\/institutions\/institution-1$/);
  await expect(page.getByRole('heading', { name: 'Mbarara Learning Institute' })).toBeVisible();

  await page.goto('/organizations');
  await expect(page.getByRole('link', { name: /Blue River Host/ })).toBeVisible();
  await expect(page.getByRole('img', { name: /Verified organisation\./ })).toHaveCount(1);
  await page.getByRole('textbox', { name: 'Search' }).fill('Green Field');
  await page.getByRole('textbox', { name: 'Search' }).press('Enter');
  await expect(page).toHaveURL(/q=Green\+Field/);
  await expect(page.getByRole('link', { name: /Blue River Host/ })).toHaveCount(0);
  await page.getByRole('link', { name: /Green Field Works/ }).click();
  await expect(page).toHaveURL(/\/organizations\/org-2$/);
  await expect(page.getByRole('heading', { name: 'Green Field Works' })).toBeVisible();

  await page.goto('/organizations');
  await page.getByRole('textbox', { name: 'Search' }).fill('no matching public host');
  await page.getByRole('textbox', { name: 'Search' }).press('Enter');
  await expect(page.getByText(/No organi[sz]ations match/i)).toBeVisible();
});

test('Career and academic support offerings are transparent and prefill the existing enquiry workflow', async ({ page, context }) => {
  await mockBackend(context);
  await page.goto('/resources?service=coursework#coursework-support');
  for (const title of ['Coursework Support', 'Research Proposal Support', 'Dissertation Support', 'Internship Report Support']) {
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
  }
  await expect(page.getByText(/Enquiries are not bookings/).first()).toBeVisible();
  await expect(page.getByText(/We do not complete assignments/).first()).toBeVisible();
  await page.getByRole('link', { name: 'Ask about Coursework Support' }).click();
  await expect(page).toHaveURL(/service=coursework/);
  await expect(page.getByLabel('Your message')).toHaveValue(/Coursework Support.*current scope and availability/);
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
  await expect(page.locator('main#main')).toContainText('The placement your course asks for');
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.goto('/notifications', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('main#main')).toContainText('Sign in to view notifications');
  await page.locator('main#main').getByRole('link', { name: 'Sign in' }).click();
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
  await mockBackend(context, { publicImages: { 'home.hero.redesign': { src: '/managed-image.svg', altText: 'Managed hero illustration', contentType: 'image/svg+xml' } } });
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
  await expect(fallback).toHaveAttribute('alt', 'An engineering intern reviews drawings with her supervisor at a Kampala office');
  await expect(fallback).toBeVisible();
  await expect.poll(() => fallback.evaluate((element) => element.complete && element.naturalWidth > 0)).toBe(true);
  await expect(page.locator('.home-hero-photo .editorial-gallery__frame--1 picture source[type="image/webp"]')).toHaveAttribute('srcset', /480w.*960w.*1248w/);
});

test('prominent homepage photos fill their text sections behind the foreground copy', async ({ page, context }) => {
  await mockBackend(context);
  await page.goto('/');
  await expect(page.locator('.editorial-hero--backdrop')).toBeVisible();
  const geometry = await page.evaluate(() => {
    const fills = (image, section) => {
      if (!image || !section) return false;
      const imageRect = image.getBoundingClientRect();
      const sectionRect = section.getBoundingClientRect();
      return Math.abs(imageRect.x - sectionRect.x) < 2
        && Math.abs(imageRect.y - sectionRect.y) < 2
        && Math.abs(imageRect.width - sectionRect.width) < 2
        && Math.abs(imageRect.height - sectionRect.height) < 2;
    };
    const above = (foreground, background) => {
      if (!foreground || !background) return false;
      return Number(getComputedStyle(foreground).zIndex) > Number(getComputedStyle(background).zIndex);
    };
    const hero = document.querySelector('.editorial-hero--backdrop');
    const journey = document.querySelector('.home-photo-panel--journey');
    const support = document.querySelector('.home-photo-panel--support');
    return {
      heroImageFillsSection: fills(hero?.querySelector('.home-managed-image--hero'), hero),
      heroCopyOverImage: above(hero?.querySelector('.editorial-hero__content'), hero?.querySelector('.home-hero-photo')),
      journeyImageFillsSection: fills(journey?.querySelector('.home-panel-photo-image'), journey),
      journeyCopyOverImage: above(journey?.querySelector('.home-photo-panel__content'), journey?.querySelector('.home-photo-panel__image')),
      supportImageFillsSection: fills(support?.querySelector('.home-panel-photo-image'), support),
      supportCopyOverImage: above(support?.querySelector('.home-photo-panel__content'), support?.querySelector('.home-photo-panel__image')),
    };
  });
  expect(geometry.heroImageFillsSection).toBe(true);
  expect(geometry.heroCopyOverImage).toBe(true);
  expect(geometry.journeyImageFillsSection).toBe(true);
  expect(geometry.journeyCopyOverImage).toBe(true);
  expect(geometry.supportImageFillsSection).toBe(true);
  expect(geometry.supportCopyOverImage).toBe(true);
});

test('Dashboard sign-in opens the retained popup and closing it preserves the background route', async ({ page, context }) => {
  await mockBackend(context);
  await page.goto('/dashboard');
  await page.getByRole('banner').getByRole('link', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/login\?modal=1/);
  await expect(page.getByRole('dialog', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('browser back and forward reopen and close the login popup over its retained page', async ({ page, context }) => {
  await mockBackend(context);
  await page.goto('/internships');
  await page.getByRole('banner').getByRole('link', { name: 'Sign in', exact: true }).click();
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

test('auth dialogs use the reference width on desktop and fit mobile without horizontal overflow', async ({ page, context }) => {
  await mockBackend(context);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/login');
  const loginDialog = page.getByRole('dialog', { name: 'Sign in' });
  await expect(loginDialog).toBeVisible();
  const desktop = await loginDialog.evaluate((dialog) => {
    const layout = dialog.querySelector('.reference-auth');
    const main = layout?.querySelector(':scope > main');
    const aside = layout?.querySelector(':scope > aside');
    return {
      dialogWidth: dialog.getBoundingClientRect().width,
      mainWidth: main?.getBoundingClientRect().width ?? 0,
      asideWidth: aside?.getBoundingClientRect().width ?? 0,
      mainX: main?.getBoundingClientRect().x ?? 0,
      asideX: aside?.getBoundingClientRect().x ?? 0,
      mainY: main?.getBoundingClientRect().y ?? 0,
      asideY: aside?.getBoundingClientRect().y ?? 0,
      layoutWidth: layout?.clientWidth ?? 0,
      layoutScrollWidth: layout?.scrollWidth ?? 0,
    };
  });
  expect(desktop.dialogWidth).toBeGreaterThan(1000);
  expect(desktop.mainWidth).toBeGreaterThan(450);
  expect(desktop.asideWidth).toBeGreaterThan(350);
  expect(desktop.asideX).toBeGreaterThan(desktop.mainX);
  expect(Math.abs(desktop.mainY - desktop.asideY)).toBeLessThan(2);
  expect(desktop.layoutScrollWidth).toBeLessThanOrEqual(desktop.layoutWidth);

  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/signup?modal=1');
  const signupDialog = page.getByRole('dialog', { name: 'Create an account' });
  await expect(signupDialog).toBeVisible();
  const mobile = await signupDialog.evaluate((dialog) => ({
    dialogWidth: dialog.getBoundingClientRect().width,
    viewportWidth: window.innerWidth,
    documentWidth: document.documentElement.scrollWidth,
    layoutWidth: dialog.querySelector('.reference-auth')?.clientWidth ?? 0,
    layoutScrollWidth: dialog.querySelector('.reference-auth')?.scrollWidth ?? 0,
  }));
  expect(mobile.dialogWidth).toBeLessThanOrEqual(mobile.viewportWidth);
  expect(mobile.documentWidth).toBeLessThanOrEqual(mobile.viewportWidth);
  expect(mobile.layoutScrollWidth).toBeLessThanOrEqual(mobile.layoutWidth);
});

test('role-aware primary navigation opens only the matching account workspace from another page', async ({ browser }) => {
  const destinations = [
    ['student', 'Student workspace', '/dashboard', true],
    ['hostSupervisor', 'Host organisation workspace', '/organization', false],
    ['universityCoordinator', 'Placement coordination', '/coordinator', false],
    ['institutionAdmin', 'Configuration & analytics', '/institution-admin', false],
    ['platformAdmin', 'Administration', '/admin', false],
  ];
  for (const [role, destinationLink, destination, showsCvBuilder] of destinations) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await seedSession(context, role);
    await mockBackend(context, { role });
    await page.goto('http://127.0.0.1:4173/internships');
    const mobile = page.viewportSize().width < 1280;
    if (mobile) await page.getByRole('button', { name: 'Open menu' }).click();
    else await page.getByRole('button', { name: 'Workspaces' }).click();
    const scope = mobile ? page.getByRole('navigation', { name: 'Mobile navigation' }) : page.getByRole('menu');
    const itemRole = mobile ? 'link' : 'menuitem';
    await expect(scope.getByRole(itemRole, { name: 'CV Builder' })).toHaveCount(mobile ? 1 : showsCvBuilder ? 1 : 0);
    await scope.getByRole(itemRole, { name: destinationLink }).click();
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

test('reference navigation dropdowns support click, keyboard, outside click, and route closure', async ({ page, context }) => {
  await mockBackend(context);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const support = page.getByRole('button', { name: 'Career support' });
  await support.click();
  await expect(support).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('menuitem', { name: /Career Support Desk/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(support).toHaveAttribute('aria-expanded', 'false');
  await expect(support).toBeFocused();
  await support.click();
  await page.getByRole('menuitem', { name: /Career Support Desk/ }).click();
  await expect(page).toHaveURL(/\/career-support$/);
  await expect(support).toHaveAttribute('aria-expanded', 'false');
  await support.click();
  await expect(support).toHaveAttribute('aria-expanded', 'true');
  await page.mouse.click(8, 180);
  await expect(support).toHaveAttribute('aria-expanded', 'false');
  const academic = page.getByRole('button', { name: 'Academic support' });
  await academic.click();
  await expect(page.getByRole('menuitem', { name: /Coursework support/ })).toBeVisible();
});

test('desktop navigation dropdowns open on hover and stay open while moving into menu content', async ({ page, context }) => {
  await mockBackend(context);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');

  const menus = [
    ['Career support', /Career Support Desk/],
    ['Academic support', /Coursework support/],
    ['For Organisations', /Request a placement/],
    ['For Institutions', /Institution directory/],
    ['Workspaces', /Sign in to Student Account/],
  ];

  for (const [triggerName, itemName] of menus) {
    await page.getByRole('button', { name: triggerName }).hover();
    const item = page.getByRole('menuitem', { name: itemName });
    await expect(item).toBeVisible();
    await item.hover();
    await expect(item).toBeVisible();
  }
});

test('signed-in header account menu opens without navigation and its destinations never render blank', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await seedSession(context, 'student');
  await mockBackend(context, { role: 'student' });
  await page.goto('/internships');

  const accountMenu = page.getByRole('button', { name: 'Account menu' });
  await expect(accountMenu).toBeVisible();
  await accountMenu.hover();
  await expect(page.getByRole('menuitem', { name: 'Account settings' })).toBeVisible();
  await expect(page).toHaveURL(/\/internships$/);
  await page.getByRole('menuitem', { name: 'Account settings' }).click();
  await expect(page).toHaveURL(/\/account\/settings$/);
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();

  await page.goto('/internships');
  const reopenedMenu = page.getByRole('button', { name: 'Account menu' });
  await reopenedMenu.click();
  await expect(page.getByRole('menuitem', { name: 'Profile' })).toBeVisible();
  await expect(page).toHaveURL(/\/internships$/);
  await page.getByRole('menuitem', { name: 'Profile' }).click();
  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByRole('heading', { name: 'Test student' })).toBeVisible();
  expect(pageErrors).toEqual([]);
  await context.close();
});

test('public page sections reveal upward on scroll and reduced motion stays fully visible', async ({ page, context }) => {
  await mockBackend(context);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');

  const section = page.locator('.home-photo-panel--support');
  await expect(section).toHaveClass(/scroll-reveal/);
  const isBelowViewport = await section.evaluate((element) => element.getBoundingClientRect().top >= window.innerHeight);
  expect(isBelowViewport).toBe(true);
  await expect(section).not.toHaveClass(/is-visible/);
  await section.scrollIntoViewIfNeeded();
  await expect(section).toHaveClass(/is-visible/);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  const reducedMotionStyles = await section.evaluate((element) => ({
    opacity: getComputedStyle(element).opacity,
    transform: getComputedStyle(element).transform,
  }));
  expect(reducedMotionStyles).toEqual({ opacity: '1', transform: 'none' });
});

test('sign-in and sign-up surfaces both load their photo-backed auth panel', async ({ page, context }) => {
  await mockBackend(context);
  await page.goto('/login?modal=1');
  const loginImage = page.locator('.auth-visual__image');
  await expect(loginImage).toBeVisible();
  await expect.poll(() => loginImage.evaluate((image) => image.complete && image.naturalWidth > 0)).toBe(true);

  await page.goto('/signup?modal=1');
  const signupImage = page.locator('.auth-visual__image');
  await expect(signupImage).toBeVisible();
  await expect.poll(() => signupImage.evaluate((image) => image.complete && image.naturalWidth > 0)).toBe(true);
});

test('mobile menu uses taps and closes on Escape, outside click, and route selection', async ({ page, context }) => {
  await mockBackend(context);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/');
  const menu = page.getByRole('button', { name: 'Open menu' });
  const mobileNav = page.getByRole('navigation', { name: 'Mobile navigation' });
  await menu.click();
  await expect(page.getByRole('dialog', { name: 'Menu' })).toBeVisible();
  await expect(mobileNav).toBeVisible();
  await expect(mobileNav.getByRole('link', { name: 'Find Placements' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(mobileNav).toHaveCount(0);

  await menu.click();
  await expect(mobileNav).toBeVisible();
  await page.mouse.click(5, 400);
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await menu.click();
  await mobileNav.getByRole('link', { name: 'Career Support Desk' }).click();
  await expect(page).toHaveURL(/\/career-support$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('signup shows the reference account chooser before registration and keeps direct role links', async ({ page, context }) => {
  await mockBackend(context);
  await page.goto('/signup?modal=1');
  await expect(page.getByRole('dialog', { name: 'Create an account' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'How will you use InternshipNode?' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'How InternshipNode works' })).toBeVisible();
  await expect(page.getByRole('button', { name: /I’m a student/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /host organisation/ })).toBeVisible();
  await page.getByRole('button', { name: /I’m a student/ }).click();
  await expect(page.getByRole('heading', { name: 'Set up your workspace' })).toBeVisible();
  await page.goto('/signup?role=hostSupervisor&modal=1');
  await expect(page.getByRole('heading', { name: 'Set up your workspace' })).toBeVisible();
  await expect(page.getByText(/I represent a host organisation account/)).toBeVisible();
});

test('Request a placement from the organisation menu shows a sign-in screen instead of a blank page', async ({ page, context }) => {
  await mockBackend(context);
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByRole('button', { name: 'For Organisations' }).click();
  await page.getByRole('menuitem', { name: /Request a placement/ }).click();
  await expect(page).toHaveURL(/\/organization\/requests\/new$/);
  await expect(page.locator('#main').getByRole('heading', { name: 'Request a placement' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign in to continue' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Register a host organisation' })).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test('region filters synchronize with direct URLs and browser history', async ({ page, context }) => {
  await mockBackend(context);
  const openFilters = async () => {
    if (page.viewportSize().width < 1024) await page.getByRole('button', { name: /^Filters/ }).click();
  };
  await page.goto('/internships?region=Central');
  await openFilters();
  await expect(page.getByRole('checkbox', { name: 'Central' })).toBeChecked();
  await page.getByRole('checkbox', { name: 'Eastern' }).click();
  await expect(page).toHaveURL(/region=Eastern/);
  await openFilters();
  await expect(page.getByRole('checkbox', { name: 'Eastern' })).toBeChecked();
  await page.goBack();
  await openFilters();
  await expect(page.getByRole('checkbox', { name: 'Central' })).toBeChecked();
  await page.goForward();
  await openFilters();
  await expect(page.getByRole('checkbox', { name: 'Eastern' })).toBeChecked();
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
  await expect(page.getByRole('heading', { name: /The placement your course asks for/i })).toBeVisible();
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
      const heroImageCoversSection = Boolean(heroRect && imageRect)
        && Math.abs((heroRect?.x ?? 0) - (imageRect?.x ?? 0)) < 2
        && Math.abs((heroRect?.y ?? 0) - (imageRect?.y ?? 0)) < 2
        && Math.abs((heroRect?.width ?? 0) - (imageRect?.width ?? 0)) < 2
        && Math.abs((heroRect?.height ?? 0) - (imageRect?.height ?? 0)) < 2;
      return {
        scrollWidth: document.documentElement.scrollWidth,
        viewportWidth: window.innerWidth,
        heroWidth: heroRect?.width ?? 0,
        imageWidth: imageRect?.width ?? 0,
        imageHeight: imageRect?.height ?? 0,
        heroImageCoversSection,
      };
    });
    expect(geometry.scrollWidth, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(geometry.viewportWidth);
    expect(geometry.heroWidth, `homepage hero should remain visible at ${width}px`).toBeGreaterThan(280);
    expect(geometry.heroWidth).toBeLessThanOrEqual(geometry.viewportWidth);
    expect(geometry.imageWidth).toBeGreaterThan(0);
    expect(geometry.imageHeight).toBeGreaterThan(0);
    expect(geometry.heroImageCoversSection, `hero image should cover the copy area at ${width}px`).toBe(true);
    const menuButton = page.getByRole('button', { name: 'Open menu' });
    const navigation = page.getByRole('navigation', { name: 'Main navigation' });
    if (width < 1280) {
      await expect(menuButton).toBeVisible();
      await expect(navigation).toBeHidden();
      if (width === 375) {
        await menuButton.click();
        await expect(page.getByRole('navigation', { name: 'Mobile navigation' })).toBeVisible();
        await expect(page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('link', { name: 'Find Placements' })).toBeVisible();
        await page.keyboard.press('Escape');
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
  await expect(page.locator('#main').getByRole('heading', { name: 'Students', exact: true })).toBeVisible();
  await expect(page.locator('#main').getByRole('heading', { name: 'Host organisations', exact: true })).toBeVisible();
  await expect(page.locator('#main').getByRole('heading', { name: 'Institutions', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Browse placements', exact: true }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Browse organisations' }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Browse institutions' }).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Career Support Desk' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Academic Support Desk' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Organisation directory' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Educational institutions' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Create a student account' })).toBeVisible();
});
