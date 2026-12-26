/**
 * The file of a saved design, written on the server from a real temp SQLite
 * library, against what the design page downloads for the same design.
 *
 * @jest-environment node
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import savedUnitHandler from '@/pages/api/units/custom/[id]';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { importMTFDefinition } from '@/services/units/importMTFDefinition';
import { exportSavedUnitDesign } from '@/services/units/unitDesignExport';
import {
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';

import { designFileOf } from '../designFile';

/** The page's own read of a saved design, kept before the server replaces it. */
const pageRead = customUnitApiService.getById;
const realFetch = global.fetch;
const directory = mkdtempSync(path.join(tmpdir(), 'design-file-'));

beforeAll(() => {
  getSQLiteService({ path: path.join(directory, 'library.db') }).initialize();
});

afterAll(() => {
  resetUnitRepository();
  resetSQLiteService();
  rmSync(directory, { recursive: true, force: true });
});

/** Answers the page's GET of a saved unit through the real route. */
async function routeFetch(input: RequestInfo | URL): Promise<Response> {
  const id = decodeURIComponent(String(input).split('/').pop()!);
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'GET',
    query: { id },
  });
  await savedUnitHandler(req, res);
  return new Response(res._getData() as string, {
    status: res._getStatusCode(),
  });
}

function save(file: string): string {
  const data = JSON.parse(
    readFileSync(path.join('public/data/units', file), 'utf8'),
  ) as Record<string, unknown> & { chassis: string; model: string };
  const family = file.split('/')[0];
  if (family !== 'battlemechs') data.family = family;
  const created = getUnitRepository().create({
    chassis: data.chassis,
    variant: data.model,
    data,
  });
  if (!created.success) throw new Error(created.error.message);
  return created.data.id;
}

async function pageDownload(id: string): Promise<string> {
  const serverRead = customUnitApiService.getById;
  customUnitApiService.getById = pageRead;
  global.fetch = routeFetch;
  try {
    const record = getUnitRepository().getById(id)!;
    const result = await exportSavedUnitDesign({
      ...record,
      parsedData: JSON.parse(record.data) as Record<string, unknown>,
    });
    if (result.status !== 'ready') throw new Error(JSON.stringify(result));
    return result.file.content;
  } finally {
    customUnitApiService.getById = serverRead;
    global.fetch = realFetch;
  }
}

it.each([
  ['battlemechs/3-succession-wars/standard/Archer ARC-2D.json', 'mtf'],
  ['vehicles/AC-2 Carrier.json', 'blk'],
  ['aerospace/Ahab AHB-443.json', 'blk'],
  ['infantry/clan-foot-point-lrm.json', 'blk'],
  ['protomechs/Basilisk.json', 'blk'],
  ['battlearmor/Achileus Light Battle Armor [David](Sqd4).json', 'blk'],
])(
  'writes %s as the page downloads it, and it imports again',
  async (file, format) => {
    const id = save(file);
    const shared = await designFileOf(id);
    if ('error' in shared) throw new Error(shared.error);
    const record = getUnitRepository().getById(id)!;
    expect(shared.name).toBe(`${record.chassis} ${record.variant}`.trim());
    expect(shared.filename.endsWith(`.${format}`)).toBe(true);
    expect(shared.caveats).toEqual([]);
    expect(shared.text).toBe(await pageDownload(id));

    const imported = await (
      format === 'mtf' ? importMTFDefinition : importBLKDefinition
    )(shared.text);
    if (!imported.success) throw new Error(imported.error.message);
    const read = imported.data.definition as { chassis: string; model: string };
    expect([read.chassis, read.model]).toEqual([
      record.chassis,
      record.variant,
    ]);
  },
);

it('says why there is no file for a design that is not saved', async () => {
  expect(await designFileOf('custom-nothing')).toEqual({
    error: 'That design is not saved in the library.',
  });
});
