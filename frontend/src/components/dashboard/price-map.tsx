'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, CircleDollarSign, Eye, EyeOff, List, Maximize2, Minimize2, Moon, RotateCcw, Search, Sun, Table } from 'lucide-react';
import type { FeatureCollection } from 'geojson';
import { famaApi } from '@/lib/api';
import { omitFilter, useFilterStore } from '@/lib/filter-store';
import { useSlicerVisibility } from '@/lib/use-slicer-visibility';
import { useWeeks, weekKey } from '@/lib/use-weeks';
import { cn } from '@/lib/utils';
import { normalizeName, stateBounds } from '@/lib/map-geo';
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

const STATE_CODE_BY_NAME: Record<string, string> = {
  PERLIS: 'PLS',
  KEDAH: 'KDH',
  'PULAU PINANG': 'PNG',
  PERAK: 'PRK',
  SELANGOR: 'SGR',
  'KUALA LUMPUR': 'KUL',
  PUTRAJAYA: 'PJY',
  'NEGERI SEMBILAN': 'NSN',
  MELAKA: 'MLK',
  JOHOR: 'JHR',
  KELANTAN: 'KTN',
  TERENGGANU: 'TRG',
  PAHANG: 'PHG',
  SARAWAK: 'SWK',
  LABUAN: 'LBN',
  SABAH: 'SBH',
};

function displayStateName(name: string): string {
  const normalized = normalizeName(name);
  if (normalized === 'KUALA LUMPUR') return 'W. P. Kuala Lumpur';
  if (normalized === 'PUTRAJAYA') return 'W. P. Putrajaya';
  if (normalized === 'LABUAN') return 'W. P. Labuan';
  return normalized.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}


