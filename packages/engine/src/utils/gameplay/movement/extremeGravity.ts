import type {
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
  IPendingPSR,
  IUnitGameState,
} from '@/types/gameplay';

import { getHeatMovementPenalty } from '@/constants/heat';
import { MovementType, PSRTrigger } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { isBattleMechLikeUnitType } from '@/utils/unit/mekUnitTypeTokens';

import { getMaxMP } from './movementCapability';
import { hasQuadVeeWheels, rollsOnDrives } from './quadVee';
import {
  terrainAt,
  terrainFeaturesFromTag,
  terrainPilotingModifier,
  vehicleTerrainModifier,
} from './terrainFeatureQueries';
import { isPavementSurfaceFeature } from './terrainRules';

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
  const ground = groundModifier(move);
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

  // A vehicle that took the road bonus takes no damage (TWGameManager.java:18310).
  if (vehicle && capability.pavementRoadBonusProfile && onPavementOnly(move)) {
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
 * The roll takes the ground of the hex the move ends in, unless the unit is
 * above it (MegaMek 48fcb2f64 Entity.java:9423, :13611-13616); a wheeled
 * vehicle also takes 1 for thin snow (Tank.java:1494-1499), and so does a
 * QuadVee on its wheels (QuadVee.java:500-505).
 */
function groundModifier({ unit, path, grid }: IExtremeGravityMove): number {
  const end = path?.[path.length - 1] ?? unit.position;
  const features = terrainFeaturesFromTag(terrainAt(grid, end));
  const inThinSnow = features.some(
    ({ type, level }) => type === TerrainType.Snow && level === 1,
  );
  if (unit.combatState?.kind !== 'vehicle')
    return (
      terrainPilotingModifier(features, unit.abilities) +
      (inThinSnow && rollsOnDrives(unit) && hasQuadVeeWheels(unit) ? 1 : 0)
    );
  const { motionType, altitude = 0 } = unit.combatState.state;
  if (altitude > 0) return 0;
  const thinSnow = motionType === GroundMotionType.WHEELED && inThinSnow;
  const floats =
    motionType === GroundMotionType.HOVER ||
    motionType === GroundMotionType.WIGE;
  return (
    vehicleTerrainModifier(features, floats, unit.abilities) +
    (thinSnow ? 1 : 0)
  );
}

/** Every hex of the path has a paved surface. */
function onPavementOnly({ grid, path }: IExtremeGravityMove): boolean {
  return (
    path !== undefined &&
    path.every((hex) =>
      terrainFeaturesFromTag(terrainAt(grid, hex)).some(
        isPavementSurfaceFeature,
      ),
    )
  );
}
