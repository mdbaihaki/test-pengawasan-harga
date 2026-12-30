# Deploying the API on an always-on server

> **Not the current setup.** The API now runs on Vercel (see the README). Keep this
> guide only if you move the API to your own server. Note that the current variety
> list is in Vercel's Redis storage, not in `slicer-settings.json`.

Goal: the Vercel dashboard no longer depends on the laptop. The API runs as a
service on a small Linux server (Ubuntu/Debian assumed), behind HTTPS.

Human steps not covered here: buying the server, pointing a DNS name at it,
entering secrets, holding the server login.

## Why HTTPS is required

The Vercel site is served over HTTPS, and the browser calls the API directly
(`NEXT_PUBLIC_API_URL`). Browsers block HTTP calls from an HTTPS page, so the
API must have an HTTPS address, e.g. `https://api.example.com`. Caddy (below)
gets and renews the certificate automatically.

## Environment variables (names only)

API (`/etc/fama-dashboard/api.env`, template in `deploy/env/api.env.example`):

| Name | Required | Notes |
|---|---|---|
| `NODE_ENV` | yes | `production` (turns off the localhost CORS allowance and stack traces in errors) |
| `PORT` | yes | `3001` (Caddy forwards to it) |
| `CORS_ORIGIN` | yes | exactly the Vercel origin, e.g. `https://test-pengawasan-harga.vercel.app`; no wildcard, no list |
| `PBI_TENANT_ID` | yes | |
| `PBI_CLIENT_ID` | yes | |
| `PBI_CLIENT_SECRET` | yes | |
| `PBI_WORKSPACE_ID` | yes | |
| `PBI_DATASET_ID` | yes | |
| `PBI_REPORT_ID` | yes | `<reportGuid>/<pageName>` for `/laporan` |
| `SETTINGS_ADMIN_PIN` | yes | saves slicer settings; also guards `GET /api/v1/powerbi/test` |
| `SETTINGS_FILE` | recommended | `/var/lib/fama-dashboard/slicer-settings.json` |
| `LOG_LEVEL`, `API_PREFIX`, `PBI_AUTHORITY`, `PBI_SCOPE` | optional | defaults are fine |

Frontend (Vercel project settings → Environment Variables):

| Name | Notes |
|---|---|
| `NEXT_PUBLIC_API_URL` | `https://api.example.com` (no trailing slash). Baked in at build time, so redeploy after changing it. |
| `NEXT_PUBLIC_API_VERSION` | optional, default `v1` |

The laptop's `apps/api/.env` also holds old unused names (`DATABASE_URL`,
`REDIS_URL`, `JWT_*`, `SMTP_*`, ...). Do not copy those to the server.

## Timeouts

- Each Power BI query gets at most 50 s in total, including the token request
  and up to 3 retries on HTTP 429/503 (each attempt at most 30 s).
- The frontend waits 60 s, so it always receives the API's answer (data or a
  clear error) instead of cutting it off.

## Deployment steps

```bash
# 1. Software (once)
sudo apt update && sudo apt install -y git caddy
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash - && sudo apt install -y nodejs
sudo useradd --system --home /opt/fama-dashboard --shell /usr/sbin/nologin fama

# 2. Code
sudo git clone <repo-url> /opt/fama-dashboard
sudo chown -R fama:fama /opt/fama-dashboard
cd /opt/fama-dashboard/apps/api
sudo -u fama npm ci
sudo -u fama npm run build
sudo -u fama npm prune --omit=dev      # leaves no nodemon / ts-node / typescript

# 3. Secrets (fill in the real values; never commit this file)
sudo mkdir -p /etc/fama-dashboard
sudo cp /opt/fama-dashboard/deploy/env/api.env.example /etc/fama-dashboard/api.env
sudo nano /etc/fama-dashboard/api.env
sudo chown root:root /etc/fama-dashboard/api.env && sudo chmod 600 /etc/fama-dashboard/api.env

# 4. Slicer settings: copy the CURRENT file from the laptop
#    (apps/api/data/slicer-settings.json). It is not in git.
sudo mkdir -p /var/lib/fama-dashboard
sudo cp slicer-settings.json /var/lib/fama-dashboard/slicer-settings.json
sudo chown -R fama:fama /var/lib/fama-dashboard

# 5. Service
sudo cp /opt/fama-dashboard/deploy/systemd/fama-api.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now fama-api

# 6. HTTPS (edit the domain name in the file first)
sudo cp /opt/fama-dashboard/deploy/caddy/Caddyfile /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

7. In Vercel: set `NEXT_PUBLIC_API_URL=https://api.example.com`, then
   **Redeploy** the frontend.
8. If Vercel builds from GitHub: Project Settings → General → **Root Directory
   = `apps/web`**. For CLI deploys run `vercel` from `apps/web` (the
   `.vercel` link moved there with the rest of the frontend).

### Service operation

| Task | systemd | PM2 alternative (`deploy/pm2/ecosystem.config.js`) |
|---|---|---|
| Status | `systemctl status fama-api` | `pm2 status` |
| Logs (live) | `journalctl -u fama-api -f` | `pm2 logs fama-api` |
| Restart | `sudo systemctl restart fama-api` | `pm2 restart fama-api` |
| Stop | `sudo systemctl stop fama-api` | `pm2 stop fama-api` |
| Start on boot | `enable` (step 5) | `pm2 save && pm2 startup` |

The unit restarts the API on failure after 5 s.

### Updating later

```bash
cd /opt/fama-dashboard && sudo -u fama git pull
cd apps/api && sudo -u fama npm ci && sudo -u fama npm run build && sudo -u fama npm prune --omit=dev
sudo systemctl restart fama-api
```

## Verification checklist (after deploying)

Use `PIN` only on your own machine; do not paste it into shared chats.

- [ ] Health: `curl https://api.example.com/health` → `"status":"healthy"`
- [ ] HTTPS certificate valid (browser shows the lock icon on the API URL)
- [ ] CORS: `curl -sI -H "Origin: https://<vercel-site>" https://api.example.com/health` shows `access-control-allow-origin: https://<vercel-site>`; any other Origin gets 403
- [ ] Security: `curl -X POST https://api.example.com/api/v1/powerbi/query` → 404; `curl https://api.example.com/api/v1/powerbi/test` → 401; with `-H "x-admin-pin: PIN"` → 200
- [ ] Map loads on the Vercel site, both normal and full screen (Skrin penuh), Negeri and Daerah
- [ ] A slow variety still loads. Pick one that previously hit Power BI 429 and switch quickly between a few varieties; panels fill in, no "timeout" errors
- [ ] Slicer settings: open the gear, save with the PIN, reload the page in another browser: same list
- [ ] Settings survive a restart: `sudo systemctl restart fama-api`, reload: list unchanged
- [ ] `/laporan` shows the embedded Power BI report
- [ ] Run `powershell -File scripts/bench-api.ps1 -Base https://api.example.com` from a PC: every endpoint 200

## Fallback (laptop)

Keep the laptop scheduled tasks until the server has run stably for a while.
To switch back: set `NEXT_PUBLIC_API_URL` in Vercel to the old address and redeploy.
