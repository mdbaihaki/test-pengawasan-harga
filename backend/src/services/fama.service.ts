import { PowerBIService } from './powerbi.service';

/**
 * FAMA price data service.
 *
 * Builds aggregated DAX queries against the Power BI "Harga" table and
 * related dimensions. All queries aggregate or filter server-side so we
 * never pull the full 13.6M-row fact table.
 *
 * Commodity hierarchy (broad -> specific):
 *   KategoriKomoditi -> KumpulanKomoditi -> JenisKomoditi -> commodityvarietybm v2 (+ Gred)
 *
 * Price levels (PERINGKAT): BORONG, RUNCIT, LADANG.
 */

const TABLE = "'Harga'";

// Column references used throughout the queries.
const COL = {
  kategori: `${TABLE}[KategoriKomoditi]`,
  kumpulan: `${TABLE}[KumpulanKomoditi]`,
  jenis: `${TABLE}[JenisKomoditi]`,
  varieti: `${TABLE}[commodityvarietybm v2]`,
  /** The original variety column. The report's SPC measures (mean and SD limits) still look at this one. */
  varietiAsal: `${TABLE}[commodityvarietybm]`,
  gred: `${TABLE}[Gred]`,
  unit: `${TABLE}[Unit]`,
  negeri: `${TABLE}[Negeri]`,
  daerah: `${TABLE}[daerah]`,
  institusi: `${TABLE}[institutionbm v2]`,
  peringkat: `${TABLE}[PERINGKAT]`,
  price: `${TABLE}[price]`,
  pricedate: `${TABLE}[pricedate]`,
  tahun: `${TABLE}[Tahun]`,
  minggu: `${TABLE}[YearWeekISOv2]`,
  noBulan: `${TABLE}[No. Bulan]`,
} as const;

// Power BI measures (names verified against the dataset). Referenced with
// square brackets so DAX resolves them from the model's measure table.
const MEASURE = {
  hargaMingguTerkini: '[Harga Minggu Terkini]',
  hargaMingguSebelum: '[Harga Minggu Sebelum]',
  peratusNaikTurun: '[% Naik/Turun]',
  hargaPurataV3: '[Harga Purata v3]',
  hargaTertinggi: '[Harga Tertinggi]',
  hargaTerendah: '[Harga Terendah]',
  hargaMeanDate: '[Harga Mean (Date) AMI 2]',
  hargaPurata: '[Harga Purata]',
  sdLower: '[SD (LOWER)_AMI]',
  sdUpper: '[SD (UPPER)_AMI]',
  sd2Lower: '[SD2 (LOWER)_AMI]',
  sd2Upper: '[SD2 (UPPER)_AMI]',
} as const;

/**
 * Weekdays plotted in the daily trend chart: Tuesday, Thursday and Saturday.
 * Numbers follow DAX WEEKDAY(date, 2), where Monday = 1 and Sunday = 7.
 */
const TREND_WEEKDAYS = [2, 4, 6];

// Geographic grouping level for the map, tables and comparisons.
export type GeoLevel = 'negeri' | 'daerah' | 'lokaliti';

function geoColumn(level: GeoLevel): string {
  if (level === 'daerah') return COL.daerah;
  if (level === 'lokaliti') return COL.institusi;
  return COL.negeri;
}

export interface CommodityFilter {
  kategori?: string;
  kumpulan?: string;
  jenis?: string;
  varieti?: string;
  gred?: string;
  negeri?: string;
  daerah?: string;
  peringkat?: string;
  tahun?: string;
  minggu?: string;
  tarikh?: string; // ISO date (YYYY-MM-DD)
}

/**
 * Escape a string literal for safe embedding inside a DAX query.
 * DAX string literals use double quotes; a literal double quote is escaped
 * by doubling it. This prevents query breakage and DAX injection.
 */
function daxString(value: string): string {
  return `"${String(value).replace(/"/g, '""')}"`;
}

/** How many calendar years the dashboard covers: the current year plus the previous four. */
const YEARS_SHOWN = 5;

/**
 * The rolling window of years shown everywhere (data and filters).
 * In 2026 this is 2022-2026; in 2027 it becomes 2023-2027.
 */
export function getYearRange(now: Date = new Date()): { from: number; to: number } {
  const to = now.getFullYear();
  return { from: to - YEARS_SHOWN + 1, to };
}

