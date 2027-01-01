/**
 * Evaluate occupied LOS once per target. Query the shared spotter and beacon
 * rules only for blocked paths. Projections never append an event.
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587
 * LosEffects.java:686-695,1536-1548 and ComputeToHit.java:359-385,458-477.
 */
import type {
  IGameEvent,
  IGameState,
  IHexCoordinate,
  IHexGrid,
} from '@/types/gameplay';

import type { IWeaponEquipmentFlags } from './specialWeaponMechanics';

import { attackingUnitIdsForState } from './attackResolutionLifecycle';
import { sightOfShot } from './buildingShelter';
import {
  resolveRepresentedIndirectFire,
  type IRepresentedIndirectFireEvaluation,
} from './indirectFireResolution';
import {
  isOffMapGameUnit,
  resolveIndirectFireLosContext,
} from './indirectFireSpotters';
import {
  calculateLOS,
  createOffMapBlockedLosResult,
  type ILOSCalculationOptions,
  type ILOSResult,
} from './lineOfSight';
import {
  losOptionsForEndpoints,
  type IOccupiedLineOfSightContext,
} from './lineOfSight.occupied';

export interface IWeaponSightInput {
  currentState: IGameState;
  events: readonly IGameEvent[];
  grid: IHexGrid;
  unitId: string;
  targetId: string;
  attackerPosition: IHexCoordinate;
  targetPosition: IHexCoordinate;
  optionalRules?: readonly string[];
  losContext?: IOccupiedLineOfSightContext;
  pilotSpasByUnitId?: Readonly<Record<string, readonly string[]>>;
  semiGuidedEquipment?: IWeaponEquipmentFlags;
}

export function prepareWeaponSight(options: IWeaponSightInput): {
  readonly directLosResult: ILOSResult;
  readonly directLosOptions: ILOSCalculationOptions;
  readonly indirectForWeapon: (
    weaponId: string,
    weaponName?: string,
  ) => IRepresentedIndirectFireEvaluation;
} {
  const {
    attackerPosition,
    currentState,
    events,
    grid,
    targetId,
    targetPosition,
    unitId,
    optionalRules,
    losContext: explicitLosContext,
    pilotSpasByUnitId,
    semiGuidedEquipment,
  } = options;

  const attackerUnit = currentState.units[unitId];
  const targetUnit = currentState.units[targetId];
  const attackerOffMap = attackerUnit ? isOffMapGameUnit(attackerUnit) : false;
  const targetOffMap = targetUnit ? isOffMapGameUnit(targetUnit) : false;

  const losContext = resolveIndirectFireLosContext({
    grid,
    units: currentState.units,
    optionalRules,
    losContext: explicitLosContext,
  });

  const directLosOptions = losOptionsForEndpoints(
    losContext,
    unitId,
    targetId,
    currentState.units,
  );
  const directLosResult =
    attackerOffMap || targetOffMap
      ? createOffMapBlockedLosResult()
      : sightOfShot(
          calculateLOS(
            attackerPosition,
            targetPosition,
            losContext.grid,
            undefined,
            undefined,
            directLosOptions,
          ),
          {
            events,
            turn: currentState.turn,
            phase: currentState.phase,
            board: grid,
          },
          attackerUnit && { ...attackerUnit, position: attackerPosition },
          targetUnit && { ...targetUnit, position: targetPosition },
        );
  return {
    directLosResult,
    directLosOptions,
    indirectForWeapon: (weaponId, weaponName) =>
      resolveRepresentedIndirectFire({
        attackerId: unitId,
        attackingUnitIds: attackingUnitIdsForState(currentState, events),
        weaponId,
        weaponName,
        targetHex: targetPosition,
        gameState: currentState,
        events,
        grid: losContext.grid,
        targetEntityId: targetId,
        pilotSpasByUnitId,
        optionalRules,
        losContext,
        directLosBlocked: !directLosResult.hasLOS,
        directLosResult,
        semiGuidedEquipment,
      }),
  };
}
