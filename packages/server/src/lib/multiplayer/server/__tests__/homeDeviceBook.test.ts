/** @jest-environment node */

import Database from 'better-sqlite3';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type {
  IHomeGuestBook,
  IKeptGuest,
} from '@/lib/multiplayer/server/IMatchStore';

import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

import { DurableMatchStore } from '../DurableMatchStore';
import { InMemoryHomeGuestBook, SqliteHomeGuestBook } from '../homeGuestBook';
import {
  startRewindableDuel,
  WARM_RECONNECT_MATCH_ID as MATCH,
} from './warmReconnectMatch.test-helpers';

const proof = 'a'.repeat(64);
const guest: IKeptGuest = {
  playerId: 'guest',
  displayName: 'Bea',
  publicKey: 'public',
  privateKey: 'private',
  sessionDigest: 'first',
};

describe.each(['memory', 'SQLite'])(
  'remembered home devices in %s',
  (backend) => {
    let db: Database.Database | undefined;
    let book: IHomeGuestBook;
    beforeEach(async () => {
      if (backend === 'SQLite') {
        db = new Database(':memory:');
        db.exec(
          "CREATE TABLE mp_matches (match_id TEXT PRIMARY KEY); INSERT INTO mp_matches VALUES ('a'), ('b')",
        );
        book = new SqliteHomeGuestBook(db);
      } else {
        book = new InMemoryHomeGuestBook();
      }
      await book.prepareDevices();
    });
    afterEach(() => db?.close());

    it('recognizes only the approved proof and kind and lists no secrets', () => {
      const granted = book.allow('browser', proof, 'Bea');
      expect(granted).toEqual({
        deviceId: expect.any(String),
        kind: 'browser',
        displayName: 'Bea',
      });
      expect(book.device('browser', proof)).toEqual(granted);
      expect(book.device('mekstation', proof)).toBeUndefined();
      expect(book.device('browser', 'b'.repeat(64))).toBeUndefined();
      expect(book.devices()).toEqual([granted]);
    });

    it('lists matching devices in approval order when an old browser is reapproved', () => {
      jest.useFakeTimers();
      try {
        const old = book.allow('browser', proof, 'Bea');
        jest.advanceTimersByTime(1000);
        const other = book.allow('browser', 'another', 'Bea');
        book.forget(old.deviceId);
        jest.advanceTimersByTime(1000);
        const again = book.allow('browser', proof, 'Bea');
        expect(book.devices()).toEqual([other, again]);
      } finally {
        jest.useRealTimers();
      }
    });

    it('forgets only this device’s current sessions, including after a code rotation', () => {
      const first = book.allow('browser', proof, 'Bea');
      const other = book.allow('mekstation', 'public-key', 'Bea');
      book.keep('a', guest, first.deviceId);
      book.keep('b', guest, first.deviceId);
      book.keep('b', { ...guest, sessionDigest: 'moved' }, other.deviceId);
      book.keep('a', { ...guest, sessionDigest: 'rotated' });
      expect(book.allow('browser', proof, 'Bea')).toEqual(first);
      expect(book.forget(first.deviceId)).toEqual([
        { matchId: 'a', playerId: 'guest' },
      ]);
      expect(book.find('a', 'rotated')).toBeUndefined();
      expect(book.find('a', '')).toBeUndefined();
      expect(book.findPlayer('a', 'guest')).toMatchObject({
        privateKey: 'private',
        publicKey: 'public',
      });
      expect(book.holds('a', guest.playerId)).toBe(true);
      expect(book.find('b', 'moved')).toMatchObject({ playerId: 'guest' });
      expect(book.device('browser', proof)).toBeUndefined();
      expect(book.devices()).toEqual([other]);
      expect(book.forget(first.deviceId)).toEqual([]);
      expect(() => book.keep('b', guest, first.deviceId)).toThrow();
      expect(book.find('b', 'moved')).toBeDefined();
      const reapproved = book.allow('browser', proof, 'Bea');
      expect(reapproved.deviceId).not.toBe(first.deviceId);
      expect(book.find('a', 'rotated')).toBeUndefined();
      expect(book.forget(reapproved.deviceId)).toEqual([]);
      expect(book.forget(other.deviceId)).toEqual([
        { matchId: 'b', playerId: 'guest' },
      ]);
      expect(book.find('b', 'moved')).toBeUndefined();
    });
  },
);

