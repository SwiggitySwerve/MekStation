import type { IHexCoordinate, IMovementRangeHex } from '@/types/gameplay';

import { buildMovementBands } from '@/lib/battle-session/planning/movementBands';
import { MovementType } from '@/types/gameplay';
import { hexDistance, hexesInRange } from '@/utils/gameplay/hexMath';

/**
 * Six hexes of reach from `origin` on a radius-6 board. It runs past four
 * hexes, so the board carries evasion marks.
 */
export function sixHexReach(origin: IHexCoordinate) {
  const range: readonly IMovementRangeHex[] = hexesInRange(origin, 6)
    .filter((hex) => hexDistance(hex, origin) > 0)
    .filter((hex) => hexDistance(hex, { q: 0, r: 0 }) <= 6)
    .map((hex) => {
      const mpCost = hexDistance(hex, origin);
      return {
        hex,
        mpCost,
        reachable: true,
        movementType: mpCost > 4 ? MovementType.Run : MovementType.Walk,
      };
    });
  return { range, bands: buildMovementBands(range, origin) };
}
