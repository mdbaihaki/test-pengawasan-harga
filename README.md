# Dashboard Pengawasan Harga (FAMA)

Price monitoring dashboard for FAMA commodities. The data comes from a Power BI dataset, queried with DAX through the Power BI REST API.

## Pages

- `/` : dashboard (filters, KPI cards, map, daily trend with SPC limits, weekly and daily tables, monthly trend)
- `/laporan` : the original Power BI report, embedded

Only the latest 5 calendar years are shown.

## Structure

```
frontend/   Next.js (App Router), Tailwind, Recharts, Leaflet, React Query, Zustand
backend/    Express + TypeScript API (Power BI queries, shared slicer settings)
```

## Setup

1. Install dependencies:
   ```bash
   npm run install:all
   ```
2. Create `backend/.env` from `backend/.env.example` and fill in the `PBI_*` values and `SETTINGS_ADMIN_PIN`.
3. Optional: create `frontend/.env.local` from `frontend/.env.example` if the API is not on `http://localhost:3001`.
4. Start both servers (frontend on :3000, backend on :3001):
   ```bash
   npm run dev
   ```

The backend does not reload on `.env` changes; restart it after editing.

## Shared slicer settings

The gear button chooses which Jenis Komoditi and Varieti the slicers offer. The choice is saved on the server in `backend/data/slicer-settings.json`, so every user sees the same list. Saving needs the PIN set in `SETTINGS_ADMIN_PIN`.
