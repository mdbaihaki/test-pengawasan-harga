'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { powerbiApi } from '@/lib/api';
import { cn } from '@/lib/utils';
import { VarietyFilter } from './variety-filter';

// powerbi-client touches `window`, so render the embed on the client only.
const ReportEmbedInner = dynamic(() => import('./report-embed-inner'), {
  ssr: false,
  loading: () => <div className="flex h-full items-center justify-center text-gray-400">Memuat laporan...</div>,
});

// Pages shown as tabs, in this order. Other report pages stay hidden.
const TAB_PAGES = ['NEGERI', 'DAERAH', 'LOKALITI'];

export function ReportDashboard() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['powerbi-embed'],
    queryFn: () => powerbiApi.getEmbed(),
    staleTime: Infinity, // the embed component refreshes its own token
    refetchOnWindowFocus: false,
  });

  const config = data?.data;
  const [pageName, setPageName] = useState<string | undefined>();
  const [variety, setVariety] = useState<string | undefined>();

  const tabs = useMemo(() => {
    const pages = config?.pages ?? [];
    const picked = TAB_PAGES.map((t) => pages.find((p) => p.displayName.toUpperCase() === t)).filter(
      (p): p is { name: string; displayName: string } => !!p
    );
    return picked.length ? picked : pages;
  }, [config]);

  useEffect(() => {
    if (config && !pageName) setPageName(config.defaultPage ?? tabs[0]?.name);
  }, [config, pageName, tabs]);

  if (isLoading) {
    return <div className="flex h-screen items-center justify-center text-gray-400">Memuat laporan Power BI...</div>;
  }

  if (error || !config) {
    return (
      <div className="m-4 rounded-lg border border-danger-200 bg-danger-50 p-4 text-sm text-danger-700">
        Gagal memuat laporan Power BI: {(error as Error)?.message ?? data?.error ?? 'tiada konfigurasi'}
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col bg-white">
      {/* Slim top bar: page tabs + variety filter */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-gray-200 px-3 py-2">
        <Link href="/" className="text-sm font-medium text-gray-600 hover:text-[#17a2a2]">
          &larr; Dashboard
        </Link>
        <div className="flex gap-2">
          {tabs.map((tab) => (
            <button
              key={tab.name}
              onClick={() => setPageName(tab.name)}
              className={cn(
                'rounded-md border px-5 py-1.5 text-sm font-semibold transition-colors',
                pageName === tab.name
                  ? 'border-[#17a2a2] bg-[#17a2a2] text-white'
                  : 'border-gray-300 bg-white text-gray-600 hover:bg-gray-50'
              )}
            >
              {tab.displayName}
            </button>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <VarietyFilter value={variety} onChange={setVariety} />
        </div>
      </div>

      {/* Report fills the rest of the screen */}
      <div className="min-h-0 flex-1">
        {pageName && (
          <ReportEmbedInner
            reportId={config.reportId}
            embedUrl={config.embedUrl}
            embedToken={config.embedToken}
            expiration={config.expiration}
            pageName={pageName}
            variety={variety}
            onInitialVariety={(v) => setVariety((prev) => prev ?? v)}
          />
        )}
      </div>
    </div>
  );
}