/**
 * Build a list of DAX filter predicates from a commodity filter.
 * Returns an array of boolean expressions (to be combined by the caller).
 *
 * The first predicate always limits data to the rolling year window, so every
 * query, dropdown list and chart only sees those years.
 */
const VARIETY_GROUPS: Record<string, string[]> = {
  'SAWI HIJAU': ['SAWI HIJAU', 'SAWI HIJAU (TANAH RENDAH)'],
  // Ayam Tua (Proses) was renamed in the source data; keep the old rows under
  // the new display name so selecting AYAM TUA / PENELUR PROSES reads both.
  'AYAM TUA / PENELUR PROSES': ['AYAM TUA / PENELUR PROSES', 'AYAM TUA (PROSES)'],
  'AYAM TUA / PENELUR HIDUP': ['AYAM TUA / PENELUR HIDUP', 'AYAM TUA HIDUP'],
  // Renames directed 1 Dec 2026: each old source name reads under its new
  // display name, which also exists in the source data.
  'BAWANG BESAR MERAH (CHINA)': ['BAWANG BESAR MERAH (CHINA)', 'BAWANG BESAR (CHINA)'],
  'HATI LEMBU': ['HATI LEMBU', 'HATI (LEMBU TEMPATAN)'],
  'KACANG PANJANG (IMPORT)': ['KACANG PANJANG (IMPORT)', 'KACANG PANJANG HIJAU (IMPORT)'],
  'LIMPA LEMBU': ['LIMPA LEMBU', 'LIMPA (LEMBU TEMPATAN)'],
  'MANGGIS (IMPORT)': ['MANGGIS (IMPORT)', 'MANGGIS(IMPORT)'],
  'PARU LEMBU': ['PARU LEMBU', 'PARU (LEMBU TEMPATAN)'],
  'PERUT BULAT / MUDA / USUS LEMBU': ['PERUT BULAT / MUDA / USUS LEMBU', 'PERUT (LEMBU TEMPATAN)'],
};

function canonicalVariety(value: string): string {
  for (const [canonical, aliases] of Object.entries(VARIETY_GROUPS)) {
    if (aliases.includes(value)) return canonical;
  }
  return value;
}

function varietyPredicate(value: string): string {
  const canonical = canonicalVariety(value);
  const aliases = VARIETY_GROUPS[canonical];
  if (!aliases) return `${COL.varieti} = ${daxString(value)}`;
  return `${COL.varieti} IN {${aliases.map(daxString).join(', ')}}`;
}

function buildPredicates(filter: CommodityFilter): string[] {
  const predicates: string[] = [`${COL.tahun} >= ${getYearRange().from}`];

  // String-valued columns compared with a quoted DAX literal.
  const stringMap: Array<[keyof CommodityFilter, string]> = [
    ['kategori', COL.kategori],
    ['kumpulan', COL.kumpulan],
    ['jenis', COL.jenis],
    ['gred', COL.gred],
    ['negeri', COL.negeri],
    ['daerah', COL.daerah],
    ['peringkat', COL.peringkat],
    ['minggu', COL.minggu],
  ];

  for (const [key, col] of stringMap) {
    const val = filter[key];
    if (val !== undefined && val !== null && val !== '') {
      predicates.push(`${col} = ${daxString(val)}`);
    }
  }

  if (filter.varieti !== undefined && filter.varieti !== null && filter.varieti !== '') {
    predicates.push(varietyPredicate(filter.varieti));
  }

  // Tahun is numeric in the model.
  if (filter.tahun && /^\d{4}$/.test(filter.tahun)) {
    predicates.push(`${COL.tahun} = ${filter.tahun}`);
  }

  // Exact date (pricedate) comparison.
  if (filter.tarikh && /^\d{4}-\d{2}-\d{2}$/.test(filter.tarikh)) {
    predicates.push(`${COL.pricedate} = DATE(${filter.tarikh.slice(0, 4)}, ${Number(filter.tarikh.slice(5, 7))}, ${Number(filter.tarikh.slice(8, 10))})`);
  }

  return predicates;
}

/**
 * Wrap a table expression in CALCULATETABLE with the given predicates,
 * or return the base expression unchanged if there are no predicates.
 */
function withFilters(tableExpr: string, predicates: string[]): string {
  if (predicates.length === 0) return tableExpr;
  return `CALCULATETABLE(${tableExpr}, ${predicates.join(', ')})`;
}

