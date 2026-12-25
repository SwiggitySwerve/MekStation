import type {
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
  IMovementDeclaredPayload,
  IPendingPSR,
  IUnitGameState,
} from '@/types/gameplay';

import { getHeatMovementPenalty } from '@/constants/heat';
import { MovementType, PSRTrigger } from '@/types/gameplay';
import { isBattleMechLikeUnitType } from '@/utils/unit/mekUnitTypeTokens';

import { getPavementRoadBonusMP } from './calculations';
import { movementModeForPath } from './mode';
import { getMaxMP } from './movementCapability';
import { earnsRoadBonus } from './roadBonus';
import {
  drivingGroundModifier,
  terrainAt,
  terrainFeaturesFromTag,
} from './terrainFeatureQueries';

/** One move's extreme gravity check. */
export interface IExtremeGravityCheck {
  readonly psr: IPendingPSR;
  /** To each leg's structure, or a vehicle's front, when the roll fails. */
  readonly damage: number;
}

interface IExtremeGravityMove {
  readonly unitId: string;
  /** Carries the battle's gravity, unless it is 1 G. */
  readonly unit: IUnitGameState;
  readonly movementType: MovementType;
  readonly mpUsed: number;
  readonly path?: readonly IHexCoordinate[];
  readonly steps?: IMovementDeclaredPayload['steps'];
  readonly afterFall?: boolean;
  readonly capability?: IMovementCapability;
  readonly grid: IHexGrid;
}

/**
 * Away from 1 G, a 'Mech or vehicle that spends more MP than it could at 1 G
 * rolls, and so does a 'Mech that jumps in high gravity and has lost walking MP
 * to it (MegaMek 48fcb2f64 TWGameManager.java:29907-29945). The damage is that
 * of TWGameManager.java:18288-18337. A move whose failure would do no damage
 * is not rolled. Sprinting is measured against the 1 G sprint MP.
 */
export function planExtremeGravityCheck(
  move: IExtremeGravityMove,
): IExtremeGravityCheck | null {
  const { capability, movementType, mpUsed, unit, unitId } = move;
  const gravity = unit.gravity ?? capability?.gravity ?? 1;
  const vehicle = unit.combatState?.kind === 'vehicle';
  const mek = !unit.combatState && isBattleMechLikeUnitType(unit.unitType);
  if (
    gravity === 1 ||
    !capability ||
    movementType === MovementType.Stationary ||
    (!mek && !vehicle)
  ) {
    return null;
  }
  const heat = getHeatMovementPenalty(unit.heat);
  const maxMP = (type: MovementType, atGravity = 1) =>
    getMaxMP(
      { ...capability, gravity: atGravity, backward: undefined },
      type,
      heat,
    );
  const ground = drivingGround(move);
  const check = (
    reason: string,
    damage: number,
    additionalModifier = 0,
  ): IExtremeGravityCheck | null =>
    damage > 0
      ? {
          damage,
          psr: {
            entityId: unitId,
            reason,
            reasonCode: PSRTrigger.ExtremeGravity,
            additionalModifier: additionalModifier + ground,
            triggerSource: PSRTrigger.ExtremeGravity,
          },
        }
      : null;

  if (movementType === MovementType.Jump) {
    if (!mek) return null;
    const limit = maxMP(MovementType.Jump);
    const walkLost =
      maxMP(MovementType.Walk) - maxMP(MovementType.Walk, gravity);
    if (mpUsed > limit) {
      return check(
        'Jumped farther than at 1 G',
        gravity < 1 ? mpUsed - limit : Math.floor(walkLost / 2),
      );
    }
    // PlanetaryConditions.java:367: +1 for each full 0.5 G from 1 G.
    return gravity > 1
      ? check(
          'Jumped in high gravity',
          Math.floor(walkLost / 2),
          Math.floor((gravity - 1) / 0.5),
        )
      : null;
  }

  // A vehicle that earned the road bonus takes no damage, also when it left the
  // road later (TWGameManager.java:18303-18312).
  if (
    vehicle &&
    move.path &&
    getPavementRoadBonusMP(
      movementModeForPath(movementType, capability),
      capability,
    ) > 0 &&
    (move.afterFall
      ? !unit.roadBonusLost
      : earnsRoadBonus(move.grid, move.path, move.steps?.[0]?.kind === 'turn'))
  ) {
    return null;
  }
  const limit = maxMP(
    movementType === MovementType.Sprint
      ? MovementType.Sprint
      : MovementType.Run,
  );
  return check('Moved faster than at 1 G', mpUsed - limit);
}

/**
 * A vehicle's roll takes the ground of the hex the move ends in (MegaMek
 * 48fcb2f64 Entity.java:9423, :13611-13616). A 'Mech's roll adds its own.
 */
function drivingGround({ unit, path, grid }: IExtremeGravityMove): number {
  if (unit.combatState?.kind !== 'vehicle') return 0;
  const end = path?.[path.length - 1] ?? unit.position;
  return drivingGroundModifier(
    unit.combatState.state,
    terrainFeaturesFromTag(terrainAt(grid, end)),
    unit.abilities,
  );
}
