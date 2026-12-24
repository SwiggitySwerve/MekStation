/**
 * DropShip, JumpShip, WarShip and Space Station BLK import: the published
 * source saved through the import route and SQLite, reopened through the unit
 * loader as a frozen read-only view, and compared with the catalog ship that
 * the unit converter made from the same source.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import customHandler from '@/pages/api/units/custom/[id]';
import handler from '@/pages/api/units/import';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import fixtures from '@/services/units/__tests__/fixtures/capital-blk.pinned.json';
import { unitLoaderService } from '@/services/units/unitLoaderService';
import { mapCapitalDefinitionToView } from '@/services/units/unitLoaderService/capitalShipView';
import { getUnitRepository } from '@/services/units/UnitRepository';
import { UnitContract } from '@/types/contracts';

import { parseImportResponse } from '../apiTestHelpers';

/** The definition fields a capital source states, as the catalog spells them. */
const SOURCE_FIELDS = [
  'family',
  'unitType',
  'subType',
  'chassis',
  'model',
  'year',
  'tonnage',
  'techBase',
  'rulesLevel',
  'mulId',
  'role',
  'source',
  'sourceTechType',
  'componentTechBases',
  'originalBuildYear',
  'motionType',
  'designType',
  'collarType',
  'movement',
  'fuel',
  'structuralIntegrity',
  'engine',
  'heatSinks',
  'armor',
  'crew',
  'officers',
  'gunners',
  'passengers',
  'marines',
  'battleArmor',
  'otherPassengers',
  'otherCrew',
  'escapePods',
  'lifeBoats',
  'transporters',
  'driveCoreType',
  'jumpRange',
  'hasSail',
  'hasLFBattery',
  'hasHPG',
  'gravDecks',
  'dockingCollars',
  'isModular',
  'quirks',
  'weaponQuirks',
] as const;

type Fields = Record<string, unknown>;

const catalogShip = (file: string): Fields => ({
  ...(JSON.parse(
    fs.readFileSync(path.join('public/data/units/capital', file), 'utf8'),
  ) as Fields),
  family: 'capital',
});

const sourceFacts = (definition: Fields) => ({
  ...Object.fromEntries(
    SOURCE_FIELDS.flatMap((field) =>
      definition[field] === undefined ? [] : [[field, definition[field]]],
    ),
  ),
  equipment: (definition.equipment as Fields[]).map(({ name, location }) => ({
    name,
    location,
  })),
});

async function post(sourceText: string) {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'POST',
  });
  req.body = { sourceFormat: 'blk', sourceText };
  await handler(req, res);
  return res;
}

async function custom(method: 'GET' | 'PUT', id: string, body?: unknown) {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method,
    query: { id },
  });
  req.body = body;
  await customHandler(req, res);
  return res;
}

const originalFetch = global.fetch;
beforeEach(() => {
  getSQLiteService({ path: ':memory:' }).initialize();
  global.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const id = decodeURIComponent(String(input).split('/').at(-1) ?? '');
    const res = await custom('GET', id);
    return {
      ok: res._getStatusCode() === 200,
      status: res._getStatusCode(),
      json: async () => JSON.parse(res._getData()),
    } as Response;
  });
});
afterEach(() => {
  resetSQLiteService();
  global.fetch = originalFetch;
});

it('pins a source of each capital class', () => {
  expect(
    new Set(fixtures.fixtures.map((row) => catalogShip(row.catalog).unitType)),
  ).toEqual(new Set(['DropShip', 'JumpShip', 'WarShip', 'Space Station']));
  for (const row of fixtures.fixtures)
    expect(createHash('sha256').update(row.blk).digest('hex')).toBe(row.sha256);
});

it.each(fixtures.fixtures)(
  'saves $path and reopens it read-only as the catalog ship',
  async ({ blk, catalog }) => {
    const response = await post(blk);
    expect(response._getData()).toContain('"success":true');
    expect(response._getStatusCode()).toBe(201);
    const id = parseImportResponse(response).data?.unitId;
    if (!id) throw new Error('Expected saved custom identity');

    const expected = catalogShip(catalog);
    const opened = await unitLoaderService.loadUnit(id, 'custom', 'capital');
    if (!opened.success || opened.familyState?.store !== 'capital')
      throw new Error('Expected a capital view');
    const view = opened.familyState.state;
    expect(Object.isFrozen(view)).toBe(true);
    expect(view.sourceDefinition).toMatchObject({
      source: 'custom',
      family: 'capital',
      id,
      version: 1,
    });
    const catalogView = mapCapitalDefinitionToView(
      UnitContract.parse(expected),
      view.id,
    );
    expect(view).toEqual({
      ...catalogView,
      sourceId: id,
      sourceDefinition: view.sourceDefinition,
    });

    const saved = JSON.parse((await custom('GET', id))._getData()) as Fields;
    const definition = (saved.parsedData ?? saved) as Fields;
    expect(sourceFacts(definition)).toEqual(sourceFacts(expected));
    expect(definition.blkSource).toMatchObject({ text: blk });

    const update = await custom('PUT', id, { data: definition });
    expect(update._getStatusCode()).toBe(403);
    expect(update._getData()).toContain('READ_ONLY');
    expect(getUnitRepository().getById(id)?.currentVersion).toBe(1);
  },
);

it.each([
  [
    'a required block is absent',
    (blk: string) => blk.replace(/<fuel>[\s\S]*?<\/fuel>/, ''),
    /<fuel>/,
  ],
  [
    'an equipment block its class does not load would be lost',
    (blk: string) => `${blk}\n<FL Equipment>\nISMediumLaser\n</FL Equipment>\n`,
    /FL Equipment/,
  ],
])('refuses a DropShip when %s, without a write', async (_, change, reason) => {
  const [dropship] = fixtures.fixtures;
  const res = await post(change(dropship.blk));
  expect(res._getStatusCode()).toBe(400);
  expect(parseImportResponse(res).error?.validationErrors?.join('; ')).toMatch(
    reason,
  );
  expect(getUnitRepository().list()).toHaveLength(0);
});
