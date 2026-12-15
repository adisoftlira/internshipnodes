import { expect, test } from '@playwright/test';

const viewports = [375, 768, 1024, 1366, 1440, 1920];

for (const width of viewports) {
  test(`floating dock stays viewport anchored at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width <= 768 ? 844 : 900 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const dock = page.locator('.reference-dock');
    await expect(dock).toBeVisible();
    const initial = await dock.boundingBox();
    const initialStyle = await dock.evaluate((element) => {
      const style = getComputedStyle(element);
      return { position: style.position, bottom: style.bottom, transform: style.transform };
    });
    expect(initial).not.toBeNull();
    expect(initialStyle.position).toBe('fixed');
    expect(initialStyle.transform).not.toBe('none');
    expect(Math.abs((initial.x + initial.width / 2) - width / 2)).toBeLessThanOrEqual(2);
    expect(initial.y).toBeGreaterThanOrEqual(0);
    expect(initial.y + initial.height).toBeLessThanOrEqual((width <= 768 ? 844 : 900) + 1);

    const heroSearch = page.locator('.hero-search');
    if (await heroSearch.count()) {
      const heroBox = await heroSearch.boundingBox();
      expect(heroBox).not.toBeNull();
      expect(initial.y > heroBox.y + heroBox.height || initial.y + initial.height < heroBox.y).toBe(true);
    }

    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
    await page.waitForTimeout(100);
    const afterScroll = await dock.boundingBox();
    expect(afterScroll).not.toBeNull();
    expect(Math.abs(afterScroll.y - initial.y)).toBeLessThanOrEqual(2);
    const footerContent = await page.locator('.site-footer__bottom').boundingBox();
    expect(footerContent).not.toBeNull();
    expect(footerContent.y + footerContent.height).toBeLessThanOrEqual(afterScroll.y - 8);

    await page.setViewportSize({ width: Math.max(320, width - 24), height: width <= 768 ? 760 : 820 });
    await page.waitForTimeout(50);
    const afterResize = await dock.boundingBox();
    expect(afterResize).not.toBeNull();
    expect(Math.abs((afterResize.x + afterResize.width / 2) - Math.max(320, width - 24) / 2)).toBeLessThanOrEqual(2);
  });
}

test('floating dock navigation and mobile menu remain interactive', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 844 });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.locator('.reference-dock a', { hasText: 'Resources' }).click();
  await expect(page).toHaveURL(/\/resources$/);
  await page.locator('.reference-dock a', { hasText: 'Home' }).evaluate((link) => link.click());
  await expect(page).toHaveURL(/\/$/);

  const mobileMenu = page.locator('.mobile-menu-button');
  await expect(mobileMenu).toBeVisible();
  await mobileMenu.click();
  await expect(page.locator('.primary-nav.primary-nav--open')).toBeVisible();
});
