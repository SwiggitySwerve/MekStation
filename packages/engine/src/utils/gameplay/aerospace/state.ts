/**
 * Aerospace Combat State
 *
 * Per-unit combat state carried by aerospace units during a battle.
 * Kept separate from construction `IAerospace` / `IConventionalFighter` /
 * `ISmallCraft` to avoid mutating the canonical construction interfaces —
 * this struct is owned by the combat engine.
 */

import type {
  BombingKind,
  Facing,
  IBombLoad,
  IHexCoordinate,
} from '@/types/gameplay';

import { AerospaceArc } from '../../../types/unit/AerospaceInterfaces';
import { bombPoints } from './bombs';

/**
 * Armor remaining per firing arc.
 * ASF / CF: `nose`, `leftWing`, `rightWing`, `aft`.
 * Small Craft: `nose`, `leftSide`, `rightSide`, `aft`.
 * `fuselage` is not an armored arc — fuselage weapons fire from whichever arc
 * the pilot declares, so damage never "hits" fuselage directly.
 */
export interface IAerospaceArcArmor {
  nose: number;
  leftWing?: number;
  rightWing?: number;
  leftSide?: number;
  rightSide?: number;
  aft: number;
}

export type AerospaceAirborneState =
  | 'grounded'
  | 'taking-off'
  | 'airborne'
  | 'landing';

/**
 * Attack direction used when choosing an aerospace hit-location table.
 * This is the direction the attack is COMING FROM relative to the target —
 * "FRONT" means the shot strikes the target's front (nose-end).
 */
export enum AerospaceAttackDirection {
  FRONT = 'front',
  SIDE_LEFT = 'side_left',
  SIDE_RIGHT = 'side_right',
  REAR = 'rear',
}

/** How an aircraft goes off the map: to come back, or for good. */
export type FlightExit = 'return' | 'for-good';

/** What the last flight left behind. The path is that of the current turn. */
export interface IFlightState {
  /** The hexes flown over this turn, the start first; empty before the move. */
  readonly path: readonly IHexCoordinate[];
  /** The facing with which each hex of `path` was left. */
  readonly facings: readonly Facing[];
  /** Hexes flown straight since the last turn, over earlier rounds as well. */
  readonly straightHexes: number;
  readonly thrust: number;
  /** The most thrust spent without entering a new hex. */
  readonly thrustInOneHex: number;
  readonly overThrust?: true;
  /** Altitudes lost by flying down this turn. */
  readonly descent: number;
  /** It crossed the edge and is off the map from the next turn. */
  readonly exit?: FlightExit;
  /** The unit on the ground it struck this turn. */
  readonly struck?: string;
  /** The altitude of that strike has been paid. */
  readonly pulledUp?: true;
  /**
   * It strafes in place of a strike. `terrain` is the woods and smoke it fires
   * through at altitude 1, known only while the run is declared.
   */
  readonly strafing?: { readonly terrain: number };
  /** It drops bombs in place of a strike. */
  readonly bombed?: BombingKind;
  /** A bomb left its bomb bay this turn. */
  readonly bayOpened?: true;
}

/**
 * Aerospace combat state carried for the duration of a battle.
 *
 */
