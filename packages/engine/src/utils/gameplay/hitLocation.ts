/**
 * Hit Location Module
 * Implements BattleTech hit location tables and damage location determination.
 */

import type {
  CombatLocation,
  IDiceRoll,
  IHitLocationResult,
} from '@/types/gameplay';
import type { IHitLocationEdgeSpend } from '@/types/gameplay/GameSessionAttackEvents';

import { FiringArc } from '@/types/gameplay';
import {
  isMekAimedLocation,
  type AimedLocation,
  type MekAimedLocation,
} from '@/types/gameplay/CombatLocationTypes';
export { type D6Roller, defaultD6Roller, rollD6, roll2d6 } from './diceTypes';
import { entryAt, itemAt } from '@/utils/indexed';

import { type D6Roller, defaultD6Roller, rollD6, roll2d6 } from './diceTypes';
import {
  createEdgeState,
  resolveEdgeBattleMechTrigger,
  type EdgeBattleMechTriggerType,
} from './spaModifiers/edgeTriggers';

// =============================================================================
// Hit Location Tables
// =============================================================================

/**
 * Front arc hit location table (standard biped mech).
 * Based on 2d6 roll.
 */
export const FRONT_HIT_LOCATION_TABLE: Readonly<
  Record<number, CombatLocation>
> = {
  2: 'center_torso', // Critical hit trigger
  3: 'right_arm',
  4: 'right_arm',
  5: 'right_leg',
  6: 'right_torso',
  7: 'center_torso',
  8: 'left_torso',
  9: 'left_leg',
  10: 'left_arm',
  11: 'left_arm',
  12: 'head',
};

/**
 * Left side arc hit location table.
 */
export const LEFT_HIT_LOCATION_TABLE: Readonly<Record<number, CombatLocation>> =
  {
    2: 'left_torso', // Critical hit trigger
    3: 'left_leg',
    4: 'left_arm',
    5: 'left_arm',
    6: 'left_leg',
    7: 'left_torso',
    8: 'center_torso',
    9: 'right_torso',
    10: 'right_arm',
    11: 'right_leg',
    12: 'head',
  };

/**
 * Right side arc hit location table.
 */
export const RIGHT_HIT_LOCATION_TABLE: Readonly<
  Record<number, CombatLocation>
> = {
  2: 'right_torso', // Critical hit trigger
  3: 'right_leg',
  4: 'right_arm',
  5: 'right_arm',
  6: 'right_leg',
  7: 'right_torso',
  8: 'center_torso',
  9: 'left_torso',
  10: 'left_arm',
  11: 'left_leg',
  12: 'head',
};

/**
 * Rear arc hit location table.
 * Uses rear armor values for torso locations.
 */
export const REAR_HIT_LOCATION_TABLE: Readonly<Record<number, CombatLocation>> =
  {
    2: 'center_torso_rear', // Critical hit trigger
    3: 'right_arm',
    4: 'right_arm',
    5: 'right_leg',
    6: 'right_torso_rear',
    7: 'center_torso_rear',
    8: 'left_torso_rear',
    9: 'left_leg',
    10: 'left_arm',
    11: 'left_arm',
    12: 'head',
  };

/**
 * Get the appropriate hit location table for a firing arc.
 */
export function getHitLocationTable(
  arc: FiringArc,
): Readonly<Record<number, CombatLocation>> {
  switch (arc) {
    case FiringArc.Front:
      return FRONT_HIT_LOCATION_TABLE;
    case FiringArc.Left:
      return LEFT_HIT_LOCATION_TABLE;
    case FiringArc.Right:
      return RIGHT_HIT_LOCATION_TABLE;
    case FiringArc.Rear:
      return REAR_HIT_LOCATION_TABLE;
    default:
      return FRONT_HIT_LOCATION_TABLE;
  }
}

// =============================================================================
// Dice Rolling (re-exported from diceTypes.ts — single source of truth)
// =============================================================================

/**
 * Create a dice roll result from a predetermined value (for testing/replays).
 */
export function createDiceRoll(die1: number, die2: number): IDiceRoll {
  const total = die1 + die2;
  return {
    dice: [die1, die2],
    total,
    isSnakeEyes: total === 2,
    isBoxcars: total === 12,
  };
}

// =============================================================================
// Hit Location Determination
// =============================================================================

