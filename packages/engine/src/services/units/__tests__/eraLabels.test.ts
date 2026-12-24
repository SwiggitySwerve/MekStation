import { Era, getEraForYear, getUnitEra } from '@/types/temporal/Era';

import { mapRawIndexEntry } from '../unitIndexMapper';
import { datedMechRow } from './eraLabels.test-helpers';

// mm-data 50f7efef: data/universe/eras.xml:34-135 (inclusive end years).
it.each([
  [1950, 'Pre-Spaceflight'],
  [1951, 'Early Spaceflight'],
  [2004, 'Early Spaceflight'],
  [2005, 'Age of War'],
  [2570, 'Age of War'],
  [2571, 'Star League'],
  [2780, 'Star League'],
  [2781, 'Early Succession Wars'],
  [2900, 'Early Succession Wars'],
  [2901, 'Late Succession Wars'],
  [3019, 'Late Succession Wars'],
  [3020, 'Renaissance'],
  [3049, 'Renaissance'],
  [3050, 'Clan Invasion'],
  [3061, 'Clan Invasion'],
  [3062, 'Civil War'],
  [3067, 'Civil War'],
  [3068, 'Jihad'],
  [3080, 'Jihad'],
  [3081, 'Early Republic'],
  [3100, 'Early Republic'],
  [3101, 'Late Republic'],
  [3130, 'Late Republic'],
  [3131, 'Dark Age'],
  [3150, 'Dark Age'],
  [3151, 'ilClan'],
  [10000, 'ilClan'],
])('maps year %i to %s at the pinned boundary', (year, era) => {
  expect(getEraForYear(Number(year))).toBe(era);
});

it('labels a 3069 mech Jihad', () => {
  expect(mapRawIndexEntry(datedMechRow).era).toBe(Era.JIHAD);
});

it('ignores a mech folder bucket that disagrees with its year', () => {
  expect(mapRawIndexEntry({ ...datedMechRow, year: 2750 }).era).toBe(
    Era.STAR_LEAGUE,
  );
});

it('keeps a row with no year without assigning an era', () => {
  const { year: _year, ...undated } = datedMechRow;
  expect(mapRawIndexEntry(undated).era).toBeUndefined();
});

it('takes a unit era from its year, and the stored label only without one', () => {
  expect(getUnitEra(3075, 'CIVIL_WAR')).toBe(Era.JIHAD);
  for (const year of [undefined, null, '3075', NaN, 0, -1, 3075.5]) {
    expect(getUnitEra(year, 'CIVIL_WAR')).toBe('CIVIL_WAR');
    expect(getUnitEra(year)).toBeUndefined();
  }
});
