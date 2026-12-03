'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FeatureCollection, Geometry, Position } from 'geojson';
import { MapContainer, TileLayer, CircleMarker, Tooltip, useMap, useMapEvents, GeoJSON } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { coordsFor, MALAYSIA_BOUNDS } from '@/lib/malaysia-coords';
import { normalizeName, type LatLngBox } from '@/lib/map-geo';
import { DistrictLabels, type LabelBubble } from './district-labels';
import { formatCurrency } from '@/lib/utils';

export interface MapPoint {
  label: string;
  price: number | null;
  change: number | null; // fraction, e.g. 0.12 = +12%
}

function colorFor(change: number | null): string {
  if (change === null) return '#475569'; // no comparison available
  if (change > 0.0001) return '#047857'; // up
  if (change < -0.0001) return '#be123c'; // down
  return '#f59e0b'; // unchanged
}

/** A change of this size (15%) or more gives the biggest bubble. */
const FULL_SIZE_CHANGE = 0.15;
/** Changes smaller than this count as "no change" (the amber bubble). */
const NO_CHANGE = 0.0001;

/**
 * Bubble size follows the size of the change: a green bubble grows the higher the
 * rise, a red bubble grows the lower the fall, and an unchanged (amber) bubble
 * keeps the smallest size. The growth is a square root, so small changes still
 * show a visible difference. District bubbles are smaller because there are many more.
 */
function radiusFor(change: number | null, small: boolean, big = false): number {
  const [min, max] = big ? [10, 22] : small ? [4, 10] : [6, 19];
  if (change === null || Math.abs(change) <= NO_CHANGE) return min;
  const t = Math.sqrt(Math.min(Math.abs(change), FULL_SIZE_CHANGE) / FULL_SIZE_CHANGE);
  return min + (max - min) * t;
}

/** Price mode: the highest current-week price gets the biggest bubble, the lowest gets the smallest. */
function radiusForPrice(price: number, minPrice: number, maxPrice: number, small: boolean, big = false): number {
  const [min, max] = big ? [10, 22] : small ? [4, 10] : [6, 19];
  if (!Number.isFinite(price) || maxPrice <= minPrice) return (min + max) / 2;
  const t = Math.sqrt((price - minPrice) / (maxPrice - minPrice));
  return min + (max - min) * t;
}

