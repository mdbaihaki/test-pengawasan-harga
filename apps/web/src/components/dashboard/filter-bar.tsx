'use client';

import { ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, RotateCcw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { famaApi, FamaFilter, HierarchyLevel } from '@/lib/api';
import { DEFAULT_VARIETY, omitFilter, useFilterStore } from '@/lib/filter-store';
import { useSettingsStore } from '@/lib/settings-store';
import { useSlicerVisibility } from '@/lib/use-slicer-visibility';
import { useActiveWeek, useWeeks } from '@/lib/use-weeks';
import { SlicerSettingsButton } from './slicer-settings';

// Value of the "Semua" entry in the Minggu dropdown (no week restriction).
const ALL_WEEKS = '__semua__';

/** "2026-08-10" -> "Isn, 10 Ogo 2026" */
function formatDay(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString('ms-MY', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

const controlClass =
  'h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 shadow-sm outline-none transition focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 disabled:bg-slate-50 disabled:text-slate-400';

// Price levels in supply-chain order (farm -> wholesale -> retail), not alphabetical.
const PERINGKAT_ORDER = ['LADANG', 'BORONG', 'RUNCIT'];

/** Orders Peringkat as Ladang, Borong, Runcit. Any other level goes last, alphabetically. */
function sortPeringkat(options: string[]): string[] {
  const rank = (p: string) => {
    const i = PERINGKAT_ORDER.indexOf(p.toUpperCase());
    return i === -1 ? PERINGKAT_ORDER.length : i;
  };
  return [...options].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

function useOptions(level: HierarchyLevel, upstream?: FamaFilter, enabled = true) {
  const query = useQuery({
    queryKey: ['fama-hierarchy', level, upstream ?? {}],
    queryFn: () => famaApi.getHierarchy(level, upstream),
    staleTime: 30 * 60 * 1000,
    enabled,
  });
  return { options: query.data?.data ?? [], isLoading: query.isLoading };
}

function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={`flex min-w-0 flex-col gap-1 ${className ?? ''}`}>
      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</span>
      {children}
    </label>
  );
}

function SelectField({
  label,
  value,
  options,
  loading,
  disabled,
  placeholder = 'Semua',
  showEmpty = true,
  formatLabel,
  onChange,
}: {
  label: string;
  value: string | undefined;
  options: string[];
  loading?: boolean;
  disabled?: boolean;
  placeholder?: string;
  /** Set to false when every choice is a real option (no blank "all" entry). */
  showEmpty?: boolean;
  formatLabel?: (value: string) => string;
  onChange: (value: string | undefined) => void;
}) {
  return (
    <Field label={label}>
      <select
        value={value ?? ''}
        disabled={loading || disabled}
        onChange={(e) => onChange(e.target.value || undefined)}
        className={controlClass}
      >
        {(showEmpty || loading) && <option value="">{loading ? 'Memuat...' : placeholder}</option>}
        {options.map((o) => (
          <option key={o} value={o}>
            {formatLabel ? formatLabel(o) : o}
          </option>
        ))}
      </select>
    </Field>
  );
}

/**
 * Searchable dropdown for the variety. Unlike a native <datalist>, it always
 * opens on the whole list (a datalist hides every entry that doesn't match the
 * text already in the box, so a chosen variety left it showing one item).
 */
function VarietyField({
  value,
  options,
  loading,
  note,
  onChange,
}: {
  value: string | undefined;
  options: string[];
  loading: boolean;
  /** Shown under the box, e.g. why the list is not what you expect. */
  note?: ReactNode;
  onChange: (value: string | undefined) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toUpperCase();
    return q ? options.filter((o) => o.toUpperCase().includes(q)) : options;
  }, [options, query]);

  // The chosen variety can drop out of the list when another filter changes.
  // Flag it instead of clearing it (clearing would average every variety).
  const unavailable = !loading && !!value && !options.includes(value);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  // Keep the highlighted row in view while moving with the arrow keys.
  useEffect(() => {
    if (!open) return;
    listRef.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const openList = () => {
    if (loading) return;
    setQuery('');
    setActive(Math.max(0, options.indexOf(value ?? '')));
    setOpen(true);
  };
  const choose = (v: string) => {
    onChange(v);
    setOpen(false);
  };

  return (
    <Field label="Varieti" className="sm:col-span-2">
      <div ref={rootRef} className="relative">
        <button
          type="button"
          disabled={loading}
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={() => (open ? setOpen(false) : openList())}
          title={unavailable ? 'Varieti ini tiada harga untuk penapis semasa' : undefined}
          className={cn(
            controlClass,
            'flex items-center justify-between gap-2 text-left',
            unavailable && 'border-amber-400 ring-2 ring-amber-300/40'
          )}
        >
          <span className={cn('truncate', !value && 'text-slate-400')}>
            {loading ? 'Memuat...' : (value ?? 'Pilih varieti')}
          </span>
          <ChevronDown className={cn('h-4 w-4 shrink-0 text-slate-400 transition-transform', open && 'rotate-180')} />
        </button>

        {open && (
          <div className="absolute left-0 right-0 z-50 mt-1 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="border-b border-slate-100 p-2">
              <input
                autoFocus
                value={query}
                placeholder={`Cari dalam ${options.length} varieti`}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setActive((i) => Math.min(i + 1, filtered.length - 1));
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setActive((i) => Math.max(i - 1, 0));
                  } else if (e.key === 'Enter') {
                    e.preventDefault();
                    if (filtered[active]) choose(filtered[active]);
                  } else if (e.key === 'Escape') {
                    setOpen(false);
                  }
                }}
                className="h-9 w-full rounded-lg border border-slate-200 px-3 text-sm outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20"
              />
            </div>
            {filtered.length === 0 ? (
              <p className="px-3 py-4 text-center text-sm text-slate-400">
                {options.length === 0 ? 'Tiada varieti untuk penapis ini.' : 'Tiada padanan.'}
              </p>
            ) : (
              <ul ref={listRef} role="listbox" className="max-h-64 overflow-y-auto py-1">
                {filtered.map((o, i) => (
                  <li
                    key={o}
                    role="option"
                    aria-selected={o === value}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => choose(o)}
                    className={cn(
                      'cursor-pointer truncate px-3 py-1.5 text-sm',
                      i === active ? 'bg-teal-50 text-teal-800' : 'text-slate-700',
                      o === value && 'font-semibold'
                    )}
                  >
                    {o}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
      {note}
    </Field>
  );
}

export function FilterBar() {
  const filter = useFilterStore((s) => s.filter);
  const setFilter = useFilterStore((s) => s.setFilter);
  const reset = useFilterStore((s) => s.reset);

  const { weeks, isLoading: weeksLoading, isError: weeksError } = useWeeks();
  const weekOptions = filter.tahun ? weeks.filter((w) => w.endsWith(filter.tahun!)) : weeks;
  const newest = weekOptions[0];
  const setWeek = useFilterStore((s) => s.setWeek);
  const storedWeekMode = useFilterStore((s) => s.weekMode);

  // Tarikh lists the days of the week in use (the selected week; the newest
  // week by default), limited to days that have prices for the current selection.
  const { week, mode: weekMode, ready: weekReady } = useActiveWeek();
  const datesFilter = { ...omitFilter(filter, ['tarikh']), minggu: week };
  const dates = useQuery({
    queryKey: ['fama-dates', datesFilter],
    queryFn: () => famaApi.getDates(datesFilter),
    enabled: weekReady && !!week,
    staleTime: 10 * 60 * 1000,
  });
  // Latest date first in the Tarikh list (ISO dates sort chronologically as text).
  const dateOptions = useMemo(
    () => [...(dates.data?.data ?? [])].sort((a, b) => b.localeCompare(a)),
    [dates.data]
  );

  // A chosen week that has no data under the current filters (e.g. after
  // picking another variety) goes back to following the newest week.
  useEffect(() => {
    if (storedWeekMode === 'pick' && weekReady && weekMode !== 'pick') setWeek('latest');
  }, [storedWeekMode, weekMode, weekReady, setWeek]);

  // Drop a chosen date that is no longer in the list (e.g. after changing another filter).
  useEffect(() => {
    if (filter.tarikh && dates.data && !dateOptions.includes(filter.tarikh)) {
      setFilter('tarikh', undefined);
    }
  }, [filter.tarikh, dates.data, dateOptions, setFilter]);

  // The years come from the backend, which keeps a rolling 5-year window.
  const years = useQuery({
    queryKey: ['fama-years'],
    queryFn: () => famaApi.getYears(),
    staleTime: 60 * 60 * 1000,
  });
  const tahunOptions = (years.data?.data ?? []).map(String);

  const negeri = useOptions('negeri');
  const peringkat = useOptions('peringkat');
  const peringkatOptions = useMemo(() => sortPeringkat(peringkat.options), [peringkat.options]);
  const jenis = useOptions('jenis');

  // The Varieti list follows every other filter (year, week, date, state,
  // price level and type), so it only offers varieties that have prices there.
  // A week the user picked narrows the list to varieties with prices that week.
  // While Minggu follows the newest week, the list is not tied to it: the week
  // moves to the newest one that has the chosen variety, so tying the list to
  // it would hide every variety missing from the newest (often partial) week.
  const varietyWeek = storedWeekMode === 'pick' ? filter.minggu : undefined;
  const varietyContext = useMemo(
    () => ({ ...omitFilter(filter, ['varieti', 'gred', 'minggu']), minggu: varietyWeek }),
    [filter, varietyWeek]
  );
  const varieti = useOptions('varieti', varietyContext);

  // Slicer settings (gear button): which jenis and varieties may be offered.
  const loadSettings = useSettingsStore((s) => s.load);
  useEffect(() => {
    loadSettings();
  }, [loadSettings]);
  const vis = useSlicerVisibility();

  const jenisOptions = useMemo(() => jenis.options.filter(vis.isJenisVisible), [jenis.options, vis.isJenisVisible]);
  // Varieties that are allowed by the settings AND have prices under the other filters.
  const pricedVarieties = useMemo(
    () => varieti.options.filter(vis.isVarietyVisible),
    [varieti.options, vis.isVarietyVisible]
  );
  const varietyListReady = !varieti.isLoading && weekReady && vis.ready;

  // If none of the allowed varieties has prices under the current filters (the
  // newest week often covers only a day or two), an empty dropdown would leave
  // no way forward. Offer the allowed list instead and say what is going on.
  const nothingPriced = varietyListReady && pricedVarieties.length === 0;
  const varietyOptions = nothingPriced ? vis.visibleVarieti : pricedVarieties;

  // If the settings hide the jenis or variety that is currently selected, move
  // to one that is still offered. Leaving it would keep the panels on an item
  // the slicer no longer lists (and clearing it would average every variety).
  useEffect(() => {
    if (!vis.ready || !vis.restricting || !varietyListReady) return;

    const jenisHidden = !!filter.jenis && !vis.isJenisVisible(filter.jenis);
    const varietyHidden = !!filter.varieti && !vis.isVarietyVisible(filter.varieti);
    if (!jenisHidden && !varietyHidden) return;

    // Prefer a variety that actually has prices right now; otherwise any allowed one.
    const pool = pricedVarieties.length > 0 ? pricedVarieties : vis.visibleVarieti;
    const fallback = pool.includes(DEFAULT_VARIETY) ? DEFAULT_VARIETY : pool[0];
    const keep = filter.varieti && !varietyHidden ? filter.varieti : fallback;

    if (jenisHidden) setFilter('jenis', undefined); // this also clears the variety...
    setFilter('varieti', keep); // ...so set it again
  }, [vis, varietyListReady, pricedVarieties, filter.jenis, filter.varieti, setFilter]);

  return (
    <div className="rounded-2xl border border-slate-100 bg-white p-4 shadow-lg shadow-teal-900/5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
        <SelectField
          label="Tahun"
          value={filter.tahun}
          options={tahunOptions}
          loading={years.isLoading}
          onChange={(v) => setFilter('tahun', v)}
        />
        <SelectField
          label="Minggu"
          // Until the week list has loaded the newest week is not known yet, so
          // show "Memuat..." (or the failure) instead of a misleading "Semua".
          value={
            weekMode === 'all' ? ALL_WEEKS : weeksLoading || weeksError ? '' : week ?? ALL_WEEKS
          }
          options={[ALL_WEEKS, ...weekOptions]}
          loading={weeksLoading}
          showEmpty={weeksError}
          placeholder="Gagal dimuat, muat semula halaman"
          formatLabel={(v) => (v === ALL_WEEKS ? 'Semua' : v)}
          onChange={(v) => {
            if (!v) return;
            if (v === ALL_WEEKS) setWeek('all');
            // Choosing the newest week keeps following the newest week as it moves.
            else if (v === newest) setWeek('latest');
            else setWeek('pick', v);
          }}
        />
        <SelectField
          label="Tarikh"
          value={filter.tarikh}
          options={dateOptions}
          loading={dates.isLoading}
          disabled={weekMode === 'all'}
          placeholder={weekMode === 'all' ? 'Pilih minggu dahulu' : 'Semua'}
          formatLabel={formatDay}
          onChange={(v) => setFilter('tarikh', v)}
        />
        <SelectField
          label="Negeri"
          value={filter.negeri}
          options={negeri.options}
          loading={negeri.isLoading}
          onChange={(v) => setFilter('negeri', v)}
        />
        <SelectField
          label="Peringkat"
          value={filter.peringkat}
          options={peringkatOptions}
          loading={peringkat.isLoading}
          showEmpty={false}
          onChange={(v) => v && setFilter('peringkat', v)}
        />
        <SelectField
          label="Jenis Komoditi"
          value={filter.jenis}
          options={jenisOptions}
          loading={jenis.isLoading || !vis.ready}
          onChange={(v) => setFilter('jenis', v)}
        />
        <VarietyField
          value={filter.varieti}
          options={varietyOptions}
          loading={!varietyListReady}
          note={
            vis.settingsUnavailable ? (
              <p className="text-[11px] leading-snug text-amber-600">
                Tetapan varieti tidak dapat dimuat. Muat semula halaman.
              </p>
            ) : nothingPriced ? (
              <p className="text-[11px] leading-snug text-amber-600">
                Tiada varieti dalam tetapan anda yang ada harga untuk penapis semasa
                {weekMode !== 'all' && week ? ` (${week})` : ''}. Senarai penuh ditunjukkan.{' '}
                {weekMode !== 'all' && (
                  <button onClick={() => setWeek('all')} className="font-medium underline">
                    Papar semua minggu
                  </button>
                )}
              </p>
            ) : undefined
          }
          onChange={(v) => setFilter('varieti', v)}
        />
      </div>

      <div className="mt-3 flex items-center justify-end gap-2">
        <SlicerSettingsButton />
        <button
          onClick={reset}
          className="inline-flex items-center gap-1.5 text-sm text-slate-500 transition-colors hover:text-teal-700"
        >
          <RotateCcw className="h-4 w-4" />
          Set semula
        </button>
      </div>
    </div>
  );
}
