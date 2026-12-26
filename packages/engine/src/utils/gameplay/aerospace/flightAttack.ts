/**
 * Fire from and at aircraft in flight. An aircraft strikes what it flew over
 * and is shot at where its path passes closest, so for each attack the units
 * are shown where they pass each other (`throughFlight`). Range, arc, sight,
 * cover and the side hit are then read as for any other attack.
 * MegaMek 48fcb2f64.
 */
import type {
  Facing,
  IGameState,
  IHexCoordinate,
  IToHitModifierDetail,
  IUnitGameState,
} from '@/types/gameplay';

import { FiringArc } from '@/types/gameplay';

import { calculateFiringArc } from '../firingArc';
import {
  isAirborneGameUnit,
  type AirborneGameUnitInput,
} from '../groundToGround';
import { hexDistance, hexEquals, hexNeighbor } from '../hexMath';
import { isSmallUnit } from '../infantry/identity';
import { isAirborneVTOLOrWiGEForPhysicalAttack } from '../physicalAttacks/unitState';
import { isAirToAirMissile } from './podWeapons';
import { isStrafing, STRAFE_ALTITUDE, withStrafing } from './strafing';

type Units = IGameState['units'];

interface IPlace {
  readonly position: IHexCoordinate;
  readonly facing: Facing;
}

/** Strikes are flown no higher than this (ComputeToHitIsImpossible.java:960). */
export const STRIKE_ALTITUDE = 5;
/** Ground fire reaches no higher than this (:1662). */
const GROUND_FIRE_ALTITUDE = 8;
/** Hexes of a ground map that count as one of range in the air (Compute.java:2036). */
const AIR_RANGE_HEXES = 16;

const opposite = (facing: Facing): Facing => ((facing + 3) % 6) as Facing;

function flightOf(unit: Pick<IUnitGameState, 'combatState'> | undefined) {
  const state =
    unit?.combatState?.kind === 'aero' ? unit.combatState.state : undefined;
  return state?.flight && state.flight.path.length > 0
    ? { state, flight: state.flight }
    : undefined;
}

/**
 * Where a striking aircraft is as it reaches `target`: one hex short of it, on
 * the way it came in (ComputeSideTable.java:104). A spheroid strikes with its
 * aft guns only (ComputeToHitIsImpossible.java:1015-1040), so it looks away.
 */
export function strikePlace(
  attacker: Pick<IUnitGameState, 'combatState'>,
  target: IHexCoordinate,
): IPlace | undefined {
  const flown = flightOf(attacker);
  if (!flown) return undefined;
  const { path, facings } = flown.flight;
  const index = path.findIndex((hex) => hexEquals(hex, target));
  const facing = facings[Math.max(0, index - 1)];
  if (index < 0 || facing === undefined) return undefined;
  return {
    position: path[index - 1] ?? hexNeighbor(target, opposite(facing)),
    facing: flown.state.spheroid ? opposite(facing) : facing,
  };
}

/**
 * Where an aircraft passes closest to a unit on the ground, never right above
 * it. Its last hex goes before earlier ones as close
 * (Compute.getClosestFlightPath, Compute.java:2134-2155).
 */
function passingPlace(
  aircraft: Pick<IUnitGameState, 'combatState' | 'position' | 'facing'>,
  from: IHexCoordinate,
): IPlace | undefined {
  const flown = flightOf(aircraft);
  if (!flown) return undefined;
  let place: IPlace = aircraft;
  let distance = hexDistance(from, aircraft.position);
  flown.flight.path.forEach((position, index) => {
    const away = hexDistance(from, position);
    const facing = flown.flight.facings[index];
    if (facing === undefined || away === 0) return;
    if (away < distance || distance === 0) {
      place = { position, facing };
      distance = away;
    }
  });
  return place;
}

/** The unit that is shown elsewhere for this attack, and where. */
function movedFor(
  units: Units,
  attackerId: string,
  targetId: string,
): readonly [string, IPlace] | undefined {
  const attacker = units[attackerId];
  const target = units[targetId];
  if (!attacker || !target) return undefined;
  const [strikes, isShotAt] = [attacker, target].map(isAirborneGameUnit);
  if (strikes === isShotAt) return undefined;
  const place = strikes
    ? strikePlace(attacker, target.position)
    : passingPlace(target, attacker.position);
  return place && [strikes ? attackerId : targetId, place];
}

export const placeOf = ({ position, facing }: IPlace): IPlace => ({
  position,
  facing,
});

function placed(units: Units, id: string, place: IPlace): Units {
  const unit = units[id];
  return unit ? { ...units, [id]: { ...unit, ...placeOf(place) } } : units;
}

