/**
 * Called shots (MegaMek 48fcb2f64a1b, option `tacops_called_shots`). One owner
 * of which shots may be called and from which side a called one strikes. The
 * +3 is `calculateCalledShotModifier`; `hitLocation.ts` has the High and Low
 * tables.
 */
import type {
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
} from '@/types/gameplay';

import { Facing, FiringArc } from '@/types/gameplay';
import {
  CALLED_SHOTS_DIRECTIONS,
  type CalledShot,
} from '@/types/gameplay/CombatLocationTypes';
import { isBattleMechLikeUnitType } from '@/utils/unit/mekUnitTypeTokens';

import { groundedDropshipTarget } from './aerospace/groundedDropshipTarget';
import { CALLED_SHOTS } from './calledShotsId';
import { calculateFiringArc } from './firingArc';
import { facingToAngle, hexAngle } from './hexMath';
import {
  getTargetCoverInfo,
  targetCoverOptionsForUnitState,
} from './terrainCover';

/**
 * The directions a shot at this target may be called in (CalledShot.java
 * isValid): all four on a 'Mech, Left and Right on a vehicle or aircraft, none
 * on infantry or ProtoMechs. Low is refused behind partial cover
 * (ComputeAttackerToHitMods.java:125-129). A grounded DropShip takes its side
 * from positions alone here, so it is offered none.
 */
export function callableShots(
  optionalRules: readonly string[] | undefined,
  target: IUnitGameState | undefined,
  partialCover: boolean,
): readonly CalledShot[] {
  if (!target || !optionalRules?.includes(CALLED_SHOTS)) return [];
  const kind = target.combatState?.kind;
  if (kind === 'vehicle') return ['left', 'right'];
  if (kind === 'aero')
    return groundedDropshipTarget(target) ? [] : ['left', 'right'];
  if (kind || !isBattleMechLikeUnitType(target.unitType)) return [];
  return CALLED_SHOTS_DIRECTIONS.filter(
    (shot) => shot !== 'low' || !partialCover,
  );
}

/** Whether the target stands in partial cover from this attacker. */
export function calledShotCover(
  grid: IHexGrid | null | undefined,
  attacker: IUnitGameState,
  target: IUnitGameState,
): boolean {
  return grid
    ? getTargetCoverInfo(
        grid,
        attacker.position,
        target.position,
        targetCoverOptionsForUnitState(target),
      ).partialCover
    : false;
}

/**
 * The side a shot strikes. Left and Right judge it as if the target had turned
 * one hexside that way (ComputeSideTable.java:131-137), so from dead ahead a
 * called Left is on the target's right. A 'Mech's front still covers that (its
 * front is 180 degrees, Entity.java:13521-13534), but a vehicle's is only 60
 * (Entity.java:13459-13479), so there a called shot on the edge of the shared
 * front arc takes the flank.
 */
export function struckArc(
  attacker: IHexCoordinate,
  target: IUnitGameState,
  called: CalledShot | undefined,
): FiringArc {
  const turn = called === 'left' ? 5 : called === 'right' ? 1 : 0;
  const facing = ((target.facing + turn) % 6) as Facing;
  const arc = calculateFiringArc(attacker, target.position, facing);
  if (!turn || target.combatState?.kind !== 'vehicle') return arc;
  const off =
    (hexAngle(target.position, attacker) - facingToAngle(facing) + 360) % 360;
  if (arc !== FiringArc.Front || (off !== 60 && off !== 300)) return arc;
  return off === 60 ? FiringArc.Right : FiringArc.Left;
}
