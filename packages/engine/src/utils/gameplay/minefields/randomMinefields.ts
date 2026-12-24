import type {
  IHexCoordinate,
  IHexGrid,
  IRepresentedMinefieldState,
} from '@/types/gameplay';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { coordToKey } from '@/utils/gameplay/hexMath';

/**
 * Conventional minefields on random hexes, keyed as `IGameEngineConfig.minefields`
 * wants them. The same arguments give the same fields.
 *
 * `amount` is a number of hexes, or a share from 0 to 1 of the hexes left after
 * `leaveOut`; pass every deployment hex there. `density` is the field's strength
 * as MegaMek counts it: whoever sets it off takes that much, in blows of five.
 * Nobody knows where a field is until it goes off.
 */
export function randomMinefields(
  grid: IHexGrid,
  seed: number,
  density: number,
  amount: { readonly count: number } | { readonly share: number },
  leaveOut: readonly IHexCoordinate[],
): Record<string, IRepresentedMinefieldState> {
  const excluded = new Set(leaveOut.map(coordToKey));
  // Sorted, so the order the grid was built in does not change the outcome.
  const free = Array.from(grid.hexes.keys())
    .filter((key) => !excluded.has(key))
    .sort();
  const wanted =
    'count' in amount ? amount.count : Math.round(free.length * amount.share);
  const count = Math.max(0, Math.min(free.length, Math.trunc(wanted)));

  const random = new SeededRandom(seed);
  const fields: Record<string, IRepresentedMinefieldState> = {};
  for (let laid = 0; laid < count; laid++) {
    const drawn = Math.floor(random.next() * free.length);
    for (const key of free.splice(drawn, 1)) {
      fields[key] = {
        type: 'conventional',
        damagePerLeg: 0,
        density,
        hidden: true,
        source: 'scenario',
      };
    }
  }
  return fields;
}
