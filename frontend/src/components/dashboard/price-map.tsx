'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, CircleDollarSign, Eye, EyeOff, Maximize2, Minimize2, Moon, RotateCcw, Sun } from 'lucide-react';
import type { FeatureCollection } from 'geojson';
import { famaApi } from '@/lib/api';
import { omitFilter, useFilterStore } from '@/lib/filter-store';
import { useSlicerVisibility } from '@/lib/use-slicer-visibility';
import { useWeeks, weekKey } from '@/lib/use-weeks';
import { cn } from '@/lib/utils';
import { stateBounds } from '@/lib/map-geo';
import type { MapPoint } from './price-map-inner';

// Leaflet uses `window`, so the map renders on the client only.
const PriceMapInner = dynamic(() => import('./price-map-inner'), {
  ssr: false,
  loading: () => <div className="flex h-full items-center justify-center text-sm text-slate-400">Memuat peta...</div>,
});

// Map files in /public/geo. They only tell the map where each state or
// district is, so a bubble can be placed on it. Lokaliti has no map file.
const AREA_FILE = {
  negeri: '/geo/malaysia_state.geojson',
  daerah: '/geo/malaysia_district.geojson',
} as const;

async function loadAreas(url: string): Promise<FeatureCollection> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Gagal memuat ${url}`);
  return res.json();
}

const PERINGKAT_ORDER = ['LADANG', 'BORONG', 'RUNCIT'];

const MONTH_SHORT = ['JAN', 'FEB', 'MAC', 'APR', 'MEI', 'JUN', 'JUL', 'OGOS', 'SEP', 'OKT', 'NOV', 'DIS'];

/** Actual pricedates -> "23 NOV - 28 NOV 2026" (first to last date with data). */
function pricedateRange(dates: string[]): string | undefined {
  const sorted = [...dates].sort();
  if (!sorted.length) return undefined;
  const parse = (s: string) => {
    const [y, mo, d] = s.split('-').map(Number);
    return new Date(Date.UTC(y, mo - 1, d));
  };
  const first = parse(sorted[0]);
  const last = parse(sorted[sorted.length - 1]);
  const fmt = (d: Date) => `${String(d.getUTCDate()).padStart(2, '0')} ${MONTH_SHORT[d.getUTCMonth()]}`;
  return `${fmt(first)} - ${fmt(last)} ${last.getUTCFullYear()}`;
}

function sortPeringkat(options: string[]): string[] {
  const rank = (p: string) => {
    const i = PERINGKAT_ORDER.indexOf(p.toUpperCase());
    return i === -1 ? PERINGKAT_ORDER.length : i;
  };
  return [...options].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}


/** Varieti picker for the fullscreen overlay. A custom list (not a native
 * select) so the list keeps its scroll position between opens: the selected
 * variety stays at its current row, until the last variety in the current
 * display is selected — then it sits right under the filter. */
function VarietiDropdown({
  value,
  options,
  disabled,
  onChange,
}: {
  value?: string;
  options: string[];
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const scrollTopRef = useRef<number | null>(null);
  const selectedIndex = Math.max(0, options.indexOf(value ?? ''));

  // The list keeps its scroll position between opens, so the selected
  // variety stays at its current row. When the selected variety is the last
  // one in the current display (or outside it), the list shifts so the
  // selected variety sits right under the filter.
  useEffect(() => {
    if (!open) return;
    setHighlight(selectedIndex);
    const raf = requestAnimationFrame(() => {
      const list = listRef.current;
      const el = list?.children[selectedIndex] as HTMLElement | undefined;
      if (!list || !el) return;
      const rowH = Math.max(1, el.offsetHeight);
      const visibleRows = Math.max(1, Math.floor(list.clientHeight / rowH));
      let top = scrollTopRef.current ?? (selectedIndex < visibleRows ? 0 : el.offsetTop);
      const isLastVisible = el.offsetTop + rowH >= top + list.clientHeight - 1;
      if (el.offsetTop < top || isLastVisible) top = el.offsetTop;
      list.scrollTop = top;
      scrollTopRef.current = list.scrollTop;
    });
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  const pick = (o: string) => {
    onChange(o);
    setOpen(false);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      setOpen(false);
      return;
    }
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      setOpen(true);
      return;
    }
    if (!open) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = Math.min(options.length - 1, Math.max(0, highlight + (e.key === 'ArrowDown' ? 1 : -1)));
      setHighlight(next);
      (listRef.current?.children[next] as HTMLElement | undefined)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (options[highlight]) pick(options[highlight]);
    }
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={onKeyDown}
        className="flex h-9 w-[min(400px,62vw)] items-center justify-between gap-2 rounded-md border border-white/20 bg-white px-2 text-left text-sm font-medium text-slate-800 outline-none focus:border-teal-400 focus:ring-2 focus:ring-teal-400/30 disabled:text-slate-400"
      >
        <span className="truncate">{value ?? (disabled ? 'Memuat...' : 'Pilih varieti')}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
      </button>
      {open && (
        <div
          ref={listRef}
          role="listbox"
          onScroll={(e) => {
            scrollTopRef.current = e.currentTarget.scrollTop;
          }}
          className="absolute left-0 top-full z-[1100] mt-1 max-h-80 w-full overflow-y-auto rounded-md border border-slate-200 bg-white py-1 shadow-lg"
        >
          {options.map((o, i) => (
            <button
              key={o}
              type="button"
              role="option"
              aria-selected={o === value}
              onMouseEnter={() => setHighlight(i)}
              onClick={() => pick(o)}
              className={cn(
                'block w-full px-2 py-1.5 text-left text-sm',
                o === value ? 'bg-blue-600 font-semibold text-white' : i === highlight ? 'bg-slate-100 text-slate-800' : 'text-slate-800'
              )}
            >
              {o}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function PriceMap() {
  const filter = useFilterStore((s) => s.filter);
  const setFilter = useFilterStore((s) => s.setFilter);
  const storedWeekMode = useFilterStore((s) => s.weekMode);
  const { weeks } = useWeeks();
  const latestWeek = weeks[0];
  const geo = useFilterStore((s) => s.geo);

  // % Naik/Turun works out its own week, and is null if a week/date is forced.
  // On the Negeri tab a chosen state does not narrow the map: every state keeps its
  // bubble, and the chosen one blinks. (The Daerah tab still shows only that state's districts.)
  const mapFilter = useMemo(
    () => omitFilter(filter, geo === 'negeri' ? ['minggu', 'tarikh', 'negeri'] : ['minggu', 'tarikh']),
    [filter, geo]
  );

  const { data, isLoading, isFetching, error } = useQuery({
    queryKey: ['map', mapFilter, geo],
    queryFn: () => famaApi.getMap(mapFilter, geo),
    // Keep previous bubbles only within the same state view. On a state click
    // the zoom must happen immediately, without rendering the old state's
    // bubbles and labels inside the new state's view while data loads.
    placeholderData: (prev, prevQuery) => {
      const prevFilter = prevQuery?.queryKey?.[1] as { negeri?: string } | undefined;
      return prevFilter?.negeri === mapFilter.negeri ? prev : undefined;
    },
  });

  const areaFile = geo === 'lokaliti' ? undefined : AREA_FILE[geo];
  const areas = useQuery({
    queryKey: ['map-areas', areaFile],
    queryFn: () => loadAreas(areaFile!),
    enabled: !!areaFile,
    staleTime: Infinity,
  });

  // On the Daerah tab the map zooms to the state picked in the Negeri filter, to
  // show its districts. The Negeri tab keeps the whole-country view. The outline
  // comes from the state map file.
  const zoomToState = geo === 'daerah' && !!filter.negeri;
  const stateAreas = useQuery({
    queryKey: ['map-areas', AREA_FILE.negeri],
    queryFn: () => loadAreas(AREA_FILE.negeri),
    staleTime: Infinity,
    enabled: zoomToState || geo === 'daerah',
  });
  // The eye button (Daerah tab, zoomed to a state) hides the district labels and leaves only the bubbles.
  const [labelsVisible, setLabelsVisible] = useState(true);

  // The reset button: each click sends the map back to its starting view (the whole country, or the chosen state).
  const [resetCount, setResetCount] = useState(0);

  // Price mode: green bubbles sized by the current week's price, with name and price labels only.
  const [priceMode, setPriceMode] = useState(false);

  // Dark mode toggle for the fullscreen map (same switch as the header).
  const [dark, setDark] = useState(false);
  useEffect(() => {
    setDark(document.documentElement.classList.contains('dark'));
  }, []);
  const toggleTheme = () => {
    const next = !document.documentElement.classList.contains('dark');
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
    try {
      localStorage.setItem('kiro-theme', next ? 'dark' : 'light');
    } catch {}
  };

  // Full screen: the browser's own full screen where it exists, otherwise the map is
  // stretched over the whole page. Esc leaves either one.
  const wrapRef = useRef<HTMLDivElement>(null);
  const [apiFullscreen, setApiFullscreen] = useState(false);
  const [coverPage, setCoverPage] = useState(false);
  const fullscreen = apiFullscreen || coverPage;
  useEffect(() => {
    if (fullscreen) setDark(document.documentElement.classList.contains('dark'));
  }, [fullscreen]);

  // Negeri full screen starts with every state labelled; the eye button can still hide them.
  useEffect(() => {
    if (geo === 'negeri' && fullscreen) setLabelsVisible(true);
  }, [geo, fullscreen]);

  // Price mode is a full-screen view only; leaving full screen returns to the change view.
  useEffect(() => {
    if (!fullscreen) setPriceMode(false);
  }, [fullscreen]);

  useEffect(() => {
    const onChange = () => setApiFullscreen(!!wrapRef.current && document.fullscreenElement === wrapRef.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  useEffect(() => {
    if (!coverPage) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setCoverPage(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [coverPage]);

  const toggleFullscreen = useCallback(async () => {
    const el = wrapRef.current;
    if (!el) return;
    if (document.fullscreenElement === el) return void (await document.exitFullscreen());
    if (coverPage) return setCoverPage(false);
    if (el.requestFullscreen) {
      try {
        await el.requestFullscreen();
        return;
      } catch {
        // refused (for example inside a frame): fall back to covering the page
      }
    }
    setCoverPage(true);
  }, [coverPage]);
  const focus = useMemo(
    () => (zoomToState && filter.negeri ? stateBounds(stateAreas.data, filter.negeri) : undefined),
    [zoomToState, filter.negeri, stateAreas.data]
  );
  const showLabelToggle = (zoomToState && !!focus) || (geo === 'negeri' && fullscreen);
  const labelInfoName = geo === 'negeri' ? 'negeri' : 'daerah';
  // Price gradient: Runcit/Borong run green (low) to red (high); Ladang runs red (low) to green (high).
  const priceColorMode = filter.peringkat?.toUpperCase() === 'LADANG' ? 'high-green' : 'high-red';

  // Negeri and Daerah full screen use the same title and filters instead of the title overlay.
  const showFullscreenFilters = fullscreen && geo !== 'lokaliti';
  // Newest week in the whole dataset, so the subtitle can flag selections whose
  // latest data is older than the current latest week. This uses the lightweight
  // latest-week endpoint and only runs in fullscreen price mode, so it does not
  // compete with the map data on normal page loads or state clicks.
  const globalLatestWeekQuery = useQuery({
    queryKey: ['fama-latest-week'],
    queryFn: () => famaApi.getLatestWeek(),
    staleTime: 30 * 60 * 1000,
    enabled: showFullscreenFilters && priceMode && !!latestWeek && !isFetching,
  });
  const globalLatestWeek = globalLatestWeekQuery.data?.data ?? undefined;
  const isStaleWeek = !!latestWeek && !!globalLatestWeek && weekKey(latestWeek) < weekKey(globalLatestWeek);
  const vis = useSlicerVisibility();
  const varietyWeek = storedWeekMode === 'pick' ? filter.minggu : undefined;
  const varietyContext = useMemo(
    // Exclude negeri/daerah so clicking a state to zoom does not refetch the
    // fullscreen variety list and compete with the map data.
    () => ({ ...omitFilter(filter, ['varieti', 'gred', 'minggu', 'negeri', 'daerah']), minggu: varietyWeek }),
    [filter, varietyWeek]
  );
  const fullscreenVarieti = useQuery({
    queryKey: ['fama-hierarchy', 'varieti', varietyContext],
    queryFn: () => famaApi.getHierarchy('varieti', varietyContext),
    staleTime: 30 * 60 * 1000,
    enabled: showFullscreenFilters,
  });
  const fullscreenPeringkat = useQuery({
    queryKey: ['fama-hierarchy', 'peringkat', {}],
    queryFn: () => famaApi.getHierarchy('peringkat'),
    staleTime: 30 * 60 * 1000,
    enabled: showFullscreenFilters,
  });
  // Daerah full screen: pick a state here to zoom the map into it.
  const fullscreenNegeri = useQuery({
    queryKey: ['fama-hierarchy', 'negeri', {}],
    queryFn: () => famaApi.getHierarchy('negeri'),
    staleTime: 30 * 60 * 1000,
    enabled: showFullscreenFilters && geo === 'daerah',
  });
  const fullscreenVarietyOptions = useMemo(() => {
    const raw = fullscreenVarieti.data?.data ?? [];
    const priced = raw.filter(vis.isVarietyVisible);
    const options = vis.ready && priced.length === 0 ? vis.visibleVarieti : priced;
    return filter.varieti && !options.includes(filter.varieti) ? [filter.varieti, ...options] : options;
  }, [filter.varieti, fullscreenVarieti.data, vis.isVarietyVisible, vis.ready, vis.visibleVarieti]);
  // Actual pricedates in the latest week, so the subtitle never shows a date with no data yet.
  const pricedatesFilter = useMemo(
    () => ({ ...omitFilter(filter, ['tarikh', 'tahun', 'gred']), minggu: latestWeek }),
    [filter, latestWeek]
  );
  const pricedates = useQuery({
    queryKey: ['fama-dates', pricedatesFilter],
    queryFn: () => famaApi.getDates(pricedatesFilter),
    staleTime: 30 * 60 * 1000,
    enabled: showFullscreenFilters && priceMode && !!latestWeek && !isFetching,
  });
  const latestWeekRange = pricedateRange(pricedates.data?.data ?? []);

  const fullscreenPeringkatOptions = useMemo(() => {
    const options = sortPeringkat(fullscreenPeringkat.data?.data ?? []);
    return options.length > 0 ? options : PERINGKAT_ORDER;
  }, [fullscreenPeringkat.data]);

  // Clicking a state on the Daerah full-screen map zooms into that state.
  const handleSelectState = useCallback(
    (name: string) => {
      const norm = (v: string) => v.toUpperCase().replace(/^W\.?\s*P\.?\s*/, '').trim();
      // Clicking the current state, or outside Malaysia land (empty name), zooms back out.
      if (!name || (filter.negeri && norm(filter.negeri) === norm(name))) {
        setFilter('negeri', undefined);
        return;
      }
      const option = (fullscreenNegeri.data?.data ?? []).find((o) => norm(o) === norm(name));
      setFilter('negeri', option ?? name);
    },
    [fullscreenNegeri.data, setFilter, filter.negeri]
  );

  const points: MapPoint[] = useMemo(
    () =>
      (data?.data ?? []).map((r: any) => ({
        label: String(r.negeri ?? r.daerah ?? r['institutionbm v2'] ?? ''),
        price: r['Harga Minggu Terkini'] ?? null,
        change: r['Peratus Naik Turun'] ?? null,
      })),
    [data]
  );

  return (
    // `isolate` keeps Leaflet's high internal z-indexes inside the map, so menus
    // and dialogs drawn elsewhere on the page are never covered by it.
    <div
      ref={wrapRef}
      className={cn(
        'relative isolate h-full w-full overflow-hidden rounded-xl bg-white',
        coverPage && 'fixed inset-0 z-[3000] rounded-none'
      )}
    >
      <PriceMapInner
        points={points}
        areas={areas.data}
        level={geo}
        focus={focus}
        highlight={geo === 'negeri' ? filter.negeri : undefined}
        labelsVisible={labelsVisible}
        stateAreas={stateAreas.data}
        selectedState={geo === 'daerah' && fullscreen ? filter.negeri : undefined}
        onSelectState={geo === 'daerah' && fullscreen ? handleSelectState : undefined}
        fullscreen={fullscreen}
        priceMode={priceMode}
        priceColorMode={priceColorMode}
        resetCount={resetCount}
      />

      {showFullscreenFilters ? (
        <div className="absolute left-1/2 top-5 z-[1000] flex max-w-[calc(100%-7rem)] -translate-x-1/2 flex-col items-center gap-2 rounded-lg bg-black/45 px-3 py-2 shadow backdrop-blur-[2px]">
          <div className="text-center leading-tight">
            <div className="text-sm font-bold uppercase tracking-wide text-white">
              {priceMode ? 'PAPARAN HARGA MINGGU TERKINI' : 'PAPARAN PERBANDINGAN HARGA MINGGUAN'}
            </div>
            {priceMode ? (
              latestWeek && (
                <div className="text-[11px] text-white/75">
                  {isStaleWeek && <span className="italic">data terakhir pada - </span>}
                  {latestWeek}
                  {latestWeekRange ? ` | ${latestWeekRange}` : ''}
                </div>
              )
            ) : (
              <div className="text-[11px] text-white/75">MINGGU TERKINI VS MINGGU SEBELUM</div>
            )}
          </div>
          <div className="h-px w-full bg-gradient-to-r from-transparent via-white/30 to-transparent" />
          <div className="flex items-end gap-2">
          <label className="flex min-w-0 flex-col gap-1">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-white/80">Varieti</span>
            <VarietiDropdown
              value={filter.varieti}
              options={fullscreenVarietyOptions}
              disabled={fullscreenVarieti.isLoading}
              onChange={(v) => setFilter('varieti', v)}
            />
          </label>
          <label className="flex shrink-0 flex-col gap-1">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-white/80">Peringkat</span>
            <select
              value={filter.peringkat ?? 'RUNCIT'}
              disabled={fullscreenPeringkat.isLoading}
              onChange={(e) => e.target.value && setFilter('peringkat', e.target.value)}
              className="h-9 rounded-md border border-white/20 bg-white px-2 text-sm font-medium text-slate-800 outline-none focus:border-teal-400 focus:ring-2 focus:ring-teal-400/30 disabled:text-slate-400"
            >
              {fullscreenPeringkatOptions.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </label>
          </div>
        </div>
      ) : fullscreen ? (
        <div className="pointer-events-none absolute left-1/2 top-5 z-[1000] flex max-w-[calc(100%-7rem)] -translate-x-1/2 items-center gap-2.5 rounded-lg bg-black/45 px-3 py-2 shadow backdrop-blur-[2px]">
          {filter.negeri && (
            <>
              <span className="max-w-[10rem] truncate text-sm font-medium text-white/85">{filter.negeri}</span>
              <span className="h-4 w-px shrink-0 bg-white/25" />
            </>
          )}
          <span className="truncate text-sm font-semibold text-white">{filter.varieti ?? 'Semua varieti'}</span>
          {filter.peringkat && (
            <span className="shrink-0 rounded-full bg-teal-500/75 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
              {filter.peringkat}
            </span>
          )}
        </div>
      ) : null}

      {/* Dark mode sits left of the reset button, with a gap between them. */}
      {fullscreen && (
        <div className="absolute right-[64px] top-[10px] z-[1000] rounded-[4px] border-2 border-black/20 bg-clip-padding shadow-none">
          <button
            type="button"
            onClick={toggleTheme}
            aria-pressed={dark}
            aria-label={dark ? 'Mod cerah' : 'Mod gelap'}
            title={dark ? 'Mod cerah' : 'Mod gelap'}
            className="flex h-[22px] w-[22px] items-center justify-center rounded-[2px] bg-white text-slate-700 transition-colors hover:bg-slate-100"
          >
            {dark ? <Sun className="h-3 w-3" /> : <Moon className="h-3 w-3" />}
          </button>
        </div>
      )}

      {/* Same look as the zoom buttons. */}
      <div className="absolute right-[10px] top-[10px] z-[1000] flex divide-x divide-slate-200 overflow-hidden rounded-[4px] border-2 border-black/20 bg-white bg-clip-padding">
        <button
          type="button"
          onClick={() => setResetCount((n) => n + 1)}
          aria-label="Set semula paparan peta"
          title="Set semula paparan peta"
          className="flex h-[22px] w-[22px] items-center justify-center text-slate-700 transition-colors hover:bg-slate-100"
        >
          <RotateCcw className="h-3 w-3" />
        </button>
        <button
          type="button"
          onClick={toggleFullscreen}
          aria-pressed={fullscreen}
          aria-label={fullscreen ? 'Keluar skrin penuh' : 'Skrin penuh'}
          title={fullscreen ? 'Keluar skrin penuh (Esc)' : 'Skrin penuh'}
          className="flex h-[22px] w-[22px] items-center justify-center text-slate-700 transition-colors hover:bg-slate-100"
        >
          {fullscreen ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
        </button>
      </div>

      {/* Same look as the zoom buttons, just below them: eye first, price mode under it. */}
      <div className="absolute left-[10px] top-[84px] z-[1000] flex flex-col gap-[6px]">
        {showLabelToggle && (
          <div className="rounded-[4px] border-2 border-black/20 bg-clip-padding shadow-none">
            <button
              type="button"
              onClick={() => setLabelsVisible((v) => !v)}
              aria-pressed={!labelsVisible}
              aria-label={labelsVisible ? `Sembunyi maklumat ${labelInfoName}` : `Papar maklumat ${labelInfoName}`}
              title={labelsVisible ? `Sembunyi maklumat ${labelInfoName}` : `Papar maklumat ${labelInfoName}`}
              className="flex h-[30px] w-[30px] items-center justify-center rounded-[2px] bg-white text-slate-700 transition-colors hover:bg-slate-100"
            >
              {labelsVisible ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4 text-slate-400" />}
            </button>
          </div>
        )}
        {fullscreen && (
          <div className="rounded-[4px] border-2 border-black/20 bg-clip-padding shadow-none">
            <button
              type="button"
              onClick={() => setPriceMode((v) => !v)}
              aria-pressed={priceMode}
              aria-label={priceMode ? 'Paparan perubahan harga' : 'Paparan harga minggu terkini'}
              title={priceMode ? 'Paparan perubahan harga' : 'Paparan harga minggu terkini'}
              className={cn(
                'relative flex h-[30px] w-[30px] items-center justify-center rounded-[2px] transition-colors hover:bg-slate-100',
                priceMode ? 'bg-emerald-100 text-emerald-700' : 'bg-white text-slate-400'
              )}
            >
              <span className="relative inline-flex">
                <CircleDollarSign className="h-4 w-4" />
                {!priceMode && (
                  <span aria-hidden="true" className="absolute left-1/2 top-1/2 h-[2px] w-[18px] -translate-x-1/2 -translate-y-1/2 rotate-45 rounded bg-slate-400" />
                )}
              </span>
            </button>
          </div>
        )}
      </div>

      {((isLoading && !data) || (!!areaFile && areas.isLoading && !areas.data)) && (
        <div className="absolute inset-0 z-[500] flex items-center justify-center bg-white/70 text-sm text-slate-500">
          Memuat...
        </div>
      )}
      {error && (
        <div className="absolute inset-0 z-[500] flex items-center justify-center bg-white/85 text-sm text-rose-600">
          Gagal memuat peta
        </div>
      )}
      {areas.isError && !isLoading && (
        <div className="absolute inset-x-3 top-3 z-[500] rounded-lg bg-rose-50 py-2 pl-3 pr-16 text-xs text-rose-700 shadow ring-1 ring-rose-200">
          Fail peta tidak dapat dimuat, jadi kedudukan bulatan tidak dapat ditentukan.
        </div>
      )}
      {geo === 'lokaliti' && !isLoading && (
        <div className="absolute inset-x-3 top-3 z-[500] rounded-lg bg-amber-50 py-2 pl-3 pr-16 text-xs text-amber-700 shadow ring-1 ring-amber-200">
          Peta hanya menunjukkan bulatan untuk paparan Negeri dan Daerah. Jadual di bawah mengikut lokaliti.
        </div>
      )}

      <div className="absolute bottom-3 left-3 z-[500] flex gap-3 rounded-lg bg-white/90 px-3 py-2 text-[11px] text-slate-600 shadow ring-1 ring-slate-200">
        {priceMode ? (
          <span className="flex items-center gap-2">
            Harga minggu terkini
            <span className="flex items-center gap-1 text-[10px] text-slate-500">
              Rendah
              <i
                className="h-2 w-14 rounded-full"
                style={{
                  background:
                    priceColorMode === 'high-green'
                      ? 'linear-gradient(to right, #be123c, #047857)'
                      : 'linear-gradient(to right, #047857, #be123c)',
                }}
              />
              Tinggi
            </span>
          </span>
        ) : (
          <>
            <span className="flex items-center gap-1">
              <i className="h-2.5 w-2.5 rounded-full bg-emerald-700" /> Naik
            </span>
            <span className="flex items-center gap-1">
              <i className="h-2.5 w-2.5 rounded-full bg-rose-700" /> Turun
            </span>
            <span className="flex items-center gap-1">
              <i className="h-2.5 w-2.5 rounded-full bg-amber-500" /> Tiada perubahan
            </span>
          </>
        )}
      </div>
    </div>
  );
}
