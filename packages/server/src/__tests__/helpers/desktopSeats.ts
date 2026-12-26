/**
 * Computers with real server storage and local seats, and files from them that
 * hold a database as it is, as an altered export could.
 */
import Database from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { LocalSeatCredentialService } from '@/services/vault/LocalSeatCredentialService';

import { ZipFile } from '../../../../../desktop/services/local/zipFile';
import { computerDatabase, importInto } from './desktopData';

export const box = { root: '' };
export const dbOf = (c: string) => computerDatabase(box.root, c);
export const start = () => {
  box.root = mkdtempSync(path.join(tmpdir(), 'rev-'));
};
export const stop = () => {
  resetSQLiteService();
  rmSync(box.root, { recursive: true, force: true });
};
/** Starts the real server storage on one computer; returns its seat service. */
export async function runOn(c: string) {
  resetSQLiteService();
  await fs.mkdir(path.dirname(dbOf(c)), { recursive: true });
  getSQLiteService({ path: dbOf(c) }).initialize();
  return new LocalSeatCredentialService({
    verifyOperatorPassword: async () => 'ok',
  });
}
export const provision = (
  s: LocalSeatCredentialService,
  password: string,
  expectedGeneration = 0,
  seatId: 'local-seat-1' | 'local-seat-2' = 'local-seat-1',
) =>
  s.provision({
    seatId,
    password,
    label: password,
    expectedGeneration,
    operationId: `${password}-${seatId}-${expectedGeneration}`,
  });
export const mint = (
  s: LocalSeatCredentialService,
  password: string,
  seatId: 'local-seat-1' | 'local-seat-2' = 'local-seat-1',
) =>
  s.mint({ seatId, password }).then(
    (t) => t.playerId,
    (e) => String(e.code ?? e),
  );

export function alter(file: string, change: (db: Database.Database) => void) {
  resetSQLiteService();
  const db = new Database(file);
  db.unsafeMode(true);
  db.pragma('foreign_keys = OFF');
  change(db);
  try {
    db.pragma('wal_checkpoint(TRUNCATE)');
    db.pragma('journal_mode = DELETE');
  } catch {
    // Some alterations leave a file that SQLite no longer opens.
  }
  db.close();
}
/** An export file that holds exactly this database, as an altered one could. */
export async function rawZip(name: string, database: string | null) {
  resetSQLiteService();
  const file = path.join(box.root, `${name}.zip`);
  const handle = await fs.open(file, 'w');
  const zip = new ZipFile(handle);
  await zip.addText(
    'export-info.json',
    JSON.stringify({
      format: 'mekstation-export',
      formatVersion: 1,
      appVersion: '1',
      exportedAt: 'x',
    }),
  );
  await zip.addText('settings.json', '{}');
  await zip.addText('browser-data.json', '{}');
  if (database) await zip.addFile('databases/mekstation.db', database);
  await zip.finish();
  await handle.close();
  return file;
}

/** The import must be refused, in words that tell nothing about the file. */
export async function expectRefused(computer: string, file: string) {
  const error = await importInto(box.root, computer, file).then(
    () => 'imported',
    (reason: Error) => reason.message,
  );
  expect(error).toBe(
    'This file was changed or is damaged. Nothing was imported.',
  );
  await expect(
    fs.access(path.join(box.root, computer, 'import-staging')),
  ).rejects.toThrow();
}
