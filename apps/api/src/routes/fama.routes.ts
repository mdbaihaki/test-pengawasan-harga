import { Router } from 'express';
import * as famaController from '../controllers/fama.controller';
import * as settingsController from '../controllers/settings.controller';
import { requireAdminPin } from '../middleware/admin-pin.middleware';

const router = Router();

// Cascading hierarchy dropdown values:
//   /hierarchy/kategori, /hierarchy/kumpulan?kategori=..., etc.
router.get('/hierarchy/:level', famaController.getHierarchy);

// Jenis Komoditi -> Varieti pairs (slicer settings)
router.get('/catalog', famaController.getCatalog);

// Shared slicer settings: anyone can read, saving needs the admin PIN.
// Wrong PINs are counted and limited (see admin-pin.middleware).
router.get('/settings', settingsController.getSettings);
router.put('/settings', requireAdminPin, settingsController.putSettings);
// Checks the admin PIN before the gear (Tetapan slicer) panel opens.
router.post('/settings/verify-pin', requireAdminPin, settingsController.verifyPin);

// Dates with prices under the filter (Tarikh slicer), e.g. ?minggu=M33 : 2026
router.get('/dates', famaController.getDates);

// Years covered by the dashboard (rolling 5-year window)
router.get('/years', famaController.getYears);

// Week labels (YearWeekISOv2), e.g. ?tahun=2026
router.get('/weeks', famaController.getWeeks);

// Newest week label in the whole dataset (lightweight subtitle check)
router.get('/weeks/latest', famaController.getLatestWeek);

// Original (generic) dashboard data endpoints
router.get('/overview', famaController.getOverview);
router.get('/latest', famaController.getLatestPrices);
router.get('/trend', famaController.getDailyTrend);
router.get('/states', famaController.getStateComparison);

// Power BI report panels (measure-backed)
router.get('/map', famaController.getMap);
router.get('/map/change-summary', famaController.getStateChangeSummary);
router.get('/price-range', famaController.getPriceRange);
router.get('/units', famaController.getUnits);
router.get('/trend-spc', famaController.getDailyTrendSPC);
router.get('/weekly', famaController.getWeeklyComparison);
router.get('/daily', famaController.getDailyComparison);
router.get('/monthly', famaController.getMonthlyTrend);

export default router;
