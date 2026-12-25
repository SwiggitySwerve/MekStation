/**
 * The combat catalog reads a design in full only when its row has changed.
 * Every way a row can change must change the answer of the next request.
 */
import Database from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import * as definitions from '@/services/units/customCombatDefinition';
import {
  listServerCustomCombatRefs,
  readServerCustomCombatDefinition,
} from '@/services/units/serverCustomCombatDefinition';
import {
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';
import {
  getVersionRepository,
  resetVersionRepository,
} from '@/services/units/VersionRepository';

import atlas from '../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';

jest.mock('@/services/units/customCombatDefinition', () => {
  const actual = jest.requireActual<typeof definitions>(
    '@/services/units/customCombatDefinition',
  );
  return {
    ...actual,
    parseCustomCombatDefinition: jest.fn(actual.parseCustomCombatDefinition),
  };
});

const fullReads = jest.mocked(definitions.parseCustomCombatDefinition);
const refused = { ...atlas, armor: undefined };
let directory: string;
let path: string;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'mekstation-verdicts-'));
  path = join(directory, 'designs.db');
  resetSQLiteService();
  resetUnitRepository();
  resetVersionRepository();
  getSQLiteService({ path }).initialize();
});
afterEach(() => {
  resetSQLiteService();
  rmSync(directory, { recursive: true, force: true });
});

function save(variant: string, data: Record<string, unknown> = atlas): string {
  const created = getUnitRepository().create({
    chassis: 'Atlas',
    variant,
    data,
  });
  if (!created.success || !created.data)
    throw new Error(JSON.stringify(created));
  return created.data.id;
}

/** Runs one statement on a second connection, as another process would. */
function writeFromOutside(sql: string, ...values: unknown[]): void {
  const other = new Database(path);
  try {
    expect(other.prepare(sql).run(...values).changes).toBe(1);
  } finally {
    other.close();
  }
}

it('reads only new and changed designs in full on a later request', () => {
  const accepted = save('A');
  const refusedId = save('B', refused);
  fullReads.mockClear();
  expect(listServerCustomCombatRefs()).toEqual([accepted]);
  expect(fullReads).toHaveBeenCalledTimes(2);

  expect(listServerCustomCombatRefs()).toEqual([accepted]);
  expect(fullReads).toHaveBeenCalledTimes(2);

  const added = save('C');
  getUnitRepository().update(refusedId, { data: atlas });
  expect(listServerCustomCombatRefs()).toEqual([accepted, refusedId, added]);
  expect(fullReads).toHaveBeenCalledTimes(4);
});

it('follows an edit, a revert and a deletion at once', () => {
  const id = save('A');
  expect(listServerCustomCombatRefs()).toEqual([id]);
  getUnitRepository().update(id, { data: refused });
  expect(listServerCustomCombatRefs()).toEqual([]);
  expect(getVersionRepository().revert(id, 1).success).toBe(true);
  expect(listServerCustomCombatRefs()).toEqual([id]);
  getUnitRepository().delete(id);
  expect(listServerCustomCombatRefs()).toEqual([]);
});

it('follows a row that another process rewrote without a new version or date', () => {
  const id = save('A');
  expect(listServerCustomCombatRefs()).toEqual([id]);
  writeFromOutside(
    'UPDATE custom_units SET data = ? WHERE id = ?',
    JSON.stringify(refused),
    id,
  );
  expect(listServerCustomCombatRefs()).toEqual([]);
  writeFromOutside(
    'UPDATE custom_units SET data = ? WHERE id = ?',
    JSON.stringify(atlas),
    id,
  );
  expect(listServerCustomCombatRefs()).toEqual([id]);
  // The chassis comes from the row, and combat refuses an empty one.
  writeFromOutside('UPDATE custom_units SET chassis = ? WHERE id = ?', '', id);
  expect(listServerCustomCombatRefs()).toEqual([]);
});

it('still checks the design itself in full when a battle reads it', () => {
  const id = save('A');
  listServerCustomCombatRefs();
  fullReads.mockClear();
  expect(readServerCustomCombatDefinition(id)).toMatchObject({ id });
  expect(readServerCustomCombatDefinition(id)).toMatchObject({ id });
  expect(fullReads).toHaveBeenCalledTimes(2);
});
