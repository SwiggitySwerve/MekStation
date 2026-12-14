/**
 * Represented-state spotter eligibility, target indirect beacon extraction,
 * and occupied-LOS occupant helpers.
 *
 * Single owner shared by `indirectFireResolution.ts`,
 * `src/engine/InteractiveSession.indirectFire.ts`,
 * `src/utils/gameplay/combatProjection.indirectFire.ts`, and
 * `src/simulation/runner/phases/weaponAttackLineOfSight.ts`.
 *
 * Pinned MegaMek citations (`config/reference-policy/derivation.json`
 * `goalPins.megamek = 48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `megamek/src/megamek/common/units/Entity.java:2296-2306` (`isActive`)
 * - `megamek/src/megamek/common/units/Entity.java:11287-11293` (`canSpot`)
 * - `megamek/src/megamek/common/units/Entity.java:12389-12391` (`isOffBoard`)
 * - `megamek/src/megamek/common/units/Entity.java:15944-15948` (`isAirborne`)
 * - `megamek/src/megamek/common/units/Crew.java:1269-1280` (`Crew.isActive`)
 * - `megamek/src/megamek/common/units/Aero.java:2698-2709` (`Aero.canSpot`)
 * - `megamek/src/megamek/common/units/IAero.java:945-979` (`liftOff`/`land`)
 * - `megamek/src/megamek/common/units/Tank.java:2377-2379` (`Tank.canSpot`)
 * - `megamek/src/megamek/common/units/VTOL.java:75` (`VTOL extends Tank`)
 * - `megamek/src/megamek/common/compute/Compute.java:2851-2875` (`getSpotterMovementModifier`)
 * - `megamek/src/megamek/common/LosEffects.java:686-695,1536-1548`
 */

import type {
  IGameState,
  IGameUnit,
  IHexGrid,
  IIndirectFireResolution,
  IUnitGameState,
} from '@/types/gameplay';

import { MovementType } from '@/types/gameplay';

import type {
  IAirborneAeroSpottingEquipment,
  IIndirectFireResult,
  ISpotterCandidate,
} from './indirectFire';
import type {
  ILOSCalculationOptions,
  ILOSResult,
  ILOSUnitOccupantState,
} from './lineOfSight';

import { isGroundToAirAerospaceAttack } from './aerospace/groundToAir';
import { attackingUnitIdsForState } from './attackResolutionLifecycle';
import { getECMProtectedFlag } from './electronicWarfare';
import { hasAerospaceUnitType, isAirborneGameUnit } from './groundToGround';
import { infantryKind } from './infantry/identity';
import {
  resolveOccupiedLineOfSightContext,
  unitToLosOccupantState,
  type IOccupiedLineOfSightContext,
} from './lineOfSight.occupied';
import { getUnitOperability } from './unitOperability';

export type { IAirborneAeroSpottingEquipment };

export interface IRepresentedTargetBeaconStatus {
  readonly narcMarkedByTeams: readonly string[];
  readonly inarcMarkedByTeams: readonly string[];
  readonly tagDesignated: boolean;
  readonly ecmProtected: boolean;
}

export type LegacyIndirectMarkerUnitState = IUnitGameState & {
  readonly narcMarkedByTeams?: readonly string[];
  readonly iNarcMarkedByTeams?: readonly string[];
  readonly ecmProtected?: boolean;
};

export type AirborneAeroSpottingUnitState = IUnitGameState & {
  readonly airborneAeroSpottingEquipment?: IAirborneAeroSpottingEquipment;
};

export function getAirborneAeroSpottingEquipment(
  unit: IUnitGameState,
): IAirborneAeroSpottingEquipment | undefined {
  return (unit as AirborneAeroSpottingUnitState).airborneAeroSpottingEquipment;
}

export function isOffMapGameUnit(
  unit: Pick<IUnitGameState, 'combatState'>,
): boolean {
  return (
    unit.combatState?.kind === 'aero' && unit.combatState.state.offMap === true
  );
}

export function isAirborneAerospaceGameUnit(
  unit: Pick<
    IUnitGameState,
    'combatState' | 'destroyed' | 'isAirborne' | 'unitType'
  >,
): boolean {
  if (unit.combatState) return isAirborneGameUnit(unit);
  return hasAerospaceUnitType(unit.unitType) && isAirborneGameUnit(unit);
}

