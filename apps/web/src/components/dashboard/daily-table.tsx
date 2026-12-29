'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { famaApi } from '@/lib/api';
import { useFilterStore } from '@/lib/filter-store';
import { useActiveWeek } from '@/lib/use-weeks';
import { formatCurrency } from '@/lib/utils';
import { PanelMessage } from './section-card';

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString('ms-MY', { day: '2-digit', month: 'short', year: 'numeric' });

/** Latest daily average prices per state / district / locality (plain AVERAGE of price). */
export function DailyTable() {
  const filter = useFilterStore((s) => s.filter);
  const geo = useFilterStore((s) => s.geo);

  // Shows the week in use (the newest by default); with "Semua" it lists the latest days overall.
  const { week, ready } = useActiveWeek();
  const dailyFilter = useMemo(() => ({ ...filter, minggu: week }), [filter, week]);

  const { data, isLoading, error } = useQuery({
    queryKey: ['daily', dailyFilter, geo],
    queryFn: () => famaApi.getDaily(dailyFilter, geo, 100),
    enabled: ready,
  });

  const { rows, avg } = useMemo(() => {
    const mapped = (data?.data ?? []).map((r: any) => ({
      date: String(r.pricedate ?? '').split('T')[0],
      label: String(r.negeri ?? r.daerah ?? r['institutionbm v2'] ?? ''),
      price: (r['Harga'] ?? null) as number | null,
    }));
    const prices = mapped.map((r: any) => r.price).filter((v: any): v is number => v != null);
    return { rows: mapped, avg: prices.length ? prices.reduce((a: number, b: number) => a + b, 0) / prices.length : null };
  }, [data]);

  if (isLoading || !ready) return <PanelMessage>Memuat...</PanelMessage>;
  if (error) return <PanelMessage tone="error">Gagal memuat jadual</PanelMessage>;
  if (rows.length === 0) return <PanelMessage>Tiada data untuk penapis ini.</PanelMessage>;

  return (
    <div className="max-h-[320px] overflow-auto rounded-xl border border-slate-100">
      <table className="min-w-full text-sm">
        <thead className="sticky top-0 bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-3 py-2 text-left font-semibold">Tarikh</th>
            <th className="px-3 py-2 text-left font-semibold uppercase">{geo}</th>
            <th className="whitespace-nowrap px-3 py-2 text-right font-semibold">Harga</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-50">
          {rows.map((r: any, i: number) => (
            <tr key={i} className="hover:bg-slate-50/70">
              <td className="whitespace-nowrap px-3 py-2 text-slate-500">{r.date ? shortDate(r.date) : '-'}</td>
              <td className="px-3 py-2 font-medium text-slate-700">{r.label}</td>
              <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-slate-800">{r.price != null ? formatCurrency(r.price) : '-'}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="sticky bottom-0 bg-slate-50 font-semibold">
          <tr>
            <td className="px-3 py-2 text-slate-700" colSpan={2}>
              PURATA
            </td>
            <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-slate-900">{avg != null ? formatCurrency(avg) : '-'}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
