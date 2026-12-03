import { create } from 'zustand';
import type { FamaFilter, GeoLevel } from './api';

/**
 * Dashboard filter state.
 *
 * Panels start on a single commodity variety. Without one, every panel would
 * average all 323 varieties together, which is not meaningful (and is slow).
 */
export const DEFAULT_VARIETY = 'CILI MERAH KULAI / KULAI HIBRID';

/** Price level shown by default. Peringkat always has a value (there is no "all" choice). */
export const DEFAULT_PERINGKAT = 'RUNCIT';

const DEFAULT_FILTER: FamaFilter = { varieti: DEFAULT_VARIETY, peringkat: DEFAULT_PERINGKAT };

/**
 * How the Minggu (week) filter behaves:
 *  - 'latest': follow the newest week. This is the default, and it moves on
 *              its own when a new week arrives.
 *  - 'all':    no week restriction ("Semua").
 *  - 'pick':   a specific week, stored in `filter.minggu`.
 */
export type WeekMode = 'latest' | 'all' | 'pick';

interface FilterState {
  filter: FamaFilter;
  geo: GeoLevel;
  weekMode: WeekMode;
  setFilter: (key: keyof FamaFilter, value: string | undefined) => void;
  setWeek: (mode: WeekMode, label?: string) => void;
  setGeo: (geo: GeoLevel) => void;
  reset: () => void;
}

export const useFilterStore = create<FilterState>((set) => ({
  filter: { ...DEFAULT_FILTER },
  geo: 'negeri',
  weekMode: 'latest',

  setFilter: (key, value) =>
    set((state) => {
      const next: FamaFilter = { ...state.filter };
      if (value === undefined || value === '') delete next[key];
      else next[key] = value;

      let weekMode = state.weekMode;

      // Dependent selections must not outlive the choice they depend on.
      if (key === 'jenis') delete next.varieti;
      if (key === 'tahun') {
        // A specific week belongs to one year, so fall back to the newest week.
        delete next.minggu;
        delete next.tarikh;
        if (weekMode === 'pick') weekMode = 'latest';
      }

      return { filter: next, weekMode };
    }),

  setWeek: (mode, label) =>
    set((state) => {
      const next: FamaFilter = { ...state.filter };
      delete next.tarikh; // a date belongs to one week
      if (mode === 'pick' && label) next.minggu = label;
      else delete next.minggu;
      return { weekMode: mode, filter: next };
    }),

  setGeo: (geo) => set({ geo }),

  reset: () => set({ filter: { ...DEFAULT_FILTER }, weekMode: 'latest' }),
}));

/**
 * Copy of a filter without some keys. The weekly measures ([% Naik/Turun]
 * etc.) work out their own week, and return null if a week/date is forced.
 */
export function omitFilter(filter: FamaFilter, keys: (keyof FamaFilter)[]): FamaFilter {
  const copy = { ...filter };
  for (const k of keys) delete copy[k];
  return copy;
}
