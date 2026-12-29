import { DashboardHeader } from '@/components/dashboard/header';
import { FilterBar } from '@/components/dashboard/filter-bar';
import { StickyFilter } from '@/components/dashboard/sticky-filter';
import { SectionCard } from '@/components/dashboard/section-card';
import { PriceMap } from '@/components/dashboard/price-map';
import { PriceRangeCard } from '@/components/dashboard/price-range-card';
import { TrendSpcCard } from '@/components/dashboard/trend-spc-card';
import { WeeklyTable } from '@/components/dashboard/weekly-table';
import { MonthlyTrend } from '@/components/dashboard/monthly-trend';
import { DailyTable } from '@/components/dashboard/daily-table';

export default function Home() {
  return (
    <div className="min-h-screen bg-slate-50">
      <DashboardHeader />

      {/* Content overlaps the hero so the filters float over it. */}
      <main className="mx-auto -mt-28 max-w-[1600px] space-y-6 px-4 pb-10 sm:px-6">
        <StickyFilter>
          <FilterBar />
        </StickyFilter>

        {/* Map, price-range card (fixed 17rem, as designed) and daily trend side by side. */}
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_17rem_minmax(0,1.15fr)]">
          <SectionCard
            title="Peta Harga"
            subtitle="Perubahan minggu semasa berbanding minggu sebelum"
            bodyClassName="p-0 px-5 pb-5"
          >
            <div className="h-[380px]">
              <PriceMap />
            </div>
          </SectionCard>

          <PriceRangeCard />

          <TrendSpcCard />
        </div>

        <div className="grid gap-6 xl:grid-cols-3">
          <SectionCard title="Perbandingan Harga Mingguan" subtitle="Minggu terkini berbanding minggu sebelum">
            <WeeklyTable />
          </SectionCard>

          <SectionCard title="Tren Bulanan Mengikut Tahun" subtitle="5 tahun terkini">
            <MonthlyTrend />
          </SectionCard>

          <SectionCard title="Senarai Harga Mengikut Tarikh" subtitle="Purata harga setiap hari">
            <DailyTable />
          </SectionCard>
        </div>

        <footer className="pt-2 text-center text-xs text-slate-400">
          Sumber data: FAMA.
        </footer>
      </main>
    </div>
  );
}
