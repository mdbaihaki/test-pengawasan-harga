import { Router } from 'express';
import * as powerbiController from '../controllers/powerbi.controller';
import { requireAdminPin } from '../middleware/admin-pin.middleware';

const router = Router();

// Check Power BI connectivity (auth + dataset reachability).
// Admin only: needs the same x-admin-pin header as saving slicer settings.
router.get('/test', requireAdminPin, powerbiController.testPowerBIConnection);

// Embed config (embed URL + View-only token) for the configured report
router.get('/embed', powerbiController.getEmbedConfig);

// POST /query (run any DAX string) was removed: it was unauthenticated and
// the dashboard never used it. Every dashboard query is built server-side.

export default router;
