'use client';

import { CSSProperties, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { famaApi } from '@/lib/api';
import { omitFilter, useFilterStore } from '@/lib/filter-store';
import { unitLabel } from '@/lib/unit';
import { useActiveWeek } from '@/lib/use-weeks';
import './price-range-card.css';

type BoxKey = 'tinggi' | 'purata' | 'rendah';

function fmtDay(ms: number): string {
  return new Date(ms).toLocaleDateString('ms-MY', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

function isoDayMs(iso?: string | null): number | null {
  const m = iso?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

const money = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Scale label: whole numbers stay whole (RM10), others keep up to two decimals (RM11.63). */
const scale = (v: number) => `RM${Number(v.toFixed(2))}`;

/**
 * Vertical price-range card: highest, average and lowest price of the selection
 * on one spectrum bar, for the week in use. The unit follows the data (/KG, /BIJI ...).
 */
export function PriceRangeCard() {
  const filter = useFilterStore((s) => s.filter);
  const { week, mode, ready } = useActiveWeek();
  const [active, setActive] = useState<BoxKey>('purata');

  // The same selection as the price cards above, so the figures always agree.
  const rangeFilter = useMemo(() => ({ ...filter, minggu: week }), [filter, week]);

  const range = useQuery({
    queryKey: ['kpi-range', rangeFilter],
    queryFn: () => famaApi.getPriceRange(rangeFilter),
    enabled: ready,
  });
  const units = useQuery({
    queryKey: ['range-units', rangeFilter],
    queryFn: () => famaApi.getUnits(rangeFilter),
    enabled: ready,
    staleTime: 10 * 60 * 1000,
  });

  const r = range.data?.data ?? {};
  const purata: number | null = r['Harga Purata'] ?? null;
  const tertinggi: number | null = r['Harga Tertinggi'] ?? null;
  const terendah: number | null = r['Harga Terendah'] ?? null;
  const hasData = purata != null && tertinggi != null && terendah != null;
  const loading = range.isLoading || !ready;

  const unitList = units.data?.data ?? [];
  const mainUnit = unitList[0]?.unit ?? 'KILOGRAM'; // the most common unit among the prices
  const unit = unitLabel(mainUnit);
  const mixedUnits = unitList.length > 1;

  // ---- Header: the week and its dates -------------------------------------
  const weekLabel: string | null = mode === 'all' ? null : (week ?? r['Minggu'] ?? null);
  const [title, titleRest] = weekLabel ? weekLabel.split(/\s*:\s*/) : ['Semua', 'minggu'];

  // Actual pricedates in the week, so the header never shows a date with no data yet.
  const pricedatesFilter = useMemo(
    () => ({ ...omitFilter(filter, ['tarikh', 'tahun', 'gred']), minggu: weekLabel ?? undefined }),
    [filter, weekLabel]
  );
  const pricedates = useQuery({
    queryKey: ['range-dates', pricedatesFilter],
    queryFn: () => famaApi.getDates(pricedatesFilter),
    enabled: ready && !filter.tarikh && !!weekLabel,
    staleTime: 30 * 60 * 1000,
  });

  let dates: string[] = [];
  if (filter.tarikh) {
    const d = isoDayMs(filter.tarikh);
    dates = d != null ? [fmtDay(d)] : [];
  } else if (weekLabel) {
    const sorted = [...(pricedates.data?.data ?? [])].sort();
    const a = isoDayMs(sorted[0]);
    const b = isoDayMs(sorted[sorted.length - 1]);
    dates = a != null && b != null ? [fmtDay(a), fmtDay(b)] : [];
  } else {
    const a = isoDayMs(r['Tarikh Mula']);
    const b = isoDayMs(r['Tarikh Akhir']);
    dates = a != null && b != null ? [fmtDay(a), fmtDay(b)] : [];
  }

  // ---- Positions on the bar (top = highest price, bottom = lowest) --------
  const flat = hasData && tertinggi! <= terendah!; // one price only: no range to draw
  const avgTop = hasData && !flat ? Math.min(100, Math.max(0, ((tertinggi! - purata!) / (tertinggi! - terendah!)) * 100)) : 50;
  const ticks = hasData
    ? flat
      ? [{ top: 50, value: tertinggi! }]
      : [0, 1, 2, 3, 4].map((i) => ({ top: i * 25, value: tertinggi! - (i * (tertinggi! - terendah!)) / 4 }))
    : [];

  const tight = unit.length > 5 || (hasData && Math.max(tertinggi!, purata!) >= 1000);

  const fmtAria = (label: string, v: number) => `${label}, RM ${money(v)} per ${mainUnit.toLowerCase().replace(/^rm\s*\/\s*/, '')}`;
  const boxProps = (key: BoxKey) => ({
    type: 'button' as const,
    'aria-pressed': active === key,
    onClick: () => setActive(key),
  });

  return (
    <div className="kj">
      <article
        className="kj-card"
        data-tight={tight ? '' : undefined}
        style={{ '--avg-top': `${avgTop}%` } as CSSProperties}
        aria-label={`Kad julat harga${weekLabel ? ` minggu ${weekLabel}` : ''}`}
      >
        <header className="kj-head">
          <h1>
            {title}
            {titleRest && <span className="kj-thin">{weekLabel ? ` : ${titleRest}` : ` ${titleRest}`}</span>}
          </h1>
          {dates.length > 0 && (
            <p className="kj-dates">
              {dates[0]}
              {dates[1] && (
                <>
                  <span className="kj-sep" aria-hidden="true" />
                  {dates[1]}
                </>
              )}
            </p>
          )}
        </header>

        <section className="kj-chart-zone">
          {loading ? (
            <div className="kj-stage">
              <div className="h-full w-full animate-pulse rounded-2xl bg-slate-100" />
            </div>
          ) : !hasData ? (
            <div className="kj-empty">Tiada data untuk penapis ini</div>
          ) : (
            <div className="kj-stage">
              <div className="kj-col kj-col-labels" aria-hidden="true">
                <div className="kj-inner">
                  {!flat && (
                    <span className="kj-side-label" style={{ top: '0%' }}>
                      MAKS.
                    </span>
                  )}
                  <span className="kj-side-label kj-avg">PURATA</span>
                  {!flat && (
                    <span className="kj-side-label" style={{ top: '100%' }}>
                      MIN.
                    </span>
                  )}
                </div>
              </div>

              <div className="kj-col kj-col-axis" aria-hidden="true">
                <div className="kj-inner">
                  {ticks.map((t) => (
                    <span key={t.top} className="kj-axis-label" style={{ top: `${t.top}%` }}>
                      {scale(t.value)}
                      <span className="kj-tick" />
                    </span>
                  ))}
                </div>
              </div>

              <div
                className="kj-col kj-col-track"
                role="img"
                aria-label={`Bar julat harga menegak dari tertinggi RM ${money(tertinggi!)} di atas ke terendah RM ${money(terendah!)} di bawah, dengan penanda purata RM ${money(purata!)}`}
              >
                <div className="kj-inner">
                  <div className="kj-spectrum-bar" aria-hidden="true" />
                  {!flat && <span className="kj-dot kj-high" aria-hidden="true" />}
                  <span className="kj-dot kj-avg" aria-hidden="true" />
                  {!flat && <span className="kj-dot kj-low" aria-hidden="true" />}
                </div>
              </div>

              <div className="kj-col kj-col-boxes">
                <div className="kj-inner">
                  {!flat && (
                    <button
                      className={`kj-box kj-high${active === 'tinggi' ? ' kj-active' : ''}`}
                      aria-label={fmtAria('Tertinggi', tertinggi!)}
                      {...boxProps('tinggi')}
                    >
                      <span className="kj-rm">RM</span>
                      <span className="kj-val">{money(tertinggi!)}</span>
                      <span className="kj-unit">/{unit}</span>
                    </button>
                  )}
                  <button
                    className={`kj-box kj-avg${active === 'purata' ? ' kj-active' : ''}`}
                    aria-label={fmtAria('Purata', purata!)}
                    {...boxProps('purata')}
                  >
                    <span className="kj-rm">RM</span>
                    <span className="kj-val">{money(purata!)}</span>
                    <span className="kj-unit">/{unit}</span>
                  </button>
                  {!flat && (
                    <button
                      className={`kj-box kj-low${active === 'rendah' ? ' kj-active' : ''}`}
                      aria-label={fmtAria('Terendah', terendah!)}
                      {...boxProps('rendah')}
                    >
                      <span className="kj-rm">RM</span>
                      <span className="kj-val">{money(terendah!)}</span>
                      <span className="kj-unit">/{unit}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Inside the card, so the card keeps the same height as its neighbours. */}
          {mixedUnits && hasData && !loading && (
            <p className="mt-1 text-center text-[11px] leading-snug text-amber-600">
              Unit bercampur ({unitList.map((u) => unitLabel(u.unit)).join(', ')}). Unit paling banyak dipaparkan.
            </p>
          )}
        </section>
      </article>
    </div>
  );
}
