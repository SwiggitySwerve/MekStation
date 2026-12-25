import type {
  GameSide,
  IGameState,
  ISideInitiativeRoll,
} from '@/types/gameplay';

import { itemAt } from '@/utils/indexed';

import { sidesStanding } from './battleSides';
import { type D6Roller, defaultD6Roller } from './diceTypes';
import {
  calculateSideInitiativeModifier,
  hasSideTacticalGeniusInitiativeReroll,
  sideInitiativeAptitude,
} from './initiativeModifiers';

/** Ends the rerolls when a roller can only tie (TurnOrdered.java:411). */
export const MAX_TIE_REROLLS = 100;

export function roll2d6(diceRoller: D6Roller = defaultD6Roller): number {
  return diceRoller() + diceRoller();
}

/**
 * Every roll of a side, ties and rerolls too, uses its commander's aptitude
 * (MegaMek 48fcb2f64a1b InitiativeRoll.java:153-171).
 */
export function rollSideInitiative(
  state: IGameState,
  side: GameSide,
  diceRoller: D6Roller,
): number {
  const aptitude = sideInitiativeAptitude(state, side);
  if (!aptitude) return roll2d6(diceRoller);
  const dice = [diceRoller(), diceRoller(), diceRoller()];
  const left = aptitude === 'best' ? Math.min(...dice) : Math.max(...dice);
  return dice.reduce((sum, die) => sum + die, -left);
}

interface ISideRolls extends ISideInitiativeRoll {
  readonly rolls: number[];
}

/**
 * Two sides compare roll by roll, so a tie roll only decides between the
 * sides that tied (MegaMek 48fcb2f64 InitiativeRoll.java:211-221).
 */
function compareRolls(a: ISideRolls, b: ISideRolls): number {
  const shared = Math.min(a.rolls.length, b.rolls.length);
  for (let i = 0; i < shared; i++) {
    const lead =
      itemAt(a.rolls, i) + a.modifier - (itemAt(b.rolls, i) + b.modifier);
    if (lead !== 0) return lead;
  }
  return 0;
}

/** Tied sides roll again among themselves (TurnOrdered.java:512-547). */
function breakTies(
  state: IGameState,
  sides: readonly ISideRolls[],
  diceRoller: D6Roller,
  depth = 0,
): void {
  const settled = new Set<ISideRolls>();
  for (const side of sides) {
    if (settled.has(side)) continue;
    const tied = sides.filter((other) => compareRolls(side, other) === 0);
    if (tied.length < 2) continue;
    for (const each of tied) settled.add(each);
    if (depth >= MAX_TIE_REROLLS) continue;
    for (const each of tied)
      each.rolls.push(rollSideInitiative(state, each.side, diceRoller));
    breakTies(state, tied, diceRoller, depth + 1);
  }
}

/**
 * Initiative with more than two sides: every side with a unit on the field
 * rolls, and the lowest roll acts first (TurnOrdered.java:580). Nobody
 * chooses the order. A side that is not ahead and has Tactical Genius replaces
 * its latest roll once a turn, the lowest side first (Game.java:813).
 */
export function rollFreeForAllInitiative(
  state: IGameState,
  diceRoller: D6Roller,
): {
  /** First to act first; the last one won. */
  readonly order: readonly GameSide[];
  readonly sideRolls: readonly ISideInitiativeRoll[];
} {
  const sides = sidesStanding(state).map(
    (side): ISideRolls => ({
      side,
      rolls: [rollSideInitiative(state, side, diceRoller)],
      modifier: calculateSideInitiativeModifier(state, side),
    }),
  );
  breakTies(state, sides, diceRoller);

  const used = new Set<GameSide>();
  for (;;) {
    const order = [...sides].sort(compareRolls);
    const genius = order
      .slice(0, -1)
      .find(
        ({ side }) =>
          !used.has(side) && hasSideTacticalGeniusInitiativeReroll(state, side),
      );
    if (!genius)
      return { order: order.map(({ side }) => side), sideRolls: sides };
    used.add(genius.side);
    genius.rolls[genius.rolls.length - 1] = rollSideInitiative(
      state,
      genius.side,
      diceRoller,
    );
    breakTies(state, sides, diceRoller);
  }
}
