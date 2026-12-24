import type { IUnitGameState } from '@/types/gameplay';

import type {
  IPhysicalAttackInput,
  IPhysicalAttackTerrainContext,
} from './types';

import { physicalAttackCircumstances } from './circumstances';
import { physicalAttackUnitHeight, unitAltitudeLevels } from './elevation';
import {
  fliesAsVtolOrWige,
  isAirborneVTOLOrWiGEForPhysicalAttack,
  recordedAltitude,
} from './unitState';

/**
 * What a melee attack's rules read about flight: whether either unit is an
 * airborne VTOL or WiGE, and the levels of an attack on a unit that flies that
 * way. Every input builder spreads this last, so the forecast, the declaration
 * and the resolution read the same facts. A field left out keeps the builder's.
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
  if (!target || !fliesAsVtolOrWige(target)) return own;

  const airborne = isAirborneVTOLOrWiGEForPhysicalAttack(
    target,
    undefined,
    terrain?.targetTerrainFeatures,
  );
  // With no altitude recorded there are no levels to work from.
  if (recordedAltitude(target) === undefined) {
    return { ...own, targetIsAirborneVTOLorWIGE: airborne };
  }

  const attackerBase =
    (terrain?.attackerHexElevation ?? 0) + unitAltitudeLevels(attacker);
  const targetBase =
    (terrain?.targetHexElevation ?? 0) + unitAltitudeLevels(target);
  const targetHeight = physicalAttackUnitHeight(target);
  const elevationDifference = targetBase - attackerBase;
  return {
    ...own,
    // Only aircraft are `isAirborne()` to these rules (Entity.java:15944).
    targetIsAirborne: false,
    targetIsAirborneVTOLorWIGE: airborne,
    targetHeight,
    elevationDifference,
    elevationContext: {
      attackerBaseElevation: attackerBase,
      attackerArmElevation: attackerBase + 1,
      targetBaseElevation: targetBase,
      targetTopElevation: targetBase + targetHeight,
      targetIsAirborneVTOLOrWiGE: airborne,
    },
    standingAttackerHeightAboveTargetHeight: 1 - elevationDifference,
    proneTargetElevationInRange: elevationDifference === 0,
    targetMovementModifier: physicalAttackCircumstances(
      attacker,
      target,
      terrain?.targetTerrainFeatures,
    ).targetMovementModifier,
  };
}
