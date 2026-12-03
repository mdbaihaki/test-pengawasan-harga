import { Request, Response } from 'express';
import { PowerBIService } from '../services/powerbi.service';

/**
 * GET /api/v1/powerbi/test
 * Verify that the service principal can authenticate and reach the dataset.
 */
export const testPowerBIConnection = async (_req: Request, res: Response) => {
  const result = await PowerBIService.testConnection();

  return res.status(result.connected ? 200 : 502).json({
    success: result.connected,
    message: result.message,
    timestamp: new Date(),
  });
};

/**
 * GET /api/v1/powerbi/embed
 * Embed URL + View-only embed token + page list for the configured report.
 */
export const getEmbedConfig = async (_req: Request, res: Response) => {
  try {
    const data = await PowerBIService.getEmbedConfig();
    return res.json({ success: true, data, timestamp: new Date() });
  } catch (error: any) {
    console.error('Error getting Power BI embed config:', error);
    return res.status(502).json({
      success: false,
      error: error.message || 'Failed to get embed config',
      timestamp: new Date(),
    });
  }
};

/**
 * POST /api/v1/powerbi/query
 * Body: { "dax": "EVALUATE TOPN(100, 'TableName')" }
 * Runs an arbitrary DAX query against the configured dataset.
 */
export const runPowerBIQuery = async (req: Request, res: Response) => {
  try {
    const { dax } = req.body;

    if (!dax || typeof dax !== 'string') {
      return res.status(400).json({
        success: false,
        error: 'Body must include a "dax" string with a DAX query.',
        timestamp: new Date(),
      });
    }

    const rows = await PowerBIService.executeQuery(dax);

    return res.json({
      success: true,
      data: rows,
      row_count: rows.length,
      timestamp: new Date(),
    });
  } catch (error: any) {
    console.error('Error running Power BI query:', error);
    return res.status(502).json({
      success: false,
      error: error.message || 'Failed to run Power BI query',
      timestamp: new Date(),
    });
  }
};
