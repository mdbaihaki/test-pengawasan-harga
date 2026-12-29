import { Request, Response } from 'express';
import { FamaService, CommodityFilter, GeoLevel } from '../services/fama.service';

/**
 * Build a CommodityFilter from request query params.
 */
function filterFromQuery(req: Request): CommodityFilter {
  const pick = (k: string) => {
    const v = req.query[k];
    return typeof v === 'string' && v.trim() !== '' ? v : undefined;
  };

  return {
    kategori: pick('kategori'),
    kumpulan: pick('kumpulan'),
    jenis: pick('jenis'),
    varieti: pick('varieti'),
    gred: pick('gred'),
    negeri: pick('negeri'),
    daerah: pick('daerah'),
    peringkat: pick('peringkat'),
    tahun: pick('tahun'),
    minggu: pick('minggu'),
    tarikh: pick('tarikh'),
  };
}

/**
 * Geographic grouping level from query (?geo=negeri|daerah|lokaliti).
 */
function geoFromQuery(req: Request): GeoLevel {
  const g = req.query.geo;
  if (g === 'daerah' || g === 'lokaliti') return g;
  return 'negeri';
}

function handleError(res: Response, error: any, label: string) {
  console.error(`Error in ${label}:`, error);
  return res.status(502).json({
    success: false,
    error: error.message || `Failed: ${label}`,
    timestamp: new Date(),
  });
}

/**
 * GET /api/v1/fama/hierarchy/:level
 * Distinct values for a hierarchy level, constrained by upstream query params.
 * level in: kategori | kumpulan | jenis | varieti | gred | negeri | peringkat
 */
export const getHierarchy = async (req: Request, res: Response) => {
  const level = req.params.level as
    | 'kategori' | 'kumpulan' | 'jenis' | 'varieti' | 'gred' | 'negeri' | 'peringkat';

  const allowed = ['kategori', 'kumpulan', 'jenis', 'varieti', 'gred', 'negeri', 'daerah', 'peringkat'];
  if (!allowed.includes(level)) {
    return res.status(400).json({
      success: false,
      error: `Invalid hierarchy level. Allowed: ${allowed.join(', ')}`,
      timestamp: new Date(),
    });
  }

  try {
    const values = await FamaService.getHierarchyValues(level, filterFromQuery(req));
    return res.json({ success: true, data: values, timestamp: new Date() });
  } catch (error) {
    return handleError(res, error, `getHierarchy(${level})`);
  }
};

/**
 * GET /api/v1/fama/overview
 */
export const getOverview = async (req: Request, res: Response) => {
  try {
    const data = await FamaService.getOverview(filterFromQuery(req));
    return res.json({ success: true, data, timestamp: new Date() });
  } catch (error) {
    return handleError(res, error, 'getOverview');
  }
};

/**
 * GET /api/v1/fama/latest
 */
export const getLatestPrices = async (req: Request, res: Response) => {
  try {
    const data = await FamaService.getLatestPrices(filterFromQuery(req));
    return res.json({ success: true, data, timestamp: new Date() });
  } catch (error) {
    return handleError(res, error, 'getLatestPrices');
  }
};

/**
 * GET /api/v1/fama/trend?days=30
 */
export const getDailyTrend = async (req: Request, res: Response) => {
  try {
    const days = Math.min(Math.max(parseInt(req.query.days as string) || 30, 1), 365);
    const data = await FamaService.getDailyTrend(filterFromQuery(req), days);
    return res.json({ success: true, data, days, timestamp: new Date() });
  } catch (error) {
    return handleError(res, error, 'getDailyTrend');
  }
};

/**
 * GET /api/v1/fama/states
 */
export const getStateComparison = async (req: Request, res: Response) => {
  try {
    const data = await FamaService.getStateComparison(filterFromQuery(req));
    return res.json({ success: true, data, timestamp: new Date() });
  } catch (error) {
    return handleError(res, error, 'getStateComparison');
  }
};

// ---------------------------------------------------------------------------
// Power BI measure–backed panels
// ---------------------------------------------------------------------------

/**
 * GET /api/v1/fama/map?geo=negeri|daerah|lokaliti
 */
export const getMap = async (req: Request, res: Response) => {
  try {
    const data = await FamaService.getMap(filterFromQuery(req), geoFromQuery(req));
    return res.json({ success: true, data, timestamp: new Date() });
  } catch (error) {
    return handleError(res, error, 'getMap');
  }
};

/**
 * GET /api/v1/fama/map/change-summary
 * Varieties by state with weekly price change of at least 20%.
 */
