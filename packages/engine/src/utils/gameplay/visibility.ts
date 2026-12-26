/**
 * Per-player unit visibility helpers for fog-of-war filtering.
 */

import type {
  GameSide,
  IGameSession,
  IGameState,
  IGameUnit,
  IUnitGameState,
} from '@/types/gameplay/GameSessionInterfaces';
import type {
  IHexCoordinate,
  IHexGrid,
} from '@/types/gameplay/HexGridInterfaces';

import { sidesOfPlayer } from '@/lib/multiplayer/server/sideAssignments';

import { aeroState, isInFlight, isOffMap } from './aerospace/flightStatus';
import { coordToKey, hexDistance, hexesInRange } from './hexMath';
import {
  calculateOccupiedLOS,
  resolveOccupiedLineOfSightContext,
  type IOccupiedLineOfSightContext,
} from './lineOfSight.occupied';
import { getUnitOperability } from './unitOperability';
import { combatStateWithRosterUnitTypes } from './unitRosterTypes';

// IUnitGameState has no canonical sensor-range field today, so use the
// fog-of-war spec baseline until a state field is introduced.
export const DEFAULT_SENSOR_RANGE = 10;

export interface IVisibilitySideAssignment {
  readonly playerId: string;
  readonly side: string;
}

interface IVisibilityStateAugments {
  readonly grid?: IHexGrid;
  readonly sideOwners?: Partial<Record<GameSide, string>> | null;
  readonly sideAssignments?: readonly IVisibilitySideAssignment[] | null;
  readonly optionalRules?: readonly string[];
  readonly rosterUnits?: readonly Pick<IGameUnit, 'id' | 'unitType'>[];
}

export type VisibilityState = IGameState & IVisibilityStateAugments;

export type VisibilitySessionSource = Pick<
  IGameSession,
  'currentState' | 'sideOwners' | 'config'
> & {
  readonly units?: IGameSession['units'];
};

export function optionalRulesEqual(
  left: readonly string[] | undefined,
  right: readonly string[] | undefined,
): boolean {
  if (left === right) return true;
  if (left === undefined || right === undefined) return false;
  return (
    left.length === right.length &&
    left.every((rule, index) => rule === right[index])
  );
}

export function resolveVisibilityStateWithOptionalRules(
  state: IGameState,
  optionalRules: readonly string[] | undefined,
): {
  readonly visibilityState: IGameState;
  readonly optionalRules?: readonly string[];
} {
  const stateOptionalRules = (state as VisibilityState).optionalRules;
  if (stateOptionalRules !== undefined) {
    return { visibilityState: state, optionalRules: stateOptionalRules };
  }
  if (optionalRules === undefined) {
    return { visibilityState: state };
  }
  return {
    visibilityState: buildVisibilityState(state, { optionalRules }),
    optionalRules,
  };
}

export function buildVisibilityState(
  state: IGameState,
  augments: IVisibilityStateAugments,
): VisibilityState {
  return {
    ...state,
    ...(augments.grid !== undefined ? { grid: augments.grid } : {}),
    ...(augments.sideOwners !== undefined
      ? { sideOwners: augments.sideOwners }
      : {}),
    ...(augments.sideAssignments !== undefined
      ? { sideAssignments: augments.sideAssignments }
      : {}),
    ...(augments.optionalRules !== undefined
      ? { optionalRules: augments.optionalRules }
      : {}),
    ...(augments.rosterUnits !== undefined
      ? { rosterUnits: augments.rosterUnits }
      : {}),
  };
}

export function buildSessionVisibilityState(
  session: VisibilitySessionSource,
  grid?: IHexGrid | null,
): VisibilityState {
  const baseState = combatStateWithRosterUnitTypes(
    session.currentState,
    session.units,
  );
  return buildVisibilityState(baseState, {
    sideOwners: session.sideOwners ?? null,
    ...(grid ? { grid } : {}),
    ...(session.config.optionalRules !== undefined
      ? { optionalRules: session.config.optionalRules }
      : {}),
  });
}

type UnitWithSensorRange = IUnitGameState & {
  readonly sensorRange?: number;
  readonly sensorCheck?: number;
  readonly sensorRangeBrackets?: Partial<
    Record<'short' | 'medium' | 'long', number>
  >;
  readonly activeSensorEcmProfile?:
    | 'standard-active-probe'
    | 'bloodhound'
    | 'light-active-probe'
    | 'vehicle-radar'
    | 'none';
};

