/**
 * Dice Types Module
 * Single source of truth for all dice roller types and basic dice functions.
 *
 * Two roller types serve different purposes:
 * - D6Roller: Returns a single d6 value (used by hitLocation, criticalHits, ammo, physicalAttacks, fallMechanics, pilotingSkillRolls)
 * - DiceRoller: Returns a full 2d6 roll result object with snake eyes/boxcars detection (used by gameSession, specialWeapons)
 */

import type { IDiceRoll } from '@/types/gameplay';

import { itemAt } from '@/utils/indexed';

// =============================================================================
// Dice Roller Types
// =============================================================================

/**
 * Simple d6 roller function type.
 * Returns a single die value (1-6).
 */
export type D6Roller = () => number;

/**
 * Full 2d6 dice roller function type.
 * Returns complete roll result with individual dice, total, and special roll detection.
 */
export type DiceRoller = (() => IDiceRoll) & {
  /** Present on engine rollers. A single die must not consume a second draw. */
  readonly d6?: D6Roller;
};

/** Keep the underlying source available for mixed 2d6 and 1d6 sequences. */
export function diceRollerFromD6(d6: D6Roller): DiceRoller {
  return Object.assign(() => roll2d6(d6), { d6 });
}

/** Single dice from a 2d6 roller: its own source, or the first of each pair. */
export function d6RollerFromDice(diceRoller: DiceRoller): D6Roller {
  return diceRoller.d6 ?? (() => itemAt(diceRoller().dice, 0));
}

// =============================================================================
// Dice Rolling Functions
// =============================================================================

export const defaultD6Roller: D6Roller = () =>
  Math.floor(Math.random() * 6) + 1;

/**
 * Roll a single d6. Accepts an optional injectable roller for deterministic testing.
 */
export function rollD6(diceRoller: D6Roller = defaultD6Roller): number {
  return diceRoller();
}

/**
 * Roll 2d6 and return detailed result. Accepts an optional injectable roller.
 */
export function roll2d6(diceRoller: D6Roller = defaultD6Roller): IDiceRoll {
  const die1 = rollD6(diceRoller);
  const die2 = rollD6(diceRoller);
  const total = die1 + die2;

  return {
    dice: [die1, die2],
    total,
    isSnakeEyes: total === 2,
    isBoxcars: total === 12,
  };
}

/** The two dice of a 2d6 roll, in the order drawn, as a new pair. */
export function dicePair(roll: IDiceRoll): [number, number] {
  return [itemAt(roll.dice, 0), itemAt(roll.dice, 1)];
}
