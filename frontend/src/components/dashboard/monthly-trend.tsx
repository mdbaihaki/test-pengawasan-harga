'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { famaApi } from '@/lib/api';
import { omitFilter, useFilterStore } from '@/lib/filter-store';
import { formatCurrency } from '@/lib/utils';
import { PanelMessage } from './section-card';

const MONTHS = ['JAN', 'FEB', 'MAC', 'APR', 'MEI', 'JUN', 'JUL', 'OGO', 'SEP', 'OKT', 'NOV', 'DIS'];

const YEAR_COLORS: Record<string, string> = {
  '2021': '#94a3b8',
  '2022': '#0ea5e9',
  '2023': '#f59e0b',
  '2024': '#ec4899',
  '2025': '#64748b',
  '2026': '#0d9488',
};

/** One line per year (the 5 most recent), January to December. */
export function MonthlyTrend() {
  const filter = useFilterStore((s) => s.filter);
  const currentYear = new Date().getFullYear();

  // The backend plots all recent years and ignores `tahun`; a week/date
  // would narrow every month down to a handful of days.
  const monthlyFilter = useMemo(() => omitFilter(filter, ['minggu', 'tarikh']), [filter]);

  const { data, isLoading, error } = useQuery({
    queryKey: ['monthly', monthlyFilter],
    queryFn: () => famaApi.getMonthly(monthlyFilter),
  });

  const { chartData, years } = useMemo(() => {
    const byMonth: Record<number, Record<string, any>> = {};
    const yearSet = new Set<string>();

    for (const r of data?.data ?? []) {
      const month = Number(r['No. Bulan']);
      if (!month || month < 1 || month > 12) continue;
      const year = String(r['Tahun']);
      yearSet.add(year);
      byMonth[month] = byMonth[month] ?? { label: MONTHS[month - 1], month };
      byMonth[month][year] = r['Harga Purata'];
    }

    return {
      chartData: Object.values(byMonth).sort((a, b) => a.month - b.month),
      years: Array.from(yearSet).sort(),
    };
  }, [data]);

  if (isLoading) return <PanelMessage>Memuat tren bulanan...</PanelMessage>;
  if (error) return <PanelMessage tone="error">Gagal memuat tren bulanan</PanelMessage>;
  if (chartData.length === 0) return <PanelMessage>Tiada data untuk penapis ini.</PanelMessage>;

  return (
    <div className="h-[320px]">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={chartData} margin={{ top: 8, right: 12, left: -8, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#eef2f7" vertical={false} />
          <XAxis dataKey="label" stroke="#94a3b8" fontSize={11} />
          <YAxis stroke="#94a3b8" fontSize={11} width={40} domain={['auto', 'auto']} />
          <Tooltip
            itemSorter={(item) => -Number(item.name)}
            formatter={(value: number, name: string) => [formatCurrency(value), name]}
            contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 12 }}
          />
          <Legend iconType="plainline" wrapperStyle={{ fontSize: 11 }} />
          {years.map((year) => (
            <Line
              key={year}
              dataKey={year}
              name={year}
              stroke={YEAR_COLORS[year] ?? '#6366f1'}
              strokeWidth={year === years[years.length - 1] ? 3 : 2}
              strokeDasharray={year === String(currentYear) ? '6 4' : undefined}
              dot={false}
              connectNulls
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