export const getStateChangeSummary = async (req: Request, res: Response) => {
  try {
    const data = await FamaService.getStateChangeSummary(filterFromQuery(req));
    return res.json({ success: true, data, timestamp: new Date() });
  } catch (error) {
    return handleError(res, error, 'getStateChangeSummary');
  }
};

/**
 * GET /api/v1/fama/units
 */
export const getUnits = async (req: Request, res: Response) => {
  try {
    const data = await FamaService.getUnits(filterFromQuery(req));
    return res.json({ success: true, data, timestamp: new Date() });
  } catch (error) {
    return handleError(res, error, 'getUnits');
  }
};

/**
 * GET /api/v1/fama/price-range
 */
export const getPriceRange = async (req: Request, res: Response) => {
  try {
    const data = await FamaService.getPriceRange(filterFromQuery(req));
    return res.json({ success: true, data, timestamp: new Date() });
  } catch (error) {
    return handleError(res, error, 'getPriceRange');
  }
};

/**
 * GET /api/v1/fama/trend-spc?days=365
 */
export const getDailyTrendSPC = async (req: Request, res: Response) => {
  try {
    const days = Math.min(Math.max(parseInt(req.query.days as string) || 365, 1), 2000);
    const data = await FamaService.getDailyTrendSPC(filterFromQuery(req), days);
    return res.json({ success: true, data, days, timestamp: new Date() });
  } catch (error) {
    return handleError(res, error, 'getDailyTrendSPC');
  }
};

/**
 * GET /api/v1/fama/weekly?geo=negeri|daerah|lokaliti
 */
export const getWeeklyComparison = async (req: Request, res: Response) => {
  try {
    const data = await FamaService.getWeeklyComparison(filterFromQuery(req), geoFromQuery(req));
    return res.json({ success: true, data, timestamp: new Date() });
  } catch (error) {
    return handleError(res, error, 'getWeeklyComparison');
  }
};

/**
 * GET /api/v1/fama/daily?geo=negeri|daerah|lokaliti&limit=100
 */
export const getDailyComparison = async (req: Request, res: Response) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit as string) || 100, 1), 500);
    const data = await FamaService.getDailyComparison(filterFromQuery(req), geoFromQuery(req), limit);
    return res.json({ success: true, data, timestamp: new Date() });
  } catch (error) {
    return handleError(res, error, 'getDailyComparison');
  }
};

/**
 * GET /api/v1/fama/monthly
 */
export const getMonthlyTrend = async (req: Request, res: Response) => {
  try {
    const data = await FamaService.getMonthlyTrend(filterFromQuery(req));
    return res.json({ success: true, data, timestamp: new Date() });
  } catch (error) {
    return handleError(res, error, 'getMonthlyTrend');
  }
};

/**
 * GET /api/v1/fama/catalog
 * All Jenis Komoditi -> Varieti pairs (for the slicer settings).
 */
export const getCatalog = async (_req: Request, res: Response) => {
  try {
    const data = await FamaService.getCatalog();
    return res.json({ success: true, data, timestamp: new Date() });
  } catch (error) {
    return handleError(res, error, 'getCatalog');
  }
};

/**
 * GET /api/v1/fama/dates?minggu=M33%20:%202026
 * Dates with prices under the filter (the Tarikh slicer's list).
 */
export const getDates = async (req: Request, res: Response) => {
  try {
    const data = await FamaService.getDates(filterFromQuery(req));
    return res.json({ success: true, data, timestamp: new Date() });
  } catch (error) {
    return handleError(res, error, 'getDates');
  }
};

/**
 * GET /api/v1/fama/years
 * Years the dashboard covers (rolling 5-year window), newest first.
 */
export const getYears = async (_req: Request, res: Response) => {
  return res.json({ success: true, data: FamaService.getYears(), timestamp: new Date() });
};

/**
 * GET /api/v1/fama/weeks?tahun=2026
 */
export const getWeeks = async (req: Request, res: Response) => {
  try {
    const data = await FamaService.getWeeks(filterFromQuery(req));
    return res.json({ success: true, data, timestamp: new Date() });
  } catch (error) {
    return handleError(res, error, 'getWeeks');
  }
};

/**
 * GET /api/v1/fama/weeks/latest
 * Newest week label in the whole dataset (lightweight subtitle check).
 */
export const getLatestWeek = async (_req: Request, res: Response) => {
  try {
    const data = await FamaService.getLatestWeek();
    return res.json({ success: true, data, timestamp: new Date() });
  } catch (error) {
    return handleError(res, error, 'getLatestWeek');
  }
};
