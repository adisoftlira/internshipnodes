import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { createRequire } from 'node:module';
import process from 'node:process';

const require = createRequire(new URL('../package.json', import.meta.url));
const { chromium } = require('@playwright/test');
const baseUrl = 'http://127.0.0.1:4175';
const routes = ['/', '/internships', '/institutions', '/organizations', '/students', '/resources', '/insights', '/deadlines'];
const budgets = {
  maxFirstPartyTransferBytes: 768 * 1024,
  maxScriptBytes: 300 * 1024,
  maxImageBytes: 650 * 1024,
  maxLcpMs: 8000,
  maxCls: 0.03,
  maxPageLoadMs: 10_000,
  maxLongTaskMs: 500,
  maxLabClickToHeadingMs: 1000,
};

const preview = spawn('pnpm', ['exec', 'vite', 'preview', '--host', '127.0.0.1', '--port', '4175', '--strictPort'], {
  cwd: new URL('..', import.meta.url),
  stdio: 'ignore',
  env: process.env,
});
let browser;

async function waitForPreview() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (preview.exitCode !== null) throw new Error(`Vite preview exited with code ${preview.exitCode}`);
    try {
      const response = await fetch(baseUrl);
      if (response.ok) return;
    } catch { /* Preview has not opened its socket yet. */ }
    await delay(500);
  }
  throw new Error('Vite preview did not become ready within 30 seconds');
}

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