export function isAirborneIndirectAttacker(
  unit: Pick<
    IUnitGameState,
    'combatState' | 'destroyed' | 'isAirborne' | 'unitType'
  >,
): boolean {
  return (
    isAirborneAerospaceGameUnit(unit) ||
    (unit.combatState === undefined && unit.isAirborne === true)
  );
}

export function isAirborneIndirectTarget(
  attacker: Pick<
    IUnitGameState,
    'combatState' | 'destroyed' | 'isAirborne' | 'unitType'
  >,
  target: Pick<
    IUnitGameState,
    'combatState' | 'destroyed' | 'isAirborne' | 'unitType'
  >,
): boolean {
  return (
    isGroundToAirAerospaceAttack(attacker, target) ||
    isAirborneAerospaceGameUnit(target)
  );
}

export function isInfantrySpotterUnit(
  unit: Pick<IUnitGameState, 'combatState' | 'unitType'>,
): boolean {
  return (
    infantryKind({
      combatStateKind: unit.combatState?.kind,
      unitType: unit.unitType,
    }) !== undefined
  );
}

export function isRepresentedSpotterOperational(unit: IUnitGameState): boolean {
  if (!getUnitOperability(unit).canAct) {
    return false;
  }
  if (unit.combatState?.state.destroyed === true) {
    return false;
  }
  if (unit.combatState?.kind === 'aero') {
    if (
      unit.combatState.state.offMap === true ||
      unit.combatState.state.crewStunned === true
    ) {
      return false;
    }
  }
  if (unit.combatState?.kind === 'vehicle') {
    if ((unit.combatState.state.motive.crewStunnedPhases ?? 0) > 0) {
      return false;
    }
  }
  if (unit.combatState?.kind === 'platoon') {
    if (
      unit.combatState.state.routed === true ||
      unit.combatState.state.survivingTroopers <= 0
    ) {
      return false;
    }
  }
  return true;
}

function buildSpotterCandidateFromUnit(
  unitId: string,
  unit: IUnitGameState,
  attackedThisTurn: boolean,
  pilotSpasOverride?: readonly string[],
): ISpotterCandidate {
  return {
    entityId: unitId,
    teamId: unit.side as string,
    position: unit.position,
    movementType: unit.movementThisTurn ?? MovementType.Stationary,
    sprintedThisTurn: unit.sprintedThisTurn,
    isEvading: unit.isEvading,
    isInfantry: isInfantrySpotterUnit(unit),
    isOperational: isRepresentedSpotterOperational(unit),
    isOffMap: isOffMapGameUnit(unit),
    isAirborneAerospace: isAirborneAerospaceGameUnit(unit),
    airborneAeroSpottingEquipment: getAirborneAeroSpottingEquipment(unit),
    pilotSpas: pilotSpasOverride ?? unit.pilotSpas ?? unit.abilities,
    attackedThisTurn,
  };
}

export function buildSpotterCandidatesFromGameState(
  gameState: IGameState,
  pilotSpasByUnitId?: Readonly<Record<string, readonly string[]>>,
  attackingUnitIds = attackingUnitIdsForState(gameState),
): readonly ISpotterCandidate[] {
  return Object.entries(gameState.units).map(([unitId, unit]) =>
    buildSpotterCandidateFromUnit(
      unitId,
      unit,
      attackingUnitIds.has(unitId),
      pilotSpasByUnitId?.[unitId],
    ),
  );
}

/**
 * Derive an occupant LOS state via the existing occupied-LOS owner
 * (`unitToLosOccupantState`), guaranteeing off-map, exited, or airborne
 * aerospace units are never treated as grounded DropShip blockers.
 */
export function unitToGameStateLosOccupant(
  unit: IUnitGameState,
  rosterUnitType?: string,
): ILOSUnitOccupantState {
  const base = unitToLosOccupantState(unit, rosterUnitType);
  const offMap = isOffMapGameUnit(unit);
  const exited = unit.hasRetreated === true || unit.hasEjected === true;
  const airborneAero = isAirborneAerospaceGameUnit(unit);

  if (offMap || exited || airborneAero) {
    return {
      ...base,
      ...(offMap || airborneAero ? { airborne: true } : {}),
      grounded: false,
    };
  }
  return base;
}

