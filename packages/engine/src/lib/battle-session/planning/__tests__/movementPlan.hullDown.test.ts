import type { IMovementRangeHex } from '@/types/gameplay';

import {
  mergeJumpMovementRangeHexes,
  mergeRunMovementRangeHexes,
} from '@/lib/battle-session/planning/movementPlan';
import { MovementType } from '@/types/gameplay';

function hullDownRangeHex(
  movementType: MovementType.Walk | MovementType.Run,
): IMovementRangeHex {
  return {
    hex: { q: 1, r: 0 },
    movementType,
    mpCost: 3,
    reachable: true,
    hullDownExitRequired: true,
    hullDownExitCost: 2,
  };
}

const walk = [hullDownRangeHex(MovementType.Walk)];
const run = [hullDownRangeHex(MovementType.Run)];
const exit = { hullDownExitRequired: true, hullDownExitCost: 2 };

describe('ways to move for a hull-down unit', () => {
  it('keeps the cost of leaving hull-down on the walk and run options', () => {
    const [merged] = mergeRunMovementRangeHexes(run, walk);

    expect(merged?.movementModeOptions).toEqual([
      expect.objectContaining({ movementType: MovementType.Run, ...exit }),
      expect.objectContaining({ movementType: MovementType.Walk, ...exit }),
    ]);
  });

  it('keeps it on the walk and run options below a jump', () => {
    const jump: IMovementRangeHex = {
      hex: { q: 1, r: 0 },
      movementType: MovementType.Jump,
      mpCost: 1,
      reachable: true,
    };
    const [merged] = mergeJumpMovementRangeHexes([jump], run, walk);

    expect(merged?.movementModeOptions?.slice(1)).toEqual([
      expect.objectContaining({ movementType: MovementType.Run, ...exit }),
      expect.objectContaining({ movementType: MovementType.Walk, ...exit }),
    ]);
  });
});
