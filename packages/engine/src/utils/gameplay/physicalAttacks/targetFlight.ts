import type { IUnitGameState } from '@/types/gameplay';

import type {
  IPhysicalAttackInput,
  IPhysicalAttackTerrainContext,
} from './types';

import { physicalAttackCircumstances } from './circumstances';
import { elevationContextOf, physicalAttackUnitHeight } from './elevation';
import {
  fliesAsVtolOrWige,
  isAirborneVTOLOrWiGEForPhysicalAttack,
  recordedAltitude,
} from './unitState';

/**
 * What a melee attack's rules read about height and flight: whether either unit
 * is an airborne VTOL or WiGE, and the levels of both units when the terrain
 * context carries the two hex levels. Every input builder spreads this last, so
 * the offered option, the forecast, the declared order, its resolution and the
 * simulator check the same elevation. A field left out keeps the builder's.
 */
export function physicalFlightFacts(
  attacker: IUnitGameState,
  target: IUnitGameState | undefined | null,
  terrain: IPhysicalAttackTerrainContext | undefined,
): Partial<IPhysicalAttackInput> {
  const own = isAirborneVTOLOrWiGEForPhysicalAttack(
    attacker,
    undefined,
    terrain?.attackerTerrainFeatures,
  )
    ? { attackerIsAirborneVTOLOrWiGE: true }
    : {};
  if (!target) return own;
  const attackerHex = terrain?.attackerHexElevation;
  const targetHex = terrain?.targetHexElevation;
  const targetHeight = physicalAttackUnitHeight(target);
  const ground =
    attackerHex !== undefined && targetHex !== undefined
      ? {
          ...own,
          elevationContext: elevationContextOf(
            attacker,
            target,
            attackerHex,
            targetHex,
            targetHeight,
          ),
        }
      : own;
  if (!fliesAsVtolOrWige(target)) return ground;

  const airborne = isAirborneVTOLOrWiGEForPhysicalAttack(
    target,
    undefined,
    terrain?.targetTerrainFeatures,
  );
  // With no altitude recorded there are no levels to work from.
  if (recordedAltitude(target) === undefined) {
    return { ...ground, targetIsAirborneVTOLorWIGE: airborne };
  }

  const levels = elevationContextOf(
    attacker,
    target,
    attackerHex ?? 0,
    targetHex ?? 0,
    targetHeight,
  );
  const elevationDifference =
    levels.targetBaseElevation - levels.attackerBaseElevation;
  return {
    ...own,
    // Only aircraft are `isAirborne()` to these rules (Entity.java:15944).
    targetIsAirborne: false,
    targetIsAirborneVTOLorWIGE: airborne,
    targetHeight,
    elevationDifference,
    elevationContext: { ...levels, targetIsAirborneVTOLOrWiGE: airborne },
    standingAttackerHeightAboveTargetHeight: 1 - elevationDifference,
    proneTargetElevationInRange: elevationDifference === 0,
    targetMovementModifier: physicalAttackCircumstances(
      attacker,
      target,
      terrain?.targetTerrainFeatures,
    ).targetMovementModifier,
  };
}
