/**
 * An aircraft that reached altitude 0 without landing: one last try to put it
 * down, or a crash (MegaMek 48fcb2f64 TWGameManager.processCrash, :5882-6170).
 */
import type {
  IAircraftCrashedPayload,
  IGameState,
  IHexCoordinate,
  IHexGrid,
  IPhysicalDisplacement,
  IUnitGameState,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { FiringArc, GameEventType } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';

import type { IAerospaceCombatState } from './state';

import { isRepresentedAerospaceAirborne } from '../combatAirborne';
import { roll2d6, type D6Roller } from '../diceTypes';
import { struckInGroupsEvents } from '../fallOnUnit';
import { createEventBase } from '../gameEvents/base';
import { appendUnitDestroyedEvent } from '../gameSessionAttackResolutionHelpers';
import { appendEvent } from '../gameSessionEvents';
import { getHex, isInBounds } from '../hexGrid';
import { hexEquals, hexNeighbor } from '../hexMath';
import { isSmallUnit } from '../infantry/identity';
import { gridForForcedMovement } from '../movement/occupancy';
import { isMovementOccupant } from '../movement/stacking';
import { computeValidDisplacement } from '../physicalAttacks/displacementOutcomeValidation';
import { computeDisplacementWithDominoChain } from '../physicalAttacks/displacementValidationCore';
import { terrainFeaturesFromString } from '../terrainEncoding';
import { effectiveSafeThrust, MAX_ENGINE_HITS } from './state';

/** Hexes an aircraft needs to come to a halt (IAero.java:727-732). */
const LANDING_LENGTH = 8;
/** An aircraft out of control fails its landing by this much (:5958). */
const OUT_OF_CONTROL_MARGIN = 10;

interface ICrashSurroundings {
  readonly grid?: IHexGrid;
  readonly d6Roller: D6Roller;
}

function featuresAt(grid: IHexGrid, hex: IHexCoordinate) {
  return terrainFeaturesFromString(getHex(grid, hex)?.terrain ?? '');
}

/** The hexes it slides over, the last being where it stops. */
function landingStrip(
  unit: IUnitGameState,
  { spheroid }: IAerospaceCombatState,
): readonly IHexCoordinate[] {
  if (spheroid) return [unit.position];
  const strip: IHexCoordinate[] = [];
  let hex = unit.position;
  for (let index = 0; index < LANDING_LENGTH; index++) {
    hex = hexNeighbor(hex, unit.facing);
    strip.push(hex);
  }
  return strip;
}

function groundUnitsAt(
  units: IGameState['units'],
  hex: IHexCoordinate,
  exceptId: string,
): readonly IUnitGameState[] {
  return Object.values(units).filter(
    (unit) =>
      unit.id !== exceptId &&
      hexEquals(unit.position, hex) &&
      isMovementOccupant(unit) &&
      isRepresentedAerospaceAirborne(unit) !== true,
  );
}

/** Level ground with no building and nobody in the way (IAero.java:858-932). */
function hasRoomToLand(
  unit: IUnitGameState,
  strip: readonly IHexCoordinate[],
  units: IGameState['units'],
  grid: IHexGrid,
): boolean {
  const level = getHex(grid, unit.position)?.elevation;
  return strip.every(
    (hex) =>
      isInBounds(grid, hex) &&
      getHex(grid, hex)?.elevation === level &&
      !featuresAt(grid, hex).some(
        ({ type }) => type === TerrainType.Building,
      ) &&
      groundUnitsAt(units, hex, unit.id).length === 0,
  );
}

/** The landing roll without its terrain lines (IAero.java:516-593). */
function landingTarget(
  unit: IUnitGameState,
  state: IAerospaceCombatState,
): number {
  const thrust = effectiveSafeThrust(state);
  const fastFrom = state.spheroid ? 1 : 2;
  return (
    (unit.piloting ?? 5) +
    (state.avionicsDamaged ? 1 : 0) +
    Math.max(0, state.currentVelocity - fastFrom) +
    (state.armorByArc.nose <= 0 ? 2 : 0) +
    (thrust <= state.baseSafeThrust / 2 ? 2 : 0) +
    (thrust <= 0 ? (state.spheroid ? 8 : 4) : 0)
  );
}

function groupsOf(damage: number, size: number): readonly number[] {
  return Array.from({ length: Math.ceil(damage / size) }, (_, index) =>
    Math.min(size, damage - index * size),
  );
}

/** Whoever stands where it comes down must make room (:6135-6150). */
function pushAside(
  victims: readonly IUnitGameState[],
  units: IGameState['units'],
  crashed: IUnitGameState,
  grid: IHexGrid,
): readonly IPhysicalDisplacement[] {
  const forced = gridForForcedMovement(grid, units);
  return victims.flatMap((victim) => {
    const to = computeValidDisplacement(
      forced,
      victim.id,
      victim.position,
      crashed.facing,
    );
    return (
      (to &&
        computeDisplacementWithDominoChain({
          grid: forced,
          unitId: victim.id,
          from: victim.position,
          to,
          reason: 'push',
        })) ??
      []
    );
  });
}

/** Append the crash of `unitId`, its damage and what it does to others. */
export function appendAircraftCrash<Log extends ICombatLog>(
  log: Log,
  unitId: string,
  { d6Roller, grid }: ICrashSurroundings,
): Log {
  const { phase, turn, units } = log.currentState;
  const unit = units[unitId];
  if (unit?.combatState?.kind !== 'aero' || unit.destroyed) return log;
  const { state } = unit.combatState;
  const strip = landingStrip(unit, state);
  const position = strip.at(-1) ?? unit.position;
  const record = (payload: Omit<IAircraftCrashedPayload, 'unitId'>) =>
    appendEvent(log, {
      ...createEventBase(
        log.id,
        log.events.length,
        GameEventType.AircraftCrashed,
        turn,
        phase,
        unitId,
      ),
      payload: { unitId, ...payload },
    });
  const lose = (crashed: Log) =>
    appendUnitDestroyedEvent(crashed, { turn, phase, unitId, cause: 'damage' });

  if (grid && !isInBounds(grid, position))
    return lose(
      record({ position: unit.position, damage: 0, lost: 'off-map' }),
    );
  const water = grid
    ? featuresAt(grid, position).some(
        ({ type, level }) => type === TerrainType.Water && level > 0,
      )
    : false;
  // Total Warfare destroys any aircraft that comes down in water (:4179-4191).
  if (water) return lose(record({ position, damage: 0, lost: 'water' }));

  const mayLand =
    unit.pilotConscious &&
    !unit.shutdown &&
    (state.engineHits ?? 0) < MAX_ENGINE_HITS &&
    (!grid || hasRoomToLand(unit, strip, units, grid));
  const crashDamage =
    roll2d6(d6Roller).total * 10 * (state.currentVelocity || 2);
  let landing: IAircraftCrashedPayload['landing'];
  let damage = crashDamage;
  if (mayLand && state.outOfControl) {
    damage = OUT_OF_CONTROL_MARGIN * 10;
  } else if (mayLand) {
    const targetNumber = landingTarget(unit, state);
    const roll = roll2d6(d6Roller).total;
    landing = { targetNumber, roll, passed: roll >= targetNumber };
    damage = Math.max(0, targetNumber - roll) * 10;
  }

  const victims = groundUnitsAt(units, position, unitId);
  const displacements = grid ? pushAside(victims, units, unit, grid) : [];
  let current = record({
    position,
    ...(landing ? { landing } : {}),
    damage,
    ...(displacements.length > 0 ? { displacements } : {}),
  });
  const strike = (
    targetId: string,
    groups: readonly number[],
    table: 'punch' | 'normal',
  ) => {
    current = struckInGroupsEvents(
      current,
      {
        targetId,
        sourceId: unitId,
        groups,
        arc:
          state.spheroid && targetId === unitId
            ? FiringArc.Rear
            : FiringArc.Front,
        fromFront: true,
        table,
      },
      { d6Roller, grid },
    ).reduce(appendEvent, current);
  };
  strike(unitId, groupsOf(damage, 10), 'normal');
  // Anyone below may get away, infantry more easily (:6086-6130).
  for (const victim of victims) {
    if (d6Roller() <= (isSmallUnit(victim) ? 3 : 2)) continue;
    strike(victim.id, groupsOf(Math.floor(crashDamage / 2), 5), 'punch');
  }
  return current;
}

/** Whether the aircraft has come down to the ground without landing. */
export function hasComeDown(unit: IUnitGameState | undefined): boolean {
  return (
    unit?.combatState?.kind === 'aero' &&
    !unit.destroyed &&
    !unit.combatState.state.offMap &&
    unit.combatState.state.airborneState === 'airborne' &&
    unit.combatState.state.altitude <= 0
  );
}
