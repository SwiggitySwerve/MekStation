/**
 * Fall Mechanics
 * Implements BattleTech fall damage, fall direction,
 * prone state management, and pilot damage from falls.
 */

import type { IHitLocationEdgeSpend } from '@/types/gameplay/GameSessionAttackEvents';
import type { IFallDrop } from '@/types/gameplay/GameSessionStateTypes';

import { DEFAULT_PILOTING } from '@/constants/PilotConstants';
import {
  type CombatLocation,
  type Facing,
  FiringArc,
  type IGameUnit,
  type IUnitGameState,
} from '@/types/gameplay';
import { entryAt } from '@/utils/indexed';

import { usesCoreSeatbelt } from './coreRules';
import { scaleFallDamage } from './environmentalModifiers';
import {
  type D6Roller,
  determineHitLocation,
  type IHitLocationEdgeOptions,
  rollD6,
} from './hitLocation';
import { hasPilotingAptitude, rollSkillDice } from './naturalAptitude';

// =============================================================================
// Types
// =============================================================================

export interface IFallDamageCluster {
  readonly damage: number;
  readonly location: CombatLocation;
  /** The location roll came up 2: this group may also cause a through-armor critical. */
  readonly throughArmor: boolean;
  /** An Edge reroll of this group's location. */
  readonly edge?: IHitLocationEdgeSpend;
}

interface IFallOptions extends IFallDrop {
  readonly gravity?: number;
  /** Set when the fall direction is fixed instead of rolled. */
  readonly fallRoll?: number;
  readonly isTripod?: boolean;
  /** The falling unit's Edge, which can reroll a group's location. */
  readonly edge?: Omit<IHitLocationEdgeOptions, 'reroll'>;
}

export interface IFallResult {
  readonly totalDamage: number;
  readonly clusters: readonly IFallDamageCluster[];
  readonly fallDirection: FallDirection;
  readonly newFacing: Facing;
}

export type FallDirection = 'front' | 'right' | 'rear' | 'left';

// =============================================================================
// Fall Direction
// =============================================================================

/** The side a unit lands on, by its d6 roll. */
const FALL_DIRECTION_TABLE: Record<number, FallDirection> = {
  1: 'front',
  2: 'right',
  3: 'right',
  4: 'rear',
  5: 'left',
  6: 'left',
};

/**
 * Map fall direction to a firing arc for hit location table selection.
 */
export function fallDirectionToArc(direction: FallDirection): FiringArc {
  switch (direction) {
    case 'front':
      return FiringArc.Front;
    case 'right':
      return FiringArc.Right;
    case 'rear':
      return FiringArc.Rear;
    case 'left':
      return FiringArc.Left;
  }
}

/**
 * New facing after a fall: the unit turns clockwise by the fall roll less one
 * (MegaMek TWRulesPSR.java:92-94), so a side fall turns one or two hexsides.
 */
export function getNewFacingFromFall(
  currentFacing: Facing,
  fallRoll: number,
): Facing {
  return ((currentFacing + fallRoll - 1) % 6) as Facing;
}

// =============================================================================
// Fall Damage Calculation
// =============================================================================

/**
 * Damage from a fall onto land: a tenth of the unit's mass, rounded, for each
 * level fallen plus one (MegaMek 48fcb2f64 TWGameManager.java:24927).
 *
 * @param tonnage - Mech weight in tons
 * @param fallHeight - Height fallen (0 = standing fall, 1+ = elevation fall)
 */
export function calculateFallDamage(
  tonnage: number,
  fallHeight: number = 0,
): number {
  return Math.round(tonnage / 10) * (fallHeight + 1);
}

/**
 * The two parts of a fall's damage: hitting the ground or the water surface,
 * then hitting the bottom. A fall no higher than the water is deep does half
 * damage. A higher fall does half for the drop to the surface and half for the
 * water below it (TWRulesPSR.java:288-297). Gravity then scales and rounds
 * each part on its own (TWGameManager.java:25007-25008).
 */
export function fallDamageParts(
  tonnage: number,
  { height = 0, waterDepth = 0 }: IFallDrop = {},
  gravity: number = 1,
): { readonly surface: number; readonly bottom: number } {
  if (waterDepth <= 0) {
    return {
      surface: scaleFallDamage(calculateFallDamage(tonnage, height), gravity),
      bottom: 0,
    };
  }
  const halved = (levels: number): number =>
    scaleFallDamage(
      Math.floor(calculateFallDamage(tonnage, levels) / 2),
      gravity,
    );
  return waterDepth >= height
    ? { surface: 0, bottom: halved(height) }
    : { surface: halved(height - waterDepth), bottom: halved(waterDepth) };
}

/**
 * Split total damage into 5-point clusters.
 * Each cluster is applied to a separate hit location.
 *
 * Example: 18 damage = [5, 5, 5, 3]
 */
export function splitIntoClusters(totalDamage: number): readonly number[] {
  const clusters: number[] = [];
  let remaining = totalDamage;

  while (remaining > 0) {
    const clusterSize = Math.min(5, remaining);
    clusters.push(clusterSize);
    remaining -= clusterSize;
  }

  return clusters;
}