try {
  await waitForPreview();
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || '/usr/bin/chromium',
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const context = await browser.newContext({
    baseURL: baseUrl,
    viewport: { width: 412, height: 823 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 1.75,
  });
  await mockPublicServices(context);
  await context.addInitScript(() => {
    window.__perf001 = { lcp: 0, cls: 0, clsShifts: [], longTaskMs: 0, eventDurations: [] };
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) window.__perf001.lcp = Math.max(window.__perf001.lcp, entry.startTime);
      }).observe({ type: 'largest-contentful-paint', buffered: true });
    } catch { /* LCP is unavailable in older Chromium builds. */ }
    try {
      let sessionValue = 0;
      let sessionStart = 0;
      let previousShift = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const sources = (entry.sources || []).map((source) => ({
            tag: source.node?.tagName || '',
            className: typeof source.node?.className === 'string' ? source.node.className : '',
            previousRect: source.previousRect ? { x: Math.round(source.previousRect.x), y: Math.round(source.previousRect.y), width: Math.round(source.previousRect.width), height: Math.round(source.previousRect.height) } : null,
            currentRect: source.currentRect ? { x: Math.round(source.currentRect.x), y: Math.round(source.currentRect.y), width: Math.round(source.currentRect.width), height: Math.round(source.currentRect.height) } : null,
          }));
          window.__perf001.clsShifts.push({ value: Number(entry.value.toFixed(5)), startTime: Math.round(entry.startTime), hadRecentInput: entry.hadRecentInput, sources });
          if (entry.hadRecentInput) continue;
          if (entry.startTime - previousShift > 1000 || entry.startTime - sessionStart > 5000) {
            sessionValue = entry.value;
            sessionStart = entry.startTime;
          } else sessionValue += entry.value;
          previousShift = entry.startTime;
          window.__perf001.cls = Math.max(window.__perf001.cls, sessionValue);
        }
      }).observe({ type: 'layout-shift', buffered: true });
    } catch { /* CLS is unavailable in older Chromium builds. */ }
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) window.__perf001.longTaskMs += entry.duration;
      }).observe({ type: 'longtask', buffered: true });
    } catch { /* Long-task observation is optional. */ }
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) if (entry.interactionId) window.__perf001.eventDurations.push(entry.duration);
      }).observe({ type: 'event', buffered: true, durationThreshold: 16 });
    } catch { /* Event Timing is unavailable in older Chromium builds. */ }
  });

  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message.slice(0, 160)));
  const metrics = [];
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 150,
    downloadThroughput: 180_000,
    uploadThroughput: 85_000,
    connectionType: 'cellular3g',
  });

  for (const route of routes) {
    const startedAt = Date.now();
    await page.goto(route, { waitUntil: 'load', timeout: 45_000 });
    await page.locator('main h1').first().waitFor({ state: 'visible', timeout: 15_000 });
    await page.waitForTimeout(200);
    const result = await page.evaluate(() => {
      const navigation = performance.getEntriesByType('navigation')[0];
      const sameOrigin = performance.getEntriesByType('resource').filter((entry) => {
        try { return new URL(entry.name).origin === location.origin; } catch { return false; }
      });
      const bytesFor = (test) => sameOrigin.reduce((sum, entry) => {
        let pathname = '';
        try { pathname = new URL(entry.name).pathname.toLowerCase(); } catch { return sum; }
        return test(pathname, entry) ? sum + entry.transferSize : sum;
      }, 0);
      const jsBytes = bytesFor((pathname) => /\.(m?js)$/.test(pathname));
      const imageBytes = bytesFor((pathname) => /\.(avif|gif|jpe?g|png|svg|webp)$/.test(pathname));
      const totalBytes = (navigation?.transferSize || 0) + sameOrigin.reduce((sum, entry) => sum + entry.transferSize, 0);
      return {
        lcpMs: Math.round(window.__perf001.lcp),
        cls: Number(window.__perf001.cls.toFixed(5)),
        clsShifts: window.__perf001.clsShifts,
        longTaskMs: Math.round(window.__perf001.longTaskMs),
        scriptBytes: jsBytes,
        imageBytes,
        totalFirstPartyBytes: totalBytes,
        documentLoadMs: Math.round(navigation?.loadEventEnd || 0),
        eventDurationsMs: window.__perf001.eventDurations.map((duration) => Math.round(duration)),
      };
    });
    result.route = route;
    result.pageLoadMs = Date.now() - startedAt;
    metrics.push(result);
  }

  await page.goto('/', { waitUntil: 'load' });
  await page.locator('main h1').first().waitFor({ state: 'visible' });
  const clickStartedAt = Date.now();
  await page.locator('.reference-dock a[href="/internships"]').click();
  await page.waitForURL('**/internships');
  await page.locator('main h1').first().waitFor({ state: 'visible' });
  const labClickToHeadingMs = Date.now() - clickStartedAt;
  await page.waitForTimeout(50);
  const labEventDurationMs = await page.evaluate(() => Math.max(...window.__perf001.eventDurations, 0));

  const failures = [];
  for (const result of metrics) {
    const routeBudgets = { ...budgets, maxImageBytes: result.route === '/' ? 650 * 1024 : 450 * 1024 };
    for (const [metric, maximum] of Object.entries({
      totalFirstPartyBytes: routeBudgets.maxFirstPartyTransferBytes,
      scriptBytes: routeBudgets.maxScriptBytes,
      imageBytes: routeBudgets.maxImageBytes,
      lcpMs: routeBudgets.maxLcpMs,
      cls: routeBudgets.maxCls,
      pageLoadMs: routeBudgets.maxPageLoadMs,
      longTaskMs: routeBudgets.maxLongTaskMs,
    })) {
      if (result[metric] > maximum) failures.push(`${result.route} ${metric}=${result[metric]} exceeds ${maximum}`);
    }
    if (result.lcpMs <= 0) failures.push(`${result.route} LCP was not observed`);
  }
  if (labClickToHeadingMs > budgets.maxLabClickToHeadingMs) failures.push(`home → internships lab interaction=${labClickToHeadingMs}ms exceeds ${budgets.maxLabClickToHeadingMs}ms`);
  if (labEventDurationMs > 250) failures.push(`home → internships lab event duration=${labEventDurationMs}ms exceeds 250ms`);
  if (pageErrors.length) failures.push(`browser runtime errors: ${pageErrors.join('; ')}`);

  const report = {
    method: 'Chromium production-preview lab check; mobile viewport 412x823, DPR 1.75, 4x CPU, 150ms RTT, 180KB/s download; API deterministic and third-party fonts/chat blocked',
    note: 'Interaction duration is a scripted lab approximation, not field INP. First-party resource timing excludes cross-origin transfer sizes.',
    budgets,
    labClickToHeadingMs,
    labEventDurationMs,
    routes: metrics,
    pageErrors,
    failures,
  };
  console.log(JSON.stringify(report, null, 2));
  if (failures.length) process.exitCode = 1;
  await cdp.detach();
} finally {
  if (browser) await browser.close();
  preview.kill('SIGTERM');
}
