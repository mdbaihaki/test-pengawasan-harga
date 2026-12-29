'use client';

import { useEffect, useState } from 'react';
import { BarChart3, Moon, Sun } from 'lucide-react';
import { useFilterStore } from '@/lib/filter-store';
import type { GeoLevel } from '@/lib/api';
import { cn } from '@/lib/utils';

const GEO_TABS: { value: GeoLevel; label: string }[] = [
  { value: 'negeri', label: 'Negeri' },
  { value: 'daerah', label: 'Daerah' },
  { value: 'lokaliti', label: 'Lokaliti' },
];

/**
 * The top bar (brand, Negeri/Daerah/Lokaliti switch) stays at the top
 * of the screen while the page scrolls, followed by the gradient hero with the title.
 * Both are direct children of the page wrapper, which is what lets the bar stay put.
 */
export function DashboardHeader() {
  const geo = useFilterStore((s) => s.geo);
  const setGeo = useFilterStore((s) => s.setGeo);

  // Dark mode: the layout script sets the class before paint; the toggle flips it.
  const [dark, setDark] = useState(false);
  useEffect(() => {
    setDark(document.documentElement.classList.contains('dark'));
  }, []);
  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
    try {
      localStorage.setItem('kiro-theme', next ? 'dark' : 'light');
    } catch {}
  };

  // Over the hero the bar is see-through; once the page scrolls it gets its own background.
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <>
      {/* 4rem tall: the filter bar below sticks at top-16, right under it. */}
      <div
        className={cn(
          'sticky top-0 z-30 text-white transition-shadow duration-200',
          scrolled && 'bg-gradient-to-r from-teal-800 to-cyan-700 shadow-md'
        )}
      >
        <div className="mx-auto grid h-16 max-w-[1600px] grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-3 justify-self-start">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25">
              <BarChart3 className="h-5 w-5" />
            </span>
            <div className="leading-tight">
              <div className="text-sm font-semibold tracking-wide">FAMA</div>
              <div className="hidden text-xs text-teal-100 sm:block">Pengawasan Harga Komoditi</div>
            </div>
          </div>

          <nav aria-label="Peringkat lokasi" className="flex justify-self-center rounded-xl bg-black/20 p-1 ring-1 ring-white/10">
            {GEO_TABS.map((tab) => (
              <button
                key={tab.value}
                onClick={() => setGeo(tab.value)}
                aria-pressed={geo === tab.value}
                className={cn(
                  'rounded-lg px-3 py-1.5 text-sm font-medium transition-colors sm:px-5',
                  geo === tab.value ? 'bg-white text-teal-800 shadow-sm' : 'text-teal-50 hover:bg-white/10'
                )}
              >
                {tab.label}
              </button>
            ))}
          </nav>

          <button
            onClick={toggleTheme}
            aria-pressed={dark}
            aria-label={dark ? 'Mod cerah' : 'Mod gelap'}
            title={dark ? 'Mod cerah' : 'Mod gelap'}
            className="flex h-10 w-10 items-center justify-center justify-self-end rounded-xl bg-white/15 ring-1 ring-white/25 transition-colors hover:bg-white/25"
          >
            {dark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Starts behind the bar (-mt-16), so at the top of the page the two look like one banner. */}
      <header className="-mt-16 bg-gradient-to-br from-teal-800 via-teal-700 to-cyan-700 pb-36 pt-[100px] text-white">
        <div className="mx-auto max-w-[1600px] px-4 sm:px-6">
          <h1 className="text-3xl font-bold tracking-tight">Dashboard Pengawasan Harga</h1>
          <p className="mt-1 text-sm text-teal-100">
            Harga borong, runcit dan ladang mengikut negeri, daerah dan lokaliti.
          </p>
        </div>
      </header>
    </>
  );
}
