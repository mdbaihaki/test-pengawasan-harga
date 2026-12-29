import type { FeatureCollection } from 'geojson';

/**
 * Makes names from the map file and from the dataset comparable:
 * "Kuala Lumpur" and "W.P. KUALA LUMPUR" are the same state, and the
 * district file writes "&" where the dataset writes "DAN".
 */
export function normalizeName(name: string): string {
  return String(name ?? '')
    .toUpperCase()
    .replace(/^W\.?\s?P\.?\s+/, '')
    .replace(/\s*&\s*/g, ' DAN ')
    .replace(/\s+/g, ' ')
    .trim();
}

export type LatLngBox = [[number, number], [number, number]];

/** South-west and north-east corners [lat, lng] of the named state in a state map file. */
export function stateBounds(areas: FeatureCollection | undefined, name: string): LatLngBox | undefined {
  const wanted = normalizeName(name);
  const feature = areas?.features.find((f) => normalizeName((f.properties as any)?.name) === wanted);
  if (!feature?.geometry || feature.geometry.type === 'GeometryCollection') return undefined;

  let minLat = Infinity;
  let minLng = Infinity;
  let maxLat = -Infinity;
  let maxLng = -Infinity;
  const walk = (c: unknown): void => {
    if (!Array.isArray(c)) return;
    if (typeof c[0] === 'number') {
      const [lng, lat] = c as number[];
      minLat = Math.min(minLat, lat);
      maxLat = Math.max(maxLat, lat);
      minLng = Math.min(minLng, lng);
      maxLng = Math.max(maxLng, lng);
    } else {
      c.forEach(walk);
    }
  };
  walk(feature.geometry.coordinates);

  return Number.isFinite(minLat)
    ? [
        [minLat, minLng],
        [maxLat, maxLng],
      ]
    : undefined;
}