// =============================================================================
// Full Fall Resolution
// =============================================================================

/**
 * Roll a fall: one d6 for the side the unit lands on (unless it is fixed),
 * then 2d6 on that side's hit table for each 5-point group. The surface damage
 * and the damage from the bottom are grouped separately
 * (TWGameManager.java:24785-25174). Changes no state: `unitFallEvents` applies
 * the result.
 */
export function resolveFall(
  tonnage: number,
  currentFacing: Facing,
  diceRoller?: D6Roller,
  options: IFallOptions = {},
): IFallResult {
  const fallRoll = options.fallRoll ?? rollD6(diceRoller);
  const fallDirection = entryAt(FALL_DIRECTION_TABLE, fallRoll);
  const arc = fallDirectionToArc(fallDirection);
  const { surface, bottom } = fallDamageParts(
    tonnage,
    options,
    options.gravity,
  );
  let edgePointsRemaining = options.edge?.edgePointsRemaining;
  const clusters = [
    ...splitIntoClusters(surface),
    ...splitIntoClusters(bottom),
  ].map((damage): IFallDamageCluster => {
    const hit = determineHitLocation(arc, diceRoller, {
      isTripod: options.isTripod,
      edge: options.edge && { ...options.edge, edgePointsRemaining },
    });
    edgePointsRemaining = hit.edgePointsRemaining ?? edgePointsRemaining;
    return {
      damage,
      location: hit.location,
      throughArmor: hit.roll.total === 2,
      ...(hit.edgeTrigger !== undefined
        ? {
            edge: {
              edgeTrigger: hit.edgeTrigger,
              edgePointsRemaining: hit.edgePointsRemaining,
              edgeSupersededLocation: hit.supersededLocation,
            },
          }
        : {}),
    };
  });

  return {
    totalDamage: surface + bottom,
    clusters,
    fallDirection,
    newFacing: getNewFacingFromFall(currentFacing, fallRoll),
  };
}

// =============================================================================
// Pilot Damage
// =============================================================================

/** Implants that keep a fall from hurting the pilot (TWGameManager.java:25179-25181). */
const FALL_PILOT_DAMAGE_IMMUNITY_IDS = [
  'dermal_armor',
  'dermal_camo_armor',
  'tsm_implant',
];

interface IFallPilotDamageAvoidanceResult {
  readonly targetNumber: number;
  readonly roll: number;
  readonly dice: readonly number[];
  readonly passed: boolean;
  readonly pilotDamage: number;
}

/** What the Core seatbelt check reads instead of the failed roll's target. */
interface ICoreSeatbelt {
  readonly piloting: number;
  readonly shutdown: boolean;
}

/**
 * The seatbelt facts of a falling unit when the battle plays the Core check,
 * else undefined. `roster` supplies the skill a unit's state does not carry.
 */
export function coreSeatbeltFor(
  optionalRules: readonly string[] | undefined,
  unit: IUnitGameState,
  roster?: readonly IGameUnit[],
): ICoreSeatbelt | undefined {
  if (!usesCoreSeatbelt(optionalRules)) return undefined;
  return {
    piloting:
      unit.piloting ??
      roster?.find(({ id }) => id === unit.id)?.piloting ??
      DEFAULT_PILOTING,
    shutdown: unit.shutdown === true,
  };
}

/**
 * The pilot's roll to avoid a wound in a fall. The target is the piloting
 * target the unit just failed, without any automatic failure, plus one for
 * each level fallen after the first (TWGameManager.java:25176-25275 and
 * TWRulesPilot.java:122). An unconscious pilot is always hurt, with no roll.
 *
 * With `core` (a house rule) the target is the piloting skill plus every level
 * fallen, and damage to the unit adds nothing. A shut down unit is immobile, so
 * its pilot is hurt with no roll (CoreRulesPilot.java:218-242,
 * RulesPilot.java:245, Entity.java:2532-2533).
 */
export function resolveFallPilotDamageAvoidance(
  pilotingTarget: number,
  fallHeight: number,
  diceRoller: D6Roller,
  pilotAbilities: readonly string[] = [],
  pilotConscious: boolean = true,
  core?: ICoreSeatbelt,
): IFallPilotDamageAvoidanceResult {
  const targetNumber = core
    ? core.piloting + Math.max(0, fallHeight)
    : pilotingTarget + Math.max(0, fallHeight - 1);
  const immune = FALL_PILOT_DAMAGE_IMMUNITY_IDS.some((id) =>
    pilotAbilities.includes(id),
  );
  if (immune || !pilotConscious || core?.shutdown) {
    return {
      targetNumber,
      roll: immune ? Infinity : 0,
      dice: [],
      passed: immune,
      pilotDamage: immune ? 0 : 1,
    };
  }

  const roll = rollSkillDice(diceRoller, hasPilotingAptitude(pilotAbilities));
  const passed = roll.total >= targetNumber;
  return {
    targetNumber,
    roll: roll.total,
    dice: roll.dice,
    passed,
    pilotDamage: passed ? 0 : 1,
  };
}
