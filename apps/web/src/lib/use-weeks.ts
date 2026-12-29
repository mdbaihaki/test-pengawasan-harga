'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { famaApi } from './api';
import { omitFilter, useFilterStore } from './filter-store';

/** "M33 : 2026" -> 202633, so labels sort chronologically. */
export function weekKey(label: string): number {
  const m = label.match(/M(\d+)\s*:\s*(\d+)/);
  return m ? parseInt(m[2]) * 100 + parseInt(m[1]) : 0;
}

/** Newest week, optionally within one year. Expects weeks sorted newest first. */
export function newestWeek(weeks: string[], tahun?: string): string | undefined {
  return weeks.find((w) => !tahun || w.endsWith(tahun)) ?? weeks[0];
}

/**
 * Week labels (newest first) that have prices under the other filters
 * (Negeri, Peringkat, Jenis Komoditi and Varieti), so the Minggu list only
 * offers weeks where the selected variety actually has data.
 *
 * The year is not sent to the server: week labels use the ISO year, which can
 * differ from the calendar year around New Year, so the year is applied to the
 * labels instead. Refetched so a new week becomes the default by itself.
 */
export function useWeeks() {
  const filter = useFilterStore((s) => s.filter);
  const weeksFilter = useMemo(() => omitFilter(filter, ['minggu', 'tarikh', 'tahun', 'gred']), [filter]);

  const query = useQuery({
    queryKey: ['fama-weeks', weeksFilter],
    queryFn: () => famaApi.getWeeks(weeksFilter),
    staleTime: 30 * 60 * 1000,
    refetchInterval: 30 * 60 * 1000,
  });

  const weeks = useMemo(
    () => [...(query.data?.data ?? [])].sort((a, b) => weekKey(b) - weekKey(a)),
    [query.data]
  );

  return { weeks, isLoading: query.isLoading, isError: query.isError && weeks.length === 0 };
}

/**
 * The week the dashboard is showing:
 *  - mode 'latest': the newest week that has data (within the selected year, if any)
 *  - mode 'pick':   the chosen week
 *  - mode 'all':    undefined (no week restriction)
 * A picked week that has no data under the current filters (for example after
 * choosing another variety) falls back to 'latest'.
 * `ready` is false until the week list has loaded, so callers don't fire a
 * query for the wrong week.
 */
export function useActiveWeek() {
  const { weeks, isLoading } = useWeeks();
  const storedMode = useFilterStore((s) => s.weekMode);
  const minggu = useFilterStore((s) => s.filter.minggu);
  const tahun = useFilterStore((s) => s.filter.tahun);

  const pickValid = !!minggu && weeks.includes(minggu);
  const mode = storedMode === 'pick' && !isLoading && !pickValid ? 'latest' : storedMode;

  const week = useMemo(() => {
    if (mode === 'all') return undefined;
    if (mode === 'pick') return minggu;
    const inYear = weeks.filter((w) => !tahun || w.endsWith(tahun));
    return inYear[0];
  }, [mode, minggu, tahun, weeks]);

  return { week, mode, ready: !isLoading };
}
