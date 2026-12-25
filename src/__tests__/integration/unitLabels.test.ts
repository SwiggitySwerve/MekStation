/**
 * Force pages name their units one by one. Each must read exactly as it does
 * in the complete list. Real routes, library, catalog files and lookup.
 */
import type { NextApiHandler, NextApiRequest, NextApiResponse } from 'next';

import { AsyncLocalStorage } from 'node:async_hooks';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import unitsHandler from '@/pages/api/units';
import customHandler from '@/pages/api/units/custom/index';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { getUnitRepository } from '@/services/units/UnitRepository';
import { UnitSearchService } from '@/services/units/UnitSearchService';

const STOCK = [
  'atlas-as7-d',
  'tomahawk-c',
  'aerospace:tomahawk-c',
  'vision-quest-unknown',
  'infantry:aa-jump-infantry-292nd-league-regulars',
];

const requests: string[] = [];
/** Set while a route runs: what it reads itself is not the page's request. */
const onServer = new AsyncLocalStorage<true>();
let broken: (url: string) => boolean = () => false;
const realFetch = global.fetch;

const reply = (status: number, text: string) =>
  ({
    ok: status < 300,
    status,
    json: async () => JSON.parse(text),
  }) as Response;

async function ask(handler: NextApiHandler, url: URL): Promise<Response> {
  let status = 200;
  let text = '';
  const res = {
    status: (code: number) => ((status = code), res),
    json: (body: unknown) => ((text = JSON.stringify(body)), res),
    setHeader: () => res,
  };
  const req = {
    method: 'GET',
    query: Object.fromEntries(url.searchParams),
    headers: {},
  };
  await onServer.run(true, async () =>
    handler(
      req as unknown as NextApiRequest,
      res as unknown as NextApiResponse,
    ),
  );
  return reply(status, text);
}

/** The app: its routes and its files. A route reads the files the same way. */
async function appFetch(input: RequestInfo | URL): Promise<Response> {
  const url = new URL(String(input), 'http://localhost');
  if (!onServer.getStore()) {
    requests.push(url.pathname + url.search);
    if (broken(url.pathname)) throw new TypeError('Failed to fetch');
  }
  if (url.pathname === '/api/units') return ask(unitsHandler, url);
  if (url.pathname === '/api/units/custom') return ask(customHandler, url);
  try {
    const file = join(
      process.cwd(),
      'public',
      decodeURIComponent(url.pathname),
    );
    return reply(200, readFileSync(file, 'utf8'));
  } catch {
    return reply(404, 'null');
  }
}

/** A saved copy of a stock unit under its own name. */
function save(file: string, chassis: string, variant: string): string {
  const { id: _, ...data } = JSON.parse(
    readFileSync(join(process.cwd(), 'public/data/units', file), 'utf8'),
  ) as Record<string, unknown>;
  const result = getUnitRepository().create({
    chassis,
    variant,
    data,
  } as never);
  if (!result.success) throw new Error('not saved');
  return result.data.id;
}

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D.json';
const TANK = 'vehicles/Scorpion Light Tank.json';

beforeEach(() => {
  resetCanonicalUnitService();
  resetSQLiteService();
  getSQLiteService({ path: ':memory:' }).initialize();
  global.fetch = appFetch as typeof fetch;
  requests.length = 0;
  broken = () => false;
});
afterEach(() => {
  document.cookie = 'mekstation_door=; max-age=0';
  global.fetch = realFetch;
  resetSQLiteService();
});

const label = ({
  name,
  tonnage,
  bv,
}: {
  name: string;
  tonnage: number;
  bv?: number;
}) => ({
  name,
  tonnage,
  bv,
});

