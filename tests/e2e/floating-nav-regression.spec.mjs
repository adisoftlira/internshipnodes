import { expect, test } from '@playwright/test';

const viewports = [375, 768, 1024, 1366, 1440, 1920];

for (const width of viewports) {
  test(`primary navigation stays usable at ${width}px`, async ({ page }) => {
    const height = width <= 768 ? 844 : 900;
    await page.setViewportSize({ width, height });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const navigation = page.getByRole('navigation', { name: 'Main navigation' });
    const mobile = width <= 1120;

    if (mobile) {
      const mobileMenu = page.getByRole('button', { name: 'Open menu' });
      await expect(mobileMenu).toBeVisible();
      await expect(navigation).toBeHidden();
      await mobileMenu.click();
      await expect(page.getByRole('button', { name: 'Close menu' })).toHaveAttribute('aria-expanded', 'true');
      await expect(navigation).toBeVisible();
    } else {
      await expect(navigation).toBeVisible();
      await expect(page.getByRole('button', { name: 'Open menu' })).toBeHidden();
    }

    await expect(navigation.getByRole('link', { name: 'Find Placements' })).toBeVisible();
    const navBox = await navigation.boundingBox();
    expect(navBox).not.toBeNull();
    expect(navBox.x).toBeGreaterThanOrEqual(0);
    expect(navBox.x + navBox.width).toBeLessThanOrEqual(width + 1);
  });
}

test('primary navigation links and the mobile menu remain interactive', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 844 });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const navigation = page.getByRole('navigation', { name: 'Main navigation' });
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByRole('button', { name: 'Career support menu' }).click();
  await navigation.getByRole('link', { name: /^Career support/ }).click();
  await expect(page).toHaveURL(/\/career-support$/);
  await expect(page.getByRole('button', { name: 'Open menu' })).toHaveAttribute('aria-expanded', 'false');
});
