/**
 * Natural Aptitude: three dice, keep the best two (Crew.java:1674-1701). The
 * gunnery ability is for weapon attacks, the piloting one for piloting rolls
 * and physical attacks.
 */
import type { IDiceRoll } from '@/types/gameplay';

import { itemAt } from '@/utils/indexed';

import {
  d6RollerFromDice,
  roll2d6,
  type D6Roller,
  type DiceRoller,
} from './diceTypes';
import { hasSPA } from './spaModifiers/canonicalize';

export function hasGunneryAptitude(abilities: readonly string[] = []): boolean {
  return hasSPA(abilities, 'aptitude_gunnery');
}

export function hasPilotingAptitude(
  abilities: readonly string[] = [],
): boolean {
  return hasSPA(abilities, 'aptitude_piloting');
}

/** The attacks that roll two plain dice whatever the pilot. */
const PLAIN_DICE_ATTACKS: ReadonlySet<string> = new Set([
  'charge',
  'dfa',
  'push',
  'thrash',
  'brush-off',
  'find-club',
]);

/** Physical attacks rolled on the piloting skill (TWGameManager.java:29572). */
export function hasPhysicalAptitude(
  attackType: string,
  abilities?: readonly string[],
): boolean {
  return !PLAIN_DICE_ATTACKS.has(attackType) && hasPilotingAptitude(abilities);
}

/** Two single dice, or the best two of three, in the order drawn. */
export function rollSkillDice(d6: D6Roller, aptitude: boolean): IDiceRoll {
  if (!aptitude) return roll2d6(d6);
  const drawn = [d6(), d6(), d6()];
  drawn.splice(drawn.indexOf(Math.min(...drawn)), 1);
  let next = 0;
  return roll2d6(() => itemAt(drawn, next++));
}

/** The same from a 2d6 roller; without the ability it is one plain roll. */
export function rollSkillCheck(
  diceRoller: DiceRoller,
  aptitude: boolean,
): IDiceRoll {
  return aptitude
    ? rollSkillDice(d6RollerFromDice(diceRoller), true)
    : diceRoller();
}

/** Chance that the best two of three dice reach `target` (Compute.java:3601). */
export function bestTwoOfThreeProbability(target: number): number {
  let reached = 0;
  for (let roll = 0; roll < 216; roll++) {
    const dice: [number, number, number] = [
      roll % 6,
      Math.floor(roll / 6) % 6,
      Math.floor(roll / 36),
    ];
    const best = dice[0] + dice[1] + dice[2] - Math.min(...dice) + 2;
    if (best >= target) reached++;
  }
  return reached / 216;
}
