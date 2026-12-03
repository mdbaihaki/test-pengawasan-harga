import { create } from 'zustand';
import { famaApi } from './api';

/**
 * Slicer settings shared by everyone: they live on the server, so every
 * browser shows the same list. A copy is kept in localStorage only as a
 * fallback for when the server cannot be reached.
 *
 * It stores what is HIDDEN, not what is shown, so a variety added to the data
 * later appears in the slicers by default instead of being silently left out.
 */
const STORAGE_KEY = 'fama.slicer-settings.v1';

function readLocal(): string[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed?.hiddenVarieti)
      ? parsed.hiddenVarieti.filter((v: unknown): v is string => typeof v === 'string')
      : [];
  } catch {
    return [];
  }
}

function writeLocal(hiddenVarieti: string[]) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ hiddenVarieti }));
  } catch {
    // Storage may be blocked (private mode); the server copy is what matters.
  }
}

interface SettingsState {
  /** Varieties hidden from the Varieti slicer. A jenis disappears once all of its varieties are hidden. */
  hiddenVarieti: string[];
  /** True once the settings have been read (it can only happen in the browser). */
  loaded: boolean;
  load: () => Promise<void>;
  /** Saves to the server. Rejects when the PIN is wrong or the server is unreachable. */
  save: (hiddenVarieti: string[], pin: string) => Promise<void>;
}

export const useSettingsStore = create<SettingsState>((set) => ({
  hiddenVarieti: [],
  loaded: false,

  // Read after mount rather than at import time, so the first client render
  // matches the server-rendered HTML.
  load: async () => {
    try {
      const res = await famaApi.getSettings();
      const saved = res.data;
      // Nothing saved on the server yet: keep whatever this browser had.
      const hidden = saved.updatedAt ? saved.hiddenVarieti : readLocal();
      if (saved.updatedAt) writeLocal(hidden);
      set({ hiddenVarieti: hidden, loaded: true });
    } catch {
      set({ hiddenVarieti: readLocal(), loaded: true }); // server unreachable: use the browser copy
    }
  },

  save: async (hiddenVarieti, pin) => {
    const res = await famaApi.saveSettings(hiddenVarieti, pin);
    writeLocal(res.data.hiddenVarieti);
    set({ hiddenVarieti: res.data.hiddenVarieti });
  },
}));
