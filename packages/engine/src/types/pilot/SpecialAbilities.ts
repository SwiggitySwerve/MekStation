/**
 * Pilot abilities that were removed. No screen sold them, but a saved pilot may
 * still own one, so each keeps its stored id and a name to show. Nothing gives
 * them to anyone.
 */
export const RETIRED_PILOT_ABILITIES: Readonly<Record<string, string>> = {
  marksman: 'Marksman',
  'multi-target': 'Multi-Target',
  evasive: 'Evasive',
  acrobat: 'Acrobat',
  'terrain-master': 'Terrain Master',
  'pain-tolerance': 'Pain Tolerance',
  edge: 'Edge',
  'speed-demon': 'Speed Demon',
  'cool-under-fire': 'Cool Under Fire',
};