/** One by one, and as the complete list says it. */
async function both(refs: readonly string[]) {
  requests.length = 0;
  const alone = await new UnitSearchService().getLabels(refs);
  const asked = [...requests];
  const list = new UnitSearchService();
  await list.initialize();
  const listed = refs.flatMap((ref) => {
    const unit = list.getUnitById(ref);
    return unit ? [[ref, label(unit)] as const] : [];
  });
  return {
    alone: refs.flatMap((ref) => {
      const unit = alone.get(ref);
      return unit ? [[ref, label(unit)] as const] : [];
    }),
    listed,
    asked,
  };
}

const lists = (asked: readonly string[]) =>
  asked.filter((url) => url.endsWith('/index.json'));

it('names stock units of every kind as the list does, without the list', async () => {
  const { alone, listed, asked } = await both(STOCK);
  expect(alone).toEqual(listed);
  expect(alone).toHaveLength(STOCK.length);
  expect(alone[3][1].name).toBe('Vision Quest');
  expect(lists(asked)).toEqual([]);
  expect(asked).toHaveLength(STOCK.length);
});

it('names saved, edited and restored designs as the list does', async () => {
  const mech = save(ATLAS, 'Atlas', 'Mine');
  const tank = save(TANK, 'Scorpion', 'Mk 2');
  const row = getUnitRepository().getById(mech)!;
  // The library keeps the name it was saved under, whatever the design says.
  getUnitRepository().update(mech, {
    data: { ...(JSON.parse(row.data) as object), chassis: 'Colossus' },
  });
  const refs = [mech, `vehicles:${tank}`, 'atlas-as7-d'];
  const { alone, listed, asked } = await both(refs);
  expect(alone).toEqual(listed);
  expect(alone.map(([, { name }]) => name)).toEqual([
    'Atlas Mine',
    'Scorpion Mk 2',
    'Atlas AS7-D',
  ]);
  expect(lists(asked)).toEqual([]);
  // The catalog has no saved design; asking it logs an error in the browser.
  expect(asked.filter((url) => url.includes('id=custom-'))).toEqual([]);

  // Deleted, and put back by a restored backup.
  const db = getSQLiteService().getDatabase();
  const kept = db
    .prepare('SELECT * FROM custom_units WHERE id = ?')
    .get(mech) as Record<string, unknown>;
  getUnitRepository().delete(mech);
  const without = await both(refs);
  expect(without.alone).toEqual(without.listed);
  expect(without.alone.map(([ref]) => ref)).toEqual(refs.slice(1));

  const columns = Object.keys(kept);
  db.prepare(
    `INSERT INTO custom_units (${columns.join()}) VALUES (${columns.map(() => '?').join()})`,
  ).run(...(Object.values(kept) as string[]));
  expect((await both(refs)).alone).toEqual(alone);
});

it('leaves out units nobody knows, and names the others', async () => {
  const { alone, listed } = await both([
    'no-such-unit',
    'vehicles:custom-gone',
    'vehicles:atlas-as7-d',
    'atlas-as7-d',
  ]);
  expect(alone).toEqual(listed);
  expect(alone.map(([ref]) => ref)).toEqual(['atlas-as7-d']);
});

it.each(['/api/units', '/api/units/custom'])(
  'names the stock units when %s fails',
  async (path) => {
    const mine = save(ATLAS, 'Atlas', 'Mine');
    broken = (url) => url === path;
    const labels = await new UnitSearchService().getLabels([
      'atlas-as7-d',
      mine,
    ]);
    expect(labels.get('atlas-as7-d')?.name).toBe('Atlas AS7-D');
    expect(labels.has(mine)).toBe(path === '/api/units');
  },
);

it('asks for nothing a home door refuses, and names no saved design there', async () => {
  const mine = save(ATLAS, 'Atlas', 'Mine');
  document.cookie = 'mekstation_door=1';
  broken = (url) => url === '/api/units/custom';
  const labels = await new UnitSearchService().getLabels(['atlas-as7-d', mine]);
  expect([...labels.keys()]).toEqual(['atlas-as7-d']);
  expect(requests.filter((url) => url.startsWith('/api/units?'))).toEqual([]);
});
