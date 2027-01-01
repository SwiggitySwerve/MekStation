/**
 * Represented-state indirect-fire orchestration owner (`resolveRepresentedIndirectFire`).
 *
 * Distinguishes direct attacker->target LOS from spotter->target LOS while
 * preserving explicit LOS contexts, optional rules, pilot SPA overrides,
 * roster unit-type fallbacks, and semi-guided equipment flags.
 *
 * Pinned MegaMek citations (`config/reference-policy/derivation.json`
 * `goalPins.megamek = 48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `megamek/src/megamek/common/actions/compute/ComputeToHit.java:359-385,458-477,1673-1708`
 * - `megamek/src/megamek/common/compute/Compute.java:1135-1191`
 * - `megamek/src/megamek/common/LosEffects.java:686-695,1536-1548`
 * - `aerospace/groundToAir.ts` (local rule for airborne targets)
 */

import type {
  IGameState,
  IGameEvent,
  IGameUnit,
  IHexCoordinate,
  IHexGrid,
  IIndirectFireResolution,
  IUnitGameState,
} from '@/types/gameplay';

import type { IIndirectFireResult } from './indirectFire';
import type { ILOSCalculationOptions, ILOSResult } from './lineOfSight';
import type { IWeaponEquipmentFlags } from './specialWeaponMechanics';

import { INDIRECT_FIRE_AIRBORNE_TARGET_REJECTION } from './aerospace/groundToAir';
import { resolveEventsForState } from './attackResolutionLifecycle';
import { isProtectedInfantry, sightOfShot } from './buildingShelter';
import {
  isIndirectFireCapable,
  rejectedIndirectResult,
  resolveIndirectFireWithSemiGuided,
} from './indirectFire';
import {
  buildSpotterCandidatesFromGameState,
  extractTargetIndirectBeaconStatus,
  isAirborneIndirectAttacker,
  isAirborneIndirectTarget,
  isOffMapGameUnit,
  mapIndirectFireResultToResolution,
  resolveIndirectFireLosContext,
} from './indirectFireSpotters';
import { createOffMapBlockedLosResult } from './lineOfSight';
import {
  calculateOccupiedLOS,
  losOptionsForEndpoints,
  type IOccupiedLineOfSightContext,
} from './lineOfSight.occupied';

export interface IResolveRepresentedIndirectFireInput {
  readonly attackerId: string;
  readonly weaponId: string;
  readonly weaponName?: string;
  readonly targetHex: IHexCoordinate;
  readonly gameState: IGameState;
  readonly attackingUnitIds?: ReadonlySet<string>;
  readonly grid: IHexGrid;
  readonly targetEntityId?: string;
  readonly pilotSpasByUnitId?: Readonly<Record<string, readonly string[]>>;
  readonly optionalRules?: readonly string[];
  readonly rosterUnits?: readonly Pick<IGameUnit, 'id' | 'unitType'>[];
  readonly losContext?: IOccupiedLineOfSightContext;
  readonly losOptions?: ILOSCalculationOptions;
  readonly directLosBlocked?: boolean;
  readonly directLosResult?: ILOSResult;
  readonly semiGuidedEquipment?: IWeaponEquipmentFlags;
  /** The log behind `gameState`, for the buildings the phase began with. */
  readonly events?: readonly IGameEvent[];
}

export interface IRepresentedIndirectFireEvaluation {
  readonly resolution: IIndirectFireResolution;
  readonly result: IIndirectFireResult;
  readonly directLosResult?: ILOSResult;
  readonly spotterLosResult?: ILOSResult;
  readonly losContext: IOccupiedLineOfSightContext;
}

function rejectedEvaluation({
  reason,
  losContext,
  directLosResult,
}: {
  readonly reason: string;
  readonly losContext: IOccupiedLineOfSightContext;
  readonly directLosResult?: ILOSResult;
}): IRepresentedIndirectFireEvaluation {
  const result = rejectedIndirectResult(reason);
  return {
    resolution: mapIndirectFireResultToResolution(result),
    result,
    directLosResult,
    spotterLosResult: undefined,
    losContext,
  };
}

function directPassThroughEvaluation({
  losContext,
  directLosResult,
}: {
  readonly losContext: IOccupiedLineOfSightContext;
  readonly directLosResult?: ILOSResult;
}): IRepresentedIndirectFireEvaluation {
  const directResult: IIndirectFireResult = {
    permitted: true,
    isIndirect: false,
    spotterWalked: false,
    toHitPenalty: 0,
  };
  return {
    resolution: mapIndirectFireResultToResolution(directResult),
    result: directResult,
    directLosResult,
    spotterLosResult: undefined,
    losContext,
  };
}

