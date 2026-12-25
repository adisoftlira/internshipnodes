import { test, expect } from '@playwright/test';

async function mockHomepage(context) {
  await context.route('**/functions/v1/app-api', async (route) => {
    const { action } = route.request().postDataJSON() || {};
    let data = { records: [], applications: [], placements: [], entries: [], visits: [], assessments: [] };
    if (action === 'getPublicSiteSettings') data = { settings: null };
    if (action === 'getPublicInstitutions') data = { records: [] };
    if (action === 'getPublicInternshipListings' || action === 'getPublicContent') data = { records: [] };
    if (action === 'getPublicInsights') data = { totals: { activeUsers: 0, activeStudents: 0, placedStudents: 0, completedPlacements: 0, verifiedOrganizations: 0, verifiedInstitutions: 0 } };
    if (action === 'getPublicSiteImages') data = {
      images: {},
      collections: {
        'home.hero.redesign': {
          key: 'hero-fixture',
          name: 'Hero fixture collection',
          autoRotate: true,
          rotationIntervalMs: 4500,
          items: Array.from({ length: 5 }, (_, index) => ({
            src: `/fixture-hero-${index}.webp`,
            altText: `Fixture hero image ${index + 1}`,
            contentType: 'image/webp',
            mediaKind: 'image',
            sortOrder: index,
          })),
        },
      },
    };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
  });
}

async function openHome(page, context, reducedMotion = true) {
  await mockHomepage(context);
  if (reducedMotion) await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
}

const heroGallery = (page) => page.getByRole('region', { name: 'An intern and supervisor reviewing drawings together' });

async function hoverExposedGallerySurface(page, gallery) {
  const point = await gallery.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    for (let y = rect.top + 8; y < rect.bottom - 8; y += 12) {
      for (let x = rect.left + 8; x < rect.right - 8; x += 12) {
        const target = document.elementFromPoint(x, y);
        if (target && element.contains(target) && !target.closest('.editorial-gallery__controls')) {
          return { x, y };
        }
      }
    }
    return null;
  });
  expect(point, 'expected an exposed hero-photo surface outside the foreground copy').not.toBeNull();
  await page.mouse.move(point.x, point.y);
}

test('gallery controls navigate compositions and preserve labelled managed-image fallbacks', async ({ page, context }) => {
  await openHome(page, context);
  const gallery = heroGallery(page);
  await expect(gallery).toBeVisible();
  await expect(gallery.locator('.editorial-gallery__frame')).toHaveCount(3);
  await expect(gallery.locator('img.home-managed-image--hero')).toHaveAttribute('alt', 'An engineering intern reviews drawings with her supervisor at a Kampala office');
  await expect(gallery.locator('img.home-managed-image--hero')).toHaveAttribute('loading', 'eager');
  await expect(gallery.locator('img.home-managed-image--hero')).toHaveAttribute('fetchpriority', 'high');
  await expect(gallery.locator('.editorial-gallery__indicator')).toHaveCount(5);
  await gallery.getByRole('button', { name: 'Next image composition' }).click();
  await expect(gallery).toHaveAttribute('data-current-index', '1');
  await gallery.getByRole('button', { name: 'Show image composition 5 of 5' }).click();
  await expect(gallery).toHaveAttribute('data-current-index', '4');
  await gallery.getByRole('button', { name: 'Previous image composition' }).click();
  await expect(gallery).toHaveAttribute('data-current-index', '3');
  await expect(gallery.getByRole('button', { name: 'Automatic rotation disabled by reduced motion preference' })).toBeDisabled();
});

test('automatic rotation advances every 4.5 seconds and pauses on hover, focus, and hidden document', async ({ page, context }) => {
  test.setTimeout(45_000);
  await openHome(page, context, false);
  const gallery = heroGallery(page);
  const currentIndex = async () => Number(await gallery.getAttribute('data-current-index'));
  await expect(gallery).toHaveAttribute('data-visible', 'true');
  const initialIndex = await currentIndex();
  await page.waitForTimeout(4700);
  await expect.poll(currentIndex, { timeout: 3000 }).not.toBe(initialIndex);

  await hoverExposedGallerySurface(page, gallery);
  await page.waitForTimeout(300);
  const hoverIndex = await currentIndex();
  await page.waitForTimeout(4700);
  await expect(gallery).toHaveAttribute('data-current-index', String(hoverIndex));
  await page.locator('#home-title').hover();
  await page.waitForTimeout(300);
  const resumedIndex = await currentIndex();
  await page.waitForTimeout(4700);
  await expect.poll(currentIndex, { timeout: 3000 }).not.toBe(resumedIndex);

  await gallery.getByRole('button', { name: 'Next image composition' }).focus();
  await page.waitForTimeout(300);
  const focusedIndex = await currentIndex();
  await page.waitForTimeout(4700);
  await expect(gallery).toHaveAttribute('data-current-index', String(focusedIndex));
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForTimeout(300);
  const hiddenIndex = await currentIndex();
  await page.waitForTimeout(4700);
  await expect(gallery).toHaveAttribute('data-current-index', String(hiddenIndex));
});

test('reduced-motion disables autoplay but leaves manual and touch navigation available', async ({ page, context }) => {
  await openHome(page, context, true);
  const gallery = heroGallery(page);
  await page.waitForTimeout(4700);
  await expect(gallery).toHaveAttribute('data-current-index', '0');
  const canvas = gallery.locator('.editorial-gallery__canvas');
  await canvas.evaluate((element) => {
    element.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', clientX: 290, clientY: 120 }));
    element.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch', clientX: 170, clientY: 124 }));
  });
  await expect(gallery).toHaveAttribute('data-current-index', '1');
  await gallery.getByRole('button', { name: 'Next image composition' }).click();
  await expect(gallery).toHaveAttribute('data-current-index', '2');
});

test('editorial collage layouts fit phone, tablet, and desktop widths', async ({ page, context }) => {
  await openHome(page, context);
  for (const width of [375, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const gallery of await page.locator('.editorial-gallery').all()) {
      const bounds = await gallery.boundingBox();
      expect(bounds, `gallery has a box at ${width}px`).not.toBeNull();
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width + 1);
    }
  }
});