/**
 * Resolve which leg a tripod BattleMech takes a leg hit on from a 1d6 roll
 * and incoming firing arc.
 *
 * MegaMek 48fcb2f64 `TripodMek.java:432-440` (front), `461-468` (left: d6+1),
 * `497-504` (right: d6-1), `567-574` (rear), `685-718` (kick).
 */
function resolveTripodLegHitFromRoll(
  arc: FiringArc,
  d6Roll: number,
): 'right_leg' | 'center_leg' | 'left_leg' {
  const modifier =
    arc === FiringArc.Left ? 1 : arc === FiringArc.Right ? -1 : 0;
  const legRoll = d6Roll + modifier;
  if (legRoll <= 2) return 'right_leg';
  if (legRoll <= 4) return 'center_leg';
  return 'left_leg';
}

/**
 * Determine hit location from a firing arc.
 * Uses 2d6 on the appropriate hit location table.
 */
export function determineHitLocation(
  arc: FiringArc,
  diceRoller: D6Roller = defaultD6Roller,
  options: IHitLocationOptions = {},
): IHitLocationResult {
  const roll = roll2d6(diceRoller);
  const optionsWithDice: IHitLocationOptions = {
    ...options,
    ...(options.isTripod && options.tripodLegRoll === undefined
      ? { tripodLegRoll: diceRoller }
      : {}),
    ...(options.edge && !options.edge.reroll
      ? {
          edge: {
            ...options.edge,
            reroll: () => roll2d6(diceRoller),
          },
        }
      : {}),
    ...(options.aimed && !options.aimed.roll
      ? { aimed: { ...options.aimed, roll: () => roll2d6(diceRoller) } }
      : {}),
  };
  return determineHitLocationFromRoll(arc, roll, optionsWithDice);
}

/**
 * Options for hit location determination modifiers.
 */
export interface IHitLocationOptions {
  readonly hullDown?: boolean;
  readonly edge?: IHitLocationEdgeOptions;
  /** Target is a Tripod BattleMech (MegaMek 48fcb2f64 `TripodMek.java:396-591`). */
  readonly isTripod?: boolean;
  /** Optional deterministic 1d6 value or roller for the tripod leg-selection roll. */
  readonly tripodLegRoll?: number | D6Roller;
  /**
   * An aimed shot: the first roll decides whether the aim holds. `roll` makes
   * the ordinary location roll when it does not.
   */
  readonly aimed?: {
    readonly location: AimedLocation;
    readonly roll?: () => IDiceRoll;
  };
}

export interface IHitLocationEdgeOptions {
  readonly edgePointsRemaining?: number;
  readonly pilotAbilities?: readonly string[];
  readonly turn?: number;
  readonly unitId?: string;
  readonly reroll?: () => IDiceRoll;
}

/**
 * Determine hit location from a specific roll (for testing/replays).
 * When the target is hull-down and the arc is Front, leg hits are redirected to center_torso.
 */
export function determineHitLocationFromRoll(
  arc: FiringArc,
  roll: IDiceRoll,
  options: IHitLocationOptions = {},
): IHitLocationResult {
  const result = buildHitLocationResult(arc, roll, options);
  return applyHitLocationEdgeReroll(result, options);
}

/** An aim holds on a first roll of 6 to 8 (TWRulesTarget.java:78-86). */
export function aimHolds(rollTotal: number): boolean {
  return rollTotal >= 6 && rollTotal <= 8;
}

type D6Table = readonly [
  CombatLocation,
  CombatLocation,
  CombatLocation,
  CombatLocation,
  CombatLocation,
  CombatLocation,
];

/** Called High, one die, whatever the side (Mek.java:3060-3090). */
const ABOVE_TABLE: D6Table = [
  'left_arm',
  'left_torso',
  'center_torso',
  'right_torso',
  'right_arm',
  'head',
];

/** Called Low, one die (Mek.java:3092-3118). */
const BELOW_TABLE: D6Table = [
  'left_leg',
  'left_leg',
  'left_torso',
  'right_torso',
  'right_leg',
  'right_leg',
];

/** A tripod's legs share one more die (TripodMek.java:792-825). */
function belowLocation(die: number, d6: D6Roller, isTripod?: boolean) {
  const location = itemAt(BELOW_TABLE, die - 1);
  if (!isTripod || !isLegLocation(location)) return location;
  const leg = rollD6(d6);
  return leg <= 2 ? 'right_leg' : leg <= 4 ? 'center_leg' : 'left_leg';
}

