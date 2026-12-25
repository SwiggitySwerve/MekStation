/**
 * An aircraft that lands: over a strip ahead of it or, with VSTOL gear, where
 * it is. MegaMek 48fcb2f64 IAero.java:516-642, :787-789, :848-945,
 * MovePathHandler.java:1016-1046, TWGameManager.java:4103-4195.
 *
 * Left out: the +2 for a destroyed life support, which no hit here keeps.
 */
import type {
  IHexCoordinate,
  IHexGrid,
  ILandingMove,
  IUnitGameState,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { FiringArc, MovementType, PSRTrigger } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import type { D6Roller } from '../diceTypes';
import type { IOrderLog } from '../orderLog';
import type { IRunwayObstacle } from './runway';

import { struckInGroupsEvents } from '../fallOnUnit';
import { createMovementDeclaredEvent } from '../gameEvents/movementDeclared';
import { appendEvent } from '../gameSessionEvents';
import { getHex } from '../hexGrid';
import { aeroState, isInFlight } from './flightStatus';
import { appendPilotingRoll } from './pilotingRoll';
import {
  featuresAt,
  firstObstacle,
  hexesAhead,
  isOpenWater,
  landingLength,
  unitsKnownTo,
} from './runway';
import {
  avionicsPenalty,
  effectiveSafeThrust,
  type IAerospaceCombatState,
} from './state';

export type LandingKind = ILandingMove['kind'];

/** The altitude above the ground from which an aircraft can set down. */
const LANDING_ALTITUDE = 1;

/** Terrain without which a hex is clear (Terrains.java:704-709). */
const BASE_TERRAIN: ReadonlySet<TerrainType> = new Set([
  TerrainType.LightWoods,
  TerrainType.HeavyWoods,
  TerrainType.Jungle,
  TerrainType.Water,
  TerrainType.Rough,
  TerrainType.Rubble,
  TerrainType.Sand,
  TerrainType.PlantedField,
  TerrainType.HeavyIndustrial,
  TerrainType.Building,
]);
const PAVED: ReadonlySet<TerrainType> = new Set([
  TerrainType.Pavement,
  TerrainType.Road,
  TerrainType.Bridge,
]);

/** What a terrain adds to the roll (Terrains.java:681-698). */
function landingModifier(type: TerrainType, level: number): number {
  switch (type) {
    case TerrainType.LightWoods:
      return 4;
    case TerrainType.HeavyWoods:
      return level === 3 ? 7 : 5;
    case TerrainType.Jungle:
      return level === 3 ? 7 : level + 3;
    case TerrainType.Water:
      return level > 0 ? 3 : 2;
    case TerrainType.Rough:
      return level === 2 ? 5 : 3;
    case TerrainType.Rubble:
      return level === 6 ? 5 : 3;
    case TerrainType.Sand:
    case TerrainType.PlantedField:
    case TerrainType.Swamp:
      return 2;
    case TerrainType.Building:
      return level + 1;
    case TerrainType.Road:
      return level === 3 ? 2 : level === 4 ? 1 : 0;
    case TerrainType.Snow:
      return level === 2 ? 1 : 0;
    case TerrainType.Ice:
    case TerrainType.Mud:
      return 1;
    default:
      return 0;
  }
}

/** Each kind of terrain under it counts once, half as much straight down. */
function terrainModifier(
  hexes: readonly IHexCoordinate[],
  vertical: boolean,
  grid: IHexGrid,
): number {
  const modifiers = new Map<string, number>();
  for (const hex of hexes) {
    if (!getHex(grid, hex)) continue;
    const features = featuresAt(grid, hex);
    const paved = features.some(({ type }) => PAVED.has(type));
    if (!paved && !features.some(({ type }) => BASE_TERRAIN.has(type)))
      modifiers.set('clear', 2);
    const iced = features.some(({ type }) => type === TerrainType.Ice);
    for (const { type, level } of features) {
      if (paved && type !== TerrainType.Road) continue;
      if (iced && type === TerrainType.Water) continue;
      modifiers.set(`${type} ${level}`, landingModifier(type, level));
    }
  }
  return Array.from(modifiers.values()).reduce(
    (sum, each) => sum + (vertical ? Math.ceil(each / 2) : each),
    0,
  );
}

/** The hexes that count for the roll: its own and those it slides over. */
const touchedHexes = (
  unit: IUnitGameState,
  state: IAerospaceCombatState,
  touchdown: IHexCoordinate,
  vertical: boolean,
): readonly IHexCoordinate[] => [
  touchdown,
  ...(vertical ? [] : hexesAhead(unit, touchdown, landingLength(state) - 1)),
];

/** Whether the ground breaks the landing gear (TWGameManager.java:4161-4177). */
export function breaksGear(
  unit: IUnitGameState,
  state: IAerospaceCombatState,
  touchdown: IHexCoordinate,
  vertical: boolean,
  grid: IHexGrid,
): boolean {
  return touchedHexes(unit, state, touchdown, vertical).some((hex) =>
    featuresAt(grid, hex).some(
      ({ type }) => type === TerrainType.Rough || type === TerrainType.Rubble,
    ),
  );
}

/** The landing roll of an aircraft that meets the ground at `touchdown`. */
export function landingTarget(
  unit: IUnitGameState,
  state: IAerospaceCombatState,
  touchdown: IHexCoordinate,
  vertical: boolean,
  grid?: IHexGrid,
): number {
  const thrust = effectiveSafeThrust(state);
  return (
    (unit.piloting ?? 5) +
    avionicsPenalty(state) +
    Math.max(0, state.currentVelocity - (vertical ? 1 : 2)) +
    (state.thrusterHits ? 4 : 0) +
    (state.gearHit ? 5 : 0) +
    (state.armorByArc.nose <= 0 ? 2 : 0) +
    (thrust <= state.baseSafeThrust / 2 ? 2 : 0) +
    (thrust <= 0 ? (state.spheroid ? 8 : 4) : 0) +
    (grid
      ? terrainModifier(
          touchedHexes(unit, state, touchdown, vertical),
          vertical,
          grid,
        )
      : 0)
  );
}

/** The hexes a landing takes, the last being where the aircraft stops. */
export function landingStrip(
  unit: IUnitGameState,
  kind: LandingKind,
): readonly IHexCoordinate[] {
  const state = aeroState(unit);
  return kind === 'vertical' || !state
    ? [unit.position]
    : hexesAhead(unit, unit.position, landingLength(state));
}

export type LandingPlan =
  | {
      readonly ok: true;
      readonly targetNumber: number;
      /** Rough ground or rubble breaks the landing gear in any case. */
      readonly gearHit: boolean;
      readonly strip: readonly IHexCoordinate[];
    }
  | {
      readonly ok: false;
      readonly reason: string;
      readonly obstacle?: IRunwayObstacle;
    };

/** The roll of a landing, or why it cannot be tried. */
export function planLanding(
  log: IOrderLog,
  unit: IUnitGameState,
  kind: LandingKind,
  grid: IHexGrid,
): LandingPlan {
  const refused = (
    reason: string,
    obstacle?: IRunwayObstacle,
  ): LandingPlan => ({
    ok: false,
    reason,
    ...(obstacle ? { obstacle } : {}),
  });
  const state = aeroState(unit);
  if (!state || !isInFlight(unit) || state.offMap)
    return refused('Only an aircraft over the map lands');
  if (unit.shutdown) return refused('It is shut down');
  if (!unit.pilotConscious) return refused('The pilot is unconscious');
  if (state.outOfControl) return refused('It is out of control');
  if (state.spheroid || unit.unitType === UnitType.DROPSHIP)
    return refused('A DropShip or spheroid craft cannot land yet');
  const vertical = kind === 'vertical';
  if (vertical && !state.vstol)
    return refused('It needs VSTOL gear to land straight down');
  if (state.altitude !== LANDING_ALTITUDE)
    return refused(
      `It lands from altitude ${LANDING_ALTITUDE} and is at ${state.altitude}`,
    );
  const strip = landingStrip(unit, kind);
  const stop = strip.at(-1) ?? unit.position;
  const obstacle =
    firstObstacle(unit, strip, unitsKnownTo(log, unit), grid) ??
    // MegaMek refuses this straight down only, and sinks the rest (:4179-4191).
    (isOpenWater(grid, stop)
      ? { hex: stop, what: 'it would stop in water' }
      : undefined);
  if (obstacle)
    return refused(
      vertical
        ? `It cannot land here: ${obstacle.what}`
        : `It needs ${strip.length} hexes ahead, and at hex ${strip.indexOf(obstacle.hex) + 1} ${obstacle.what}`,
      obstacle,
    );
  return {
    ok: true,
    targetNumber: landingTarget(unit, state, unit.position, vertical, grid),
    gearHit: breaksGear(unit, state, unit.position, vertical, grid),
    strip,
  };
}

/** Damage in groups of `size`, the last with what is left. */
export function groupsOf(damage: number, size: number): readonly number[] {
  return Array.from({ length: Math.ceil(damage / size) }, (_, index) =>
    Math.min(size, damage - index * size),
  );
}

/** Damage of a landing roll that misses by `margin` (:4137-4148). */
export const roughLandingDamage = (margin: number): number =>
  Math.max(0, margin) * 10;

/**
 * Roll for a landing and record it. A miss damages the front of the aircraft,
 * which is on the ground either way.
 */
export function appendLanding<Log extends ICombatLog>(
  log: Log,
  unitId: string,
  kind: LandingKind,
  grid: IHexGrid,
  d6Roller: D6Roller,
):
  | { readonly ok: true; readonly log: Log }
  | { readonly ok: false; readonly reason: string } {
  const unit = log.currentState.units[unitId];
  if (!unit) return { ok: false, reason: 'Unknown unit' };
  const plan = planLanding(log, unit, kind, grid);
  if (!plan.ok) return plan;
  const { facing, position } = unit;
  const rolled = appendPilotingRoll(
    log,
    unit,
    {
      reasonCode: PSRTrigger.Landing,
      reason: kind === 'vertical' ? 'vertical landing' : 'landing',
      targetNumber: plan.targetNumber,
    },
    d6Roller,
  );
  const landed = appendEvent(
    rolled.log,
    createMovementDeclaredEvent({
      gameId: log.id,
      sequence: rolled.log.events.length,
      turn: log.currentState.turn,
      unitId,
      from: position,
      to: plan.strip.at(-1) ?? position,
      facing,
      movementType: MovementType.Walk,
      mpUsed: 0,
      heatGenerated: 0,
      path: kind === 'vertical' ? [position] : [position, ...plan.strip],
      options: {
        // It counts as standing still for shots at it, as in MegaMek.
        hexesMoved: 0,
        landing: { kind, ...(plan.gearHit ? { gearHit: true as const } : {}) },
      },
    }),
  );
  return {
    ok: true,
    log: struckInGroupsEvents(
      landed,
      {
        targetId: unitId,
        sourceId: unitId,
        groups: groupsOf(roughLandingDamage(rolled.margin), 10),
        arc: FiringArc.Front,
        fromFront: true,
        table: 'normal',
      },
      { d6Roller, grid },
    ).reduce(appendEvent, landed),
  };
}