/**
 * Strip the surrounding brackets/table-qualifier that executeQueries returns
 * in column keys, e.g. "Harga[Negeri]" or "[Harga Purata]" -> clean keys.
 */
function cleanRows(rows: Record<string, any>[]): Record<string, any>[] {
  return rows.map((row) => {
    const clean: Record<string, any> = {};
    for (const [key, value] of Object.entries(row)) {
      // "Harga[commodityvarietybm v2]" -> "commodityvarietybm v2"; "[Harga Purata]" -> "Harga Purata"
      const match = key.match(/\[([^\]]+)\]\s*$/);
      clean[match ? match[1] : key] = value;
    }
    return clean;
  });
}

/** How many grouped-variety queries the change summary runs at the same time. */
const GROUP_QUERY_CONCURRENCY = 3;

/** Like Promise.all over `items`, but with at most `limit` calls running at once. Results keep input order. */
async function mapWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

export class FamaService {
  /**
   * Distinct values for one hierarchy level, optionally filtered by the
   * levels above it. Used to drive cascading dropdowns.
   *
   * @param level  which column's distinct values to return
   * @param filter upstream selections to constrain the list
   */
  static async getHierarchyValues(
    level: 'kategori' | 'kumpulan' | 'jenis' | 'varieti' | 'gred' | 'negeri' | 'peringkat',
    filter: CommodityFilter = {}
  ): Promise<string[]> {
    const col = COL[level];
    const predicates = buildPredicates(filter);

    // VALUES on a single column, constrained by upstream filters.
    const tableExpr = `VALUES(${col})`;
    const expr = withFilters(tableExpr, predicates);
    const dax = `EVALUATE ${expr} ORDER BY ${col} ASC`;

    // VALUES returns a single column; the exact result key can differ from the
    // DAX column name (e.g. [PERINGKAT] comes back as "Peringkat"). Rather than
    // hard-code each display name, just read the only value in each row.
    const rows = await PowerBIService.executeQuery(dax);
    const values = rows
      .map((r) => {
        const rowValues = Object.values(r);
        return rowValues.length > 0 ? rowValues[0] : undefined;
      })
      .filter((v) => v !== null && v !== undefined && v !== '') as string[];
    if (level !== 'varieti') return values;
    return [...new Set(values.map(canonicalVariety))].sort((a, b) => a.localeCompare(b));
  }

  /**
   * Latest average price per PERINGKAT for the current filter selection,
   * plus overall record count and most recent date.
   */
  static async getLatestPrices(filter: CommodityFilter): Promise<Record<string, any>[]> {
    const predicates = buildPredicates(filter);

    // SUMMARIZECOLUMNS does not accept raw boolean predicates as filter args,
    // so wrap it in CALCULATETABLE which does.
    const summarize = `
SUMMARIZECOLUMNS(
  ${COL.peringkat},
  ${COL.unit},
  "Harga Purata", AVERAGE(${COL.price}),
  "Harga Min", MIN(${COL.price}),
  "Harga Max", MAX(${COL.price}),
  "Bil Rekod", COUNTROWS(${TABLE}),
  "Tarikh Terkini", MAX(${COL.pricedate})
)`.trim();

    const dax = `EVALUATE ${withFilters(summarize, predicates)}`;

    return cleanRows(await PowerBIService.executeQuery(dax));
  }

  /**
   * Daily average price trend over the last N days, split by PERINGKAT.
   */
  static async getDailyTrend(filter: CommodityFilter, days: number = 30): Promise<Record<string, any>[]> {
    const predicates = buildPredicates(filter);
    const calcFilter = predicates.length ? `, ${predicates.join(', ')}` : '';

    // Compute the date cutoff with a variable (MAX date minus N days),
    // then aggregate daily averages within that window. The whole
    // SUMMARIZECOLUMNS is wrapped in CALCULATETABLE so the commodity
    // predicates apply, plus an inner date FILTER for the window.
    const summarize = `
SUMMARIZECOLUMNS(
  ${COL.pricedate},
  ${COL.peringkat},
  FILTER(VALUES(${COL.pricedate}), ${COL.pricedate} >= Cutoff),
  "Harga Purata", AVERAGE(${COL.price})
)`.trim();

    const inner = predicates.length ? `CALCULATETABLE(${summarize}, ${predicates.join(', ')})` : summarize;

    const dax = `
DEFINE
  VAR MaxDate = CALCULATE(MAX(${COL.pricedate})${calcFilter})
  VAR Cutoff = MaxDate - ${days}
EVALUATE
${inner}
ORDER BY ${COL.pricedate} ASC`.trim();

    return cleanRows(await PowerBIService.executeQuery(dax));
  }