/** The units with the aircraft shown where it passes for this attack. */
export function unitsPassing(
  units: Units,
  attackerId: string,
  targetId: string,
): Units {
  const moved = movedFor(units, attackerId, targetId);
  return moved ? placed(units, ...moved) : units;
}

/** The units with the aircraft shown where it reaches a hex it strafes. */
export function unitsOverHex(
  units: Units,
  attackerId: string,
  hex: IHexCoordinate,
): Units {
  const attacker = units[attackerId];
  const place = attacker && strikePlace(attacker, hex);
  return place ? placed(units, attackerId, place) : units;
}

/** Run `act` with the two units shown where they pass, then put them back. */
export function throughFlight(
  state: IGameState,
  attackerId: string,
  targetId: string,
  act: (shown: IGameState) => IGameState,
): IGameState {
  const moved = movedFor(state.units, attackerId, targetId);
  if (!moved) return act(state);
  const [id, place] = moved;
  const real = state.units[id];
  if (!real) return act(state);
  const after = act({ ...state, units: placed(state.units, id, place) });
  return { ...after, units: placed(after.units, id, real) };
}

/** `shown` with every aircraft back where it is in `real`. */
export function withPlacesOf(real: IGameState, shown: IGameState): IGameState {
  const units = Object.values(real.units)
    .filter(isAirborneGameUnit)
    .reduce((board, unit) => placed(board, unit.id, unit), shown.units);
  return units === shown.units ? shown : { ...shown, units };
}

/** What is left of a unit, to choose the weaker of two targets. */
function strengthLeft(unit: IUnitGameState): number {
  return [unit.armor, unit.structure]
    .flatMap((points) => Object.values(points))
    .reduce((sum, points) => sum + points, 0);
}

/**
 * The battle as `shooterId` sees it to choose its fire, and whom it may choose.
 * An aircraft gets the one unit it can strike, the weakest it flew over; with
 * none it gets the other aircraft. Of the enemies it gets those `inSight`.
 */
export function fireChoice(
  state: IGameState,
  shooterId: string,
  inSight: (id: string) => boolean = () => true,
): { readonly state: IGameState; readonly mayTarget: (id: string) => boolean } {
  const { units } = state;
  const shooter = units[shooterId];
  if (!shooter) return { state, mayTarget: () => true };
  const enemies = Object.values(units).filter(
    (unit) =>
      unit.side !== shooter.side &&
      !unit.destroyed &&
      !unit.hasRetreated &&
      inSight(unit.id) &&
      flightAttackBlockedReason(shooter, unit) === undefined,
  );
  const ids = new Set(enemies.map(({ id }) => id));
  const flying = enemies.filter(isAirborneGameUnit);
  if (isAirborneGameUnit(shooter)) {
    const [target] = enemies
      .filter((unit) => !isAirborneGameUnit(unit))
      .sort((a, b) => strengthLeft(a) - strengthLeft(b));
    const place = target && strikePlace(shooter, target.position);
    if (target && place) {
      return {
        state: { ...state, units: placed(units, shooterId, place) },
        mayTarget: (id) => id === target.id,
      };
    }
    const inAir = new Set(flying.map(({ id }) => id));
    return { state, mayTarget: (id) => inAir.has(id) };
  }
  const shown = flying.reduce((board, aircraft) => {
    const place = passingPlace(aircraft, shooter.position);
    return place ? placed(board, aircraft.id, place) : board;
  }, units);
  return {
    state: shown === units ? state : { ...state, units: shown },
    mayTarget: (id) => ids.has(id),
  };
}

/** Why no fire from the ground reaches a target where it flies. */
export function groundFireBlockedReason(
  target: Pick<IUnitGameState, 'combatState'>,
): string | undefined {
  if (target.combatState?.kind !== 'aero') return undefined;
  const { altitude, offMap } = target.combatState.state;
  if (offMap) return 'The aircraft is off the map';
  return altitude > GROUND_FIRE_ALTITUDE
    ? `Fire from the ground reaches altitude ${GROUND_FIRE_ALTITUDE} at most`
    : undefined;
}

/**
 * Why the attack cannot be made for the flight of either unit
 * (ComputeToHitIsImpossible.java:940-1110, 1620-1700, Compute.java:1551).
 */
