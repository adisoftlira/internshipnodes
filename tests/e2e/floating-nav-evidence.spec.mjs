import { test } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';

const viewports = [375, 768, 1024, 1366, 1440, 1920];
const evidenceDir = 'test-results/primary-nav-evidence';

test('capture responsive primary navigation measurements and screenshots', async ({ page }) => {
  await mkdir(evidenceDir, { recursive: true });
  const measurements = [];

  for (const width of viewports) {
    const height = width <= 768 ? 844 : 900;
    await page.setViewportSize({ width, height });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const header = page.locator('header').first();
    const initialHeader = await header.boundingBox();
    const mobile = width < 1280;
    if (mobile) await page.getByRole('button', { name: 'Open menu' }).click();
    const navigation = page.getByRole('navigation', { name: mobile ? 'Mobile navigation' : 'Main navigation' });
    const navigationBox = await navigation.boundingBox();
    await page.screenshot({ path: `${evidenceDir}/primary-nav-${width}-top.png`, fullPage: false });

    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
    await page.waitForTimeout(100);
    const footer = await page.locator('footer').first().boundingBox();
    const headerAtFooter = await header.boundingBox();
    await page.screenshot({ path: `${evidenceDir}/primary-nav-${width}-footer.png`, fullPage: false });

    measurements.push({
      viewport: { width, height },
      mobileMenuBreakpoint: 1280,
      isMobileLayout: mobile,
      header: initialHeader && { x: initialHeader.x, y: initialHeader.y, width: initialHeader.width, height: initialHeader.height },
      navigation: navigationBox && { x: navigationBox.x, y: navigationBox.y, width: navigationBox.width, height: navigationBox.height },
      headerAtFooter: headerAtFooter && { x: headerAtFooter.x, y: headerAtFooter.y, width: headerAtFooter.width, height: headerAtFooter.height },
      footer: footer && { x: footer.x, y: footer.y, width: footer.width, height: footer.height },
    });
  }

  await writeFile(`${evidenceDir}/measurements.json`, JSON.stringify(measurements, null, 2));
});