  /**
   * Average price per state (Negeri) for the current filter selection,
   * split by PERINGKAT. Powers the market/state comparison view.
   */
  static async getStateComparison(filter: CommodityFilter): Promise<Record<string, any>[]> {
    const predicates = buildPredicates(filter);

    const summarize = `
SUMMARIZECOLUMNS(
  ${COL.negeri},
  ${COL.peringkat},
  "Harga Purata", AVERAGE(${COL.price}),
  "Bil Rekod", COUNTROWS(${TABLE})
)`.trim();

    const dax = `EVALUATE ${withFilters(summarize, predicates)} ORDER BY ${COL.negeri} ASC`;

    return cleanRows(await PowerBIService.executeQuery(dax));
  }

  /**
   * High-level overview numbers for the dashboard header cards.
   */
  static async getOverview(filter: CommodityFilter): Promise<Record<string, any>> {
    const predicates = buildPredicates(filter);
    const calcFilter = predicates.length ? `, ${predicates.join(', ')}` : '';

    const dax = `
EVALUATE
ROW(
  "Bil Varieti", CALCULATE(DISTINCTCOUNT(${COL.varieti})${calcFilter}),
  "Bil Negeri", CALCULATE(DISTINCTCOUNT(${COL.negeri})${calcFilter}),
  "Bil Rekod", CALCULATE(COUNTROWS(${TABLE})${calcFilter}),
  "Harga Purata", CALCULATE(AVERAGE(${COL.price})${calcFilter}),
  "Harga Min", CALCULATE(MIN(${COL.price})${calcFilter}),
  "Harga Max", CALCULATE(MAX(${COL.price})${calcFilter}),
  "Tarikh Terkini", CALCULATE(MAX(${COL.pricedate})${calcFilter})
)`.trim();

    const rows = cleanRows(await PowerBIService.executeQuery(dax));
    return rows[0] ?? {};
  }

  // =========================================================================
  // Power BI measure–backed panels (match the original Power BI report)
  // =========================================================================

  /**
   * Map data: latest-week price and % change per geographic unit.
   * Uses measures [Harga Minggu Terkini] and [% Naik/Turun].
   */
  static async getMap(filter: CommodityFilter, geo: GeoLevel = 'negeri'): Promise<Record<string, any>[]> {
    const predicates = buildPredicates(filter);
    const col = geoColumn(geo);

    const summarize = `
SUMMARIZECOLUMNS(
  ${col},
  "Harga Minggu Terkini", ${MEASURE.hargaMingguTerkini},
  "Peratus Naik Turun", ${MEASURE.peratusNaikTurun}
)`.trim();

    const dax = `EVALUATE ${withFilters(summarize, predicates)}`;
    return cleanRows(await PowerBIService.executeQuery(dax));
  }

