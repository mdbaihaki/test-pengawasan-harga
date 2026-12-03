'use client';

import { useEffect, useMemo, useRef } from 'react';
import { PowerBIEmbed } from 'powerbi-client-react';
import { models, Report, Embed, VisualDescriptor } from 'powerbi-client';
import { powerbiApi } from '@/lib/api';

// Fallback filter target when the page has no variety slicer.
const VARIETY_TARGET: models.IFilterColumnTarget = {
  table: 'Harga',
  column: 'commodityvarietybm v2',
};

interface ReportEmbedInnerProps {
  embedUrl: string;
  embedToken: string;
  expiration: string;
  reportId: string;
  pageName?: string;
  variety?: string;
  /** Called once with the variety the report itself starts on (from its slicer). */
  onInitialVariety?: (variety: string | undefined) => void;
}

/** Find slicers on the active page whose field looks like the variety column. */
async function findVarietySlicers(report: Report) {
  const page = await report.getActivePage();
  const visuals: VisualDescriptor[] = await page.getVisuals();
  const matches: { visual: VisualDescriptor; target: models.IFilterColumnTarget; values: string[] }[] = [];

  for (const visual of visuals) {
    if (visual.type !== 'slicer') continue;
    try {
      const state = await visual.getSlicerState();
      const target = state.targets?.[0] as models.IFilterColumnTarget | undefined;
      if (target && 'column' in target && /variet/i.test(target.column)) {
        const basic = state.filters?.[0] as models.IBasicFilter | undefined;
        matches.push({ visual, target, values: (basic?.values ?? []).map(String) });
      }
    } catch {
      // Some slicer types don't expose state; skip them.
    }
  }
  return matches;
}

/**
 * Apply the selected variety the same way a user would: by setting the
 * report's own variety slicer. If the page has no such slicer, fall back to
 * a report-level filter on Harga[commodityvarietybm v2].
 */
async function applyVariety(report: Report, variety: string | undefined) {
  const slicers = await findVarietySlicers(report);

  if (slicers.length > 0) {
    await Promise.all(
      slicers.map(({ visual, target }) =>
        visual.setSlicerState({
          filters: variety
            ? [new models.BasicFilter({ table: target.table, column: target.column }, 'In', [variety]).toJSON()]
            : [],
        })
      )
    );
    return;
  }

  await report.updateFilters(
    models.FiltersOperations.ReplaceAll,
    variety ? [new models.BasicFilter(VARIETY_TARGET, 'In', [variety]).toJSON()] : []
  );
}

export default function ReportEmbedInner({
  embedUrl,
  embedToken,
  expiration,
  reportId,
  pageName,
  variety,
  onInitialVariety,
}: ReportEmbedInnerProps) {
  const reportRef = useRef<Report | null>(null);
  const varietyRef = useRef(variety);
  const loadedRef = useRef(false);
  const initialReadRef = useRef(false);
  const onInitialVarietyRef = useRef(onInitialVariety);
  onInitialVarietyRef.current = onInitialVariety;

  // Embed config must stay stable, otherwise the component re-embeds.
  // Later token refreshes go through report.setAccessToken instead.
  const embedConfig = useMemo<models.IReportEmbedConfiguration>(
    () => ({
      type: 'report',
      id: reportId,
      embedUrl,
      accessToken: embedToken,
      tokenType: models.TokenType.Embed,
      pageName,
      settings: {
        panes: {
          filters: { visible: false },
          pageNavigation: { visible: false },
        },
        background: models.BackgroundType.Transparent,
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [reportId, embedUrl]
  );

  const eventHandlers = useMemo(
    () =>
      new Map<string, (event?: any, embed?: Embed) => void>([
        [
          'loaded',
          () => {
            loadedRef.current = true;
          },
        ],
        [
          'rendered',
          async () => {
            const report = reportRef.current;
            if (!report || initialReadRef.current) return;
            initialReadRef.current = true;
            // Read the variety the report starts on so our dropdown matches it.
            try {
              const slicers = await findVarietySlicers(report);
              const current = slicers[0]?.values[0];
              if (varietyRef.current) {
                await applyVariety(report, varietyRef.current);
              } else {
                onInitialVarietyRef.current?.(current);
              }
            } catch (err) {
              console.error('Failed to read variety slicer:', err);
            }
          },
        ],
        [
          'pageChanged',
          async () => {
            // Slicers can differ per page, so re-apply the selection.
            const report = reportRef.current;
            if (report && varietyRef.current) {
              try {
                await applyVariety(report, varietyRef.current);
              } catch (err) {
                console.error('Failed to re-apply variety:', err);
              }
            }
          },
        ],
        ['error', (event?: any) => console.error('Power BI embed error:', event?.detail)],
      ]),
    []
  );

  // Switch page when the tab changes.
  useEffect(() => {
    const report = reportRef.current;
    if (report && loadedRef.current && pageName) {
      report.setPage(pageName).catch((err) => console.error('Failed to change page:', err));
    }
  }, [pageName]);

  // Apply the variety when the dropdown changes.
  useEffect(() => {
    varietyRef.current = variety;
    const report = reportRef.current;
    if (report && initialReadRef.current) {
      applyVariety(report, variety).catch((err) => console.error('Failed to apply variety:', err));
    }
  }, [variety]);

  // Refresh the embed token a few minutes before it expires.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const schedule = (expiresAt: string) => {
      const ms = new Date(expiresAt).getTime() - Date.now() - 4 * 60_000;
      timer = setTimeout(async () => {
        try {
          const res = await powerbiApi.getEmbed();
          await reportRef.current?.setAccessToken(res.data.embedToken);
          schedule(res.data.expiration);
        } catch (err) {
          console.error('Failed to refresh embed token:', err);
          schedule(new Date(Date.now() + 5 * 60_000).toISOString());
        }
      }, Math.max(ms, 30_000));
    };
    schedule(expiration);
    return () => clearTimeout(timer);
  }, [expiration]);

  return (
    <PowerBIEmbed
      embedConfig={embedConfig}
      eventHandlers={eventHandlers}
      cssClassName="h-full w-full [&>iframe]:border-0"
      getEmbeddedComponent={(embedded) => {
        reportRef.current = embedded as Report;
      }}
    />
  );
}
