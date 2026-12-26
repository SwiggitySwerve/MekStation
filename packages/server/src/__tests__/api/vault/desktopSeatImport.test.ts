/** Seats stay as they are through every kind of file MekStation writes. */
import Database from 'better-sqlite3';
import { cpSync, readFileSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import path from 'node:path';

import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

import { stageImport } from '../../../../../../desktop/services/local/dataImport';
import { exportComputer, importInto } from '../../helpers/desktopData';
import {
  alter,
  box,
  dbOf,
  mint,
  provision,
  rawZip,
  runOn,
  start,
  stop,
} from '../../helpers/desktopSeats';

beforeEach(start);
afterEach(stop);

const dump = (file: string) => {
  resetSQLiteService();
  const db = new Database(file, { readonly: true });
  try {
    return ['local_seat_credentials', 'local_seat_credential_operations'].map(
      (t) => db.prepare(`SELECT * FROM ${t} ORDER BY 1`).all(),
    );
  } finally {
    db.close();
  }
};
const schema = (file: string) => {
  resetSQLiteService();
  const db = new Database(file, { readonly: true });
  try {
    return db
      .prepare(
        "SELECT type, name, sql FROM sqlite_master WHERE tbl_name LIKE 'local_seat%' AND sql IS NOT NULL ORDER BY name",
      )
      .all();
  } finally {
    db.close();
  }
};
/** Another computer whose file is what each kind of export holds. */
async function incoming(kind: string): Promise<string> {
  if (kind === 'no database') return rawZip('in', null);
  if (kind === 'schema 32') {
    resetSQLiteService();
    await fs.mkdir(path.dirname(dbOf('their')), { recursive: true });
    getSQLiteService({
      path: dbOf('their'),
      maxMigrationVersion: 32,
    } as never).initialize();
    alter(dbOf('their'), () => {});
    return rawZip('in', dbOf('their'));
  }
  const s = await runOn('their');
  await provision(s, 'their-password');
  await s.revoke({
    seatId: 'local-seat-1',
    expectedGeneration: 1,
    operationId: 'their-revoke',
  });
  await provision(s, 'their-password', 2);
  await provision(s, 'their-password', 0, 'local-seat-2');
  if (kind === 'new export') return exportComputer(box.root, 'their');
  // Earlier versions deleted the credentials and kept the operations.
  alter(dbOf('their'), (db) => db.exec('DELETE FROM local_seat_credentials'));
  return rawZip('in', dbOf('their'));
}
const KINDS = ['new export', 'older export', 'schema 32', 'no database'];

it.each(KINDS)('receiving computer with seats, %s', async (kind) => {
  const file = await incoming(kind);
  const s = await runOn('mine');
  await provision(s, 'my-password');
  await provision(s, 'old-two', 0, 'local-seat-2');
  await s.revoke({
    seatId: 'local-seat-2',
    expectedGeneration: 1,
    operationId: 'rev',
  });
  for (let i = 0; i < 2; i++) await mint(s, 'wrong');
  const before = dump(dbOf('mine'));
  const shape = schema(dbOf('mine'));
  for (const crashes of [false, true]) {
    await importInto(box.root, 'mine', file, crashes);
    expect(dump(dbOf('mine'))).toEqual(before);
  }
  const after = await runOn('mine');
  expect(await mint(after, 'my-password')).toMatch(/^pid/);
  expect(await mint(after, 'old-two', 'local-seat-2')).toBe(
    'invalid-credentials',
  );
  expect(schema(dbOf('mine'))).toEqual(shape);
  const again = await runOn('mine');
  expect(
    await again.revoke({
      seatId: 'local-seat-1',
      expectedGeneration: 1,
      operationId: 'r2',
    }),
  ).toMatchObject({ generation: 2 });
  expect(await mint(again, 'my-password')).toBe('invalid-credentials');
  expect(await provision(again, 'newer', 2)).toMatchObject({ generation: 3 });
  expect(await mint(again, 'newer')).toMatch(/^pid/);
  expect(await provision(again, 'two', 2, 'local-seat-2')).toMatchObject({
    generation: 3,
  });
});

it.each(KINDS)('fresh computer, %s', async (kind) => {
  await importInto(box.root, 'fresh', await incoming(kind));
  const s = await runOn('fresh');
  expect(s.listSeats().map((x) => x.status)).toEqual([
    'unprovisioned',
    'unprovisioned',
  ]);
  for (const seat of ['local-seat-1', 'local-seat-2'] as const) {
    expect(await provision(s, 'pw', 0, seat)).toMatchObject({
      generation: 1,
      replayed: false,
    });
    expect(await mint(s, 'pw', seat)).toMatch(/^pid/);
    expect(
      await s.revoke({
        seatId: seat,
        expectedGeneration: 1,
        operationId: `r-${seat}`,
      }),
    ).toMatchObject({ generation: 2 });
  }
});

it('keeps a seat that is only in the write-ahead log', async () => {
  const file = await incoming('older export');
  const s = await runOn('mine');
  const id = await provision(s, 'my-password').then(() =>
    mint(s, 'my-password'),
  );
  await fs.mkdir(path.join(box.root, 'crashed'));
  cpSync(
    path.join(box.root, 'mine', 'data'),
    path.join(box.root, 'crashed', 'data'),
    { recursive: true },
  );
  resetSQLiteService();
  expect((await fs.stat(`${dbOf('crashed')}-wal`)).size).toBeGreaterThan(0);
  await importInto(box.root, 'crashed', file);
  expect(await mint(await runOn('crashed'), 'my-password')).toBe(id);
});

it('exports nothing of a seat', async () => {
  await incoming('new export');
  const [seats, operations] = dump(dbOf('their')) as Record<string, string>[][];
  const file = path.join(box.root, 'their.zip');
  const look = path.join(box.root, 'look');
  await stageImport(file, look, { versionRefusal: async () => null });
  const bytes = readFileSync(path.join(look, 'new', 'data', 'mekstation.db'));
  expect(seats).toHaveLength(2);
  expect(operations.length).toBeGreaterThan(2);
  for (const secret of [
    ...seats.flatMap((r) => [
      r.public_key,
      JSON.parse(r.encrypted_private_key).ciphertext,
      JSON.parse(r.encrypted_private_key).salt,
    ]),
    ...operations.flatMap((r) => [r.operation_id, r.fingerprint]),
  ])
    expect(bytes.includes(secret)).toBe(false);
});