  /**
   * State summary of varieties whose latest weekly price change is at least
   * 20% in either direction. Grouped varieties are read through their
   * canonical display name so old/new source names stay combined.
   */
  static async getStateChangeSummary(
    filter: CommodityFilter
  ): Promise<{ negeri: string; varieti: string; price: number | null; change: number }[]> {
    const summaryFilter: CommodityFilter = { ...filter };
    delete summaryFilter.varieti;
    delete summaryFilter.negeri;
    delete summaryFilter.daerah;
    delete summaryFilter.minggu;
    delete summaryFilter.tarikh;

    const predicates = buildPredicates(summaryFilter);
    const summarize = `
SUMMARIZECOLUMNS(
  ${COL.negeri},
  ${COL.varieti},
  "Harga Minggu Terkini", ${MEASURE.hargaMingguTerkini},
  "Peratus Naik Turun", ${MEASURE.peratusNaikTurun}
)`.trim();

    const rawRows = cleanRows(
      await PowerBIService.executeQuery(`EVALUATE ${withFilters(summarize, predicates)}`)
    );
    const groupedAliases = new Set(Object.values(VARIETY_GROUPS).flat());

    const toSummaryRow = (row: Record<string, any>, varieti: string) => {
      const change = row['Peratus Naik Turun'];
      if (typeof change !== 'number' || !Number.isFinite(change) || Math.abs(change) < 0.2) return null;
      return {
        negeri: String(row.Negeri ?? row.negeri ?? ''),
        varieti,
        price: typeof row['Harga Minggu Terkini'] === 'number' ? row['Harga Minggu Terkini'] : null,
        change,
      };
    };

    const rows = rawRows
      .map((row) => {
        const varieti = String(row['commodityvarietybm v2'] ?? '');
        if (!varieti || groupedAliases.has(varieti)) return null;
        return toSummaryRow(row, varieti);
      })
      .filter((row): row is NonNullable<typeof row> => !!row && !!row.negeri);

    // The grouped varieties need one query each. Run a few at a time (not all
    // at once, to stay clear of Power BI's 429 throttle) and add the results in
    // the same order as before.
    const canonicals = Object.keys(VARIETY_GROUPS);
    const groupResults = await mapWithConcurrency(canonicals, GROUP_QUERY_CONCURRENCY, (canonical) =>
      FamaService.getMap({ ...summaryFilter, varieti: canonical }, 'negeri')
    );
    canonicals.forEach((canonical, i) => {
      for (const row of groupResults[i]) {
        const summaryRow = toSummaryRow(row, canonical);
        if (summaryRow?.negeri) rows.push(summaryRow);
      }
    });

    return rows.sort(
      (a, b) => a.negeri.localeCompare(b.negeri) || a.varieti.localeCompare(b.varieti)
    );
  }

  /**
   * Vertical price-range card: highest / average / lowest for the selection,
   * plus the min & max price dates (for the week-range header).
   * Uses measures [Harga Purata v3], [Harga Tertinggi], [Harga Terendah].
   */
  static async getPriceRange(filter: CommodityFilter): Promise<Record<string, any>> {
    const predicates = buildPredicates(filter);
    const calcFilter = predicates.length ? `, ${predicates.join(', ')}` : '';

    // The report's measures describe a single week (or day). With neither
    // chosen ("Semua minggu") they return a blank average and the figures
    // for the latest day only, so fall back to plain statistics over the
    // whole selection instead.
    //
    // For a whole week the measures are plain AVERAGE/MAX/MIN too (checked on
    // 11 different selections: same figures), but they take about 5 s against
    // 0.2 s. For a single chosen date they take about 19 s, which was longer than
    // the browser waited at the time (10 s), so the plain statistics are used for every case.
    // For one date this gives that date's own lowest price (the measure reports
    // the whole week's lowest price there).
    const purata = `AVERAGE(${COL.price})`;
    const tertinggi = `MAX(${COL.price})`;
    const terendah = `MIN(${COL.price})`;

    const dax = `
EVALUATE
ROW(
  "Harga Purata", CALCULATE(${purata}${calcFilter}),
  "Harga Tertinggi", CALCULATE(${tertinggi}${calcFilter}),
  "Harga Terendah", CALCULATE(${terendah}${calcFilter}),
  "Tarikh Mula", CALCULATE(MIN(${COL.pricedate})${calcFilter}),
  "Tarikh Akhir", CALCULATE(MAX(${COL.pricedate})${calcFilter}),
  "Minggu", CALCULATE(MAX(${COL.minggu})${calcFilter})
)`.trim();

    const rows = cleanRows(await PowerBIService.executeQuery(dax));
    return rows[0] ?? {};
  }

  /**
   * Units of measure (KILOGRAM, BIJI, ...) used by the selected prices, most
   * common first. A single variety normally has one; a mix of varieties can
   * have several, in which case the caller shows the most common one.
   */
  static async getUnits(filter: CommodityFilter): Promise<{ unit: string; rows: number }[]> {
    const predicates = buildPredicates(filter);
    const summarize = `SUMMARIZECOLUMNS(${COL.unit}, "Bil", COUNTROWS(${TABLE}))`;
    const rows = cleanRows(await PowerBIService.executeQuery(`EVALUATE ${withFilters(summarize, predicates)}`));

    return rows
      .map((r) => ({ unit: String(r['Unit'] ?? '').trim(), rows: Number(r['Bil'] ?? 0) }))
      .filter((r) => r.unit !== '')
      .sort((a, b) => b.rows - a.rows);
  }