/**
 * The location of a shot called High or Low: one die on its own table, with a
 * rear torso from behind and no through-armor critical. Edge may roll a head
 * hit again, once.
 */
export function determineCalledHitLocation(
  called: 'high' | 'low',
  arc: FiringArc,
  d6: D6Roller,
  options: Pick<IHitLocationOptions, 'isTripod' | 'edge'> = {},
): IHitLocationResult {
  const roll = (): IHitLocationResult => {
    const die = rollD6(d6);
    const location = aimedHitLocation(
      (called === 'high'
        ? itemAt(ABOVE_TABLE, die - 1)
        : belowLocation(die, d6, options.isTripod)) as MekAimedLocation,
      arc,
    );
    return {
      roll: {
        dice: [die],
        total: die,
        isSnakeEyes: false,
        isBoxcars: false,
      },
      arc,
      location,
      isCritical: isCriticalLocation(location),
    };
  };
  const first = roll();
  let again: IHitLocationResult | undefined;
  const { location, edge } = rerollHeadHitWithEdge(
    first.location,
    () => (again = roll()).location,
    options.edge ?? {},
  );
  return again && edge
    ? {
        ...again,
        location,
        edgeReroll: true,
        edgeSuperseded: true,
        edgeTrigger: edge.edgeTrigger,
        edgePointsRemaining: edge.edgePointsRemaining,
        supersededRoll: first.roll,
        supersededLocation: first.location,
      }
    : first;
}

/** From behind, an aimed torso is hit in its rear armor (Mek.java:2787-2795). */
function aimedHitLocation(
  location: MekAimedLocation,
  arc: FiringArc,
): CombatLocation {
  if (arc !== FiringArc.Rear) return location;
  switch (location) {
    case 'center_torso':
      return 'center_torso_rear';
    case 'left_torso':
      return 'left_torso_rear';
    case 'right_torso':
      return 'right_torso_rear';
    default:
      return location;
  }
}

/** A first roll of 6 to 8 hits the location aimed at. An aim that holds makes
 * no location roll, so a roll of 2 has no meaning for it (Mek.java:2787-2795).
 */
function buildHitLocationResult(
  arc: FiringArc,
  firstRoll: IDiceRoll,
  options: IHitLocationOptions,
): IHitLocationResult {
  const { aimed } = options;
  if (
    aimed &&
    aimHolds(firstRoll.total) &&
    isMekAimedLocation(aimed.location)
  ) {
    const aimedAt = aimedHitLocation(aimed.location, arc);
    return {
      roll: firstRoll,
      arc,
      location: aimedAt,
      isCritical: isCriticalLocation(aimedAt),
    };
  }
  const roll = aimed?.roll?.() ?? firstRoll;
  const table = getHitLocationTable(arc);
  let location = entryAt(table, roll.total);

  if (options.hullDown && arc === FiringArc.Front && isLegLocation(location)) {
    location = 'center_torso';
  } else if (options.isTripod && isLegLocation(location)) {
    const legDie =
      typeof options.tripodLegRoll === 'number'
        ? options.tripodLegRoll
        : rollD6(options.tripodLegRoll ?? defaultD6Roller);
    location = resolveTripodLegHitFromRoll(arc, legDie);
  }

  return {
    roll,
    arc,
    location,
    isCritical: isCriticalLocation(location) || roll.total === 2,
  };
}

function edgeTriggerForHitLocation(
  result: IHitLocationResult,
): EdgeBattleMechTriggerType | undefined {
  if (result.location === 'head') {
    return 'edge_when_headhit';
  }
  if (result.roll.total === 2) {
    return 'edge_when_tac';
  }
  return undefined;
}

