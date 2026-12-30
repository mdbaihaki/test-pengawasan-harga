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

Both apps run on Vercel from this repository; every push to `main` deploys both. No laptop or server is needed.

| Vercel project | Root Directory | Address |
|---|---|---|
| `test-pengawasan-harga` | `apps/web` | https://test-pengawasan-harga.vercel.app |
| `test-pengawasan-harga-api` | `apps/api` | https://test-pengawasan-harga-api.vercel.app |

API environment variables (Vercel project settings): `PBI_TENANT_ID`, `PBI_CLIENT_ID`, `PBI_CLIENT_SECRET`, `PBI_WORKSPACE_ID`, `PBI_DATASET_ID`, `PBI_REPORT_ID`, `SETTINGS_ADMIN_PIN`, `CORS_ORIGIN`, plus `KV_REST_API_URL` / `KV_REST_API_TOKEN` (added by the Upstash Redis free storage, which holds the slicer settings and the wrong-PIN count). Frontend: `NEXT_PUBLIC_API_URL`.

**Change the PIN:** Vercel → `test-pengawasan-harga-api` → Settings → Environment Variables → edit `SETTINGS_ADMIN_PIN` (no quotes needed there), then Deployments → Redeploy. Editing `apps/api/.env` changes only the local development PIN.

[docs/deployment.md](docs/deployment.md) describes the alternative of running the API on your own server.
## Shared slicer settings

The gear button chooses which Jenis Komoditi and Varieti the slicers offer. The choice is saved on the server in `apps/api/data/slicer-settings.json` (or `SETTINGS_FILE`), so every user sees the same list. Saving needs the PIN set in `SETTINGS_ADMIN_PIN`. The same PIN (header `x-admin-pin`) is needed for the admin connectivity check `GET /api/v1/powerbi/test`.