  /**
   * Daily SPC-style trend: average trend line, overall average, and the
   * ±1 SD (amaran 1) / ±2 SD (amaran 2) control limits, per date.
   */
  static async getDailyTrendSPC(filter: CommodityFilter, days: number = 365): Promise<Record<string, any>[]> {
    const predicates = buildPredicates(filter);

    // The mean and the SD limits come from report measures that only respond to the original
    // variety column: filtered on commodityvarietybm v2 alone they average over every variety.
    // So the original variety that the chosen one belongs to is filtered as well. For the
    // few varieties that v2 splits by size (KELAPA DIKUPAS BESAR / KECIL ...) the limits
    // therefore describe the whole original variety, while the daily line is that size only.
    if (filter.varieti) {
      predicates.push(
        `CALCULATETABLE(VALUES(${COL.varietiAsal}), ALL(${TABLE}), ${varietyPredicate(filter.varieti)})`
      );
    }
    const calcFilter = predicates.length ? `, ${predicates.join(', ')}` : '';

    const summarize = `
SUMMARIZECOLUMNS(
  ${COL.pricedate},
  ${COL.minggu},
  FILTER(
    VALUES(${COL.pricedate}),
    ${COL.pricedate} >= Cutoff && WEEKDAY(${COL.pricedate}, 2) IN {${TREND_WEEKDAYS.join(', ')}}
  ),
  "Trend", ${MEASURE.hargaPurata},
  "Purata", ${MEASURE.hargaMeanDate},
  "SD Bawah", ${MEASURE.sdLower},
  "SD Atas", ${MEASURE.sdUpper},
  "SD2 Bawah", ${MEASURE.sd2Lower},
  "SD2 Atas", ${MEASURE.sd2Upper}
)`.trim();

    const inner = predicates.length ? `CALCULATETABLE(${summarize}, ${predicates.join(', ')})` : summarize;

    const dax = `
DEFINE
  VAR MaxDate = CALCULATE(MAX(${COL.pricedate})${calcFilter})
  VAR Cutoff = MaxDate - ${days}
EVALUATE
${inner}
ORDER BY ${COL.pricedate} ASC`.trim();

    return cleanRows(await PowerBIService.executeQuery(dax));
  }

  /**
   * Weekly comparison table: previous week vs latest week + % change,
   * per geographic unit. Uses measures [Harga Minggu Sebelum],
   * [Harga Minggu Terkini], [% Naik/Turun].
   */
  static async getWeeklyComparison(filter: CommodityFilter, geo: GeoLevel = 'negeri'): Promise<Record<string, any>[]> {
    const predicates = buildPredicates(filter);
    const col = geoColumn(geo);

    const summarize = `
SUMMARIZECOLUMNS(
  ${col},
  "Minggu Sebelum", ${MEASURE.hargaMingguSebelum},
  "Minggu Terkini", ${MEASURE.hargaMingguTerkini},
  "Perubahan", ${MEASURE.peratusNaikTurun}
)`.trim();

    const dax = `EVALUATE ${withFilters(summarize, predicates)}`;
    return cleanRows(await PowerBIService.executeQuery(dax));
  }

  /**
   * Daily comparison table: average price per date + geo + variety.
   * Plain AVERAGE(price), no measure. Limited to the most recent `limit` rows.
   */
  static async getDailyComparison(
    filter: CommodityFilter,
    geo: GeoLevel = 'negeri',
    limit: number = 100
  ): Promise<Record<string, any>[]> {
    const predicates = buildPredicates(filter);
    const col = geoColumn(geo);

    const summarize = `
SUMMARIZECOLUMNS(
  ${COL.pricedate},
  ${col},
  ${COL.varieti},
  "Harga", AVERAGE(${COL.price})
)`.trim();

    const filtered = withFilters(summarize, predicates);
    const dax = `EVALUATE TOPN(${limit}, ${filtered}, ${COL.pricedate}, DESC) ORDER BY ${COL.pricedate} DESC, ${col} ASC`;

    return cleanRows(await PowerBIService.executeQuery(dax));
  }

  /**
   * Monthly trend across years: [Harga Purata] by Tahun x No. Bulan.
   * One series per year, months Jan–Dec on the x-axis.
   */
  static async getMonthlyTrend(filter: CommodityFilter): Promise<Record<string, any>[]> {
    // Deliberately ignore an incoming `tahun` filter here so multiple years plot.
    const { tahun, ...rest } = filter;
    void tahun;
    // buildPredicates already limits the data to the rolling 5-year window.
    const predicates = buildPredicates(rest);

    const summarize = `
SUMMARIZECOLUMNS(
  ${COL.tahun},
  ${COL.noBulan},
  "Harga Purata", ${MEASURE.hargaPurata}
)`.trim();

    const dax = `EVALUATE ${withFilters(summarize, predicates)} ORDER BY ${COL.tahun} ASC, ${COL.noBulan} ASC`;
    return cleanRows(await PowerBIService.executeQuery(dax));
  }

