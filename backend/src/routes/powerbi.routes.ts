import { Router } from 'express';
import { body } from 'express-validator';
import * as powerbiController from '../controllers/powerbi.controller';
import { validateRequest } from '../middleware/validation.middleware';

const router = Router();

// Check Power BI connectivity (auth + dataset reachability)
router.get('/test', powerbiController.testPowerBIConnection);

// Embed config (embed URL + View-only token) for the configured report
router.get('/embed', powerbiController.getEmbedConfig);

// Run an arbitrary DAX query against the configured dataset
router.post(
  '/query',
  [body('dax').isString().notEmpty(), validateRequest],
  powerbiController.runPowerBIQuery
);

export default router;
