'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { famaApi } from '@/lib/api';

interface VarietyFilterProps {
  value: string | undefined;
  onChange: (value: string | undefined) => void;
}

/** Compact, searchable variety picker. Options come from Harga[commodityvarietybm v2]. */
export function VarietyFilter({ value, onChange }: VarietyFilterProps) {
  const [search, setSearch] = useState('');

  const { data, isLoading, error } = useQuery({
    queryKey: ['fama-hierarchy', 'varieti', {}],
    queryFn: () => famaApi.getHierarchy('varieti'),
    staleTime: 30 * 60 * 1000,
  });

  const options = useMemo(() => {
    const all = data?.data ?? [];
    const q = search.trim().toUpperCase();
    return q ? all.filter((v) => v.toUpperCase().includes(q)) : all;
  }, [data, search]);

  return (
    <div className="flex items-center gap-2">
      <span className="text-sm font-medium text-gray-600">Varieti</span>
      <input
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Cari..."
        className="h-8 w-32 rounded-md border border-gray-300 bg-white px-2 text-sm focus:border-[#17a2a2] focus:outline-none focus:ring-1 focus:ring-[#17a2a2]"
      />
      <select
        value={value ?? ''}
        disabled={isLoading}
        onChange={(e) => onChange(e.target.value || undefined)}
        className="h-8 min-w-0 max-w-sm flex-1 rounded-md border border-gray-300 bg-white px-2 text-sm focus:border-[#17a2a2] focus:outline-none focus:ring-1 focus:ring-[#17a2a2]"
      >
        <option value="">{isLoading ? 'Memuat...' : error ? 'Gagal memuat' : 'Ikut pilihan laporan'}</option>
        {value && !options.includes(value) && <option value={value}>{value}</option>}
        {options.map((v) => (
          <option key={v} value={v}>
            {v}
          </option>
        ))}
      </select>
      {value && (
        <button
          onClick={() => onChange(undefined)}
          className="inline-flex h-8 items-center rounded-md border border-gray-300 px-2 text-gray-600 hover:bg-gray-50"
          title="Kosongkan pilihan"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
