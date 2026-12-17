import { test, expect } from '@playwright/test';

const publicRoutes = [
  '/',
  '/internships',
  '/institutions',
  '/organizations',
  '/students',
  '/resources',
  '/insights',
  '/deadlines',
];
const mobileWidths = [320, 360, 375, 390, 414, 768];

async function mockPublicServices(context) {
  await context.route('**/functions/v1/app-api', async (route) => {
    const { action } = route.request().postDataJSON() || {};
    let data = { records: [], applications: [], placements: [], entries: [], visits: [], assessments: [] };
    if (action === 'getPublicSiteSettings') data = { settings: null };
    if (action === 'getPublicSitePage') data = { page: null };
    if (action === 'getPublicSiteImages') data = { images: {} };
    if (action === 'getPublicInsights') data = { totals: { activeUsers: 0, activeStudents: 0, placedStudents: 0, completedPlacements: 0, verifiedOrganizations: 0, verifiedInstitutions: 0 } };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
  });
  await context.route('https://fonts.googleapis.com/**', (route) => route.abort());
  await context.route('https://fonts.gstatic.com/**', (route) => route.abort());
  await context.route('https://embed.tawk.to/**', (route) => route.abort());
  await context.route('https://*.tawk.to/**', (route) => route.abort());
}

async function readResponsiveGeometry(page) {
  return page.evaluate(() => {
    const width = window.visualViewport?.width ?? window.innerWidth;
    const controls = [...document.querySelectorAll('main input, main select, main button, main a[href]')]
      .filter((element) => {
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
      })
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return { left: rect.left, right: rect.right, width: rect.width, height: rect.height };
      });
    return {
      visualViewportWidth: width,
      documentScrollWidth: document.documentElement.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
      outOfViewportControls: controls.filter((rect) => rect.left < -1 || rect.right > width + 1).length,
    };
  });
}

test('critical public routes fit mobile widths and match 320px visual baselines', async ({ page, context }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'mobile responsive snapshots run once in the mobile project');
  await mockPublicServices(context);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 320, height: 844 });

  for (const route of publicRoutes) {
    await page.setViewportSize({ width: 320, height: 844 });
    await page.goto(route, { waitUntil: 'load' });
    await expect(page.locator('main h1').first()).toBeVisible();
    await expect.poll(async () => {
      const geometry = await readResponsiveGeometry(page);
      return geometry.documentScrollWidth <= 320 && geometry.bodyScrollWidth <= 320;
    }, { message: `route ${route} must not overflow the 320px visual viewport` }).toBe(true);
    const geometryAt320 = await readResponsiveGeometry(page);
    expect(geometryAt320.visualViewportWidth, `${route} visual viewport`).toBe(320);
    expect(geometryAt320.outOfViewportControls, `${route} interactive controls at 320px`).toBe(0);

    if (route === '/') {
      const heroImage = page.locator('.editorial-hero img.home-managed-image--hero');
      await expect.poll(() => heroImage.evaluate((image) => image.complete && image.naturalWidth > 0)).toBe(true);
    }
    const routeName = route === '/' ? 'home' : route.slice(1);
    await expect(page).toHaveScreenshot(`perf-001-${routeName}-mobile-320.png`, {
      animations: 'disabled',
      caret: 'hide',
      fullPage: false,
      maxDiffPixelRatio: 0.015,
    });

    for (const width of mobileWidths.slice(1)) {
      await page.setViewportSize({ width, height: 844 });
      const geometry = await readResponsiveGeometry(page);
      expect(geometry.visualViewportWidth, `${route} visual viewport at ${width}px`).toBe(width);
      expect(geometry.documentScrollWidth, `${route} document at ${width}px`).toBeLessThanOrEqual(width);
      expect(geometry.bodyScrollWidth, `${route} body at ${width}px`).toBeLessThanOrEqual(width);
      expect(geometry.outOfViewportControls, `${route} controls at ${width}px`).toBe(0);
    }
  }
});

test('offscreen homepage carousel images are mounted only as the gallery approaches view', async ({ page, context }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'mobile media-loading assertions run once in the mobile project');
  await mockPublicServices(context);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/', { waitUntil: 'load' });

  const featureGallery = page.locator('.lifecycle-feature__image .editorial-gallery');
  await expect(featureGallery).toHaveAttribute('data-visible', 'false');
  await expect(featureGallery.locator('img')).toHaveCount(0);
  await featureGallery.scrollIntoViewIfNeeded();
  await expect(featureGallery).toHaveAttribute('data-visible', 'true');
  await expect(featureGallery.locator('.editorial-gallery__frame')).toHaveCount(3);
  await expect(featureGallery.locator('.editorial-gallery__frame--1 img')).toHaveAttribute('loading', 'lazy');
  await expect(featureGallery.getByRole('button', { name: 'Next image composition' })).toBeEnabled();
  const compositionCount = await featureGallery.locator('.editorial-gallery__indicator').count();
  const currentIndex = Number(await featureGallery.getAttribute('data-current-index'));
  await featureGallery.getByRole('button', { name: 'Next image composition' }).click();
  await expect(featureGallery).toHaveAttribute('data-current-index', String((currentIndex + 1) % compositionCount));
});
