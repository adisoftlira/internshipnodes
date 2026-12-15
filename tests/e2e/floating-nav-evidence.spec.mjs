import { test } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';

const viewports = [375, 768, 1024, 1366, 1440, 1920];
const evidenceDir = 'test-results/floating-nav-evidence';

 test('capture floating dock measurements and screenshots', async ({ page }) => {
  await mkdir(evidenceDir, { recursive: true });
  const measurements = [];

  for (const width of viewports) {
    const height = width <= 768 ? 844 : 900;
    await page.setViewportSize({ width, height });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const dock = page.locator('.reference-dock');
    const initial = await dock.boundingBox();
    const initialStyle = await dock.evaluate((element) => {
      const style = getComputedStyle(element);
      return { position: style.position, bottom: style.bottom, overflowX: style.overflowX, flexWrap: style.flexWrap };
    });
    await page.screenshot({ path: `${evidenceDir}/dock-${width}-top.png`, fullPage: false });

    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
    await page.waitForTimeout(100);
    const footer = await page.locator('.site-footer__bottom').boundingBox();
    const atFooter = await dock.boundingBox();
    await page.screenshot({ path: `${evidenceDir}/dock-${width}-footer.png`, fullPage: false });

    measurements.push({
      viewport: { width, height },
      initial: { x: initial.x, y: initial.y, width: initial.width, height: initial.height },
      footer: { x: footer.x, y: footer.y, width: footer.width, height: footer.height },
      atFooter: { x: atFooter.x, y: atFooter.y, width: atFooter.width, height: atFooter.height },
      bottomDistance: Number((height - (initial.y + initial.height)).toFixed(3)),
      scrollYDelta: Number((atFooter.y - initial.y).toFixed(3)),
      footerClearance: Number((atFooter.y - (footer.y + footer.height)).toFixed(3)),
      computed: initialStyle,
    });
  }

  await writeFile(`${evidenceDir}/measurements.json`, JSON.stringify(measurements, null, 2));
});