export function flightAttackBlockedReason(
  attacker: IUnitGameState,
  target: IUnitGameState,
): string | undefined {
  for (const unit of [attacker, target])
    if (unit.combatState?.kind === 'aero' && unit.combatState.state.offMap)
      return 'The aircraft is off the map';
  // ComputeToHitIsImpossible.java:379-382.
  if (
    attacker.combatState?.kind === 'aero' &&
    (attacker.combatState.state.fcsHits ?? 0) > 2
  )
    return 'Its fire control is destroyed';
  const strikes = isAirborneGameUnit(attacker);
  const airTarget = isAirborneGameUnit(target);
  if (strikes && airTarget) {
    // A spheroid's nose and aft guns bear there (spheroidGuns.ts).
    const spheroid =
      attacker.combatState?.kind === 'aero' &&
      attacker.combatState.state.spheroid;
    return !spheroid && isInDeadZone(attacker, target)
      ? 'The target is too steeply above or below'
      : undefined;
  }
  if (!strikes && !airTarget) return undefined;
  if (airTarget)
    return (
      groundFireBlockedReason(target) ??
      (isSmallUnit(attacker)
        ? 'Infantry cannot shoot at aircraft in flight'
        : undefined)
    );
  const flown = flightOf(attacker);
  // Battles recorded before aircraft flew hold no path.
  if (!flown)
    return attacker.combatState?.kind === 'aero'
      ? 'The aircraft has not flown over the target'
      : undefined;
  const strafes = isStrafing(attacker);
  if (strafes && flown.state.altitude > STRAFE_ALTITUDE)
    return `Strafing needs altitude ${STRAFE_ALTITUDE} or less`;
  if (flown.state.altitude > STRIKE_ALTITUDE)
    return `A strike needs altitude ${STRIKE_ALTITUDE} or less`;
  // A run costs no altitude (:1060-1063).
  if (!strafes && flown.state.altitude < 2)
    return 'A strike would fly it into the ground';
  if (!strikePlace(attacker, target.position))
    return 'The aircraft has not flown over the target';
  const { struck } = flown.flight;
  return struck !== undefined && struck !== target.id
    ? 'A strike has one target'
    : undefined;
}

/**
 * Range between two units of which at least one flies: twice the altitude more
 * from the ground, 16 hexes to one in the air (Compute.java:2018-2065). A
 * strike is made at its target.
 */
export function flightRange(
  attacker: AirborneGameUnitInput,
  target: AirborneGameUnitInput,
  hexes: number,
): number {
  if (!isAirborneGameUnit(target) || target.combatState?.kind !== 'aero')
    return hexes;
  const { altitude } = target.combatState.state;
  if (!isAirborneGameUnit(attacker)) return hexes + 2 * altitude;
  const own =
    attacker.combatState?.kind === 'aero'
      ? attacker.combatState.state.altitude
      : altitude;
  return Math.max(
    1,
    Math.ceil(hexes / AIR_RANGE_HEXES) + Math.abs(own - altitude),
  );
}

/**
 * Two aircraft are in each other's dead zone when the height between them is no
 * less than the way along the ground (Compute.inDeadZone, Compute.java:7247).
 */
export function isInDeadZone(
  attacker: AirborneGameUnitInput & { readonly position: IHexCoordinate },
  target: AirborneGameUnitInput & { readonly position: IHexCoordinate },
): boolean {
  if (
    !isAirborneGameUnit(attacker) ||
    !isAirborneGameUnit(target) ||
    attacker.combatState?.kind !== 'aero' ||
    target.combatState?.kind !== 'aero'
  )
    return false;
  const height = Math.abs(
    attacker.combatState.state.altitude - target.combatState.state.altitude,
  );
  return (
    height >=
    Math.ceil(hexDistance(attacker.position, target.position) / AIR_RANGE_HEXES)
  );
}

type FlightAttacker = AirborneGameUnitInput & {
  readonly position?: IHexCoordinate;
  readonly abilities?: readonly string[];
};
type FlightTarget = AirborneGameUnitInput & {
  readonly position?: IHexCoordinate;
  readonly facing?: Facing;
};