export interface IAerospaceCombatState {
  /** Construction-time SI ceiling; `currentSI` must never exceed this. */
  readonly maxSI: number;
  /** Remaining Structural Integrity points. */
  currentSI: number;
  /** Current armor by firing arc. */
  armorByArc: IAerospaceArcArmor;
  /** Construction armor ceiling per arc (used to cap repairs, if any). */
  readonly armorByArcMax: Readonly<IAerospaceArcArmor>;
  /** Current heat points on the aerospace heat track. */
  heat: number;
  /** Construction-time heat-sink count (affects dissipation). */
  readonly heatSinks: number;
  /** Fuel points remaining. */
  fuelRemaining: number;
  /** Set where fuel counts: 0.5 burns half (`fuel.ts`). */
  readonly fuelRate?: 1 | 0.5;
  /** Bombs it may be loaded with before its first flight; absent for none. */
  readonly bombCapacity?: number;
  /** Bombs its cargo bays hold with the Internal Bomb Bay quirk. */
  readonly bayCapacity?: number;
  /**
   * Bombs left in the campaign's stores, which its side shares. Absent where
   * bombs are not counted.
   */
  readonly bombStock?: IBombLoad;
  /** Bombs aboard, but for those in its bay. Absent until it is loaded. */
  readonly bombs?: IBombLoad;
  /** Bombs in its bomb bay, which cost no thrust. */
  readonly bayBombs?: IBombLoad;
  /** Running count of failed control rolls this battle. */
  controlRollsFailed: number;
  /** Set by a failed control roll until a recovery roll passes. */
  outOfControl?: boolean;
  /**
   * Current turn's thrust penalty (applied at next movement phase).
   * +ve numbers reduce safeThrust (e.g. 1 = lose 1 thrust).
   */
  thrustPenalty: number;
  /**
   * Engine hits taken. Absent until the first, and in recordings made before
   * they were counted.
   */
  engineHits?: number;
  /** Sensor and fire control hits taken; absent until the first. */
  sensorHits?: number;
  fcsHits?: number;
  /** The landing gear is damaged; absent in old recordings. */
  gearHit?: true;
  /** Hits on a small craft's maneuvering thrusters; absent until the first. */
  thrusterHits?: number;
  /** True while the unit has flown off the board. */
  offMap: boolean;
  /**
   * Turn number on which the unit may re-enter the map.
   * Ignored while `offMap === false`.
   */
  offMapReturnTurn: number;
  /** True when fuel has been exhausted and the unit must leave / has left. */
  fuelDepleted: boolean;
  /** Avionics hit at least once. */
  avionicsDamaged: boolean;
  /** Avionics hits taken; absent until the first and in old recordings. */
  avionicsHits?: number;
  /** Crew stunned? Skips next attack phase if true. */
  crewStunned: boolean;
  /** True once SI has been reduced to 0 or the catastrophic crit fired. */
  destroyed: boolean;
  /** Construction-time safe thrust (used when recomputing effective thrust). */
  readonly baseSafeThrust: number;
  /** Construction-time max thrust. */
  readonly baseMaxThrust: number;
  /**
   * Current altitude band (0 = landed; positive integers = airborne in
   * standard altitude bands per BattleTech aerospace rules). This field is the
   * canonical altitude source consumed by `unitStateToToken`. The factory
   * defaults to `1` (airborne) — matching the prior render-time fallback in
   * `AerospaceToken`; velocity is projected alongside altitude by the same
   * adapter.
   */
  altitude: number;
  /** Velocity entering the current turn. */
  currentVelocity: number;
  /** Velocity after this turn's thrust spending. */
  nextVelocity: number;
  /** Current aerospace lifecycle state. */
  airborneState: AerospaceAirborneState;
  /** Opposing aerospace unit this unit is dogfighting, when any. */
  dogfightWith?: string;
  /** A small craft that hovers instead of flying forwards. */
  readonly spheroid?: true;
  /** A conventional fighter that can take off and land straight up. */
  readonly vstol?: true;
  /** A support aircraft that needs a short runway only. */
  readonly stol?: true;
  /** It flew in this battle and is on the ground again. */
  cameDown?: true;
  /** Absent until the first flight, and in battles recorded without flight. */
  flight?: IFlightState;
  /** Off the map and due: its next move brings it back in. */
  returning?: true;
}

/**
 * The hit that puts the engine, and with it the aircraft, out (Aero.java:2012,
 * SmallCraft.java:809).
 */
export const MAX_ENGINE_HITS = 3;
export const SMALL_CRAFT_MAX_ENGINE_HITS = 6;

/** Whether the engine has taken its last hit. */
export function engineIsGone(
  state: Pick<IAerospaceCombatState, 'armorByArc' | 'engineHits'>,
): boolean {
  return (
    (state.engineHits ?? 0) >=
    (hasSides(state) ? SMALL_CRAFT_MAX_ENGINE_HITS : MAX_ENGINE_HITS)
  );
}

/** What avionics hits add to a control or landing roll (Aero.java:1496-1507). */
export function avionicsPenalty(
  state: Pick<IAerospaceCombatState, 'avionicsDamaged' | 'avionicsHits'>,
): number {
  const hits = state.avionicsHits ?? (state.avionicsDamaged ? 1 : 0);
  return hits >= 3 ? 5 : hits;
}

/** Small craft and DropShips have sides where fighters have wings. */
export function hasSides(
  state: Pick<IAerospaceCombatState, 'armorByArc'>,
): boolean {
  return state.armorByArc.leftSide !== undefined;
}

/**
 * Safe thrust an engine leaves of `thrust`: 2 less for each hit, 1 less on a
 * small craft or DropShip, none after the last (Aero.java:471-481).
 */
export function thrustAfterEngineHits(
  state: Pick<IAerospaceCombatState, 'armorByArc' | 'engineHits'>,
  thrust: number,
): number {
  const hits = state.engineHits ?? 0;
  if (engineIsGone(state)) return 0;
  return Math.max(0, thrust - hits * (hasSides(state) ? 1 : 2));
}

/** Heat a fighter makes each turn for its engine hits (Aero.java:1698-1706). */
export function aircraftEngineHeat(
  state: Pick<IAerospaceCombatState, 'armorByArc' | 'engineHits'>,
): number {
  return hasSides(state) ? 0 : 2 * (state.engineHits ?? 0);
}

/** Bomb points that cost an aircraft one thrust (AeroSpaceFighter.java:66-68). */
export const BOMBS_PER_THRUST = 5;

/** Safe thrust after engine hits, bombs outside the bay and this turn's penalties (floor 0). */
export function effectiveSafeThrust(
  state: Pick<
    IAerospaceCombatState,
    'armorByArc' | 'baseSafeThrust' | 'bombs' | 'engineHits' | 'thrustPenalty'
  >,
): number {
  return Math.max(
    0,
    thrustAfterEngineHits(state, state.baseSafeThrust) -
      Math.ceil(
        (state.bombs ? bombPoints(state.bombs) : 0) / BOMBS_PER_THRUST,
      ) -
      state.thrustPenalty,
  );
}

