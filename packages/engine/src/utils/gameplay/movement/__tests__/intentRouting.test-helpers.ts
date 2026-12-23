import {
  Facing,
  MovementType,
  type IHexGrid,
  type IMovementCapability,
} from '@/types/gameplay';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { type IRouteLegRequest } from '@/utils/gameplay/movement/intentRouting';

// Walk 4 / Run 6 / no jump — the spec's Live Intersection scenario budget.
export const WALK4_RUN6: IMovementCapability = {
  walkMP: 4,
  runMP: 6,
  jumpMP: 0,
};

export function clearGrid(radius = 8): IHexGrid {
  return createHexGrid({ radius });
}

/** A destination `n` hexes straight North of the origin (zero turning MP). */
export function northHex(n: number): { q: number; r: number } {
  return { q: 0, r: -n };
}

export function baseLegRequest(
  grid: IHexGrid,
  overrides: Partial<IRouteLegRequest> = {},
): IRouteLegRequest {
  return {
    unitId: 'u1',
    grid,
    from: { hex: { q: 0, r: 0 }, facing: Facing.North },
    to: northHex(3),
    mode: MovementType.Run,
    capability: WALK4_RUN6,
    currentHeat: 0,
    consumedMp: 0,
    startsMove: true,
    ...overrides,
  };
}
