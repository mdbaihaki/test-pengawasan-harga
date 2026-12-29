'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Minus } from 'lucide-react';
import { famaApi } from '@/lib/api';
import { omitFilter, useFilterStore } from '@/lib/filter-store';
import { formatCurrency } from '@/lib/utils';
import { PanelMessage } from './section-card';

interface Row {
  label: string;
  before: number | null;
  now: number | null;
  change: number | null; // fraction
}

function Change({ value }: { value: number | null }) {
  if (value == null) return <span className="text-slate-300">-</span>;
  const pct = `${value > 0 ? '+' : ''}${(value * 100).toFixed(2)}%`;
  if (value > 0.0001)
    return (
      <span className="inline-flex items-center justify-end gap-1 font-medium text-emerald-600">
        {pct} <ArrowUp className="h-3.5 w-3.5" />
      </span>
    );
  if (value < -0.0001)
    return (
      <span className="inline-flex items-center justify-end gap-1 font-medium text-rose-600">
        {pct} <ArrowDown className="h-3.5 w-3.5" />
      </span>
    );
  return (
    <span className="inline-flex items-center justify-end gap-1 font-medium text-amber-500">
      {pct} <Minus className="h-3.5 w-3.5" />
    </span>
  );
}

/** Previous week vs latest week, with % change, per state / district / locality. */
export function WeeklyTable() {
  const filter = useFilterStore((s) => s.filter);
  const geo = useFilterStore((s) => s.geo);

  // [% Naik/Turun] works out its own weeks; a forced week/date nulls it.
  const weeklyFilter = useMemo(() => omitFilter(filter, ['minggu', 'tarikh']), [filter]);

  const { data, isLoading, error } = useQuery({
    queryKey: ['weekly', weeklyFilter, geo],
    queryFn: () => famaApi.getWeekly(weeklyFilter, geo),
  });

  const { rows, avg } = useMemo(() => {
    const mapped: Row[] = (data?.data ?? []).map((r: any) => ({
      label: String(r.negeri ?? r.daerah ?? r['institutionbm v2'] ?? ''),
      before: r['Minggu Sebelum'] ?? null,
      now: r['Minggu Terkini'] ?? null,
      change: r['Perubahan'] ?? null,
    }));
    mapped.sort((a, b) => (b.change ?? -Infinity) - (a.change ?? -Infinity));

    const b = mapped.map((r) => r.before).filter((v): v is number => v != null);
    const n = mapped.map((r) => r.now).filter((v): v is number => v != null);
    const avgBefore = b.length ? b.reduce((x, y) => x + y, 0) / b.length : null;
    const avgNow = n.length ? n.reduce((x, y) => x + y, 0) / n.length : null;
    return {
      rows: mapped,
      avg: {
        before: avgBefore,
        now: avgNow,
        change: avgBefore && avgNow != null ? (avgNow - avgBefore) / avgBefore : null,
      },
    };
  }, [data]);

  if (isLoading) return <PanelMessage>Memuat...</PanelMessage>;
  if (error) return <PanelMessage tone="error">Gagal memuat jadual</PanelMessage>;
  if (rows.length === 0) return <PanelMessage>Tiada data untuk penapis ini.</PanelMessage>;

  return (
    <div className="max-h-[320px] overflow-auto rounded-xl border border-slate-100">
      <table className="min-w-full text-sm">
        <thead className="sticky top-0 bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-3 py-2 text-left font-semibold uppercase">{geo}</th>
            <th className="px-3 py-2 text-right font-semibold">Sebelum</th>
            <th className="px-3 py-2 text-right font-semibold">Terkini</th>
            <th className="px-3 py-2 text-right font-semibold">PERUBAHAN</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-50">
          {rows.map((r) => (
            <tr key={r.label} className="hover:bg-slate-50/70">
              <td className="px-3 py-2 font-medium text-slate-700">{r.label}</td>
              <td className="whitespace-nowrap px-3 py-2 text-right text-slate-500">{r.before != null ? formatCurrency(r.before) : '-'}</td>
              <td className="whitespace-nowrap px-3 py-2 text-right text-slate-800">{r.now != null ? formatCurrency(r.now) : '-'}</td>
              <td className="whitespace-nowrap px-3 py-2 text-right">
                <Change value={r.change} />
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot className="sticky bottom-0 bg-slate-50 font-semibold">
          <tr>
            <td className="px-3 py-2 text-slate-700">PURATA</td>
            <td className="whitespace-nowrap px-3 py-2 text-right text-slate-600">{avg.before != null ? formatCurrency(avg.before) : '-'}</td>
            <td className="whitespace-nowrap px-3 py-2 text-right text-slate-900">{avg.now != null ? formatCurrency(avg.now) : '-'}</td>
            <td className="whitespace-nowrap px-3 py-2 text-right">
              <Change value={avg.change} />
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
