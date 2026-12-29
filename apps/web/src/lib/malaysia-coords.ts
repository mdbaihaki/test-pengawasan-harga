/**
 * Approximate centre point [lat, lng] of each Malaysian state.
 *
 * Keys must match the `Negeri` values in the FAMA dataset exactly
 * (uppercase, "W.P." prefix for federal territories).
 */
export const NEGERI_COORDS: Record<string, [number, number]> = {
  'JOHOR': [1.9, 103.3],
  'KEDAH': [6.1, 100.4],
  'KELANTAN': [5.9, 102.0],
  'MELAKA': [2.2, 102.25],
  'NEGERI SEMBILAN': [2.7, 102.1],
  'PAHANG': [3.8, 102.9],
  'PERAK': [4.6, 101.1],
  'PERLIS': [6.45, 100.2],
  'PULAU PINANG': [5.35, 100.3],
  'SABAH': [5.4, 117.0],
  'SARAWAK': [2.5, 113.0],
  'SELANGOR': [3.35, 101.3],
  'TERENGGANU': [5.0, 103.0],
  'W.P. KUALA LUMPUR': [3.14, 101.69],
  'W.P. LABUAN': [5.28, 115.24],
  'W.P. PUTRAJAYA': [2.93, 101.69],
};

/** Only states have coordinates; districts and localities do not. */
export function coordsFor(label: string): [number, number] | undefined {
  return NEGERI_COORDS[label?.toUpperCase?.() ?? label];
}

/**
 * Box that holds Peninsular Malaysia, Sabah and Sarawak. The map fits itself to
 * this, so every state stays in view whatever the width of its card.
 */
export const MALAYSIA_BOUNDS: [[number, number], [number, number]] = [
  [0.8, 99.5],
  [7.5, 119.4],
];
