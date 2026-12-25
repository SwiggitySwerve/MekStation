/** Which table a faction's name stands for, and what every table may hold. */
import {
  factionForceEntries,
  loadFactionForces,
} from '@/constants/scenario/rats/factionForces';

import { fieldedUnitTable, ownUnitTable } from '../factionUnitTables';

beforeAll(loadFactionForces);

it.each([
  ['Steiner', 'LA'],
  ['Marik', 'FWL'],
  ['Ghost Bear', 'CGB'],
  ['Kell Hounds', 'MERC'],
  ['', 'PIR'],
])('fields the table of "%s" as %s in the year', (name, code) => {
  for (const year of [3025, 3052, 3070, 3140])
    expect(fieldedUnitTable(name, year).entries).toEqual(
      factionForceEntries(code, year),
    );
});

it('sells in the name of a realm, never of a company without one', () => {
  expect(ownUnitTable('Liao', 3050)?.entries).toEqual(
    factionForceEntries('CC', 3050),
  );
  expect(ownUnitTable("Wolf's Dragoons", 3050)).toBeUndefined();
});

it('still fields units on a date before anything was built', () => {
  expect(ownUnitTable('Liao', 2026)).toBeUndefined();
  expect(fieldedUnitTable('Liao', 2026).entries).toEqual(
    factionForceEntries('PIR', 3025),
  );
});