export function resolveRepresentedIndirectFire(
  input: IResolveRepresentedIndirectFireInput,
): IRepresentedIndirectFireEvaluation {
  const {
    attackerId,
    weaponId,
    weaponName,
    targetHex,
    gameState,
    grid,
    targetEntityId,
    pilotSpasByUnitId,
    optionalRules,
    rosterUnits,
    losContext,
    losOptions,
    directLosBlocked,
    directLosResult,
    semiGuidedEquipment,
  } = input;

  const resolvedLosContext = resolveIndirectFireLosContext({
    grid,
    units: gameState.units,
    rosterUnits,
    optionalRules,
    losContext,
    losOptions,
  });

  const attackerUnit = gameState.units[attackerId];
  if (!attackerUnit) {
    return rejectedEvaluation({
      reason: `Attacker '${attackerId}' not found in game state`,
      losContext: resolvedLosContext,
      directLosResult,
    });
  }

  const targetUnit = targetEntityId
    ? gameState.units[targetEntityId]
    : undefined;
  const attackerOffMap = isOffMapGameUnit(attackerUnit);
  const targetOffMap = targetUnit ? isOffMapGameUnit(targetUnit) : false;

  if (attackerOffMap) {
    return rejectedEvaluation({
      reason: 'Off-map units cannot fire',
      losContext: resolvedLosContext,
      directLosResult: createOffMapBlockedLosResult(),
    });
  }

  if (targetOffMap) {
    return rejectedEvaluation({
      reason: 'Off-map targets cannot be engaged',
      losContext: resolvedLosContext,
      directLosResult: createOffMapBlockedLosResult(),
    });
  }

  if (!isIndirectFireCapable(weaponId, weaponName)) {
    return rejectedEvaluation({
      reason: `Weapon '${weaponId}' is not capable of indirect fire`,
      losContext: resolvedLosContext,
      directLosResult,
    });
  }

  const scene = {
    events: resolveEventsForState(gameState, input.events),
    turn: gameState.turn,
    phase: gameState.phase,
    board: grid,
  };
  const targetHere = targetUnit && { ...targetUnit, position: targetHex };
  const protectedFrom = (unit: IUnitGameState | undefined): boolean =>
    !!unit && !!targetHere && isProtectedInfantry(scene, unit, targetHere);

  let effectiveDirectLos = directLosResult;
  if (directLosBlocked === undefined) {
    effectiveDirectLos =
      directLosResult ??
      sightOfShot(
        calculateOccupiedLOS(
          resolvedLosContext,
          attackerUnit.position,
          targetHex,
          attackerId,
          targetEntityId,
          gameState.units,
        ),
        scene,
        attackerUnit,
        targetHere,
      );
    if (effectiveDirectLos.hasLOS) {
      return directPassThroughEvaluation({
        losContext: resolvedLosContext,
        directLosResult: effectiveDirectLos,
      });
    }
  } else if (!directLosBlocked) {
    return directPassThroughEvaluation({
      losContext: resolvedLosContext,
      directLosResult: effectiveDirectLos,
    });
  }

  const attackerAirborne = isAirborneIndirectAttacker(attackerUnit);
  const targetAirborne = targetUnit
    ? isAirborneIndirectTarget(attackerUnit, targetUnit)
    : false;
  if (targetAirborne && !attackerAirborne) {
    return rejectedEvaluation({
      reason: INDIRECT_FIRE_AIRBORNE_TARGET_REJECTION,
      losContext: resolvedLosContext,
      directLosResult: effectiveDirectLos,
    });
  }

  const attackerTeamId = attackerUnit.side as string;
  const beaconStatus = extractTargetIndirectBeaconStatus(
    gameState,
    targetEntityId,
  );
  const spotterCandidates = buildSpotterCandidatesFromGameState(
    gameState,
    pilotSpasByUnitId,
    input.attackingUnitIds,
  ).filter(({ entityId }) => !protectedFrom(gameState.units[entityId]));
  const result = resolveIndirectFireWithSemiGuided(
    {
      attackerEntityId: attackerId,
      attackerTeamId,
      targetPosition: targetHex,
      weaponId,
      weaponName,
      attackerHasLOS: false,
      attackerOffMap,
      targetOffMap,
      attackerAirborne,
      targetAirborne,
      targetProtected: protectedFrom(attackerUnit),
      attackerPilotSpas:
        pilotSpasByUnitId?.[attackerId] ??
        attackerUnit.pilotSpas ??
        attackerUnit.abilities,
      spotterCandidates,
      grid: resolvedLosContext.grid,
      losOptions: losOptionsForEndpoints(
        resolvedLosContext,
        undefined,
        targetEntityId,
        gameState.units,
      ),
      targetTagDesignated: beaconStatus.tagDesignated,
      targetNarcMarkedByTeam:
        beaconStatus.narcMarkedByTeams.includes(attackerTeamId),
      targetINarcMarkedByTeam:
        beaconStatus.inarcMarkedByTeams.includes(attackerTeamId),
    },
    {
      weaponId,
      weaponName,
      equipment: semiGuidedEquipment ?? { isSemiGuided: false },
      targetStatus: {
        tagDesignated: beaconStatus.tagDesignated,
      },
    },
  );

  const spotterLosResult =
    result.permitted && result.isIndirect ? result.spotterLOS : undefined;

  return {
    resolution: mapIndirectFireResultToResolution(result),
    result,
    directLosResult: effectiveDirectLos,
    spotterLosResult,
    losContext: resolvedLosContext,
  };
}
