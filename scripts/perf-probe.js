// Page performance probe: TTFB, FCP, LCP, CLS, map render, filter latency, requests, JS size.
// Usage: node scripts/perf-probe.js <url> <runs>   (uses Playwright from apps/web)
const { createRequire } = require('module');
const path = require('path');
const { chromium } = createRequire(path.join(__dirname, '..', 'apps', 'web', 'package.json'))('playwright');

const url = process.argv[2] || 'http://localhost:3005/';
const runs = Number(process.argv[3] || 3);

async function once(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    window.__lcp = 0; window.__cls = 0; window.__inp = [];
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.interactionId) window.__inp.push(e.duration); }).observe({ type: 'event', buffered: true, durationThreshold: 16 });
  });
  const reqs = []; let jsBytes = 0; let apiCount = 0; const pending = new Set();
  page.on('request', (r) => { reqs.push(r.url()); if (r.url().includes('/api/v1/')) { apiCount++; pending.add(r); } });
  const done = (r) => pending.delete(r);
  page.on('requestfinished', async (r) => {
    done(r);
    if (r.resourceType() === 'script') { try { const s = await r.sizes(); jsBytes += s.responseBodySize; } catch {} }
  });
  page.on('requestfailed', done);

  const t0 = Date.now();
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  // Map is "rendered" when Leaflet has drawn the state polygons.
  await page.waitForSelector('.leaflet-overlay-pane path', { timeout: 120000 });
  const mapMs = Date.now() - t0;
  const waitIdle = async () => { const s = Date.now(); while (Date.now() - s < 120000) { if (pending.size === 0) { await page.waitForTimeout(400); if (pending.size === 0) return; } await page.waitForTimeout(50); } };
  await waitIdle();
  const dataMs = Date.now() - t0;
  const nav = await page.evaluate(() => {
    const n = performance.getEntriesByType('navigation')[0];
    const fcp = performance.getEntriesByName('first-contentful-paint')[0];
    return { ttfb: n.responseStart, dcl: n.domContentLoadedEventEnd, load: n.loadEventEnd, fcp: fcp ? fcp.startTime : null };
  });
  const totalReqs = reqs.length; const totalApi = apiCount;

  // Filter interaction: switch Negeri -> Daerah, time until the API settles.
  const t1 = Date.now();
  await page.getByRole('button', { name: 'Daerah', exact: true }).first().click();
  await page.waitForTimeout(50); await waitIdle();
  const filterMs = Date.now() - t1 - 400;
  const vitals = await page.evaluate(() => ({ lcp: window.__lcp, cls: window.__cls, inp: window.__inp.length ? Math.max(...window.__inp) : 0 }));
  await ctx.close();
  return { ttfb: Math.round(nav.ttfb), fcp: Math.round(nav.fcp), lcp: Math.round(vitals.lcp), cls: +vitals.cls.toFixed(4), load: Math.round(nav.load), mapMs, dataSettledMs: dataMs - 400, inpMs: Math.round(vitals.inp), filterSettleMs: filterMs, requests: totalReqs, apiRequests: totalApi, jsKB: Math.round(jsBytes / 1024) };
}

(async () => {
  const browser = await chromium.launch();
  const results = [];
  for (let i = 0; i < runs; i++) results.push(await once(browser));
  await browser.close();
  console.table(results);
  const med = {}; for (const k of Object.keys(results[0])) { const v = results.map((r) => r[k]).sort((a, b) => a - b); med[k] = v[Math.floor(v.length / 2)]; }
  console.log('MEDIAN ' + JSON.stringify(med));
})().catch((e) => { console.error(e); process.exit(1); });