/** Price gradient uses the same green/red codes as the weekly comparison bubbles. */
function priceColorFor(price: number, minPrice: number, maxPrice: number, mode: 'high-red' | 'high-green'): string {
  const t = !Number.isFinite(price) || maxPrice <= minPrice ? 0.5 : (price - minPrice) / (maxPrice - minPrice);
  const green = [0x04, 0x78, 0x57];
  const red = [0xbe, 0x12, 0x3c];
  const mix = mode === 'high-green' ? 1 - t : t;
  const rgb = green.map((g, i) => Math.round(g + (red[i] - g) * mix));
  return `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Signed area and centroid of one ring (shoelace formula). */
function ringCentroid(ring: Position[]): { area: number; x: number; y: number } {
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const [x0, y0] = ring[i];
    const [x1, y1] = ring[i + 1];
    const cross = x0 * y1 - x1 * y0;
    a += cross;
    cx += (x0 + x1) * cross;
    cy += (y0 + y1) * cross;
  }
  if (a === 0) return { area: 0, x: ring[0]?.[0] ?? 0, y: ring[0]?.[1] ?? 0 };
  return { area: Math.abs(a / 2), x: cx / (6 * (a / 2)), y: cy / (6 * (a / 2)) };
}

/**
 * Centre [lat, lng] of an area: the centroid of its largest piece, so a state
 * with islands (or a Sabah/Sarawak district) is not pulled out to sea.
 */
function centerOf(geometry: Geometry): [number, number] | undefined {
  const polygons: Position[][][] =
    geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
  let best: { area: number; x: number; y: number } | undefined;
  for (const poly of polygons) {
    if (!poly[0] || poly[0].length < 4) continue;
    const c = ringCentroid(poly[0]);
    if (!best || c.area > best.area) best = c;
  }
  return best ? [best.y, best.x] : undefined;
}

/** Moves the view to the selected state, or back to the whole country when none is selected. */
function FocusView({ focus, fullscreen, resetCount, level }: { focus?: LatLngBox; fullscreen: boolean; resetCount: number; level: 'negeri' | 'daerah' | 'lokaliti' }) {
  const map = useMap();
  useEffect(() => {
    // The map's box changes size when it goes to or leaves full screen: measure it again first.
    map.invalidateSize({ animate: false });
    // The mouse wheel zooms only in full screen, so it never takes over scrolling of the page.
    if (fullscreen) map.scrollWheelZoom.enable();
    else map.scrollWheelZoom.disable();
    // No animation: Leaflet ignores a new view while a zoom animation is still running,
    // so a quick second change (state picked, then tab switched) could leave the wrong view.
    if (focus) {
      // In fullscreen the title/filter overlay sits at the top middle, so fit
      // the zoomed state below it instead of letting its top districts and
      // cards hide under the overlay.
      if (level === 'daerah' && fullscreen) map.fitBounds(focus, { paddingTopLeft: [24, 150], paddingBottomRight: [24, 24], maxZoom: 10, animate: false });
      else map.fitBounds(focus, { padding: level === 'daerah' ? [64, 64] : [24, 24], maxZoom: 10, animate: false });
    }
    else {
      // Muhammad (3 Dec 2026): the fullscreen Negeri card positions were
      // trained on the 1100x620 simulation. Zoom out toward that fit
      // (45px padding) so the trained positions fit the screen.
      if (level === 'negeri' && fullscreen) map.fitBounds(MALAYSIA_BOUNDS, { padding: [45, 45], animate: false });
      else map.fitBounds(MALAYSIA_BOUNDS, { padding: [2, 2], animate: false });
    }
  }, [map, focus, fullscreen, resetCount, level]);
  return null;
}

function MapClickClear({ onClear }: { onClear: () => void }) {
  useMapEvents({ click: () => onClear() });
  return null;
}

export default function PriceMapInner({
  points,
  areas,
  level,
  focus,
  highlight,
  stateAreas,
  selectedState,
  onSelectState,
  labelsVisible = true,
  fullscreen = false,
  priceMode = false,
  priceColorMode = 'high-red',
  resetCount = 0,
}: {
  points: MapPoint[];
  /** Outlines of the states or districts. Used only to place each bubble; they are never drawn. */
  areas?: FeatureCollection;
  level: 'negeri' | 'daerah' | 'lokaliti';
  /** Box of the state picked in the Negeri filter. The view zooms to it. */
  focus?: LatLngBox;
  /** Name of the state whose bubble blinks (the state picked in the Negeri filter). */
  highlight?: string;
  /** State outlines, used as the click layer on the Daerah full-screen map. */
  stateAreas?: FeatureCollection;
  /** State currently zoomed into; stays highlighted with its shaped border. */
  selectedState?: string;
  /** Called with a state name when its area or a district bubble is clicked (Daerah full screen). */
  onSelectState?: (name: string) => void;
  /** False when the eye button has hidden the district labels, so only the bubbles show. */
  labelsVisible?: boolean;
  /** True while the map fills the screen. */
  fullscreen?: boolean;
  /** True when bubbles show current-week price only: sized by price, gradient colour, no percentage. */
  priceMode?: boolean;
  /** Gradient direction for price mode: high-red for Runcit/Borong, high-green for Ladang. */
  priceColorMode?: 'high-red' | 'high-green';
  /** Goes up by one each time the reset button is clicked, which sends the map back to its starting view. */
  resetCount?: number;
}) {
  // Centre of every area in the map file, by normalised name.
  const centers = useMemo(() => {
    const m = new Map<string, [number, number]>();
    for (const f of areas?.features ?? []) {
      const c = f.geometry ? centerOf(f.geometry) : undefined;
      const name = (f.properties as any)?.name;
      if (c && name) m.set(normalizeName(name), c);
    }
    return m;
  }, [areas]);

  const bubbles = useMemo(
    () =>
      points
        .map((p) => {
          // States fall back to fixed coordinates if the map file did not load.
          const center = centers.get(normalizeName(p.label)) ?? (level === 'negeri' ? coordsFor(p.label) : undefined);
          // No bubble without a price. Change mode also needs a comparison; price mode uses price only.
          if (p.price == null || (!priceMode && p.change == null)) return null;
          return center ? { p, center } : null;
        })
        .filter((b): b is { p: MapPoint; center: [number, number] } => b !== null),
    [points, centers, level, priceMode]
  );

  const small = level === 'daerah';
  // District page, state picked, full screen: bubbles and labels grow to fill the bigger map.
  const big = small && fullscreen && !!focus;

  const prices = bubbles.map(({ p }) => p.price!).filter((v) => Number.isFinite(v));
  const minPrice = prices.length ? Math.min(...prices) : 0;
  const maxPrice = prices.length ? Math.max(...prices) : 0;
  const bubbleRadius = (p: MapPoint) =>
    priceMode ? radiusForPrice(p.price!, minPrice, maxPrice, small, big) : radiusFor(p.change, small, big);
  const bubbleColor = (p: MapPoint) =>
    priceMode ? priceColorFor(p.price!, minPrice, maxPrice, priceColorMode) : colorFor(p.change);

  // District page with a state picked, and the Negeri page in full screen: each bubble
  // shows its price and change on the map, so the hover pop-up is only kept for a bubble
  // that has no room for a label. Price mode also labels the Negeri page outside full screen.
  // District page, full screen, Paparan Harga Minggu Terkini, no state picked:
  // auto-show cards for the highest and lowest prices in Semenanjung Malaysia
  // and in Borneo (Sabah, Sarawak and Labuan), including every tied district.
  const extremeTitles = useMemo<Map<string, string> | undefined>(() => {
    if (!(level === 'daerah' && fullscreen && priceMode && !focus)) return undefined;
    const stateOf = new Map<string, string>();
    for (const f of areas?.features ?? []) {
      const name = (f.properties as any)?.name;
      const code = String((f.properties as any)?.state ?? '');
      if (name && code) stateOf.set(normalizeName(name), code);
    }
    const BORNEO = new Set(['SBH', 'SWK', 'LBN']);
    const priced = bubbles
      .map(({ p }) => ({ label: p.label, price: p.price!, borneo: BORNEO.has(stateOf.get(normalizeName(p.label)) ?? '') }))
      .filter((x) => Number.isFinite(x.price));
    if (!priced.length) return undefined;
    const myMax = Math.max(...priced.map((x) => x.price));
    const myMin = Math.min(...priced.map((x) => x.price));
    const titles = new Map<string, string>();
    for (const borneo of [false, true]) {
      const region = priced.filter((x) => x.borneo === borneo);
      if (!region.length) continue;
      const rMax = Math.max(...region.map((x) => x.price));
      const rMin = Math.min(...region.map((x) => x.price));
      for (const x of region) {
        // With more than four priced districts only the extremes get cards;
        // with four or fewer every district is shown.
        if (x.price !== rMax && x.price !== rMin && priced.length > 4) continue;
        titles.set(
          x.label,
          x.price === myMax
            ? 'Harga Tertinggi Malaysia'
            : x.price === myMin
              ? 'Harga Terendah Malaysia'
              : x.price === rMax
                ? borneo
                  ? 'Harga Tertinggi Borneo'
                  : 'Harga Tertinggi SM'
                : x.price === rMin
                  ? borneo
                    ? 'Harga Terendah Borneo'
                    : 'Harga Terendah SM'
                  : ''
        );
      }
    }
    return titles;
  }, [bubbles, areas, level, fullscreen, priceMode, focus]);

  // District page, full screen, Paparan Perubahan Harga Mingguan, no state
  // picked: auto-show cards for the highest percentage increase and the
  // highest percentage decrease in Malaysia, including every tied district.
  const changeExtremeTitles = useMemo<Map<string, string> | undefined>(() => {
    if (!(level === 'daerah' && fullscreen && !priceMode && !focus)) return undefined;
    const changed = bubbles
      .map(({ p }) => ({ label: p.label, change: p.change }))
      .filter((x): x is { label: string; change: number } => x.change != null && Number.isFinite(x.change))
      // Compare at the displayed precision (tenths of a percent), so districts
      // showing the same percentage are treated as tied. A district showing
      // 0.0% has no percent change, so it never gets a card.
      .map((x) => ({ label: x.label, key: Math.round(x.change * 1000) }))
      .filter((x) => x.key !== 0);
    if (!changed.length) return undefined;
    const increases = changed.filter((x) => x.key > 0);
    const decreases = changed.filter((x) => x.key < 0);
    const highestIncrease = increases.length ? Math.max(...increases.map((x) => x.key)) : undefined;
    const highestDecrease = decreases.length ? Math.min(...decreases.map((x) => x.key)) : undefined;
    const titles = new Map<string, string>();
    for (const x of changed) {
      const title =
        x.key > 0 && x.key === highestIncrease
          ? 'Peratus Peningkatan Harga Tertinggi'
          : x.key < 0 && x.key === highestDecrease
            ? 'Peratus Penurunan Harga Tertinggi'
            : '';
      // Only extreme districts get cards. A non-extreme percent change is
      // not shown, even when the variety has two or fewer priced districts.
      if (!title) continue;
      titles.set(x.label, title);
    }
    return titles.size ? titles : undefined;
  }, [bubbles, level, fullscreen, priceMode, focus]);

  const labelMode = labelsVisible && ((level === 'daerah' && !!focus) || (level === 'negeri' && (fullscreen || priceMode)) || !!extremeTitles || !!changeExtremeTitles);
  const [labelled, setLabelled] = useState<Set<string>>(new Set());
  const onLabelled = useCallback(
    (next: Set<string>) =>
      setLabelled((prev) => (prev.size === next.size && [...next].every((x) => prev.has(x)) ? prev : next)),
    []
  );
  const labelBubbles = useMemo<LabelBubble[]>(
    () =>
      bubbles.map(({ p, center }) => ({
        label: p.label,
        price: p.price!,
        change: p.change,
        center,
        radius: bubbleRadius(p),
        color: bubbleColor(p),
      })),
    [bubbles, small, big, priceMode, priceColorMode, minPrice, maxPrice]
  );

  // District polygons grouped by state for the click/highlight layer, so island
  // districts such as Langkawi highlight together with their state (Kedah).
  const STATE_NAME: Record<string, string> = {
    PLS: 'Perlis', KDH: 'Kedah', PNG: 'Pulau Pinang', PRK: 'Perak', SGR: 'Selangor',
    KUL: 'Kuala Lumpur', PJY: 'Putrajaya', NSN: 'Negeri Sembilan', MLK: 'Melaka',
    JHR: 'Johor', KTN: 'Kelantan', TRG: 'Terengganu', PHG: 'Pahang', SWK: 'Sarawak',
    LBN: 'Labuan', SBH: 'Sabah',
  };
  const stateLayersRef = useRef(new Map<string, any[]>());
  // The click layer is created once, so its mouse handlers must read the
  // current selection from a ref; otherwise mouseout restyles with the
  // selection from first render and the selected highlight disappears.
  const selectedStateRef = useRef(selectedState);
  selectedStateRef.current = selectedState;
  const stateStyle = (code: string, hover = false) => {
    const currentSelected = selectedStateRef.current;
    const isSelected = !!currentSelected && normalizeName(STATE_NAME[code] ?? '') === normalizeName(currentSelected);
    // The selected state keeps its highlight while the mouse moves over it;
    // only selecting another state (or zooming out) removes it.
    if (isSelected) return { color: '#0f766e', weight: 2.5, opacity: 0.95, fillColor: '#14b8a6', fillOpacity: 0.18 };
    if (hover) return { color: '#0f766e', weight: 2, opacity: 0.9, fillColor: '#14b8a6', fillOpacity: 0.25 };
    return { color: '#000000', weight: 0, opacity: 0, fillColor: '#000000', fillOpacity: 0.01 };
  };
  const applyStateStyle = (code: string, hover = false) => {
    for (const l of stateLayersRef.current.get(code) ?? []) l.setStyle(stateStyle(code, hover));
  };
  // Restyle the existing click layer when selection changes instead of
  // rebuilding all district polygons and tooltips on every state click.
  useEffect(() => {
    for (const code of stateLayersRef.current.keys()) applyStateStyle(code);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedState]);

  return (
    <MapContainer
      bounds={MALAYSIA_BOUNDS}
      boundsOptions={{ padding: [2, 2] }}
      // Whole zoom steps leave up to half the card empty; finer steps fit the country snugly.
      attributionControl={false}
      zoomSnap={0.1}
      zoomDelta={0.5}
      scrollWheelZoom={false}
      style={{ height: '100%', width: '100%' }}
    >
      {/* Esri World Topo Map: a light, readable basemap that needs no key. CARTO's basemaps now do. */}
      <TileLayer
        attribution="Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ, TomTom, Intermap, USGS, FAO, NPS, NRCAN, OpenStreetMap contributors"
        url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}"
      />
      <FocusView focus={focus} fullscreen={fullscreen} resetCount={resetCount} level={level} />
      {onSelectState && <MapClickClear onClear={() => onSelectState('')} />}
      {onSelectState && areas && (
        <GeoJSON
          key="state-click-layer"
          data={areas}
          bubblingMouseEvents={false}
          style={(feature) => stateStyle(String((feature?.properties as any)?.state ?? ''))}
          onEachFeature={(feature, layer) => {
            const code = String((feature.properties as any)?.state ?? '');
            const name = STATE_NAME[code] ?? '';
            const path = layer as any;
            const list = stateLayersRef.current.get(code) ?? [];
            list.push(path);
            stateLayersRef.current.set(code, list);
            if (name) path.bindTooltip(name, { sticky: true, direction: 'top', opacity: 0.95 });
            layer.on({
              mouseover: () => applyStateStyle(code, true),
              mouseout: () => applyStateStyle(code),
              click: () => {
                if (name) onSelectState(name);
              },
            });
          }}
        />
      )}
      {labelMode && (
        <DistrictLabels bubbles={labelBubbles} big={big} priceOnly={priceMode} unitLabel={level === 'negeri' ? 'negeri' : 'daerah'} viewKey={`${level}|${focus ? focus.flat().join(',') : ''}|${fullscreen}|${priceMode}|${priceColorMode}|${resetCount}|${extremeTitles ? 'x' : ''}${changeExtremeTitles ? 'c' : ''}`} onLabelled={onLabelled} areas={areas} extremeTitles={extremeTitles} changeExtremeTitles={changeExtremeTitles} />
      )}

      {bubbles.map(({ p, center }) => {
        const color = bubbleColor(p);
        const radius = bubbleRadius(p);
        // Muhammad (3 Dec 2026): in Paparan Harga Minggu Terkini at the
        // fullscreen Negeri page, the lowest- and highest-price states
        // blink smoothly (ties included), for every variety and level.
        const extremeBlink =
          level === 'negeri' && fullscreen && priceMode && p.price != null && (p.price === minPrice || p.price === maxPrice);
        // Muhammad (3 Dec 2026): in Paparan Perbandingan Harga Mingguan at
        // the fullscreen Negeri page, states changing by 20% or more either
        // way pulse-blink smoothly, for every variety and level.
        const changeBlink =
          level === 'negeri' && fullscreen && !priceMode && p.change != null && Math.abs(p.change) >= 0.2;
        const blink = (!fullscreen && !!highlight && normalizeName(p.label) === normalizeName(highlight)) || extremeBlink || changeBlink;
        return (
          <CircleMarker
            // Leaflet reads className only when the bubble is created, so the key changes with it.
            key={`${p.label}-${blink ? 'blink' : 'still'}-${big ? 'big' : 'std'}-${priceMode ? 'price' : 'change'}-${fullscreen ? 'fs' : 'win'}`}
            center={center}
            radius={radius}
            eventHandlers={
              onSelectState
                ? {
                    click: () => {
                      const STATE_NAME: Record<string, string> = {
                        PLS: 'Perlis', KDH: 'Kedah', PNG: 'Pulau Pinang', PRK: 'Perak', SGR: 'Selangor',
                        KUL: 'Kuala Lumpur', PJY: 'Putrajaya', NSN: 'Negeri Sembilan', MLK: 'Melaka',
                        JHR: 'Johor', KTN: 'Kelantan', TRG: 'Terengganu', PHG: 'Pahang', SWK: 'Sarawak',
                        LBN: 'Labuan', SBH: 'Sabah',
                      };
                      const f = areas?.features.find(
                        (x) => normalizeName((x.properties as any)?.name ?? '') === normalizeName(p.label)
                      );
                      const name = STATE_NAME[(f?.properties as any)?.state];
                      if (name) onSelectState(name);
                    },
                  }
                : undefined
            }
            pathOptions={{
              color,
              fillColor: color,
              fillOpacity: priceMode ? 0.9 : 0.72,
              weight: big ? 2 : small ? 1.5 : 2,
              className: blink ? 'bubble-blink' : undefined,
              bubblingMouseEvents: onSelectState ? false : undefined,
            }}
          >
            {/* Opens to the side of the bubble that faces the middle of the map, so it
                is never cut off at the left or right edge (Perlis, Kedah, Pulau Pinang, Sabah). */}
            {!(labelMode && labelled.has(p.label)) && (
            <Tooltip direction="auto" offset={[radius + 4, 0]}>
              <div
                className="text-xs"
                dangerouslySetInnerHTML={{
                  __html:
                    `<div class="font-semibold">${escapeHtml(p.label)}</div>` +
                    `<div>Harga: ${escapeHtml(formatCurrency(p.price!))}</div>` +
                    (priceMode
                      ? ''
                      : `<div>Perubahan: <span style="color:${color}">${p.change! >= 0 ? '+' : ''}${(p.change! * 100).toFixed(2)}%</span></div>`),
                }}
              />
            </Tooltip>
            )}
          </CircleMarker>
        );
      })}
    </MapContainer>
  );
}
