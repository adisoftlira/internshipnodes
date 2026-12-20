import { expect, test } from '@playwright/test';

const portraitSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="800" viewBox="0 0 240 800"><rect width="240" height="800" fill="#d97706"/><circle cx="120" cy="190" r="80" fill="#164e63"/></svg>`;
const landscapeSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="420" viewBox="0 0 1600 420"><rect width="1600" height="420" fill="#166534"/><circle cx="1250" cy="160" r="140" fill="#facc15"/></svg>`;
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
    if (action === 'getPublicInternshipDetail') data = { record: listings.find((item) => item.id === payload?.id) ?? listings[0] };
    if (action === 'getPublicSiteImages') data = {
      images: {
        'placement:portrait': { src: '/portrait.svg', altText: 'Portrait internship image', contentType: 'image/svg+xml', mediaKind: 'image' },
        'placement:landscape': { src: '/landscape.svg', altText: 'Landscape internship image', contentType: 'image/svg+xml', mediaKind: 'image' },
      },
      collections: {},
    };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
  });
  await context.route('**/portrait.svg', (route) => route.fulfill({ status: 200, contentType: 'image/svg+xml', body: portraitSvg }));
  await context.route('**/landscape.svg', (route) => route.fulfill({ status: 200, contentType: 'image/svg+xml', body: landscapeSvg }));
}

async function assertFramesFit(page, selector = '.internship-image') {
  const viewport = page.viewportSize();
  expect(viewport).not.toBeNull();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width + 1);
  for (const frame of await page.locator(selector).all()) {
    const frameBox = await frame.boundingBox();
    expect(frameBox).not.toBeNull();
    expect(frameBox.x).toBeGreaterThanOrEqual(-1);
    expect(frameBox.x + frameBox.width).toBeLessThanOrEqual(viewport.width + 1);
    const media = frame.locator('.internship-image__media');
    const mediaBox = await media.boundingBox();
    await expect(media).toHaveCSS('object-fit', 'contain');
    if (mediaBox) {
      expect(mediaBox.x).toBeGreaterThanOrEqual(frameBox.x - 1);
      expect(mediaBox.y).toBeGreaterThanOrEqual(frameBox.y - 1);
      expect(mediaBox.x + mediaBox.width).toBeLessThanOrEqual(frameBox.x + frameBox.width + 1);
      expect(mediaBox.y + mediaBox.height).toBeLessThanOrEqual(frameBox.y + frameBox.height + 1);
    }
  }
}

test.describe('internship image presentation', () => {
  test('portrait, landscape, and missing images stay inside grid and list cards', async ({ page, context }) => {
    await mockInternships(context);
    for (const width of [375, 768, 1024, 1366]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/internships');
      await expect(page.getByRole('heading', { name: 'Open internships' })).toBeVisible();
      await expect(page.locator('.internship-image')).toHaveCount(3);
      await assertFramesFit(page);
      await page.getByRole('button', { name: 'List' }).click();
      await expect(page.locator('.placement-card--list')).toHaveCount(3);
      await assertFramesFit(page);
      await expect(page.getByRole('img', { name: 'Portrait internship image' })).toBeVisible();
      await expect(page.getByRole('img', { name: 'Landscape internship image' })).toBeVisible();
      await expect(page.getByRole('img', { name: 'Missing image placement' })).toBeVisible();
    }
  });

  test('detail image remains bounded when the header collapses on narrow screens', async ({ page, context }) => {
    await mockInternships(context);
    for (const [width, height] of [[375, 900], [768, 900], [1440, 900]]) {
      await page.setViewportSize({ width, height });
      await page.goto('/internships/portrait');
      await expect(page.getByRole('heading', { name: 'Portrait placement' })).toBeVisible();
      await expect(page.locator('.internship-image--detail')).toBeVisible();
      await assertFramesFit(page, '.internship-image--detail');
    }
  });
});