/** Each line the flight of either unit adds to the attack roll. */
function flightModifierLines(
  attacker: FlightAttacker,
  target: FlightTarget,
  weaponName: string | undefined,
): readonly (readonly [string, number])[] {
  const strikes = isAirborneGameUnit(attacker);
  const airTarget = isAirborneGameUnit(target);
  const lines: (readonly [string, number])[] = [];
  const own =
    strikes && attacker.combatState?.kind === 'aero'
      ? attacker.combatState.state
      : undefined;
  // ComputeAeroAttackerToHitMods.java:225-290.
  const strafing = own?.flight?.strafing;
  if (strikes && !airTarget && strafing) {
    lines.push(['strafing', 4]);
    if (own.altitude === 1) lines.push(['low altitude', 2]);
    if (strafing.terrain > 0)
      lines.push(['through woods or smoke', strafing.terrain]);
  } else if (strikes && !airTarget) {
    lines.push(['strike', 2]);
    if (attacker.abilities?.includes('golden_goose'))
      lines.push(['Golden Goose', -1]);
  }
  // ComputeToHit.java:866-883.
  if (strikes && !airTarget && isAirToAirMissile(weaponName ?? '')) {
    if (!isAirborneVTOLOrWiGEForPhysicalAttack(target, undefined))
      lines.push(['air-to-air missile at the ground', 4]);
    if (own && own.altitude < 4) lines.push(['missile fired low', 3]);
  }
  if (!airTarget || target.combatState?.kind !== 'aero') return lines;
  const { state } = target.combatState;
  if (strikes) {
    if (own?.altitude === 1) lines.push(['low altitude', 2]);
    if (
      state.flight?.struck !== undefined ||
      state.flight?.strafing ||
      state.flight?.bombed
    )
      lines.push(['target attacked the ground', -3]);
  } else if (state.altitude === 1 && attacker.position && state.flight) {
    // ComputeTargetToHitMods.java:277-284.
    const { position } = attacker;
    const near = state.flight.path.some(
      (hex) => hexDistance(hex, position) <= 1,
    );
    lines.push(['low flight', near ? 1 : 3]);
  }
  if (state.spheroid) return lines;
  // ComputeTargetToHitMods.java:348-369.
  if (state.flight && state.currentVelocity === 0)
    lines.push(['target at velocity 0', -2]);
  if (!attacker.position || !target.position || target.facing === undefined)
    return lines;
  const side = calculateFiringArc(
    attacker.position,
    target.position,
    target.facing,
  );
  if (side === FiringArc.Front) lines.push(['nose-on target', 1]);
  else if (side !== FiringArc.Rear) lines.push(['target passes sideways', 2]);
  return lines;
}

/** What the flight of either unit adds to the attack roll, or nothing. */
export function flightAttackModifier(
  attacker: FlightAttacker,
  target: FlightTarget,
  weaponName?: string,
): IToHitModifierDetail | null {
  const lines = flightModifierLines(attacker, target, weaponName);
  if (lines.length === 0) return null;
  return {
    name: isAirborneGameUnit(attacker) ? 'Attack from the air' : 'Aircraft',
    value: lines.reduce((sum, [, value]) => sum + value, 0),
    source: 'other',
    description: lines
      .map(([name, value]) => `${name} ${value > 0 ? '+' : ''}${value}`)
      .join(', '),
  };
}

/**
 * Remember that `attackerId` made a strike, for its height and its limits, or
 * that it strafes, which costs no altitude and has many targets.
 */
export function withStrike(
  units: Units,
  attackerId: string,
  targetId: string,
  strafing?: true,
): Units {
  const attacker = units[attackerId];
  if (attacker && strafing)
    return { ...units, [attackerId]: withStrafing(attacker) };
  const target = units[targetId];
  if (!attacker || !target || attacker.combatState?.kind !== 'aero')
    return units;
  const { state } = attacker.combatState;
  if (
    !state.flight ||
    state.flight.struck !== undefined ||
    !isAirborneGameUnit(attacker) ||
    isAirborneGameUnit(target)
  )
    return units;
  return {
    ...units,
    [attackerId]: {
      ...attacker,
      combatState: {
        kind: 'aero',
        state: { ...state, flight: { ...state.flight, struck: targetId } },
      },
    },
  };
}

/**
 * A strike costs one altitude and a bombing dive two, taken when the weapon
 * phase ends (WeaponAttackAction.java:312-327, TWGameManager.java:10600).
 */
export function afterStrike<T extends Pick<IUnitGameState, 'combatState'>>(
  unit: T,
): T {
  const flown = flightOf(unit);
  if (!flown || flown.flight.pulledUp) return unit;
  const { state, flight } = flown;
  const dived = flight.bombed === 'dive-bomb';
  if (!dived && flight.struck === undefined) return unit;
  return {
    ...unit,
    combatState: {
      kind: 'aero' as const,
      state: {
        ...state,
        altitude: state.altitude - (dived ? 2 : 1),
        flight: { ...flight, pulledUp: true as const },
      },
    },
  };
}

/** The units after a weapon phase with these `shots` and any bombing. */
export function afterStrikes(
  units: Units,
  shots: readonly { readonly attackerId: string; readonly targetId: string }[],
): Units {
  const struck = shots.reduce(
    (board, { attackerId, targetId }) =>
      withStrike(board, attackerId, targetId),
    units,
  );
  return Object.fromEntries(
    Object.entries(struck).map(([id, unit]) => [id, afterStrike(unit)]),
  );
}
