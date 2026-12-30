import { Request, Response } from 'express';
import { pinMatches, readSettings, sanitizeHidden, writeSettings } from '../services/settings.service';

const storageError = (res: Response, error: unknown) => {
  console.error('Slicer settings storage error:', (error as Error).message);
  return res.status(502).json({ success: false, error: 'Tetapan tidak dapat dicapai. Cuba lagi.' });
};

export const getSettings = async (_req: Request, res: Response) => {
  try {
    const data = await readSettings();
    return res.json({ success: true, data, timestamp: new Date().toISOString() });
  } catch (error) {
    return storageError(res, error);
  }
};

/** Reached only with the correct PIN (requireAdminPin runs first). */
export const verifyPin = (_req: Request, res: Response) => {
  res.json({ success: true, timestamp: new Date().toISOString() });
};

export const putSettings = async (req: Request, res: Response) => {
  if (!process.env.SETTINGS_ADMIN_PIN) {
    return res
      .status(503)
      .json({ success: false, error: 'Tetapan dikongsi belum diaktifkan (SETTINGS_ADMIN_PIN tiada di pelayan).' });
  }

  if (!pinMatches(req.get('x-admin-pin'))) {
    return res.status(401).json({ success: false, error: 'PIN tidak betul.' });
  }

  const hidden = sanitizeHidden(req.body?.hiddenVarieti);
  if (!hidden) {
    return res.status(400).json({ success: false, error: 'hiddenVarieti mesti senarai nama varieti.' });
  }

  try {
    const saved = await writeSettings(hidden);
    return res.json({ success: true, data: saved, timestamp: new Date().toISOString() });
  } catch (error) {
    return storageError(res, error);
  }
};
