import axios from 'axios';

/**
 * Power BI REST API service.
 *
 * Authenticates as an Azure AD service principal (client credentials flow)
 * and runs DAX queries against a Power BI dataset via the Execute Queries API.
 *
 * Required environment variables (see apps/api/.env):
 *   PBI_TENANT_ID, PBI_CLIENT_ID, PBI_CLIENT_SECRET,
 *   PBI_WORKSPACE_ID, PBI_DATASET_ID
 */

interface PowerBIConfig {
  tenantId: string;
  clientId: string;
  clientSecret: string;
  workspaceId: string;
  datasetId: string;
  authority: string;
  scope: string;
}

interface CachedToken {
  accessToken: string;
  expiresAt: number; // epoch ms
}

export interface EmbedConfig {
  reportId: string;
  reportName: string;
  embedUrl: string;
  embedToken: string; // View-only embed token (safe to send to the browser)
  expiration: string; // ISO timestamp
  defaultPage?: string;
  pages: { name: string; displayName: string }[];
}

export class PowerBIService {
  private static cachedToken: CachedToken | null = null;
  // Short-lived DAX result cache: repeated identical queries (weeks, hierarchy,
  // map data while clicking through states) skip Power BI entirely, which also
  // keeps bursts below the 429 throttle.
  private static queryCache = new Map<string, { rows: Record<string, any>[]; expiresAt: number }>();
  // Identical queries already on their way to Power BI: later callers wait for
  // the same answer instead of sending the query again.
  private static inFlight = new Map<string, Promise<Record<string, any>[]>>();

  private static readonly CACHE_TTL_MS = 5 * 60 * 1000;
  // A long-running server would otherwise keep every expired entry forever.
  private static readonly CACHE_PRUNE_AT = 500;
  private static readonly CACHE_MAX = 1000;

  /**
   * Total time one query may take, including the token request and every
   * 429/503 retry. Kept below the frontend HTTP timeout (60 s) so the browser
   * always gets the backend's answer instead of cutting it off.
   */
  static readonly QUERY_BUDGET_MS = 50_000;
  private static readonly ATTEMPT_TIMEOUT_MS = 30_000;

  private static cacheSet(key: string, rows: Record<string, any>[]) {
    const now = Date.now();
    if (this.queryCache.size >= this.CACHE_PRUNE_AT) {
      for (const [k, v] of this.queryCache) if (v.expiresAt <= now) this.queryCache.delete(k);
    }
    while (this.queryCache.size >= this.CACHE_MAX) {
      const oldest = this.queryCache.keys().next().value;
      if (oldest === undefined) break;
      this.queryCache.delete(oldest);
    }
    this.queryCache.set(key, { rows, expiresAt: now + this.CACHE_TTL_MS });
  }

  private static getConfig(): PowerBIConfig {
    const config: PowerBIConfig = {
      tenantId: process.env.PBI_TENANT_ID || '',
      clientId: process.env.PBI_CLIENT_ID || '',
      clientSecret: process.env.PBI_CLIENT_SECRET || '',
      workspaceId: process.env.PBI_WORKSPACE_ID || '',
      datasetId: process.env.PBI_DATASET_ID || '',
      authority: process.env.PBI_AUTHORITY || 'https://login.microsoftonline.com',
      scope: process.env.PBI_SCOPE || 'https://analysis.windows.net/powerbi/api/.default',
    };

    const missing = (['tenantId', 'clientId', 'clientSecret', 'workspaceId', 'datasetId'] as const).filter(
      (key) => !config[key]
    );

    if (missing.length > 0) {
      throw new Error(
        `Power BI configuration incomplete. Missing env values: ${missing
          .map((k) => `PBI_${k.replace(/[A-Z]/g, (m) => '_' + m).toUpperCase()}`)
          .join(', ')}. Please fill them in backend/.env.`
      );
    }

    return config;
  }

  /**
   * Get a valid access token, using a short in-memory cache to avoid
   * re-authenticating on every request.
   */
  static async getAccessToken(): Promise<string> {
    const now = Date.now();

    if (this.cachedToken && this.cachedToken.expiresAt > now + 60_000) {
      return this.cachedToken.accessToken;
    }

    const config = this.getConfig();
    const tokenUrl = `${config.authority}/${config.tenantId}/oauth2/v2.0/token`;

    const params = new URLSearchParams();
    params.append('grant_type', 'client_credentials');
    params.append('client_id', config.clientId);
    params.append('client_secret', config.clientSecret);
    params.append('scope', config.scope);

    try {
      const response = await axios.post(tokenUrl, params, {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        timeout: 15000,
      });

      const accessToken: string = response.data.access_token;
      const expiresIn: number = response.data.expires_in || 3600;

      this.cachedToken = {
        accessToken,
        expiresAt: now + expiresIn * 1000,
      };

      return accessToken;
    } catch (error: any) {
      const detail = error.response?.data?.error_description || error.message;
      throw new Error(`Failed to authenticate with Azure AD for Power BI: ${detail}`);
    }
  }

  /**
   * Execute a DAX query against the configured dataset and return the
   * first result table's rows.
   *
   * @param daxQuery A DAX query string, e.g.
   *   "EVALUATE TOPN(100, 'PriceData')"
   */
  static async executeQuery(daxQuery: string): Promise<Record<string, any>[]> {
    const cached = this.queryCache.get(daxQuery);
    if (cached && cached.expiresAt > Date.now()) return cached.rows;

    const pending = this.inFlight.get(daxQuery);
    if (pending) return pending;

    const request = this.runQuery(daxQuery).finally(() => this.inFlight.delete(daxQuery));
    this.inFlight.set(daxQuery, request);
    return request;
  }

