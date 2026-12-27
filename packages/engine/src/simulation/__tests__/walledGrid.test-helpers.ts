import type { IHexCoordinate, IHexGrid } from '@/types/gameplay';

import { coordToKey } from '@/utils/gameplay/hexMath';

import { createMinimalGrid } from '../runner/SimulationRunnerSupport';

const ORIGIN: IHexCoordinate = { q: 0, r: 0 };

/**
 * A grid of elevation-5 hexes with no terrain, open at elevation 0 at the
 * origin and at each listed hex, which may set its own terrain and elevation.
 */
export function walledGrid(
  openHexes: Readonly<
    Record<string, { readonly terrain?: string; readonly elevation?: number }>
  >,
  radius = 3,
): IHexGrid {
  const base = createMinimalGrid(radius);
  const hexes = new Map(base.hexes);
  for (const [key, hex] of hexes.entries()) {
    hexes.set(key, { ...hex, terrain: '', elevation: 5 });
  }
  hexes.set(coordToKey(ORIGIN), {
    ...hexes.get(coordToKey(ORIGIN))!,
    terrain: '',
    elevation: 0,
  });
  for (const [key, patch] of Object.entries(openHexes)) {
    const existing = hexes.get(key);
    if (!existing) throw new Error(`Missing hex ${key}`);
    hexes.set(key, { ...existing, terrain: '', elevation: 0, ...patch });
  }
  return { ...base, hexes };
}
