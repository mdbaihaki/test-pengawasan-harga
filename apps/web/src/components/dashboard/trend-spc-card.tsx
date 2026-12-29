'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Brush,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  TooltipProps,
  XAxis,
  YAxis,
} from 'recharts';
import { famaApi } from '@/lib/api';
import { omitFilter, useFilterStore } from '@/lib/filter-store';
import { cn, formatCurrency } from '@/lib/utils';
import { PanelMessage, SectionCard } from './section-card';

const RANGES = [
  { days: 90, label: '3 bulan' },
  { days: 180, label: '6 bulan' },
  { days: 365, label: '1 tahun' },
  { days: 730, label: '2 tahun' },
  { days: 1825, label: '5 tahun' }, // the dashboard's whole year window
];

interface TrendPoint {
  date: string; // YYYY-MM-DD
  minggu: string | null; // week of that day, e.g. "M48 : 2026"
  trend: number | null; // Harga Purata for that day
  purata: number | null; // Nilai Purata (overall average)
  sdBawah: number | null; // Amaran 1 (Min)
  sdAtas: number | null; // Amaran 1 (Maks)
  sd2Bawah: number | null; // Amaran 2 (Min)
  sd2Atas: number | null; // Amaran 2 (Maks)
}

/** The five reference lines in the order the pop-up lists them (top to bottom, as on the chart). */
const POPUP_ROWS = [
  { key: 'sd2Atas', label: 'Amaran 2 (Maks)', color: '#f43f5e', dashed: false },
  { key: 'sdAtas', label: 'Amaran 1 (Maks)', color: '#f59e0b', dashed: false },
  { key: 'purata', label: 'Nilai Purata', color: '#6366f1', dashed: true },
  { key: 'sdBawah', label: 'Amaran 1 (Min)', color: '#f59e0b', dashed: false },
  { key: 'sd2Bawah', label: 'Amaran 2 (Min)', color: '#f43f5e', dashed: false },
] as const;

type Status = 'normal' | 'amaran1' | 'amaran2';

const STATUS_STYLE: Record<Status, { badge: string; label: string }> = {
  normal: { badge: 'bg-emerald-500 text-white', label: 'Stabil' },
  amaran1: { badge: 'bg-amber-400 text-slate-900', label: 'Perlu Perhatian' },
  amaran2: { badge: 'bg-rose-500 text-white', label: 'Kritikal' },
};

/** Where the day's price sits against the control limits. */
function statusOf(p: TrendPoint): Status | null {
  const { trend, sdAtas, sdBawah, sd2Atas, sd2Bawah } = p;
  if (trend == null || sdAtas == null || sdBawah == null || sd2Atas == null || sd2Bawah == null) return null;
  if (trend > sd2Atas || trend < sd2Bawah) return 'amaran2';
  if (trend > sdAtas || trend < sdBawah) return 'amaran1';
  return 'normal';
}

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString('ms-MY', { day: '2-digit', month: 'short', year: '2-digit' });

const fullDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('ms-MY', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

/**
 * The pop-up shown when hovering the chart. Top row: the date (left) and that
 * day's Harga Purata on a coloured background (right). Below: the five
 * reference lines in a fixed order.
 */
function TrendTooltip({ active, payload }: TooltipProps<number, string>) {
  const point: TrendPoint | undefined = active ? payload?.[0]?.payload : undefined;
  if (!point) return null;

  const status = statusOf(point);

  return (
    <div className="pointer-events-none w-64 rounded-xl border border-slate-200 bg-white p-3 text-sm shadow-xl">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-2.5">
        <div>
          <span className="block font-medium text-slate-700">{fullDate(point.date)}</span>
          {point.minggu && <span className="block text-[11px] text-slate-400">{point.minggu}</span>}
        </div>
        <div className="text-right">
          <p className="text-[11px] text-slate-500">Harga Purata</p>
          <span
            className={cn(
              'inline-block rounded-md px-2.5 py-1 text-sm font-bold',
              status ? STATUS_STYLE[status].badge : 'bg-slate-200 text-slate-600'
            )}
          >
            {point.trend != null ? formatCurrency(point.trend) : '-'}
          </span>
        </div>
      </div>
      {status && <p className="mt-1 text-right text-[11px] text-slate-500">{STATUS_STYLE[status].label}</p>}

      <ul className="mt-1.5 divide-y divide-slate-50">
        {POPUP_ROWS.map((row) => {
          const value = point[row.key];
          return (
            <li key={row.key} className="flex items-center justify-between gap-3 py-1.5">
              <span className="flex items-center gap-2">
                <span
                  aria-hidden
                  className="inline-block h-0 w-5 shrink-0 border-t-2"
                  style={{ borderColor: row.color, borderStyle: row.dashed ? 'dashed' : 'solid' }}
                />
                {/* Same colour as the line and the legend, so the name identifies its line. */}
                <span className="font-medium" style={{ color: row.color }}>
                  {row.label}
                </span>
              </span>
              <span className="whitespace-nowrap font-medium text-slate-800">
                {value != null ? formatCurrency(value) : '-'}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * Daily average price with control limits: the teal line is the daily trend,
 * the dashed line the overall average, yellow is +/-1 SD (Amaran 1) and red
 * is +/-2 SD (Amaran 2). All series come from the report's own measures.
 */
export function TrendSpcCard() {
  const filter = useFilterStore((s) => s.filter);
  const [days, setDays] = useState(1825); // 5 years, the longest option

  // A forced week/date would cut the line down to a few points.
  const trendFilter = useMemo(() => omitFilter(filter, ['minggu', 'tarikh']), [filter]);

  const { data, isLoading, error } = useQuery({
    queryKey: ['trend-spc', trendFilter, days],
    queryFn: () => famaApi.getTrendSPC(trendFilter, days),
  });

  const chartData = useMemo<TrendPoint[]>(
    () =>
      (data?.data ?? [])
        .map((r: any) => ({
          date: String(r.pricedate ?? '').split('T')[0],
          minggu: r['YearWeekISOv2'] ?? null,
          trend: r['Trend'] ?? null,
          purata: r['Purata'] ?? null,
          sdBawah: r['SD Bawah'] ?? null,
          sdAtas: r['SD Atas'] ?? null,
          sd2Bawah: r['SD2 Bawah'] ?? null,
          sd2Atas: r['SD2 Atas'] ?? null,
        }))
        .filter((d: TrendPoint) => d.date),
    [data]
  );

  const select = (
    <select
      value={days}
      onChange={(e) => setDays(Number(e.target.value))}
      className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-700 outline-none focus:border-teal-500"
      aria-label="Tempoh"
    >
      {RANGES.map((r) => (
        <option key={r.days} value={r.days}>
          {r.label}
        </option>
      ))}
    </select>
  );

  return (
    <SectionCard
      title="Tren Harga Purata Harian"
      action={select}
    >
      <div className="h-[380px]">
        {isLoading ? (
          <PanelMessage>Memuat tren...</PanelMessage>
        ) : error ? (
          <PanelMessage tone="error">Gagal memuat tren</PanelMessage>
        ) : chartData.length === 0 ? (
          <PanelMessage>Tiada data untuk penapis ini.</PanelMessage>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              // A new key resets the zoom whenever the period or the data changes.
              key={`${days}-${chartData.length}-${chartData[0].date}`}
              data={chartData}
              margin={{ top: 8, right: 12, left: -8, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#eef2f7" vertical={false} />
              <XAxis dataKey="date" stroke="#94a3b8" fontSize={11} tickFormatter={shortDate} minTickGap={48} />
              <YAxis stroke="#94a3b8" fontSize={11} width={44} domain={['auto', 'auto']} />
              <Tooltip content={<TrendTooltip />} />
              <Legend iconType="plainline" wrapperStyle={{ fontSize: 11 }} />
              {/* Zoom bar: drag either end to zoom in from the left or right, or drag the middle to move along the dates. */}
              <Brush
                dataKey="date"
                height={20}
                travellerWidth={10}
                stroke="#0d9488"
                fill="#f8fafc"
                tickFormatter={() => ''} // no date labels on the bar; the chart's own axis shows the range
              >
                <LineChart>
                  <Line dataKey="trend" stroke="#0d9488" strokeWidth={1} dot={false} isAnimationActive={false} />
                </LineChart>
              </Brush>
              <Line dataKey="sd2Atas" name="Amaran 2 (Maks)" stroke="#f43f5e" strokeWidth={1.5} dot={false} isAnimationActive={false} />
              <Line dataKey="sd2Bawah" name="Amaran 2 (Min)" stroke="#f43f5e" strokeWidth={1.5} dot={false} isAnimationActive={false} />
              <Line dataKey="sdAtas" name="Amaran 1 (Maks)" stroke="#f59e0b" strokeWidth={1.5} dot={false} isAnimationActive={false} />
              <Line dataKey="sdBawah" name="Amaran 1 (Min)" stroke="#f59e0b" strokeWidth={1.5} dot={false} isAnimationActive={false} />
              <Line dataKey="purata" name="Nilai Purata" stroke="#6366f1" strokeWidth={1.5} strokeDasharray="5 4" dot={false} isAnimationActive={false} />
              <Line dataKey="trend" name="Tren Harga Purata" stroke="#0d9488" strokeWidth={2.5} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
    </SectionCard>
  );
}
