# Dashboard Pengawasan Harga (FAMA)

Price monitoring dashboard for FAMA commodities. The data comes from a Power BI dataset, queried with DAX through the Power BI REST API.

## Pages

- `/` : dashboard (filters, KPI cards, map, daily trend with SPC limits, weekly and daily tables, monthly trend)
- `/laporan` : the original Power BI report, embedded

Only the latest 5 calendar years are shown.

## Structure

```
apps/web/     Next.js frontend (App Router, Tailwind, Recharts, Leaflet, React Query, Zustand). Deployed on Vercel.
apps/api/     Express + TypeScript API (Power BI queries, embed token, shared slicer settings)
deploy/       Server files: systemd unit, PM2 config, Caddy (HTTPS) config, env example
docs/         deployment.md (server + Vercel steps, verification), performance.md
scripts/      bench-api.ps1 (API smoke test + latency), perf-probe.js (page load metrics)
```

Each app keeps its own `package.json` and lockfile. The root `package.json` only runs both together.

## Local setup (development)

1. Install dependencies:
   ```bash
   npm run install:all
   ```
2. Create `apps/api/.env` from `apps/api/.env.example` and fill in the `PBI_*` values and `SETTINGS_ADMIN_PIN`.
3. Optional: create `apps/web/.env.local` from `apps/web/.env.example` if the API is not on `http://localhost:3001`.
4. Start both servers (frontend on :3000, backend on :3001):
   ```bash
   npm run dev
   ```

The backend does not reload on `.env` changes; restart it after editing.

Checks from the root: `npm run lint`, `npm run typecheck`, `npm run build`. There are no automated tests yet; `scripts/bench-api.ps1` is the API smoke test.

## Production

The API runs as a service on an always-on server behind HTTPS: `npm ci`, `npm run build`, then `node dist/index.js` (no nodemon or ts-node). The Vercel frontend reaches it through `NEXT_PUBLIC_API_URL`. See [docs/deployment.md](docs/deployment.md).

The laptop setup (scheduled tasks "KIRO Backend" / "KIRO Frontend" running `start-backend.bat` / `start-frontend.bat` in dev mode) still works and stays as the fallback until the server is verified.

## Shared slicer settings

The gear button chooses which Jenis Komoditi and Varieti the slicers offer. The choice is saved on the server in `apps/api/data/slicer-settings.json` (or `SETTINGS_FILE`), so every user sees the same list. Saving needs the PIN set in `SETTINGS_ADMIN_PIN`. The same PIN (header `x-admin-pin`) is needed for the admin connectivity check `GET /api/v1/powerbi/test`.
