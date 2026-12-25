import { expect, test } from '@playwright/test';

const listings = [
  { id: 'portrait', title: 'Portrait placement', host: 'Host One', organizationId: 'org-1', role: 'Design intern', town: 'Kampala', district: 'Kampala', region: 'Central', discipline: 'Design', institution: 'Institution One', slots: 2, support: 'Unpaid' },
  { id: 'landscape', title: 'Landscape placement', host: 'Host Two', organizationId: 'org-2', role: 'Research intern', town: 'Gulu', district: 'Gulu', region: 'Northern', discipline: 'Research', institution: 'Institution Two', slots: 1, support: 'Paid' },
  { id: 'missing', title: 'Missing image placement', host: 'Host Three', organizationId: 'org-3', role: 'Finance intern', town: 'Jinja', district: 'Jinja', region: 'Eastern', discipline: 'Finance', institution: 'Institution Three', slots: 3, support: 'Transport' },
];

async function mockInternships(context) {
  await context.route('**/functions/v1/app-api', async (route) => {
    const { action, payload } = route.request().postDataJSON() || {};
    let data = {};
    if (action === 'getPublicSiteSettings') data = { settings: null };
    if (action === 'getPublicInternshipListings') data = { records: listings };
    if (action === 'getPublicInternshipDetail') data = { record: listings.find((item) => item.id === (payload?.id ?? payload?.internshipId)) ?? listings[0] };
    if (action === 'getPublicSiteImages') data = { images: {}, collections: {} };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
  });
}

async function assertNoOverflow(page) {
  const viewport = page.viewportSize();
  expect(viewport).not.toBeNull();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width + 1);
}

async function assertCardsFit(page) {
  await assertNoOverflow(page);
  const cards = page.locator('main article');
  const count = await cards.count();
  expect(count).toBeGreaterThan(0);
  for (let index = 0; index < count; index += 1) {
    const box = await cards.nth(index).boundingBox();
    expect(box).not.toBeNull();
    expect(box.x).toBeGreaterThanOrEqual(-1);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width + 1);
  }
}

test.describe('placement card presentation', () => {
  test('placement tickets stay inside the viewport at every width', async ({ page, context }) => {
    await mockInternships(context);
    for (const width of [375, 768, 1024, 1366]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/internships');
      await expect(page.getByRole('heading', { name: 'Open placements' })).toBeVisible();
      await expect(page.locator('main article')).toHaveCount(3);
      await assertCardsFit(page);
    }
  });

  test('placement detail header remains bounded on narrow screens', async ({ page, context }) => {
    await mockInternships(context);
    for (const [width, height] of [[375, 900], [768, 900], [1440, 900]]) {
      await page.setViewportSize({ width, height });
      await page.goto('/internships/portrait');
      await expect(page.getByRole('heading', { name: 'Portrait placement' })).toBeVisible();
      await assertNoOverflow(page);
    }
  });
});
