import { Request, Response, NextFunction } from 'express';
import { pinMatches } from '../services/settings.service';

/**
 * Wrong-PIN limit. The PIN is short (4 digits), so without a limit it could be
 * guessed by trying every number. After MAX_FAILURES wrong tries within
 * WINDOW_MS, PIN checks from that address are refused until the window ends.
 *
 * Behind a reverse proxy that does not pass the visitor's address
 * (X-Forwarded-For), every visitor shares one address, so the limit then
 * applies to everyone together. That still stops guessing; the admin may have
 * to wait out the window after someone else's wrong tries.
 */
const MAX_FAILURES = 5;
const WINDOW_MS = 15 * 60 * 1000;
const failures = new Map<string, { count: number; firstAt: number }>();

const clientKey = (req: Request) => req.ip || 'unknown';

function lockedMinutesLeft(key: string): number {
  const entry = failures.get(key);
  if (!entry) return 0;
  const left = entry.firstAt + WINDOW_MS - Date.now();
  if (left <= 0) {
    failures.delete(key);
    return 0;
  }
  return entry.count >= MAX_FAILURES ? Math.ceil(left / 60_000) : 0;
}

function recordFailure(key: string) {
  const now = Date.now();
  const entry = failures.get(key);
  if (!entry || entry.firstAt + WINDOW_MS <= now) failures.set(key, { count: 1, firstAt: now });
  else entry.count++;
  // Keep the map small on a long-running server.
  if (failures.size > 1000) {
    for (const [k, v] of failures) if (v.firstAt + WINDOW_MS <= now) failures.delete(k);
  }
}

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

  const key = clientKey(req);
  const wait = lockedMinutesLeft(key);
  if (wait > 0) {
    return res
      .status(429)
      .json({ success: false, error: `Terlalu banyak cubaan PIN salah. Cuba lagi selepas ${wait} minit.` });
  }

  if (!pinMatches(req.get('x-admin-pin'))) {
    recordFailure(key);
    return res.status(401).json({ success: false, error: 'PIN tidak betul.' });
  }

  failures.delete(key);
  return next();
};
