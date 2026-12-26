import * as fs from 'fs/promises';
import { DatabaseSync } from 'node:sqlite';
import * as os from 'os';
import * as path from 'path';
import { crc32, inflateRawSync } from 'zlib';

import { DEFAULT_DESKTOP_SETTINGS } from '../../../types/BaseTypes';
import { exportUserData, IExportSources } from '../dataExport';
import { failureText } from '../pageDataFile';

/** Reads a zip through its central directory, checking sizes and checksums. */
async function readZip(file: string): Promise<Map<string, Buffer>> {
  const zip = await fs.readFile(file);
  const end = zip.length - 22;
  expect(zip.readUInt32LE(end)).toBe(0x06054b50);
  const entries = new Map<string, Buffer>();
  let at = zip.readUInt32LE(end + 16);
  for (let i = 0; i < zip.readUInt16LE(end + 10); i += 1) {
    expect(zip.readUInt32LE(at)).toBe(0x02014b50);
    const nameLength = zip.readUInt16LE(at + 28);
    const name = zip.toString('utf8', at + 46, at + 46 + nameLength);
    const local = zip.readUInt32LE(at + 42);
    const start =
      local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const data = inflateRawSync(
      zip.subarray(start, start + zip.readUInt32LE(at + 20)),
    );
    expect(data.length).toBe(zip.readUInt32LE(at + 24));
    expect(crc32(data)).toBe(zip.readUInt32LE(at + 16));
    entries.set(name, data);
    at += 46 + nameLength;
  }
  return entries;
}

const PAGE_DATA = '{"format":"browser"}';

