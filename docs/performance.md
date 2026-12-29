# Performance report (29 Dec 2026)

Measured on the laptop (localhost, headless Chromium 1600×1000, production
builds, default filter CILI MERAH KULAI / KULAI HIBRID, RUNCIT). Real users
also pay the network hop from Vercel to the API host, which is not included.
Lighthouse was not installed; the same Core Web Vitals were collected with
Playwright (`scripts/perf-probe.js`).

## Page `/` (median of 5 runs, warm API cache)

| Metric | Before | After |
|---|---|---|
| TTFB | 3 ms | 3 ms |
| FCP | 56 ms | 60 ms |
| LCP | 360 ms | 344 ms |
| CLS | 0.0009 | 0.0009 |
| Map drawn | 304 ms | 295 ms |
| All data loaded | 305 ms | 307 ms |
| Filter switch Negeri→Daerah settled | 111 ms | 105 ms |
| INP (largest interaction) | 24 ms | 24 ms |
| Requests (API) | 46 (17) | 46 (17) |
| JS transferred | 324 KB | 324 KB |
| First Load JS `/` / `/laporan` | 267 / 145 kB | 265 / 145 kB |
| **Idle main-thread work, 5 s, map open** | **92 ms, 50 layouts** | **1 ms, 0 layouts** |

Load metrics are within run-to-run noise; the page was already fast locally.

## API (cold = Power BI queried, production build)

| Endpoint | Before | After |
|---|---|---|
| `map/change-summary` | 1,722 ms | 751–931 ms |
| `trend-spc` | 1,941 ms | ~2,000 ms (one heavy DAX query; unchanged) |
| other endpoints | 120–190 ms | 120–190 ms |
| any endpoint, cached | 0–6 ms | 0–4 ms |

Every response body is byte-identical before and after (SHA-256 fingerprint,
timestamp ignored); `/powerbi/embed` differs only in the freshly minted token.

## Bottlenecks found and changes made

1. **Map pulse timer** (`apps/web/.../price-map-inner.tsx`): a 100 ms
   `setInterval` re-rendered the whole map 10×/s even when no bubble blinks.
   Now it runs only while a bubble is blinking. Blinking in full screen is
   unchanged (verified: still animates); pixel comparison of the full page: 0
   differing pixels.
2. **Sequential N+1 queries** in `change-summary`: 1 + 10 DAX queries one
   after another. Now 3 at a time (kept low to avoid Power BI 429), results
   assembled in the original order.
3. **No sharing of identical in-flight queries**: concurrent identical
   requests each hit Power BI. Now they share one call.
4. **Unbounded cache**: expired entries were never removed (memory growth on
   an always-on server). Now pruned, capped at 1,000 entries.

## Considered and not changed (would alter output or add risk)

- Simplifying the 868 KB / 472 KB GeoJSON files: changes drawn borders.
- Lazy-loading the Recharts panels: changes what appears during load.
- `trend-spc`: the time is spent inside Power BI measures (SD limits).
  Speeding it up needs a model change in Power BI.

## Remaining risks

- Cold `trend-spc` (~2 s) and the first query after the 5-minute cache expires.
- Network latency between Vercel users and the new server (measure after go-live
  with `scripts/perf-probe.js https://<vercel-site>/ 5`).
