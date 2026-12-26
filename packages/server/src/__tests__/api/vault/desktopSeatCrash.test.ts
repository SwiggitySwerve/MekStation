/** An import cut off before or after any step ends with this computer's seats. */
import Database from 'better-sqlite3';
import { cpSync, mkdirSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { resetSQLiteService } from '@/services/persistence/SQLiteService';

import { stageImport } from '../../../../../../desktop/services/local/dataImport';
import {
  planSwap,
  STAGING_DIR,
  swapBack,
  swapIn,
} from '../../../../../../desktop/services/local/dataSwap';
import {
  alter,
  box,
  dbOf,
  provision,
  rawZip,
  runOn,
  start,
  stop,
} from '../../helpers/desktopSeats';

beforeEach(start);
afterEach(() => {
  jest.restoreAllMocks();
  stop();
});

const rows = (file: string) => {
  const db = new Database(file);
  try {
    return ['local_seat_credentials', 'local_seat_credential_operations'].map(
      (t) => db.prepare(`SELECT * FROM ${t} ORDER BY 1`).all(),
    );
  } finally {
    db.close();
  }
};

it.each(['older export', 'no database'])(
  'resumes and undoes from every step: %s',
  async (kind) => {
    const theirs = await runOn('their');
    await provision(theirs, 'their-password');
    alter(dbOf('their'), (db) =>
      db.exec('DELETE FROM local_seat_credentials; CREATE TABLE marker (x)'),
    );
    const zip = await rawZip(
      'in',
      kind === 'no database' ? null : dbOf('their'),
    );
    const s = await runOn('mine');
    await provision(s, 'my-password');
    resetSQLiteService();
    const original = rows(dbOf('mine'));
    const mine = path.join(box.root, 'mine');
    await stageImport(zip, path.join(mine, STAGING_DIR), {
      versionRefusal: async () => null,
    });
    const journal = {
      state: 'apply' as const,
      items: await planSwap(mine),
      previous: 'previous',
      backup: '',
    };

    const images: string[] = [];
    const shoot = () => {
      const to = path.join(box.root, 'images', String(images.length));
      mkdirSync(to, { recursive: true });
      cpSync(mine, to, { recursive: true });
      images.push(to);
    };
    const { exec, prepare, close } = DatabaseSync.prototype;
    jest.spyOn(DatabaseSync.prototype, 'exec').mockImplementation(function (
      this: DatabaseSync,
      sql: string,
    ) {
      shoot();
      exec.call(this, sql);
      shoot();
    });
    jest.spyOn(DatabaseSync.prototype, 'prepare').mockImplementation(function (
      this: DatabaseSync,
      sql: string,
    ) {
      shoot();
      return prepare.call(this, sql);
    });
    jest
      .spyOn(DatabaseSync.prototype, 'close')
      .mockImplementation(function (this: DatabaseSync) {
        shoot();
        close.call(this);
        shoot();
      });
    await swapIn(mine, journal, async (a, b) => {
      shoot();
      await fs.rename(a, b);
      shoot();
    });
    jest.restoreAllMocks();

    for (const image of images) {
      const back = `${image}-back`;
      cpSync(image, back, { recursive: true });
      await swapIn(image, journal);
      await swapIn(image, journal);
      const file = path.join(image, 'data', 'mekstation.db');
      expect(rows(file)).toEqual(original);
      const db = new Database(file);
      expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
      expect(
        db
          .prepare("SELECT COUNT(*) FROM sqlite_master WHERE name = 'marker'")
          .pluck()
          .get(),
      ).toBe(kind === 'no database' ? 0 : 1);
      db.close();
      await swapBack(back, journal);
      expect(rows(path.join(back, 'data', 'mekstation.db'))).toEqual(original);
      // Undo after a finished import also returns the old seats.
      await swapBack(image, journal);
      expect(rows(file)).toEqual(original);
    }
    expect(images.length).toBeGreaterThan(20);
  },
  60000,
);