function resolveVisibilityLineOfSightContext(
  state: VisibilityState,
): IOccupiedLineOfSightContext {
  return resolveOccupiedLineOfSightContext({
    grid: state.grid,
    units: state.units,
    rosterUnits: state.rosterUnits,
    optionalRules: state.optionalRules,
  });
}

/**
 * Spotter-to-target LOS with both endpoint ids threaded, so neither unit's own
 * grounded DropShip footprint blocks the line; every other ship still does.
 * Pinned MegaMek 48fcb2f64: `TWGameManager.java:25882-25885` calls
 * `LosEffects.calculateLOS(game, spotter, entity)`, which sets
 * `ai.attackerId`/`ai.targetId` (`LosEffects.java:714-719`) and skips only
 * those ids per hex (`LosEffects.java:1536-1541`).
 */
function observerHasLineOfSight(
  observer: IUnitGameState,
  target: IUnitGameState,
  losContext: IOccupiedLineOfSightContext,
): boolean {
  return calculateOccupiedLOS(
    losContext,
    observer.position,
    target.position,
    observer.id,
    target.id,
  ).hasLOS;
}

/**
 * Return true when the player owns the target unit or any owned unit still in
 * the battle has line of sight to it within sensor range.
 */
export function canPlayerSeeUnit(
  playerId: string,
  unitId: string,
  state: IGameState,
): boolean {
  const visibilityState = state as VisibilityState;
  const target = visibilityState.units[unitId];

  if (!target) {
    return false;
  }

  if (isUnitOwnedByPlayer(playerId, target, visibilityState)) {
    return true;
  }

  let losContext: IOccupiedLineOfSightContext | undefined;

  for (const observer of Object.values(visibilityState.units)) {
    if (
      (state.flightSight && !canObserve(observer)) ||
      !isUnitOwnedByPlayer(playerId, observer, visibilityState)
    ) {
      continue;
    }
    if (!isWithinSensorRange(observer, target, state)) continue;

    losContext ??= resolveVisibilityLineOfSightContext(visibilityState);
    if (observerHasLineOfSight(observer, target, losContext)) {
      return true;
    }
  }

  return false;
}

/**
 * Return all unit ids currently visible to a player, sorted for deterministic
 * cache keys and replay/filter comparisons.
 */
export function visibleUnitsForPlayer(
  playerId: string,
  state: IGameState,
): string[] {
  const visibilityState = state as VisibilityState;
  const visibleIds: string[] = [];
  const ownedUnits: IUnitGameState[] = [];
  const enemies: Array<readonly [string, IUnitGameState]> = [];

  for (const [unitId, unit] of Object.entries(visibilityState.units)) {
    if (isUnitOwnedByPlayer(playerId, unit, visibilityState)) {
      visibleIds.push(unitId);
      if (!state.flightSight || canObserve(unit)) ownedUnits.push(unit);
    } else {
      enemies.push([unitId, unit]);
    }
  }

  if (ownedUnits.length > 0 && enemies.length > 0) {
    const observers = ownedUnits.map((unit) => ({
      unit,
      sensorRange: getSensorRange(unit),
    }));
    let losContext: IOccupiedLineOfSightContext | undefined;

    for (const [enemyId, enemy] of enemies) {
      for (const observer of observers) {
        if (sightDistance(observer.unit, enemy, state) > observer.sensorRange) {
          continue;
        }

        losContext ??= resolveVisibilityLineOfSightContext(visibilityState);
        if (observerHasLineOfSight(observer.unit, enemy, losContext)) {
          visibleIds.push(enemyId);
          break;
        }
      }
    }
  }

  return visibleIds.sort((a, b) => a.localeCompare(b));
}

/**
 * Whether the player observes through this unit: an explicit side owner is
 * exclusive; otherwise every player assigned to the unit's side shares it
 * (team vision, on by default in pinned MegaMek 48fcb2f64:
 * `GameOptions.java:142`, applied at `TWGameManager.java:25841-25847`).
 * Observation only: command authority and owner-only fog events keep their
 * single-owner checks.
 */
function isUnitOwnedByPlayer(
  playerId: string,
  unit: IUnitGameState,
  state: VisibilityState,
): boolean {
  const explicitOwner = state.sideOwners?.[unit.side];
  if (explicitOwner !== undefined) return explicitOwner === playerId;
  const assignments = state.sideAssignments;
  if (assignments?.some((assignment) => assignment.side === unit.side)) {
    return sidesOfPlayer(assignments, playerId).includes(unit.side);
  }
  return unit.side === playerId;
}