function applyHitLocationEdgeReroll(
  result: IHitLocationResult,
  options: IHitLocationOptions,
): IHitLocationResult {
  const trigger = edgeTriggerForHitLocation(result);
  const edge = options.edge;
  if (!trigger || !edge?.reroll) {
    return result;
  }

  const edgePointsRemaining = edge.edgePointsRemaining ?? 0;
  const edgeResolution = resolveEdgeBattleMechTrigger({
    trigger,
    edgeState:
      edgePointsRemaining > 0
        ? createEdgeState(edgePointsRemaining)
        : undefined,
    pilotAbilities: edge.pilotAbilities ?? [],
    shouldTrigger: true,
    turn: edge.turn ?? 0,
    unitId: edge.unitId ?? 'unknown-unit',
    description:
      trigger === 'edge_when_headhit'
        ? 'BattleMech head-hit location reroll'
        : 'BattleMech TAC hit-location reroll',
  });

  if (!edgeResolution.used) {
    return result;
  }

  const reroll = edge.reroll();
  const replacement = buildHitLocationResult(result.arc, reroll, options);
  return {
    ...replacement,
    edgeReroll: true,
    edgeSuperseded: true,
    edgeTrigger: trigger,
    edgePointsRemaining: edgeResolution.edgePointsRemaining,
    supersededRoll: result.roll,
    supersededLocation: result.location,
  };
}

/**
 * A melee hit on the head is rolled again once with `edge_when_headhit`
 * (Mek.java:2768-2776). Melee makes no through-armor critical here, so a roll
 * of 2 spends nothing.
 */
export function rerollHeadHitWithEdge(
  location: CombatLocation,
  reroll: () => CombatLocation,
  edge: Omit<IHitLocationEdgeOptions, 'reroll'>,
): {
  readonly location: CombatLocation;
  readonly edge?: IHitLocationEdgeSpend;
} {
  const points = edge.edgePointsRemaining ?? 0;
  const resolution = resolveEdgeBattleMechTrigger({
    trigger: 'edge_when_headhit',
    edgeState: points > 0 ? createEdgeState(points) : undefined,
    pilotAbilities: edge.pilotAbilities ?? [],
    shouldTrigger: location === 'head',
    turn: edge.turn ?? 0,
    unitId: edge.unitId ?? 'unknown-unit',
    description: 'BattleMech head-hit location reroll',
  });
  if (!resolution.used) return { location };
  return {
    location: reroll(),
    edge: {
      edgeTrigger: resolution.trigger,
      edgePointsRemaining: resolution.edgePointsRemaining,
      edgeSupersededLocation: location,
    },
  };
}

/**
 * Check if a combat location is a leg.
 * MegaMek 48fcb2f64 `TripodMek.java:101-103` includes `LOC_CENTER_LEG`.
 */
export function isLegLocation(location: string): boolean {
  return (
    location === 'left_leg' ||
    location === 'right_leg' ||
    location === 'center_leg'
  );
}

/**
 * Check if a location is inherently critical (head, CT).
 */
export function isCriticalLocation(location: CombatLocation): boolean {
  return (
    location === 'head' ||
    location === 'center_torso' ||
    location === 'center_torso_rear'
  );
}

/**
 * Check if a location is a head hit.
 */
export function isHeadHit(location: CombatLocation): boolean {
  return location === 'head';
}

/**
 * Check if a location uses rear armor.
 */
export function usesRearArmor(location: CombatLocation): boolean {
  return (
    location === 'center_torso_rear' ||
    location === 'left_torso_rear' ||
    location === 'right_torso_rear'
  );
}

// =============================================================================
// Punch and Kick Tables (Physical Attacks)
// =============================================================================

/**
 * Punch hit location table (1d6).
 */
export const PUNCH_HIT_LOCATION_TABLE: Readonly<
  Record<number, CombatLocation>
> = {
  1: 'left_arm',
  2: 'left_torso',
  3: 'center_torso',
  4: 'right_torso',
  5: 'right_arm',
  6: 'head',
};

/**
 * Kick hit location table (1d6).
 */
export const KICK_HIT_LOCATION_TABLE: Readonly<Record<number, CombatLocation>> =
  {
    1: 'right_leg',
    2: 'right_leg',
    3: 'right_leg',
    4: 'left_leg',
    5: 'left_leg',
    6: 'left_leg',
  };

/**
 * Determine punch hit location.
 */
export function determinePunchLocation(
  diceRoller: D6Roller = defaultD6Roller,
): {
  roll: number;
  location: CombatLocation;
} {
  const roll = rollD6(diceRoller);
  return {
    roll,
    location: entryAt(PUNCH_HIT_LOCATION_TABLE, roll),
  };
}

