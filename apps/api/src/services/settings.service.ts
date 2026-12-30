import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { kvCommand, kvEnabled } from './kv.service';

/**
 * Shared slicer settings, kept in one JSON file on the server so every
 * browser that opens the dashboard sees the same list.
 *
 * Like the browser version it stores what is HIDDEN, so a variety added to
 * the data later shows up by default.
 */
export interface SlicerSettings {
  hiddenVarieti: string[];
  updatedAt: string | null;
}

const MAX_ITEMS = 10000;
const MAX_NAME_LENGTH = 200;

const filePath = () =>
  path.resolve(process.env.SETTINGS_FILE || path.join(process.cwd(), 'data', 'slicer-settings.json'));

const KV_KEY = 'fama:slicer-settings';
const nothingSaved = (): SlicerSettings => ({ hiddenVarieti: [], updatedAt: null });

function parseSettings(raw: string): SlicerSettings {
  const parsed = JSON.parse(raw);
  const hidden = Array.isArray(parsed?.hiddenVarieti)
    ? parsed.hiddenVarieti.filter((v: unknown): v is string => typeof v === 'string')
    : [];
  return { hiddenVarieti: hidden, updatedAt: typeof parsed?.updatedAt === 'string' ? parsed.updatedAt : null };
}

export async function readSettings(): Promise<SlicerSettings> {
  if (kvEnabled()) {
    // A storage error is thrown on purpose: answering with an empty list would
    // show every variety to the public.
    const raw = await kvCommand<string | null>('GET', KV_KEY);
    return raw ? parseSettings(raw) : nothingSaved();
  }
  if (process.env.VERCEL) {
    // No permanent disk here: without storage the saved list is unknown, not empty.
    throw new Error('Settings storage is not configured (KV_REST_API_URL / KV_REST_API_TOKEN).');
  }
  try {
    return parseSettings(fs.readFileSync(filePath(), 'utf8'));
  } catch {
    return nothingSaved(); // no file yet, or unreadable: show everything
  }
}

/** Returns the cleaned list, or null when the input is not a list of short strings. */
export function sanitizeHidden(input: unknown): string[] | null {
  if (!Array.isArray(input) || input.length > MAX_ITEMS) return null;
  const out = new Set<string>();
  for (const v of input) {
    if (typeof v !== 'string' || v.length === 0 || v.length > MAX_NAME_LENGTH) return null;
    out.add(v);
  }
  return [...out];
}

export async function writeSettings(hiddenVarieti: string[]): Promise<SlicerSettings> {
  const settings: SlicerSettings = { hiddenVarieti, updatedAt: new Date().toISOString() };
  if (kvEnabled()) {
    await kvCommand('SET', KV_KEY, JSON.stringify(settings));
    return settings;
  }
  const target = filePath();
  fs.mkdirSync(path.dirname(target), { recursive: true });
  // Write to a temp file and rename, so a crash never leaves a half-written file.
  const tmp = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(settings, null, 2), 'utf8');
  fs.renameSync(tmp, target);
  return settings;
}

/** Constant-time PIN check. False when no PIN is configured. */
export function pinMatches(candidate: unknown): boolean {
  const expected = process.env.SETTINGS_ADMIN_PIN;
  if (!expected || typeof candidate !== 'string') return false;
  const a = crypto.createHash('sha256').update(candidate).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}
