'use client';

import { useCallback, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { famaApi } from './api';
import { useSettingsStore } from './settings-store';

export interface CatalogGroup {
  jenis: string;
  varieti: string[];
}

/**
 * Which jenis and varieties the slicers may offer, from the saved settings
 * and the jenis -> varieti catalog.
 */
export function useSlicerVisibility() {
  const hidden = useSettingsStore((s) => s.hiddenVarieti);
  const loaded = useSettingsStore((s) => s.loaded);

  const catalog = useQuery({
    queryKey: ['fama-catalog'],
    queryFn: () => famaApi.getCatalog(),
    staleTime: 60 * 60 * 1000,
  });

  const hiddenSet = useMemo(() => new Set(hidden), [hidden]);
  const restricting = hiddenSet.size > 0;

  const groups = useMemo<CatalogGroup[]>(() => {
    const byJenis = new Map<string, Set<string>>();
    for (const row of catalog.data?.data ?? []) {
      if (!byJenis.has(row.jenis)) byJenis.set(row.jenis, new Set());
      byJenis.get(row.jenis)!.add(row.varieti);
    }
    return [...byJenis.entries()]
      .map(([jenis, v]) => ({ jenis, varieti: [...v].sort((a, b) => a.localeCompare(b)) }))
      .sort((a, b) => a.jenis.localeCompare(b.jenis));
  }, [catalog.data]);

  // A jenis is offered while at least one of its varieties is.
  const visibleJenis = useMemo(() => {
    const set = new Set<string>();
    for (const g of groups) if (g.varieti.some((v) => !hiddenSet.has(v))) set.add(g.jenis);
    return set;
  }, [groups, hiddenSet]);

  const visibleVarieti = useMemo(
    () => groups.flatMap((g) => g.varieti).filter((v) => !hiddenSet.has(v)),
    [groups, hiddenSet]
  );

  const catalogUsable = catalog.isSuccess;

  const isVarietyVisible = useCallback((v: string) => !hiddenSet.has(v), [hiddenSet]);
  // Without a catalog the jenis cannot be worked out, so it is left unrestricted.
  const isJenisVisible = useCallback(
    (j: string) => !restricting || !catalogUsable || visibleJenis.has(j),
    [restricting, catalogUsable, visibleJenis]
  );

  return {
    groups,
    hiddenSet,
    restricting,
    visibleVarieti,
    isVarietyVisible,
    isJenisVisible,
    catalogLoading: catalog.isLoading,
    catalogError: catalog.isError,
    /** False until the saved settings (and, if anything is hidden, the catalog) are available. */
    ready: loaded && (!restricting || !catalog.isLoading),
  };
}