export interface IPhysicalHitLocationOptions {
  readonly arc?: FiringArc;
  readonly isTripod?: boolean;
  readonly isQuad?: boolean;
}

/** MegaMek 48fcb2f64 Mek.java:2990-3012, QuadMek.java:570-578,
 * TripodMek.java:685-718. A quad's front legs occupy its arm locations.
 */
export function resolveKickHitFromRoll(
  roll: number,
  options?: IPhysicalHitLocationOptions,
): CombatLocation {
  const arc = options?.arc ?? FiringArc.Front;
  if (options?.isTripod) return resolveTripodLegHitFromRoll(arc, roll);
  if (options?.isQuad) {
    switch (arc) {
      case FiringArc.Front:
        return roll <= 3 ? 'left_arm' : 'right_arm';
      case FiringArc.Rear:
        return roll <= 3 ? 'left_leg' : 'right_leg';
      case FiringArc.Left:
        return roll <= 3 ? 'left_leg' : 'left_arm';
      case FiringArc.Right:
        return roll <= 3 ? 'right_arm' : 'right_leg';
    }
  }
  if (arc === FiringArc.Left) return 'left_leg';
  if (arc === FiringArc.Right) return 'right_leg';
  return entryAt(KICK_HIT_LOCATION_TABLE, roll);
}

/** Determine kick hit location. */
export function determineKickLocation(
  diceRoller: D6Roller = defaultD6Roller,
  options?: IPhysicalHitLocationOptions,
): {
  roll: number;
  location: CombatLocation;
} {
  const roll = rollD6(diceRoller);
  return {
    roll,
    location: resolveKickHitFromRoll(roll, options),
  };
}

// =============================================================================
// Cluster Damage Distribution
// =============================================================================

/**
 * Distribute cluster weapon hits across locations.
 * Each hit gets its own hit location roll.
 */
export function distributeClusterHits(
  arc: FiringArc,
  numberOfHits: number,
  damagePerHit: number,
  diceRoller: D6Roller = defaultD6Roller,
  options?: IHitLocationOptions,
): { location: CombatLocation; damage: number; roll: IDiceRoll }[] {
  const results: {
    location: CombatLocation;
    damage: number;
    roll: IDiceRoll;
  }[] = [];

  for (let i = 0; i < numberOfHits; i++) {
    const hitResult = determineHitLocation(arc, diceRoller, options);
    results.push({
      location: hitResult.location,
      damage: damagePerHit,
      roll: hitResult.roll,
    });
  }

  return results;
}

/**
 * Group cluster hits by location for damage application.
 */
export function groupHitsByLocation(
  hits: readonly { location: CombatLocation; damage: number }[],
): Map<CombatLocation, number> {
  const grouped = new Map<CombatLocation, number>();

  for (const hit of hits) {
    const current = grouped.get(hit.location) ?? 0;
    grouped.set(hit.location, current + hit.damage);
  }

  return grouped;
}

// =============================================================================
// Utility Functions
// =============================================================================

/**
 * Get display name for a combat location.
 */
export function getLocationDisplayName(location: CombatLocation): string {
  const names: Record<CombatLocation, string> = {
    head: 'Head',
    center_torso: 'Center Torso',
    center_torso_rear: 'Center Torso (Rear)',
    left_torso: 'Left Torso',
    left_torso_rear: 'Left Torso (Rear)',
    right_torso: 'Right Torso',
    right_torso_rear: 'Right Torso (Rear)',
    left_arm: 'Left Arm',
    right_arm: 'Right Arm',
    left_leg: 'Left Leg',
    right_leg: 'Right Leg',
    center_leg: 'Center Leg',
  };
  return names[location];
}

/**
 * Get all standard mech locations (excluding rear).
 */
export function getStandardLocations(): readonly CombatLocation[] {
  return [
    'head',
    'center_torso',
    'left_torso',
    'right_torso',
    'left_arm',
    'right_arm',
    'left_leg',
    'right_leg',
  ];
}

/**
 * Get all mech locations including rear.
 */
export function getAllLocations(): readonly CombatLocation[] {
  return [
    'head',
    'center_torso',
    'center_torso_rear',
    'left_torso',
    'left_torso_rear',
    'right_torso',
    'right_torso_rear',
    'left_arm',
    'right_arm',
    'left_leg',
    'right_leg',
  ];
}