export function getOwnerIdForSide(
  side: GameSide,
  state: Pick<IVisibilityStateAugments, 'sideOwners' | 'sideAssignments'>,
): string {
  const ownerFromSideMap = state.sideOwners?.[side];
  if (ownerFromSideMap !== undefined) {
    return ownerFromSideMap;
  }

  const assignment = state.sideAssignments?.find((candidate) => {
    return candidate.side === side;
  });

  return assignment?.playerId ?? side;
}

/** Wrecks and units that left the map, for good or for a while, see nothing. */
function canObserve(unit: IUnitGameState): boolean {
  return getUnitOperability(unit).onField && !isOffMap(unit);
}

/**
 * How far off the target is. For a unit on the ground an aircraft in flight is
 * as near as the closest hex it flew over this turn (TW p. 107). The line of
 * sight still goes to where it is now. MegaMek 48fcb2f64 Compute.java:4523-4528
 * and LosEffects.java:524-526.
 */
function sightDistance(
  observer: IUnitGameState,
  target: IUnitGameState,
  state: IGameState,
): number {
  if (!state.flightSight)
    return hexDistance(observer.position, target.position);
  const flown =
    isInFlight(target) && !isInFlight(observer)
      ? (aeroState(target)?.flight?.path ?? [])
      : [];
  return Math.min(
    ...[target.position, ...flown].map((hex) =>
      hexDistance(observer.position, hex),
    ),
  );
}

/** Whether the target is inside the observer's own sensor range. */
export function isWithinSensorRange(
  observer: IUnitGameState,
  target: IUnitGameState,
  state: IGameState,
): boolean {
  return sightDistance(observer, target, state) <= getSensorRange(observer);
}

/** The hexes of the board in which `observer` would see another unit. */
export function hexesInSight(
  observer: IUnitGameState,
  state: VisibilityState,
): readonly IHexCoordinate[] {
  const losContext = resolveVisibilityLineOfSightContext(state);
  return hexesInRange(observer.position, getSensorRange(observer)).filter(
    (hex) =>
      losContext.grid.hexes.has(coordToKey(hex)) &&
      calculateOccupiedLOS(losContext, observer.position, hex, observer.id)
        .hasLOS,
  );
}

function getSensorRange(unit: IUnitGameState): number {
  const bracketedRange = getBracketedSensorRange(unit);
  if (bracketedRange !== undefined) return bracketedRange;

  const { sensorRange } = unit as UnitWithSensorRange;

  if (
    typeof sensorRange === 'number' &&
    Number.isFinite(sensorRange) &&
    sensorRange >= 0
  ) {
    return sensorRange;
  }

  return DEFAULT_SENSOR_RANGE;
}

function getBracketedSensorRange(unit: IUnitGameState): number | undefined {
  const { sensorCheck, sensorRangeBrackets } = unit as UnitWithSensorRange;
  if (
    typeof sensorCheck !== 'number' ||
    !Number.isFinite(sensorCheck) ||
    sensorRangeBrackets === undefined
  ) {
    return undefined;
  }

  const ecmAdjustedCheck = sensorCheck + getINarcEcmSensorCheckModifier(unit);
  const bracket = getSensorRangeBracket(ecmAdjustedCheck);
  if (bracket === 'none') return 0;

  const range = sensorRangeBrackets[bracket];
  if (typeof range !== 'number' || !Number.isFinite(range) || range < 0) {
    return undefined;
  }

  return range;
}

function getSensorRangeBracket(
  check: number,
): 'none' | 'short' | 'medium' | 'long' {
  if (check === 7 || check === 8) return 'short';
  if (check === 5 || check === 6) return 'medium';
  if (check < 5) return 'long';
  return 'none';
}

function getINarcEcmSensorCheckModifier(unit: IUnitGameState): number {
  if (!hasEnemyINarcEcmPod(unit)) return 0;

  switch ((unit as UnitWithSensorRange).activeSensorEcmProfile) {
    case 'bloodhound':
      return 2;
    case 'light-active-probe':
      return 5;
    case 'vehicle-radar':
      return 6;
    case 'none':
      return 0;
    case 'standard-active-probe':
    case undefined:
      return 4;
  }
}

function hasEnemyINarcEcmPod(unit: IUnitGameState): boolean {
  return (
    unit.iNarcPods?.some(
      (pod) => pod.podType === 'ecm' && pod.teamId !== unit.side,
    ) === true
  );
}