describe('exportUserData', () => {
  let root: string;
  let userDataPath: string;
  let destination: string;
  let sources: IExportSources;
  let open: DatabaseSync[];

  /** A database another connection keeps open, its rows still in the -wal. */
  async function liveDatabase(file: string, sql: string) {
    await fs.mkdir(path.dirname(file), { recursive: true });
    const db = new DatabaseSync(file);
    open.push(db);
    db.exec('PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;');
    db.exec(sql);
    return db;
  }

  async function databaseIn(zip: Map<string, Buffer>, name: string) {
    const file = path.join(root, 'opened.db');
    await fs.writeFile(file, zip.get(name) ?? Buffer.alloc(0));
    const db = new DatabaseSync(file);
    open.push(db);
    return db;
  }

  beforeEach(async () => {
    open = [];
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'mekstation-export-'));
    userDataPath = path.join(root, 'userData');
    destination = path.join(root, 'mine.zip');
    sources = {
      appVersion: '1.2.3',
      browserDataFile: path.join(root, 'page', 'page.json'),
      databases: {
        main: path.join(userDataPath, 'data', 'mekstation.db'),
        matches: path.join(userDataPath, 'matches', 'multiplayer-matches.db'),
        olderMatches: [],
      },
      settings: { ...DEFAULT_DESKTOP_SETTINGS, maxRecentFiles: 33 },
      userDataPath,
    };
    await fs.mkdir(path.join(root, 'page'));
    await fs.writeFile(sources.browserDataFile, PAGE_DATA);
    await liveDatabase(
      sources.databases.main,
      "CREATE TABLE custom_units (id TEXT); INSERT INTO custom_units VALUES ('atlas');",
    );
    await liveDatabase(
      sources.databases.matches,
      "CREATE TABLE mp_matches (id TEXT); INSERT INTO mp_matches VALUES ('m1');",
    );
  });

  afterEach(async () => {
    for (const db of open) db.close();
    await fs.rm(root, { recursive: true, force: true });
  });

  it('includes rows that only the write-ahead log of an open database holds', async () => {
    const main = await fs.readFile(sources.databases.main);
    expect(main.includes('atlas')).toBe(false);

    await exportUserData(sources, destination);

    const zip = await readZip(destination);
    const units = await databaseIn(zip, 'databases/mekstation.db');
    expect(units.prepare('SELECT id FROM custom_units').all()).toEqual([
      { id: 'atlas' },
    ]);
    const matches = await databaseIn(zip, 'databases/multiplayer-matches.db');
    expect(matches.prepare('SELECT id FROM mp_matches').all()).toEqual([
      { id: 'm1' },
    ]);
  });

  it('includes user files, page data and settings that suit another machine', async () => {
    const data = path.join(userDataPath, 'data');
    await fs.mkdir(path.join(data, 'units'));
    await fs.mkdir(path.join(data, '.metadata'));
    await fs.writeFile(path.join(data, 'units', 'Größe.mtf'), 'mech');
    await fs.writeFile(path.join(data, '.metadata', 'index.json'), '{}');
    const hash = 'a'.repeat(32);
    for (const key of ['desktop-settings', 'recent-files'])
      await fs.writeFile(path.join(data, `${key}-${hash}.json`), 'internal');

    await exportUserData(sources, destination);

    const zip = await readZip(destination);
    expect([...zip.keys()].sort()).toEqual([
      'browser-data.json',
      'databases/mekstation.db',
      'databases/multiplayer-matches.db',
      'export-info.json',
      'files/units/Größe.mtf',
      'settings.json',
    ]);
    expect(zip.get('files/units/Größe.mtf')?.toString()).toBe('mech');
    expect(zip.get('browser-data.json')?.toString()).toBe(PAGE_DATA);
    const settings = JSON.parse(String(zip.get('settings.json')));
    expect(settings.maxRecentFiles).toBe(33);
    for (const key of ['windowBounds', 'defaultSaveDirectory', 'dataDirectory'])
      expect(settings).not.toHaveProperty(key);
  });

  it('takes the backups of campaigns along', async () => {
    const name = 'campaign-backups/c1--2026-12-25T10-00-00-000Z.json.gz';
    const file = path.join(path.dirname(sources.databases.main), name);
    await fs.mkdir(path.dirname(file));
    await fs.writeFile(file, 'backup');

    await exportUserData(sources, destination);

    const zip = await readZip(destination);
    expect(zip.get(`files/${name}`)?.toString()).toBe('backup');
  });

  it('leaves out keys, codes and sign-ins, even deleted ones', async () => {
    const db = await liveDatabase(
      path.join(userDataPath, 'data', 'secrets.db'),
      `CREATE TABLE vault_identities (id TEXT, display_name TEXT, encrypted_private_key TEXT NOT NULL);
       CREATE TABLE vault_share_links (id TEXT, token TEXT UNIQUE NOT NULL);
       CREATE TABLE local_seat_credentials (seat_id TEXT, encrypted_private_key TEXT NOT NULL);
       CREATE TABLE local_seat_credential_operations (operation_id TEXT);
       INSERT INTO local_seat_credential_operations VALUES ('SECRET-operation');
       CREATE TABLE solo_campaign_owners (campaign_id TEXT, credential_hash BLOB);
       INSERT INTO vault_identities VALUES ('i1', 'Natasha', 'SECRET-key');
       INSERT INTO vault_share_links VALUES ('s1', 'SECRET-one'), ('s2', 'SECRET-two');
       INSERT INTO local_seat_credentials VALUES ('seat1', 'SECRET-seat');
       INSERT INTO solo_campaign_owners VALUES ('c1', CAST('SECRET-hash' AS BLOB));
       CREATE TABLE gone (value TEXT);
       INSERT INTO gone VALUES ('SECRET-gone'); DELETE FROM gone;`,
    );
    sources = {
      ...sources,
      databases: {
        ...sources.databases,
        main: path.join(userDataPath, 'data', 'secrets.db'),
      },
    };

    const { leftOut } = await exportUserData(sources, destination);

    const zip = await readZip(destination);
    for (const [name, bytes] of zip)
      expect([name, bytes.includes('SECRET')]).toEqual([name, false]);
    const copy = await databaseIn(zip, 'databases/mekstation.db');
    expect(
      copy.prepare('SELECT display_name FROM vault_identities').all(),
    ).toEqual([{ display_name: 'Natasha' }]);
    expect(copy.prepare('SELECT id FROM vault_share_links').all()).toHaveLength(
      2,
    );
    // The live database keeps everything.
    expect(
      db.prepare('SELECT token FROM vault_share_links').all(),
    ).toHaveLength(2);
    expect(
      db.prepare('SELECT seat_id FROM local_seat_credentials').all(),
    ).toHaveLength(1);
    expect(leftOut.join(' ')).toMatch(/private keys/i);
    // A stray database could hold secrets too, so it is named, not copied.
    expect(leftOut).toContain('Other database file: mekstation.db');
    expect(JSON.parse(String(zip.get('export-info.json')))).toMatchObject({
      appVersion: '1.2.3',
      leftOut,
    });
  });

  it('leaves out the keys of friends who joined, and keeps the rest', async () => {
    const matches = path.join(userDataPath, 'matches', 'guests.db');
    const db = await liveDatabase(
      matches,
      `CREATE TABLE mp_matches (id TEXT); INSERT INTO mp_matches VALUES ('m1');
       CREATE TABLE mp_home_guests (match_id TEXT, private_key TEXT NOT NULL);
       INSERT INTO mp_home_guests VALUES ('m1', 'SECRET-guest');
       CREATE TABLE mp_home_devices (device_id TEXT PRIMARY KEY, proof TEXT);
       INSERT INTO mp_home_devices VALUES ('friend', 'SECRET-device');
       CREATE TABLE mp_away_games (match_id TEXT, session TEXT NOT NULL);
       INSERT INTO mp_away_games VALUES ('m2', 'SECRET-session');`,
    );

    const { leftOut } = await exportUserData(
      { ...sources, databases: { ...sources.databases, matches } },
      destination,
    );

    const zip = await readZip(destination);
    for (const [name, bytes] of zip)
      expect([name, bytes.includes('SECRET')]).toEqual([name, false]);
    const copy = await databaseIn(zip, 'databases/multiplayer-matches.db');
    expect(copy.prepare('SELECT * FROM mp_home_guests').all()).toEqual([]);
    expect(copy.prepare('SELECT * FROM mp_home_devices').all()).toEqual([]);
    expect(db.prepare('SELECT * FROM mp_home_devices').all()).toHaveLength(1);
    expect(copy.prepare('SELECT * FROM mp_away_games').all()).toEqual([
      { match_id: 'm2', session: '' },
    ]);
    expect(copy.prepare('SELECT id FROM mp_matches').all()).toEqual([
      { id: 'm1' },
    ]);
    expect(db.prepare('SELECT * FROM mp_home_guests').all()).toHaveLength(1);
    expect(leftOut).toContain(
      'Keys of friends who joined your games over the home network',
    );
  });

  it('adds matches of earlier versions without changing them', async () => {
    const older = path.join(
      userDataPath,
      'pre-update-matches',
      'multiplayer-matches.db',
    );
    const db = await liveDatabase(
      older,
      "CREATE TABLE mp_matches (id TEXT); INSERT INTO mp_matches VALUES ('old');",
    );
    const broken = path.join(root, 'broken.db');
    await fs.writeFile(broken, 'not a database');
    const before = await fs.readFile(older);
    const files = await fs.readdir(path.dirname(older));

    const { leftOut } = await exportUserData(
      {
        ...sources,
        databases: { ...sources.databases, olderMatches: [older, broken] },
      },
      destination,
    );

    const zip = await readZip(destination);
    const copy = await databaseIn(zip, 'databases/older-matches/1.db');
    expect(copy.prepare('SELECT id FROM mp_matches').all()).toEqual([
      { id: 'old' },
    ]);
    expect(zip.has('databases/older-matches/2.db')).toBe(false);
    expect(leftOut).toContain(
      `Older matches that could not be read: ${broken}`,
    );
    expect(await fs.readFile(older)).toEqual(before);
    expect(await fs.readdir(path.dirname(older))).toEqual(files);
    expect(db.prepare('SELECT id FROM mp_matches').all()).toHaveLength(1);
  });

  it('exports what there is when no match was ever saved', async () => {
    sources = {
      ...sources,
      databases: {
        ...sources.databases,
        matches: path.join(userDataPath, 'none', 'matches.db'),
      },
    };
    const { leftOut } = await exportUserData(sources, destination);
    const zip = await readZip(destination);
    expect(zip.has('databases/multiplayer-matches.db')).toBe(false);
    expect(leftOut).toContain('Multiplayer matches: none saved yet');
  });

  it('fails on a damaged database and leaves nothing behind', async () => {
    const damaged = path.join(root, 'broken', 'damaged.db');
    await fs.mkdir(path.dirname(damaged));
    const db = new DatabaseSync(damaged);
    db.exec('CREATE TABLE units (id INTEGER PRIMARY KEY, name TEXT)');
    db.exec('CREATE INDEX units_name ON units (name)');
    const insert = db.prepare('INSERT INTO units (name) VALUES (?)');
    // One transaction: 2,000 separate commits take minutes on a busy disk.
    db.exec('BEGIN');
    for (let i = 0; i < 2000; i += 1) insert.run(`unit-${i}`);
    db.exec('COMMIT');
    db.close();
    const bytes = await fs.readFile(damaged);
    bytes.fill(0xff, 4096 * 3, 4096 * 5);
    await fs.writeFile(damaged, bytes);
    await fs.writeFile(destination, 'an earlier export');

    await expect(
      exportUserData(
        { ...sources, databases: { ...sources.databases, main: damaged } },
        destination,
      ),
    ).rejects.toThrow(
      'Campaigns, units and pilots could not be read. The stored data may be damaged.',
    );

    expect(await fs.readFile(destination, 'utf8')).toBe('an earlier export');
    expect((await fs.readdir(root)).sort()).toEqual([
      'broken',
      'mine.zip',
      'page',
      'userData',
    ]);
    expect(await fs.readdir(userDataPath)).not.toContain('export-staging');
  });

  it.each([
    ['a file that is no database', true],
    ['a database it cannot open', false],
  ])('calls %s damaged: %s', async (what, damaged) => {
    const main = path.join(root, 'odd', 'odd.db');
    await fs.mkdir(path.dirname(main));
    if (damaged) await fs.writeFile(main, 'no database '.repeat(500));
    else await fs.mkdir(main);
    const error = await exportUserData(
      { ...sources, databases: { ...sources.databases, main } },
      destination,
    ).catch((reason: unknown) => reason);
    expect(failureText(error)).toBe(
      damaged
        ? 'Campaigns, units and pilots could not be read. The stored data may be damaged.'
        : 'MekStation could not use one of its files. Restart MekStation and try again.',
    );
  });

  it('refuses a copy that SQLite can read but reports as damaged', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    const damaged = path.join(root, 'broken', 'damaged.db');
    await liveDatabase(
      damaged,
      `CREATE TABLE units (tons INTEGER CHECK (tons > 0));
       PRAGMA ignore_check_constraints=ON; INSERT INTO units VALUES (-1);`,
    );

    await expect(
      exportUserData(
        { ...sources, databases: { ...sources.databases, main: damaged } },
        destination,
      ),
    ).rejects.toThrow(
      'Campaigns, units and pilots could not be read. The stored data may be damaged.',
    );
    expect(log).toHaveBeenCalledWith(
      'Could not export mekstation.db:',
      expect.objectContaining({
        message: expect.stringContaining('it is damaged') as string,
      }),
    );
    await expect(fs.access(destination)).rejects.toThrow();
  });

  it('never writes over the data it exports', async () => {
    await expect(
      exportUserData(sources, sources.databases.main),
    ).rejects.toThrow("Choose a folder outside MekStation's own data folder.");
  });
});
