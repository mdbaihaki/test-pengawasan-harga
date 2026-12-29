import axios, { AxiosInstance, AxiosRequestConfig } from 'axios';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';
const API_VERSION = process.env.NEXT_PUBLIC_API_VERSION || 'v1';

// The response interceptor below unwraps `response.data`, so every call
// through this client actually resolves to the response body (T), not an
// AxiosResponse<T>. This interface reflects that at the type level.
interface ApiInstance extends Omit<AxiosInstance, 'get' | 'post' | 'put' | 'patch' | 'delete'> {
  get<T = any>(url: string, config?: AxiosRequestConfig): Promise<T>;
  post<T = any>(url: string, data?: any, config?: AxiosRequestConfig): Promise<T>;
  put<T = any>(url: string, data?: any, config?: AxiosRequestConfig): Promise<T>;
  patch<T = any>(url: string, data?: any, config?: AxiosRequestConfig): Promise<T>;
  delete<T = any>(url: string, config?: AxiosRequestConfig): Promise<T>;
}

// The backend gives each Power BI query up to 50 s (including 429/503
// retries) and always answers within that budget. Wait a little longer than
// that, so a slow variety is never cut off by the browser first.
const API_TIMEOUT_MS = 60_000;

const apiClient = axios.create({
  baseURL: `${API_BASE_URL}/api/${API_VERSION}`,
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: API_TIMEOUT_MS,
}) as ApiInstance;

