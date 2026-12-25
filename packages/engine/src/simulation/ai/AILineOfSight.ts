import type { IHexCoordinate, IHexGrid } from '@/types/gameplay';
import type { IUnitSightLevel } from '@/utils/gameplay/lineOfSight.types';

import { calculateLOS, type ILOSResult } from '@/utils/gameplay/lineOfSight';
import { unitSightLevel } from '@/utils/gameplay/movement/stacking';

import type { IAIUnitState } from './types';

const standingLevels = new WeakMap<object, IUnitSightLevel>();

/** The height a unit is seen at; a unit planning its move will stand up. */
function plannedSightLevel(
  { estimatedShotContext }: IAIUnitState,
  moves: boolean,
): IUnitSightLevel | undefined {
  const unit = estimatedShotContext?.unit;
  if (!unit) return undefined;
  if (!moves) return unitSightLevel(unit);
  const known = standingLevels.get(unit);
  if (known) return known;
  const level = unitSightLevel({ ...unit, prone: false });
  if (level) standingLevels.set(unit, level);
  return level;
}

/**
 * The line of sight the computer plans with: the height rule every shot is
 * resolved by, for a target that may still be moving to `targetHex`.
 */
export function plannedLineOfSight(
  attacker: IAIUnitState,
  target: IAIUnitState,
  grid: IHexGrid,
  targetHex: IHexCoordinate = target.position,
): ILOSResult {
  const moves = targetHex !== target.position;
  return calculateLOS(
    attacker.position,
    targetHex,
    grid,
    undefined,
    undefined,
    {
      attackerId: attacker.unitId,
      targetId: target.unitId,
      unitSight: (unitId) =>
        unitId === target.unitId
          ? plannedSightLevel(target, moves)
          : plannedSightLevel(attacker, false),
    },
  );
}
