import { Request, Response, NextFunction } from 'express';
import { pinMatches } from '../services/settings.service';

/**
 * Lets the request through only with the correct x-admin-pin header
 * (SETTINGS_ADMIN_PIN). Same check and messages as saving slicer settings.
 */
export const requireAdminPin = (req: Request, res: Response, next: NextFunction) => {
  if (!process.env.SETTINGS_ADMIN_PIN) {
    return res
      .status(503)
      .json({ success: false, error: 'Tetapan dikongsi belum diaktifkan (SETTINGS_ADMIN_PIN tiada di pelayan).' });
  }
  if (!pinMatches(req.get('x-admin-pin'))) {
    return res.status(401).json({ success: false, error: 'PIN tidak betul.' });
  }
  return next();
};