// Arc lookup helpers

/** The key an arc's armor is kept under: `LeftWing` is `leftWing`. */
export function arcArmorKey(
  arc: Exclude<AerospaceArc, AerospaceArc.FUSELAGE>,
): keyof IAerospaceArcArmor {
  return (arc.charAt(0).toLowerCase() +
    arc.slice(1)) as keyof IAerospaceArcArmor;
}

const ARC_ARMOR_KEYS: ReadonlySet<string> = new Set(
  Object.values(AerospaceArc)
    .filter((arc) => arc !== AerospaceArc.FUSELAGE)
    .map(arcArmorKey),
);

/** Whether a location of a battle's armor record is an aircraft's arc. */
export function isArcArmorKey(
  location: string,
): location is keyof IAerospaceArcArmor {
  return ARC_ARMOR_KEYS.has(location);
}

/**
 * Read armor for a given arc from the combat state.
 * Returns 0 when the arc is not present on this aerospace sub-type
 * (e.g. asking for `LEFT_WING` on a Small Craft).
 */
export function getArcArmor(
  state: IAerospaceCombatState,
  arc: AerospaceArc,
): number {
  if (arc === AerospaceArc.FUSELAGE) return 0;
  return state.armorByArc[arcArmorKey(arc)] ?? 0;
}

/**
 * Return a new arc-armor map with `value` written to `arc`.
 */
export function setArcArmor(
  armor: IAerospaceArcArmor,
  arc: AerospaceArc,
  value: number,
): IAerospaceArcArmor {
  if (arc === AerospaceArc.FUSELAGE) return armor;
  return { ...armor, [arcArmorKey(arc)]: value };
}

/** What an aircraft brings to a battle from how it is built and placed. */
export interface IAerospaceConstruction {
  readonly maxSI: number;
  readonly armorByArc: IAerospaceArcArmor;
  readonly heatSinks: number;
  readonly fuelPoints: number;
  readonly safeThrust: number;
  readonly maxThrust: number;
  /**
   * Initial altitude band. Defaults to `1` (airborne) — matches the prior
   * `AerospaceToken` render fallback. Pass `0` to spawn the unit landed.
   */
  readonly altitude?: number;
  /** Velocity entering the first turn. Defaults to 0. */
  readonly currentVelocity?: number;
  /** Velocity after this turn's thrust spending. Defaults to currentVelocity. */
  readonly nextVelocity?: number;
  /** Aerospace lifecycle state. Defaults from altitude. */
  readonly airborneState?: AerospaceAirborneState;
  /** Dogfight opponent if the scenario starts mid-dogfight. */
  readonly dogfightWith?: string;
  /** A small craft that hovers instead of flying forwards. */
  readonly spheroid?: true;
  /** A conventional fighter that can take off and land straight up. */
  readonly vstol?: true;
  /** A support aircraft that needs a short runway only. */
  readonly stol?: true;
  /** Bombs it can be loaded with; absent for none. */
  readonly bombCapacity?: number;
  /** Bombs its bomb bay holds; absent without the quirk for it. */
  readonly bayCapacity?: number;
}

/**
 * Build a fresh combat state for an aerospace unit at battle start.
 */
export function createAerospaceCombatState(
  params: IAerospaceConstruction & { readonly bombStock?: IBombLoad },
): IAerospaceCombatState {
  const altitude = params.altitude ?? 1;
  const currentVelocity = params.currentVelocity ?? 0;

  return {
    maxSI: params.maxSI,
    currentSI: params.maxSI,
    armorByArc: { ...params.armorByArc },
    armorByArcMax: Object.freeze({ ...params.armorByArc }),
    heat: 0,
    heatSinks: params.heatSinks,
    fuelRemaining: params.fuelPoints,
    controlRollsFailed: 0,
    thrustPenalty: 0,
    offMap: false,
    offMapReturnTurn: -1,
    fuelDepleted: false,
    avionicsDamaged: false,
    crewStunned: false,
    destroyed: false,
    altitude,
    currentVelocity,
    nextVelocity: params.nextVelocity ?? currentVelocity,
    airborneState:
      params.airborneState ?? (altitude === 0 ? 'grounded' : 'airborne'),
    dogfightWith: params.dogfightWith,
    ...(params.spheroid ? { spheroid: true as const } : {}),
    ...(params.vstol ? { vstol: true as const } : {}),
    ...(params.stol ? { stol: true as const } : {}),
    ...(params.bombCapacity ? { bombCapacity: params.bombCapacity } : {}),
    ...(params.bayCapacity ? { bayCapacity: params.bayCapacity } : {}),
    ...((params.bombCapacity || params.bayCapacity) && params.bombStock
      ? { bombStock: params.bombStock }
      : {}),
    baseSafeThrust: params.safeThrust,
    baseMaxThrust: params.maxThrust,
  };
}