describe('first use on copies of a saved battle and its journal', () => {
  let root: string;
  let saved: string;
  let run: string;
  let store: DurableMatchStore;
  const files = ['mekstation.db', 'multiplayer-matches.db'];
  const schema = (db: Database.Database) =>
    db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name",
      )
      .pluck()
      .all();
  const events = () =>
    store
      .getDatabase()
      .prepare('SELECT * FROM mp_match_events ORDER BY sequence')
      .all();
  const backups = () =>
    fs
      .readdirSync(run)
      .filter((name) => name.startsWith('before-home-devices-'));
  beforeAll(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'home-devices-'));
    saved = path.join(root, 'saved');
    fs.mkdirSync(saved);
    getSQLiteService({ path: path.join(saved, 'mekstation.db') }).initialize();
    const original = new DurableMatchStore({
      path: path.join(saved, 'multiplayer-matches.db'),
    });
    (await startRewindableDuel(original, true)).host.stopServing();
    original.homeGuests.keep(MATCH, guest);
    original.close();
    resetSQLiteService();
  });
  beforeEach(() => {
    run = fs.mkdtempSync(path.join(root, 'case-'));
    for (const file of files)
      fs.copyFileSync(path.join(saved, file), path.join(run, file));
    getSQLiteService({ path: path.join(run, 'mekstation.db') }).initialize();
    store = new DurableMatchStore({
      path: path.join(run, 'multiplayer-matches.db'),
    });
  });
  afterEach(() => {
    jest.restoreAllMocks();
    store.close();
    resetSQLiteService();
  });
  afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

  it('backs up both WALs once before adding one table, preserves the signed history and survives restart', async () => {
    const main = getSQLiteService().getDatabase();
    const matches = store.getDatabase();
    const book = store.homeGuests;
    expect(book.devices()).toEqual([]);
    expect(book.device('browser', proof)).toBeUndefined();
    expect(book.find(MATCH, 'first')).toMatchObject(guest);
    expect(backups()).toEqual([]);
    for (const db of [main, matches]) {
      db.pragma('wal_autocheckpoint = 0');
      db.exec(
        "CREATE TABLE marker (value TEXT); INSERT INTO marker VALUES ('only in the WAL')",
      );
      expect(fs.readFileSync(db.name).includes('only in the WAL')).toBe(false);
    }
    const before = {
      main: schema(main),
      matches: schema(matches),
      events: events(),
      record: store.checkMatchRecord(MATCH),
    };
    expect(before.record.kind).toBe('intact');
    expect(before.matches).not.toContain('mp_home_devices');
    await Promise.all([book.prepareDevices(), book.prepareDevices()]);
    expect(backups()).toHaveLength(1);
    const directory = path.join(run, backups()[0]!);
    expect(fs.readdirSync(directory).sort()).toEqual(files);
    for (const file of files) {
      const copy = new Database(path.join(directory, file), { readonly: true });
      try {
        expect(copy.pragma('integrity_check', { simple: true })).toBe('ok');
        expect(copy.prepare('SELECT value FROM marker').pluck().get()).toBe(
          'only in the WAL',
        );
        expect(schema(copy)).toEqual(
          file === 'mekstation.db' ? before.main : before.matches,
        );
      } finally {
        copy.close();
      }
    }
    expect(schema(main)).toEqual(before.main);
    expect(schema(matches)).toEqual(
      [...before.matches, 'mp_home_devices'].sort(),
    );
    const device = book.allow('browser', proof, 'Bea');
    book.keep(MATCH, { ...guest, sessionDigest: 'second' }, device.deviceId);
    store.close();
    store = new DurableMatchStore({
      path: path.join(run, 'multiplayer-matches.db'),
    });
    await store.homeGuests.prepareDevices();
    expect(backups()).toHaveLength(1);
    expect(store.homeGuests.device('browser', proof)).toEqual(device);
    expect(store.homeGuests.find(MATCH, 'second')).toBeDefined();
    expect(store.homeGuests.forget(device.deviceId)).toEqual([
      { matchId: MATCH, playerId: 'guest' },
    ]);
    expect(store.homeGuests.find(MATCH, 'second')).toBeUndefined();
    expect(events()).toEqual(before.events);
    expect(store.checkMatchRecord(MATCH)).toEqual(before.record);
  });

  it('backs up the same point of play when the desktop files are in separate folders and play continues', async () => {
    store.close();
    resetSQLiteService();
    const data = path.join(run, 'data');
    const matches = path.join(run, 'matches');
    fs.mkdirSync(data);
    fs.mkdirSync(matches);
    const mainPath = path.join(data, 'mekstation.db');
    const matchPath = path.join(matches, 'multiplayer-matches.db');
    fs.copyFileSync(path.join(saved, 'mekstation.db'), mainPath);
    fs.copyFileSync(path.join(saved, 'multiplayer-matches.db'), matchPath);
    getSQLiteService({ path: mainPath }).initialize();
    store = new DurableMatchStore({ path: matchPath });
    const live = [getSQLiteService().getDatabase(), store.getDatabase()];
    for (const db of live)
      db.exec('CREATE TABLE turn (n INTEGER); INSERT INTO turn VALUES (1)');
    const backup = Database.prototype.backup;
    jest
      .spyOn(Database.prototype, 'backup')
      .mockImplementationOnce(
        async function (this: Database.Database, file, options) {
          const result = await backup.call(this, file, options);
          for (const db of live) db.exec('UPDATE turn SET n = 2');
          return result;
        },
      );

    await store.homeGuests.prepareDevices();
    const folder = fs
      .readdirSync(matches)
      .find((name) => name.startsWith('before-home-devices-'))!;
    const directory = path.join(matches, folder);
    if (process.platform !== 'win32')
      expect(fs.statSync(directory).mode & 0o077).toBe(0);
    for (const db of live) {
      const copy = new Database(path.join(directory, path.basename(db.name)), {
        readonly: true,
      });
      try {
        expect(db.prepare('SELECT n FROM turn').pluck().get()).toBe(2);
        expect(copy.prepare('SELECT n FROM turn').pluck().get()).toBe(1);
      } finally {
        copy.close();
      }
    }
  });

  it('does not cancel a newer session written without a device link by an older host', async () => {
    const book = store.homeGuests;
    await book.prepareDevices();
    const allowed = book.allow('browser', proof, 'Bea');
    book.keep(MATCH, guest, allowed.deviceId);
    store
      .getDatabase()
      .prepare(
        "UPDATE mp_home_guests SET session_digest = 'unlinked' WHERE match_id = ? AND player_id = ?",
      )
      .run(MATCH, guest.playerId);
    expect(book.forget(allowed.deviceId)).toEqual([]);
    expect(book.find(MATCH, 'unlinked')).toBeDefined();
  });

  it('rolls back the binding when a seat move cannot save the new session', async () => {
    const book = store.homeGuests;
    await book.prepareDevices();
    const first = book.allow('browser', proof, 'Bea');
    const second = book.allow('mekstation', 'public-key', 'Bea');
    book.keep(MATCH, guest, first.deviceId);
    store.getDatabase()
      .exec(`CREATE TEMP TRIGGER fail_move BEFORE UPDATE ON mp_home_guests
      WHEN NEW.session_digest = 'moved' BEGIN SELECT RAISE(ABORT, 'session refused'); END`);
    expect(() =>
      book.keep(MATCH, { ...guest, sessionDigest: 'moved' }, second.deviceId),
    ).toThrow('session refused');
    expect(book.find(MATCH, 'first')).toMatchObject(guest);
    expect(book.forget(second.deviceId)).toEqual([]);
    expect(book.forget(first.deviceId)).toEqual([
      { matchId: MATCH, playerId: guest.playerId },
    ]);
    expect(book.find(MATCH, 'first')).toBeUndefined();
  });

  // @spec packages/server/src/lib/server/homeDoor.rules.md#storage
  async function failTableCreation() {
    const db = store.getDatabase();
    const exec = db.exec.bind(db);
    let fail = true;
    jest.spyOn(db, 'exec').mockImplementation((sql: string) => {
      if (fail && sql.includes('CREATE TABLE IF NOT EXISTS mp_home_devices')) {
        fail = false;
        throw new Error('temporarily busy');
      }
      return exec(sql);
    });
    await expect(store.homeGuests.prepareDevices()).rejects.toThrow(
      'temporarily busy',
    );
    expect(schema(db)).not.toContain('mp_home_devices');
    expect(backups()).toHaveLength(1);
    return backups()[0]!;
  }

  it('keeps the verified pair on retry after a transient table creation failure', async () => {
    const backup = jest.spyOn(Database.prototype, 'backup');
    const first = await failTableCreation();
    const book = store.homeGuests;
    await Promise.all([book.prepareDevices(), book.prepareDevices()]);
    expect(backups()).toEqual([first]);
    expect(backup).toHaveBeenCalledTimes(2);
    expect(schema(store.getDatabase())).toContain('mp_home_devices');
    for (const file of files) {
      const copy = new Database(path.join(run, first, file), {
        readonly: true,
      });
      try {
        expect(copy.pragma('integrity_check', { simple: true })).toBe('ok');
        expect(schema(copy)).not.toContain('mp_home_devices');
      } finally {
        copy.close();
      }
    }
  });

  it('does not adopt an old backup directory when the book reopens', async () => {
    const first = await failTableCreation();
    store.close();
    store = new DurableMatchStore({
      path: path.join(run, 'multiplayer-matches.db'),
    });
    await store.homeGuests.prepareDevices();
    expect(backups()).toHaveLength(2);
    expect(backups()).toContain(first);
    expect(schema(store.getDatabase())).toContain('mp_home_devices');
  });

  it('detects another connection writing after the snapshots were pinned', async () => {
    const db = store.getDatabase();
    db.exec('CREATE TABLE turn (n INTEGER); INSERT INTO turn VALUES (1)');
    const backup = Database.prototype.backup;
    jest
      .spyOn(Database.prototype, 'backup')
      .mockImplementationOnce(
        async function (this: Database.Database, file, options) {
          const writer = new Database(db.name);
          try {
            writer.exec('UPDATE turn SET n = 2');
          } finally {
            writer.close();
          }
          return backup.call(this, file, options);
        },
      );
    const first = await failTableCreation();
    await store.homeGuests.prepareDevices();
    expect(backups()).toHaveLength(2);
    expect(backups()).toContain(first);
  });

  it.each(files)(
    'takes a fresh pair if %s changed in the WAL before retry',
    async (file) => {
      const db =
        file === 'mekstation.db'
          ? getSQLiteService().getDatabase()
          : store.getDatabase();
      db.pragma('wal_autocheckpoint = 0');
      db.exec('CREATE TABLE turn (n INTEGER); INSERT INTO turn VALUES (1)');
      const first = await failTableCreation();
      db.exec('UPDATE turn SET n = 2');
      await store.homeGuests.prepareDevices();
      expect(backups()).toHaveLength(2);
      expect(backups()).toContain(first);
      for (const folder of backups()) {
        expect(fs.readdirSync(path.join(run, folder)).sort()).toEqual(files);
        const copy = new Database(path.join(run, folder, file), {
          readonly: true,
        });
        try {
          expect(copy.prepare('SELECT n FROM turn').pluck().get()).toBe(
            folder === first ? 1 : 2,
          );
        } finally {
          copy.close();
        }
      }
    },
  );

  it.each(['missing', 'replaced'])(
    'requires another complete pair when a copy is %s before retry',
    async (problem) => {
      const first = await failTableCreation();
      const journal = path.join(run, first, 'mekstation.db');
      const matches = path.join(run, first, 'multiplayer-matches.db');
      if (problem === 'missing') fs.renameSync(journal, journal + '.moved');
      else fs.copyFileSync(journal, matches);
      const kept = fs.readFileSync(matches);
      jest
        .spyOn(Database.prototype, 'backup')
        .mockRejectedValueOnce(new Error('Disk full'));
      await expect(store.homeGuests.prepareDevices()).rejects.toThrow(
        'Disk full',
      );
      expect(schema(store.getDatabase())).not.toContain('mp_home_devices');
      await store.homeGuests.prepareDevices();
      expect(backups()).toHaveLength(2);
      expect(fs.readFileSync(matches)).toEqual(kept);
      const fresh = backups().find((folder) => folder !== first)!;
      expect(fs.readdirSync(path.join(run, fresh)).sort()).toEqual(files);
      expect(schema(store.getDatabase())).toContain('mp_home_devices');
    },
  );

  it('leaves both saves alone on a failed second backup and permits retry', async () => {
    const db = store.getDatabase();
    const book = store.homeGuests;
    const backup = Database.prototype.backup;
    jest
      .spyOn(Database.prototype, 'backup')
      .mockImplementationOnce(backup)
      .mockRejectedValueOnce(new Error('Disk full'));
    await expect(book.prepareDevices()).rejects.toThrow('Disk full');
    expect(schema(db)).not.toContain('mp_home_devices');
    expect(book.find(MATCH, 'first')).toMatchObject(guest);
    expect(backups()).toHaveLength(0);
    await book.prepareDevices();
    expect(schema(db)).toContain('mp_home_devices');
    expect(backups()).toHaveLength(1);
  });
});

it('opens a match database that an import made only for the remembered devices', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'home-devices-only-'));
  const file = path.join(folder, 'multiplayer-matches.db');
  try {
    const whole = new Database(':memory:');
    const book = new SqliteHomeGuestBook(whole);
    await book.prepareDevices();
    const device = book.allow('browser', proof, 'Bea');
    const { sql } = whole
      .prepare("SELECT sql FROM sqlite_master WHERE name = 'mp_home_devices'")
      .get() as { sql: string };
    const row = whole.prepare('SELECT * FROM mp_home_devices').raw().get();
    whole.close();
    const imported = new Database(file);
    imported.exec(sql);
    imported
      .prepare('INSERT INTO mp_home_devices VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(...(row as unknown[]));
    imported.close();

    const store = new DurableMatchStore({ path: file });
    try {
      expect(store.homeGuests.devices()).toEqual([device]);
      expect(store.homeGuests.device('browser', proof)).toEqual(device);
    } finally {
      store.close();
    }
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});