export function resolveIndirectFireLosContext({
  grid,
  units,
  rosterUnits,
  optionalRules,
  losContext,
  losOptions,
}: {
  readonly grid: IHexGrid;
  readonly units?: Readonly<Record<string, IUnitGameState>> | null;
  readonly rosterUnits?: readonly Pick<IGameUnit, 'id' | 'unitType'>[];
  readonly optionalRules?: readonly string[];
  readonly losContext?: IOccupiedLineOfSightContext;
  readonly losOptions?: ILOSCalculationOptions;
}): IOccupiedLineOfSightContext {
  const base =
    losContext ??
    resolveOccupiedLineOfSightContext({
      grid,
      units,
      rosterUnits,
      optionalRules,
    });
  if (!losOptions) return base;
  return {
    grid: base.grid,
    losOptions: {
      ...base.losOptions,
      ...losOptions,
    },
  };
}

export function extractTargetIndirectBeaconStatus(
  gameState: IGameState,
  targetUnitId: string | undefined,
  attackerUnit?: IUnitGameState,
): IRepresentedTargetBeaconStatus {
  if (!targetUnitId) {
    return {
      narcMarkedByTeams: [],
      inarcMarkedByTeams: [],
      tagDesignated: false,
      ecmProtected: false,
    };
  }
  const targetUnit = gameState.units[targetUnitId];
  if (!targetUnit) {
    return {
      narcMarkedByTeams: [],
      inarcMarkedByTeams: [],
      tagDesignated: false,
      ecmProtected: false,
    };
  }
  const legacyTargetMarkers = targetUnit as LegacyIndirectMarkerUnitState;
  const narcMarkedByTeams: readonly string[] = [
    ...(targetUnit.narcedBy ?? []),
    ...(legacyTargetMarkers.narcMarkedByTeams ?? []),
  ];
  const canonicalINarcMarkedByTeams =
    targetUnit.iNarcPods
      ?.filter((pod) => pod.podType === 'homing')
      .map((pod) => pod.teamId) ?? [];
  const inarcMarkedByTeams: readonly string[] = [
    ...canonicalINarcMarkedByTeams,
    ...(legacyTargetMarkers.iNarcMarkedByTeams ?? []),
  ];
  const ecmProtected =
    gameState.electronicWarfare && attackerUnit
      ? getECMProtectedFlag(
          attackerUnit.position,
          attackerUnit.side as string,
          attackerUnit.id,
          targetUnit.position,
          targetUnit.side as string,
          targetUnitId,
          gameState.electronicWarfare,
        )
      : legacyTargetMarkers.ecmProtected === true;

  return {
    narcMarkedByTeams,
    inarcMarkedByTeams,
    tagDesignated: targetUnit.tagDesignated === true,
    ecmProtected,
  };
}

export function createOffMapBlockedLosResult(): ILOSResult {
  return {
    hasLOS: false,
    interveningHexes: [],
    interveningTerrainEffects: [],
    minimumWaterDepth: 0,
    damageableCoverProviders: [],
  };
}

export function mapIndirectFireResultToResolution(
  result: IIndirectFireResult,
): IIndirectFireResolution {
  if (!result.permitted) {
    return {
      permitted: false,
      isIndirect: result.isIndirect,
      spotterId: null,
      toHitPenalty: 0,
      reason: result.reason,
    };
  }
  if (!result.isIndirect) {
    return {
      permitted: true,
      isIndirect: false,
      spotterId: null,
      toHitPenalty: 0,
    };
  }
  return {
    permitted: true,
    isIndirect: true,
    spotterId: result.spotter?.entityId ?? null,
    basis: result.basis,
    toHitPenalty: result.toHitPenalty,
    forwardObserverApplied: result.forwardObserverApplied,
    obliqueAttackerApplied: result.obliqueAttackerApplied,
    commImplantApplied: result.commImplantApplied,
    spotterAttackedThisTurn: result.spotterAttackedThisTurn,
    spotterMovementPenaltyCancelled: result.spotterMovementPenaltyCancelled,
    commImplantPenaltyRelief: result.commImplantPenaltyRelief,
  };
}