  /**
   * Every Jenis Komoditi -> Varieti pair in the year window. Drives the
   * dashboard's slicer settings, which group varieties under their jenis.
   */
  static async getCatalog(): Promise<{ jenis: string; varieti: string }[]> {
    const predicates = buildPredicates({});
    const summarize = `SUMMARIZE(${TABLE}, ${COL.jenis}, ${COL.varieti})`;
    const dax = `EVALUATE ${withFilters(summarize, predicates)} ORDER BY ${COL.jenis} ASC, ${COL.varieti} ASC`;

    const rows = cleanRows(await PowerBIService.executeQuery(dax));
    const catalog = rows
      .map((r) => ({ jenis: r['JenisKomoditi'], varieti: r['commodityvarietybm v2'] }))
      .filter((r) => typeof r.jenis === 'string' && r.jenis !== '' && typeof r.varieti === 'string' && r.varieti !== '')
      .map((r) => ({ jenis: r.jenis, varieti: canonicalVariety(r.varieti) }));
    return [...new Map(catalog.map((r) => [`${r.jenis}\u0000${r.varieti}`, r])).values()];
  }

  /**
   * Dates (YYYY-MM-DD, oldest first) that have prices under the current
   * filter. Called with a week selected, this is the list for the Tarikh
   * slicer. Any incoming `tarikh` is ignored so the list never narrows itself.
   */
  static async getDates(filter: CommodityFilter): Promise<string[]> {
    const { tarikh, ...rest } = filter;
    void tarikh;
    const predicates = buildPredicates(rest);

    const expr = withFilters(`VALUES(${COL.pricedate})`, predicates);
    const dax = `EVALUATE ${expr} ORDER BY ${COL.pricedate} ASC`;

    const rows = await PowerBIService.executeQuery(dax);
    return rows
      .map((r) => Object.values(r)[0])
      .filter((v) => typeof v === 'string' && v !== '')
      .map((v) => String(v).split('T')[0]);
  }

  /**
   * Years available in the Tahun filter, newest first (the rolling window).
   */
  static getYears(): number[] {
    const { from, to } = getYearRange();
    const years: number[] = [];
    for (let y = to; y >= from; y--) years.push(y);
    return years;
  }

  /**
   * Newest week label in the whole dataset. The fullscreen subtitle uses this
   * to flag selections whose latest data is older than the dataset's latest
   * week. This is deliberately much lighter than getWeeks({}): instead of
   * listing every distinct week in the rolling window, it reads the week of
   * the maximum pricedate.
   */
  static async getLatestWeek(): Promise<string | null> {
    const { from } = getYearRange();
    const dax = `EVALUATE VAR maxDate = CALCULATE(MAX(${COL.pricedate}), ${COL.tahun} >= ${from}) RETURN ROW("week", CALCULATE(MAX(${COL.minggu}), ${COL.pricedate} = maxDate))`;
    const rows = await PowerBIService.executeQuery(dax);
    const value = rows.length > 0 ? Object.values(rows[0])[0] : undefined;
    return typeof value === 'string' && value !== '' ? value : null;
  }

  /**
   * Distinct week labels (YearWeekISOv2, e.g. "M33 : 2026"), optionally for a year.
   */
  static async getWeeks(filter: CommodityFilter = {}): Promise<string[]> {
    const predicates = buildPredicates(filter);
    const expr = withFilters(`VALUES(${COL.minggu})`, predicates);
    const dax = `EVALUATE ${expr}`;
    const rows = await PowerBIService.executeQuery(dax);
    const { from } = getYearRange();

    return rows
      .map((r) => {
        const values = Object.values(r);
        return values.length > 0 ? values[0] : undefined;
      })
      .filter((v) => v !== null && v !== undefined && v !== '')
      // Week labels use the ISO year, so the first days of the window can
      // belong to a week labelled with the previous year (e.g. "M52 : 2021").
      .filter((v) => {
        const m = String(v).match(/:\s*(\d{4})/);
        return !m || Number(m[1]) >= from;
      }) as string[];
  }
}
