import { expect, test } from '@playwright/test';

const viewports = [375, 768, 1024, 1366, 1440, 1920];

for (const width of viewports) {
  test(`primary navigation stays usable at ${width}px`, async ({ page }) => {
    const height = width <= 768 ? 844 : 900;
    await page.setViewportSize({ width, height });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const mobile = width < 1280;

    if (mobile) {
      const mobileMenu = page.getByRole('button', { name: 'Open menu' });
      await expect(mobileMenu).toBeVisible();
      await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeHidden();
      await mobileMenu.click();
      await expect(page.getByRole('dialog', { name: 'Menu' })).toBeVisible();
      await expect(page.getByRole('navigation', { name: 'Mobile navigation' })).toBeVisible();
      await page.locator('[data-slot="sheet-content"]').evaluate(async (element) => {
        await Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished.catch(() => undefined)));
      });
    } else {
      await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Open menu' })).toBeHidden();
    }

    const navigation = page.getByRole('navigation', { name: mobile ? 'Mobile navigation' : 'Main navigation' });
    await expect(navigation.getByRole('link', { name: 'Find Placements' })).toBeVisible();
    const navBox = await navigation.boundingBox();
    expect(navBox).not.toBeNull();
    expect(navBox.x).toBeGreaterThanOrEqual(0);
    expect(navBox.x + navBox.width).toBeLessThanOrEqual(width + 2);
  });
}

test('primary navigation links and the mobile menu remain interactive', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 844 });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const menu = page.getByRole('button', { name: 'Open menu' });
  await menu.click();
  const navigation = page.getByRole('navigation', { name: 'Mobile navigation' });
  await navigation.getByRole('link', { name: 'Career Support Desk' }).click();
  await expect(page).toHaveURL(/\/career-support$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