// Request interceptor
apiClient.interceptors.request.use(
  (config) => {
    // You can add authentication tokens here if needed
    // const token = localStorage.getItem('token');
    // if (token) {
    //   config.headers.Authorization = `Bearer ${token}`;
    // }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Response interceptor
apiClient.interceptors.response.use(
  (response) => response.data,
  (error) => {
    console.warn('API Error:', error.response?.data || error.message);
    
    // Handle specific error codes
    if (error.response?.status === 401) {
      // Handle unauthorized access
      console.error('Unauthorized access');
      // Redirect to login or show message
    }
    
    if (error.response?.status === 404) {
      return Promise.reject(new Error('Resource not found'));
    }
    
    if (error.response?.status === 500) {
      return Promise.reject(new Error('Internal server error'));
    }
    
    return Promise.reject(error);
  }
);

export default apiClient;

// ---------------------------------------------------------------------------
// Power BI report embedding
// ---------------------------------------------------------------------------

export interface PowerBIEmbedConfig {
  reportId: string;
  reportName: string;
  embedUrl: string;
  embedToken: string;
  expiration: string;
  defaultPage?: string;
  pages: { name: string; displayName: string }[];
}

export const powerbiApi = {
  getEmbed: () =>
    apiClient.get<{ success: boolean; data: PowerBIEmbedConfig; error?: string }>('/powerbi/embed'),
};

// ---------------------------------------------------------------------------
// FAMA price data (Power BI) API
// ---------------------------------------------------------------------------

export type FamaFilter = {
  kategori?: string;
  kumpulan?: string;
  jenis?: string;
  varieti?: string;
  gred?: string;
  negeri?: string;
  daerah?: string;
  peringkat?: string;
  tahun?: string;
  minggu?: string;
  tarikh?: string;
};

export type HierarchyLevel =
  | 'kategori' | 'kumpulan' | 'jenis' | 'varieti' | 'gred' | 'negeri' | 'daerah' | 'peringkat';

export type GeoLevel = 'negeri' | 'daerah' | 'lokaliti';

export interface FamaResponse<T> {
  success: boolean;
  data: T;
  error?: string;
  timestamp: string;
}

export interface FamaLatestRow {
  Peringkat: string;
  Unit: string;
  'Harga Purata': number;
  'Harga Min': number;
  'Harga Max': number;
  'Bil Rekod': number;
  'Tarikh Terkini': string;
}

export interface FamaTrendRow {
  pricedate: string;
  Peringkat: string;
  'Harga Purata': number;
}

export interface FamaStateRow {
  negeri: string;
  Peringkat: string;
  'Harga Purata': number;
  'Bil Rekod': number;
}

export interface FamaOverview {
  'Bil Varieti'?: number;
  'Bil Negeri'?: number;
  'Bil Rekod'?: number;
  'Harga Purata'?: number;
  'Harga Min'?: number;
  'Harga Max'?: number;
  'Tarikh Terkini'?: string;
}

export const famaApi = {
  getHierarchy: (level: HierarchyLevel, filter?: FamaFilter) =>
    apiClient.get<FamaResponse<string[]>>(`/fama/hierarchy/${level}`, { params: filter }),
  getOverview: (filter?: FamaFilter) =>
    apiClient.get<FamaResponse<FamaOverview>>('/fama/overview', { params: filter }),
  getLatest: (filter?: FamaFilter) =>
    apiClient.get<FamaResponse<FamaLatestRow[]>>('/fama/latest', { params: filter }),
  getTrend: (filter?: FamaFilter, days: number = 30) =>
    apiClient.get<FamaResponse<FamaTrendRow[]>>('/fama/trend', { params: { ...filter, days } }),
  getStates: (filter?: FamaFilter) =>
    apiClient.get<FamaResponse<FamaStateRow[]>>('/fama/states', { params: filter }),

  // Power BI report panels
  getSettings: () =>
    apiClient.get<FamaResponse<{ hiddenVarieti: string[]; updatedAt: string | null }>>('/fama/settings'),
  saveSettings: (hiddenVarieti: string[], pin: string) =>
    apiClient.put<FamaResponse<{ hiddenVarieti: string[]; updatedAt: string | null }>>(
      '/fama/settings',
      { hiddenVarieti },
      { headers: { 'x-admin-pin': pin } }
    ),
  verifyPin: (pin: string) =>
    apiClient.post<{ success: boolean }>('/fama/settings/verify-pin', {}, { headers: { 'x-admin-pin': pin } }),
  getYears: () => apiClient.get<FamaResponse<number[]>>('/fama/years'),
  getCatalog: () =>
    apiClient.get<FamaResponse<{ jenis: string; varieti: string }[]>>('/fama/catalog'),
  getDates: (filter?: FamaFilter) =>
    apiClient.get<FamaResponse<string[]>>('/fama/dates', { params: filter }),
  getWeeks: (filter?: FamaFilter) =>
    apiClient.get<FamaResponse<string[]>>('/fama/weeks', { params: filter }),
  getLatestWeek: () => apiClient.get<FamaResponse<string | null>>('/fama/weeks/latest'),
  getMap: (filter?: FamaFilter, geo: GeoLevel = 'negeri') =>
    apiClient.get<FamaResponse<any[]>>('/fama/map', { params: { ...filter, geo } }),
  getStateChangeSummary: (filter?: FamaFilter) =>
    apiClient.get<FamaResponse<{ negeri: string; varieti: string; price: number | null; change: number }[]>>(
      '/fama/map/change-summary',
      { params: filter }
    ),
  getPriceRange: (filter?: FamaFilter) =>
    apiClient.get<FamaResponse<any>>('/fama/price-range', { params: filter }),
  getUnits: (filter?: FamaFilter) =>
    apiClient.get<FamaResponse<{ unit: string; rows: number }[]>>('/fama/units', { params: filter }),
  getTrendSPC: (filter?: FamaFilter, days: number = 365) =>
    apiClient.get<FamaResponse<any[]>>('/fama/trend-spc', { params: { ...filter, days } }),
  getWeekly: (filter?: FamaFilter, geo: GeoLevel = 'negeri') =>
    apiClient.get<FamaResponse<any[]>>('/fama/weekly', { params: { ...filter, geo } }),
  getDaily: (filter?: FamaFilter, geo: GeoLevel = 'negeri', limit: number = 100) =>
    apiClient.get<FamaResponse<any[]>>('/fama/daily', { params: { ...filter, geo, limit } }),
  getMonthly: (filter?: FamaFilter) =>
    apiClient.get<FamaResponse<any[]>>('/fama/monthly', { params: filter }),
};