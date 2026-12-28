import type { IBuildPhysicalAttackInputOptions } from './gameSessionPhysicalInput';
import type { IPhysicalAttackInput } from './physicalAttacks';

import { targetIsSwarmingInfantryOnAttacker } from './battlearmor/swarm';
import {
  isTargetDirectlyBehindFeet,
  targetHasINarcPods,
} from './gameSessionPhysicalSupport';
import { isTargetDirectlyAhead, isTargetInFrontArc } from './physicalAttacks';
import { buildPhysicalTerrainContext } from './physicalAttacks/terrain';
import { hasMagneticClaws } from './physicalAttacks/unitState';

export function buildTargetGeometryFields(
  options: IBuildPhysicalAttackInputOptions,
): Partial<IPhysicalAttackInput> {
  const { attackerId, attackerState, context, grid, targetState } = options;
  return {
    terrainContext:
      context.terrainContext ??
      (grid && targetState
        ? buildPhysicalTerrainContext(attackerState, targetState, grid)
        : undefined),
    targetInFrontArc:
      context.targetInFrontArc ??
      (targetState
        ? isTargetInFrontArc(
            attackerState.position,
            attackerState.facing,
            targetState.position,
          )
        : undefined),
    standingAttackerHeightAboveTargetHeight:
      context.standingAttackerHeightAboveTargetHeight,
    proneTargetElevationInRange: context.proneTargetElevationInRange,
    targetDirectlyAheadOfFeet:
      context.targetDirectlyAheadOfFeet ??
      (targetState
        ? isTargetDirectlyAhead(
            attackerState.position,
            attackerState.facing,
            targetState.position,
          )
        : undefined),
    targetDirectlyBehindFeet:
      context.targetDirectlyBehindFeet ??
      (targetState
        ? isTargetDirectlyBehindFeet(attackerState, targetState)
        : undefined),
    targetIsSwarmingInfantryOnAttacker:
      context.targetIsSwarmingInfantryOnAttacker ??
      targetIsSwarmingInfantryOnAttacker(attackerId, targetState),
    targetIsINarcPod:
      context.targetIsINarcPod ?? targetHasINarcPods(targetState),
    armAesFunctional: context.armAesFunctional,
    torsoMountedCockpit: context.torsoMountedCockpit,
    headSensorHits: context.headSensorHits,
    centerTorsoSensorHits: context.centerTorsoSensorHits,
    defenderHasMagneticClaws:
      context.defenderHasMagneticClaws ?? hasMagneticClaws(targetState),
    pushDestinationValid: context.pushDestinationValid,
    pushTargetDirectlyAhead: targetState
      ? isTargetDirectlyAhead(
          attackerState.position,
          attackerState.facing,
          targetState.position,
        )
      : undefined,
  };
}