/** Varieti picker for the fullscreen overlay. A custom list (not a native
 * select) with search. The list keeps its scroll position between opens:
 * the selected variety stays at its current row, until the last variety in
 * the current display is selected — then it sits right under the search box. */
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
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const scrollTopRef = useRef<number | null>(null);
  const selectedIndex = Math.max(0, options.indexOf(value ?? ''));
  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? options.filter((o) => o.toLowerCase().includes(q)) : options;
  }, [options, query]);

  const closeDropdown = useCallback(() => {
    setOpen(false);
    setQuery('');
  }, []);

  const restoreSelectedScroll = useCallback(() => {
    const list = listRef.current;
    const el = list?.children[selectedIndex] as HTMLElement | undefined;
    if (!list || !el) return;
    const selectedTop = el.offsetTop - list.offsetTop;
    const rowH = Math.max(1, el.offsetHeight);
    const visibleRows = Math.max(1, Math.floor(list.clientHeight / rowH));
    let top = scrollTopRef.current ?? (selectedIndex < visibleRows ? 0 : selectedTop);
    const isLastVisible = selectedTop + rowH >= top + list.clientHeight - 1;
    if (selectedTop < top || isLastVisible) top = selectedTop;
    list.scrollTop = top;
    scrollTopRef.current = list.scrollTop;
  }, [selectedIndex]);

  // The list keeps its scroll position between opens, so the selected
  // variety stays at its current row. When the selected variety is the last
  // one in the current display (or outside it), the list shifts so the
  // selected variety sits right under the search box.
  useEffect(() => {
    if (!open || query.trim()) return;
    setHighlight(selectedIndex);
    const raf = requestAnimationFrame(() => {
      restoreSelectedScroll();
      searchRef.current?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [open, query, selectedIndex, options.length, restoreSelectedScroll]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) closeDropdown();
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open, closeDropdown]);

  const pick = (o: string) => {
    onChange(o);
    closeDropdown();
  };

  const onQueryChange = (next: string) => {
    setQuery(next);
    if (next.trim()) {
      setHighlight(0);
      requestAnimationFrame(() => {
        if (listRef.current) listRef.current.scrollTop = 0;
      });
    } else {
      setHighlight(selectedIndex);
      requestAnimationFrame(() => restoreSelectedScroll());
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      closeDropdown();
      return;
    }
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      setQuery('');
      setOpen(true);
      return;
    }
    if (!open) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = Math.min(
        filteredOptions.length - 1,
        Math.max(0, highlight + (e.key === 'ArrowDown' ? 1 : -1))
      );
      setHighlight(next);
      (listRef.current?.children[next] as HTMLElement | undefined)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredOptions[highlight]) pick(filteredOptions[highlight]);
    }
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          if (open) closeDropdown();
          else {
            setQuery('');
            setOpen(true);
          }
        }}
        onKeyDown={onKeyDown}
        className="flex h-9 w-[min(400px,62vw)] items-center justify-between gap-2 rounded-md border border-white/20 bg-white px-2 text-left text-sm font-medium text-slate-800 outline-none focus:border-teal-400 focus:ring-2 focus:ring-teal-400/30 disabled:text-slate-400"
      >
        <span className="truncate">{value ?? (disabled ? 'Memuat...' : 'Pilih varieti')}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
      </button>
      {open && (
        <div className="absolute left-0 top-full z-[1100] mt-1 w-full overflow-hidden rounded-md border border-slate-200 bg-white shadow-lg">
          <div className="border-b border-slate-200 p-1.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => onQueryChange(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder="Cari varieti"
                className="h-8 w-full rounded border border-slate-200 pl-7 pr-2 text-sm text-slate-800 outline-none focus:border-teal-400 focus:ring-2 focus:ring-teal-400/30"
              />
            </div>
          </div>
          <div
            ref={listRef}
            role="listbox"
            onScroll={(e) => {
              if (!query.trim()) scrollTopRef.current = e.currentTarget.scrollTop;
            }}
            className="max-h-80 overflow-y-auto py-1"
          >
            {filteredOptions.length ? (
              filteredOptions.map((o, i) => (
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
              ))
            ) : (
              <div className="px-2 py-1.5 text-sm text-slate-500">Tiada varieti</div>
            )}
          </div>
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

  // Muhammad (4 Dec 2026): Daerah page, selected state — a small button
  // lists districts with no comparison (comparison view) or no data
  // (current-week view), sorted A-Z.
  const [showMissingList, setShowMissingList] = useState(false);
  const selectedStateCode =
    geo === 'daerah' ? STATE_CODE_BY_NAME[normalizeName(filter.negeri ?? '')] : undefined;
  const selectedStateDisplayName = displayStateName(filter.negeri ?? '');
  const showMissingListButton = !!selectedStateCode;
  useEffect(() => {
    if (!showMissingListButton) setShowMissingList(false);
  }, [showMissingListButton]);
  const missingDistricts = useMemo(() => {
    if (!selectedStateCode) return [];
    const districts = (areas.data?.features ?? [])
      .filter((f) => String((f.properties as any)?.state ?? '') === selectedStateCode)
      .map((f) => String((f.properties as any)?.name ?? ''))
      .filter((d) => d && normalizeName(d) !== 'BARIO (MIRI)');
    const covered = new Set(
      points
        .filter((p) =>
          priceMode
            ? p.price != null && Number.isFinite(p.price)
            : p.change != null && Number.isFinite(p.change)
        )
        .map((p) => normalizeName(p.label))
    );
    return districts
      .filter((d) => !covered.has(normalizeName(d)))
      .sort((a, b) => a.localeCompare(b));
  }, [selectedStateCode, areas.data, points, priceMode]);

  // Muhammad (4 Dec 2026): Negeri fullscreen comparison view with no state
  // selected — a small button shows varieties changing by at least 20%,
  // grouped by state with increase and decrease separated.
  const [showChangeSummary, setShowChangeSummary] = useState(false);
  const showChangeSummaryButton = geo === 'negeri' && fullscreen && !priceMode && !filter.negeri;
  useEffect(() => {
    if (!showChangeSummaryButton) setShowChangeSummary(false);
  }, [showChangeSummaryButton]);
  const changeSummaryFilter = useMemo(() => omitFilter(mapFilter, ['varieti']), [mapFilter]);
  const changeSummary = useQuery({
    queryKey: ['state-change-summary', changeSummaryFilter],
    queryFn: () => famaApi.getStateChangeSummary(changeSummaryFilter),
    enabled: showChangeSummaryButton && showChangeSummary && vis.ready,
    staleTime: 5 * 60 * 1000,
  });
  const changeSummaryGroups = useMemo(() => {
    const byState = new Map<
      string,
      {
        state: string;
        increase: { varieti: string; change: number }[];
        decrease: { varieti: string; change: number }[];
      }
    >();
    for (const row of changeSummary.data?.data ?? []) {
      if (!row.negeri || !row.varieti || !Number.isFinite(row.change)) continue;
      if (!vis.isVarietyVisible(row.varieti)) continue;
      const state = displayStateName(row.negeri);
      const group = byState.get(state) ?? { state, increase: [], decrease: [] };
      if (row.change >= 0.2) group.increase.push({ varieti: row.varieti, change: row.change });
      else if (row.change <= -0.2) group.decrease.push({ varieti: row.varieti, change: row.change });
      byState.set(state, group);
    }
    return [...byState.values()]
      .map((group) => ({
        ...group,
        increase: group.increase.sort((a, b) => b.change - a.change || a.varieti.localeCompare(b.varieti)),
        decrease: group.decrease.sort((a, b) => a.change - b.change || a.varieti.localeCompare(b.varieti)),
      }))
      .sort((a, b) => a.state.localeCompare(b.state));
  }, [changeSummary.data, vis.isVarietyVisible]);
  const formatChange = (change: number) => `${change > 0 ? '+' : ''}${(change * 100).toFixed(1)}%`;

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
        missingListOpen={showMissingListButton && showMissingList}
      />

      {showFullscreenFilters ? (
        <div className="absolute left-1/2 top-5 z-[1200] flex max-w-[calc(100%-7rem)] -translate-x-1/2 flex-col items-center gap-2 rounded-lg bg-black/45 px-3 py-2 shadow backdrop-blur-[2px]">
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
        {showChangeSummaryButton && (
          <div className="rounded-[4px] border-2 border-black/20 bg-clip-padding shadow-none">
            <button
              type="button"
              onClick={() => setShowChangeSummary((v) => !v)}
              aria-pressed={showChangeSummary}
              aria-label="Ringkasan peratus perubahan harga varieti mengikut negeri"
              title="Ringkasan peratus perubahan harga varieti mengikut negeri"
              className={cn(
                'flex h-[30px] w-[30px] items-center justify-center rounded-[2px] transition-colors hover:bg-slate-100',
                showChangeSummary ? 'bg-emerald-100 text-emerald-700' : 'bg-white text-slate-700'
              )}
            >
              <Table className="h-4 w-4" />
            </button>
          </div>
        )}
        {showMissingListButton && (
          <div className="rounded-[4px] border-2 border-black/20 bg-clip-padding shadow-none">
            <button
              type="button"
              onClick={() => setShowMissingList((v) => !v)}
              aria-pressed={showMissingList}
              aria-label={priceMode ? 'Senarai daerah tiada data' : 'Senarai daerah tiada perbandingan'}
              title={priceMode ? 'Senarai daerah tiada data' : 'Senarai daerah tiada perbandingan'}
              className={cn(
                'flex h-[30px] w-[30px] items-center justify-center rounded-[2px] transition-colors hover:bg-slate-100',
                showMissingList ? 'bg-emerald-100 text-emerald-700' : 'bg-white text-slate-700'
              )}
            >
              <List className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      {showMissingListButton && showMissingList && (
        <div className="absolute right-[10px] top-[48px] z-[1000] max-h-[60%] min-w-[220px] max-w-[min(340px,calc(100%-20px))] overflow-y-auto rounded-md bg-black/55 px-2.5 py-2 text-[11px] leading-snug text-white shadow backdrop-blur-[2px]">
          <div className="mb-1.5 whitespace-nowrap border-b border-white/30 pb-1 font-semibold">
            {selectedStateDisplayName} - {priceMode ? 'Tiada Data' : 'Tiada Perbandingan'} ({missingDistricts.length})
          </div>
          {missingDistricts.length ? (
            <ul>
              {missingDistricts.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          ) : (
            <div>{priceMode ? 'Semua daerah ada data' : 'Semua daerah ada perbandingan'}</div>
          )}
        </div>
      )}

      {showChangeSummaryButton && showChangeSummary && (
        <div className="absolute left-1/2 top-[180px] z-[900] max-h-[calc(100%-200px)] w-[min(720px,calc(100%-20px))] -translate-x-1/2 overflow-auto rounded-lg bg-black/70 p-3 text-white uppercase shadow backdrop-blur-[2px]">
          <div className="text-center text-sm font-bold uppercase">
            Ringkasan Peratus Perubahan Harga Varieti Mengikut Negeri (⩾ 20%)
          </div>
          <div className="mb-2 flex justify-center">
            <span className="rounded-full bg-teal-500/80 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
              {filter.peringkat ?? 'RUNCIT'}
            </span>
          </div>
          {changeSummary.isLoading || !vis.ready ? (
            <div className="py-3 text-center text-[11px] text-white/75">Memuat...</div>
          ) : changeSummary.isError ? (
            <div className="py-3 text-center text-[11px] text-rose-200">Gagal memuat ringkasan</div>
          ) : (
            <table className="w-full border-collapse text-[11px] leading-snug">
              <thead>
                <tr className="bg-white/10 text-left">
                  <th className="border border-white/15 px-2 py-1.5 font-semibold">Negeri</th>
                  <th className="border border-white/15 px-2 py-1.5 font-semibold">Peningkatan</th>
                  <th className="border border-white/15 px-2 py-1.5 font-semibold">Penurunan</th>
                </tr>
              </thead>
              <tbody>
                {changeSummaryGroups.length ? (
                  changeSummaryGroups.map((group) => (
                    <tr key={group.state} className="align-top">
                      <td className="whitespace-nowrap border border-white/15 px-2 py-1.5 font-semibold">
                        {group.state}
                      </td>
                      <td className="border border-white/15 px-2 py-1.5">
                        {group.increase.length ? (
                          group.increase.map((item) => (
                            <div key={item.varieti}>
                              {item.varieti}{' '}
                              <span className="text-emerald-200">({formatChange(item.change)})</span>
                            </div>
                          ))
                        ) : (
                          <span className="text-white/50">—</span>
                        )}
                      </td>
                      <td className="border border-white/15 px-2 py-1.5">
                        {group.decrease.length ? (
                          group.decrease.map((item) => (
                            <div key={item.varieti}>
                              {item.varieti}{' '}
                              <span className="text-rose-200">({formatChange(item.change)})</span>
                            </div>
                          ))
                        ) : (
                          <span className="text-white/50">—</span>
                        )}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={3} className="border border-white/15 px-2 py-2 text-center text-white/70">
                      Tiada varieti dengan perubahan harga ⩾ 20%
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      )}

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
                      ? 'linear-gradient(to right, #DC2626, #EA580C, #F59E0B, #65A30D, #047857)'
                      : 'linear-gradient(to right, #047857, #65A30D, #F59E0B, #EA580C, #DC2626)',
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
