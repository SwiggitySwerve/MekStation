/** The fatigue numbers, against MekHQ `Fatigue.java` and `Person.java`. */
import { rosterEntry } from '../../processors/__tests__/planBattleOutcome.scenarios';
import {
  effectiveFatigue,
  fatigueAfterBattle,
  fatigueLevel,
  fatigueTurnoverModifier,
} from '../fatigue';

it.each([
  [-2, 0],
  [0, 0],
  [8, 0],
  [9, 1],
  [12, 1],
  [13, 2],
  [16, 2],
  [17, 3],
  [30, 3],
])('effective fatigue %i adds %i to a turnover check', (effective, added) => {
  expect(fatigueTurnoverModifier(effective)).toBe(added);
});

it.each([
  [4, null],
  [5, 'tired'],
  [8, 'tired'],
  [9, 'fatigued'],
  [11, 'fatigued'],
  [12, 'exhausted'],
  [16, 'exhausted'],
  [17, 'critical'],
])('effective fatigue %i reads as %s', (effective, level) => {
  expect(fatigueLevel(effective)).toBe(level);
});

it.each([
  ['green', 10],
  ['regular', 10],
  ['veteran', 9],
  ['elite', 8],
] as const)('a %s person with 10 points feels %i', (experienceLevel, felt) => {
  const entry = rosterEntry('p', {
    fatigue: 10,
    experienceLevel: experienceLevel as never,
  });
  expect(effectiveFatigue(entry, null)).toBe(felt);
});

it.each([
  ['no trait', {}, 4],
  ['Glass Jaw', { glassJaw: true }, 8],
  ['Toughness', { toughness: true }, 2],
  ['both', { glassJaw: true, toughness: true }, 4],
])('a battle at rate 4 with %s adds %i', (_name, traits, added) => {
  expect(fatigueAfterBattle(rosterEntry('p', { traits }), 4, 0, false)).toBe(
    added,
  );
});

it('adds the rate per wound unscaled, at least 1 for the battle, up to 30', () => {
  const tough = rosterEntry('p', { traits: { toughness: true } });
  // Toughness halves the battle's 1 point, which still counts as 1; wounds do not scale.
  expect(fatigueAfterBattle(tough, 1, 2, false)).toBe(3);
  expect(fatigueAfterBattle(tough, 1, 2, true)).toBe(2);
  expect(
    fatigueAfterBattle(rosterEntry('p', { fatigue: 29 }), 5, 1, false),
  ).toBe(30);
});
