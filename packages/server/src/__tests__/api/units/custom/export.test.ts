/**
 * POST /api/units/custom/export against a real SQLite database: a group answers
 * what the single export answers, design by design.
 */

import singleHandler from '@/pages/api/units/custom/[id]/export';
import groupHandler, { config } from '@/pages/api/units/custom/export';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import {
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';
import { MAX_EXPORT_GROUP } from '@/types/persistence/UnitPersistence';

import {
  call,
  closeTestDb,
  openTestDb,
} from '../../databaseRoutes.test-helpers';

const TEST_DB_PATH = './data/test-custom-unit-export-group.db';

function createUnit(variant: string, extra: object = {}): string {
  const created = getUnitRepository().create({
    chassis: 'Marauder',
    variant,
    data: { chassis: 'Marauder', variant, tonnage: 75, ...extra },
  });
  if (!created.success) throw new Error(created.error.message);
  return created.data.id;
}

const group = (ids: unknown) => call(groupHandler, 'POST', {}, { ids });
const withoutDate = (value: unknown) =>
  JSON.stringify(value).replace(/"savedAt":"[^"]*"/g, '');

beforeAll(() => {
  resetUnitRepository();
  openTestDb(TEST_DB_PATH);
});

afterEach(() => jest.restoreAllMocks());

afterAll(() => {
  resetUnitRepository();
  closeTestDb(TEST_DB_PATH);
});

it('answers each design as the single export does, in the order asked', async () => {
  const ids = [
    createUnit('Zulu', { 10: 'ten', 2: 'two', note: 'ß "quoted"\u2028' }),
    createUnit('Alpha'),
  ];
  const asked = [ids[1], ids[0], ids[1]];
  const singles = [];
  for (const id of asked)
    singles.push((await call(singleHandler, 'GET', { id })).body);
  const { status, body } = await group(asked);
  expect(status).toBe(200);
  expect(withoutDate(body.designs)).toBe(withoutDate(singles));
});

it('answers null for a deleted and an unreadable design and still gives the rest', async () => {
  const deleted = createUnit('Deleted');
  const damaged = createUnit('Damaged');
  const good = createUnit('Good');
  getUnitRepository().delete(deleted);
  getSQLiteService()
    .getDatabase()
    .prepare('UPDATE custom_units SET data = ? WHERE id = ?')
    .run('{"chassis":', damaged);
  const { status, body } = await group([deleted, damaged, good, 'nobody']);
  expect(status).toBe(200);
  expect(body.designs).toEqual([
    null,
    null,
    expect.objectContaining({
      unit: expect.objectContaining({ variant: 'Good' }) as unknown,
    }),
    null,
  ]);
});

it('stops early when the designs are large, and always answers at least one', async () => {
  const filler = { notes: 'x'.repeat(3_000_000) };
  const ids = ['L1', 'L2', 'L3', 'L4'].map((name) => createUnit(name, filler));
  const variants: unknown[] = [];
  let answers = 0;
  while (variants.length < ids.length) {
    const { body } = await group(ids.slice(variants.length));
    const designs = body.designs as { unit: { variant: string } }[];
    expect(designs.length).toBeGreaterThan(0);
    variants.push(...designs.map(({ unit }) => unit.variant));
    answers += 1;
  }
  expect(variants).toEqual(['L1', 'L2', 'L3', 'L4']);
  expect(answers).toBeGreaterThan(1);
});

it.each([
  ['no body', undefined],
  ['no list', {}],
  ['an empty list', { ids: [] }],
  ['a text', { ids: 'custom-1' }],
  ['a number among the ids', { ids: ['custom-1', 7] }],
  ['an empty id', { ids: ['custom-1', ''] }],
  ['an endless id', { ids: ['x'.repeat(201)] }],
  [
    'too many ids',
    { ids: Array.from({ length: MAX_EXPORT_GROUP + 1 }, () => 'custom-1') },
  ],
])('refuses %s before it reads a design', async (_label, body) => {
  const read = jest.spyOn(getUnitRepository(), 'getById');
  const open = jest.spyOn(getSQLiteService(), 'initialize');
  const answer = await call(groupHandler, 'POST', {}, body);
  expect(answer.status).toBe(400);
  expect(answer.body).toEqual({
    error: `Send 1 to ${MAX_EXPORT_GROUP} design ids`,
  });
  expect(read).not.toHaveBeenCalled();
  expect(open).not.toHaveBeenCalled();
});

it('answers a full group within the body limit and takes no other method', async () => {
  const ids = Array.from({ length: MAX_EXPORT_GROUP }, () => 'x'.repeat(200));
  expect((await group(ids)).status).toBe(200);
  expect(config.api.bodyParser.sizeLimit).toBe('64kb');
  expect(JSON.stringify({ ids }).length).toBeLessThan(64 * 1024);
  for (const method of ['GET', 'PUT', 'DELETE'] as const)
    expect((await call(groupHandler, method, {}, { ids })).status).toBe(405);
});
