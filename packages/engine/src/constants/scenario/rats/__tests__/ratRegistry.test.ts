/** Which factions an era offers, what they are called, and what a save names. */
import { Era } from '@/types/temporal/Era';

import { factionForceEntries, loadFactionForces } from '../factionForces';
import {
  ENEMY_ERA_OPTIONS,
  enemyFactionName,
  enemyFactionsForEra,
  enemyTableYear,
  resolveEnemyChoice,
} from '../ratRegistry';

beforeAll(loadFactionForces);

it('has units for every faction it offers in every era', () => {
  const empty = ENEMY_ERA_OPTIONS.flatMap(({ value: era }) =>
    enemyFactionsForEra(era).flatMap(({ value }) =>
      factionForceEntries(value, enemyTableYear(value, era)).length > 0
        ? []
        : [`${value} in ${era}`],
    ),
  );
  expect(ENEMY_ERA_OPTIONS[0]?.value).toBe(Era.STAR_LEAGUE);
  expect(empty).toEqual([]);
});

it('names a faction as it is called in the era', () => {
  expect(enemyFactionName('CS', Era.RENAISSANCE)).toBe('ComStar');
  expect(enemyFactionName('LA', Era.CLAN_INVASION)).toBe('Lyran Alliance');
  expect(enemyFactionName('LA', Era.DARK_AGE)).toBe('Lyran Commonwealth');
  // The Star League is gone between 2780 and 3058.
  expect(
    enemyFactionsForEra(Era.RENAISSANCE).map((o) => o.value),
  ).not.toContain('SL');
  expect(enemyTableYear('SL', Era.CLAN_INVASION)).toBe(3061);
  expect(enemyTableYear('CSJ', Era.CLAN_INVASION)).toBe(3060);
});

it.each([
  [{ faction: 'LC' }, { faction: 'LA', era: Era.RENAISSANCE }],
  [
    { faction: 'CW', era: Era.CLAN_INVASION },
    { faction: 'CW', era: Era.CLAN_INVASION },
  ],
  [
    { faction: 'WOB', era: Era.RENAISSANCE },
    { faction: 'PIR', era: Era.RENAISSANCE },
  ],
  [
    { faction: 'DC', era: Era.AGE_OF_WAR },
    { faction: 'DC', era: Era.RENAISSANCE },
  ],
])('reads the saved choice %o', (saved, read) => {
  expect(resolveEnemyChoice(saved)).toEqual(read);
});