  private static async runQuery(daxQuery: string): Promise<Record<string, any>[]> {
    const deadline = Date.now() + this.QUERY_BUDGET_MS;
    const config = this.getConfig();
    const token = await this.getAccessToken();

    const url = `https://api.powerbi.com/v1.0/myorg/groups/${config.workspaceId}/datasets/${config.datasetId}/executeQueries`;

    // Power BI throttles bursts of executeQueries calls with HTTP 429 (seen when
    // the dashboard fires many filter queries at once). Retry a few times with
    // backoff instead of failing the request straight away, within the budget.
    for (let attempt = 0; ; attempt++) {
    const remaining = deadline - Date.now();
    if (remaining < 1000) {
      throw new Error(`Power BI query failed: no answer within ${this.QUERY_BUDGET_MS / 1000}s`);
    }
    try {
      const response = await axios.post(
        url,
        {
          queries: [{ query: daxQuery }],
          serializerSettings: { includeNulls: true },
        },
        {
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          timeout: Math.min(this.ATTEMPT_TIMEOUT_MS, remaining),
        }
      );

      const rows = response.data?.results?.[0]?.tables?.[0]?.rows ?? [];
      this.cacheSet(daxQuery, rows);
      return rows;
    } catch (error: any) {
      const status = error.response?.status;
      if ((status === 429 || status === 503) && attempt < 3) {
        const retryAfter = Number(error.response?.headers?.['retry-after']);
        const delay = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 1000 * 2 ** attempt;
        // Only wait if a retry can still finish inside the budget.
        if (Date.now() + delay < deadline - 1000) {
          await new Promise((resolve) => setTimeout(resolve, delay));
          continue;
        }
      }
      const errObj = error.response?.data?.error;
      // Power BI nests the useful message under pbi.error / details.
      const detail =
        errObj?.['pbi.error']?.details?.[0]?.detail?.value ||
        errObj?.message ||
        error.message;
      throw new Error(`Power BI query failed: ${detail}`);
    }
    }
  }

  /**
   * PBI_REPORT_ID may be copied from the report URL as "<reportId>/<pageName>".
   * Split it into the report GUID and the optional default page name.
   */
  private static getReportRef(): { reportId: string; defaultPage?: string } {
    const raw = (process.env.PBI_REPORT_ID || '').trim();
    if (!raw) {
      throw new Error('PBI_REPORT_ID is not set in backend/.env.');
    }
    const [reportId, defaultPage] = raw.split('/');
    if (!/^[0-9a-fA-F-]{36}$/.test(reportId)) {
      throw new Error('PBI_REPORT_ID must start with the report GUID.');
    }
    return { reportId, defaultPage: defaultPage || undefined };
  }

  private static cachedEmbed: (EmbedConfig & { expiresAt: number }) | null = null;

  /**
   * Build the config the browser needs to embed the report: embed URL,
   * a View-only embed token, and the report's pages. The token is cached
   * until shortly before it expires.
   */
  static async getEmbedConfig(): Promise<EmbedConfig> {
    const now = Date.now();
    if (this.cachedEmbed && this.cachedEmbed.expiresAt > now + 5 * 60_000) {
      const { expiresAt, ...config } = this.cachedEmbed;
      void expiresAt;
      return config;
    }

    const config = this.getConfig();
    const { reportId, defaultPage } = this.getReportRef();
    const token = await this.getAccessToken();
    const headers = { Authorization: `Bearer ${token}` };
    const base = `https://api.powerbi.com/v1.0/myorg/groups/${config.workspaceId}/reports/${reportId}`;

    try {
      const [reportRes, pagesRes, tokenRes] = await Promise.all([
        axios.get(base, { headers, timeout: 15000 }),
        axios.get(`${base}/pages`, { headers, timeout: 15000 }),
        axios.post(`${base}/GenerateToken`, { accessLevel: 'View' }, { headers, timeout: 15000 }),
      ]);

      const embed: EmbedConfig = {
        reportId,
        reportName: reportRes.data.name,
        embedUrl: reportRes.data.embedUrl,
        embedToken: tokenRes.data.token,
        expiration: tokenRes.data.expiration,
        defaultPage,
        pages: (pagesRes.data.value || []).map((p: any) => ({
          name: p.name,
          displayName: p.displayName,
        })),
      };

      this.cachedEmbed = { ...embed, expiresAt: new Date(embed.expiration).getTime() };
      return embed;
    } catch (error: any) {
      const detail = error.response?.data?.error?.message || error.message;
      throw new Error(`Failed to get Power BI embed config: ${detail}`);
    }
  }

  /**
   * Lightweight connectivity check — authenticates and runs a trivial query.
   * Returns true if the dataset is reachable.
   */
  static async testConnection(): Promise<{ connected: boolean; message: string }> {
    try {
      // ROW() builds a 1-row inline table that doesn't depend on the model schema.
      await this.executeQuery('EVALUATE ROW("ping", 1)');
      return { connected: true, message: 'Power BI connection successful.' };
    } catch (error: any) {
      return { connected: false, message: error.message };
    }
  }
}
