import * as fs from 'fs/promises';
import { DatabaseSync } from 'node:sqlite';
import * as os from 'os';
import * as path from 'path';

import { DEFAULT_DESKTOP_SETTINGS } from '../../../types/BaseTypes';
import { exportUserData, IExportSources } from '../dataExport';
import { countStored, STAGED_BROWSER_DATA, stageImport } from '../dataImport';
import {
  IImportJournal,
  planSwap,
  STAGING_DIR,
  swapBack,
  swapIn,
} from '../dataSwap';
import { extractZipEntry, readZipEntries, ZipFile } from '../zipFile';

const anyVersion = async () => null;

/** A zip with whatever entries a hostile or broken file could hold. */
async function writeZip(
  file: string,
  entries: Record<string, string | Buffer>,
) {
  const handle = await fs.open(file, 'w');
  const zip = new ZipFile(handle);
  for (const [name, content] of Object.entries(entries)) {
    if (typeof content === 'string') await zip.addText(name, content);
    else {
      await fs.writeFile(`${file}.entry`, content);
      await zip.addFile(name, `${file}.entry`);
    }
  }
  await zip.finish();
  await handle.close();
}

const BASICS = {
  'export-info.json': JSON.stringify({
    format: 'mekstation-export',
    formatVersion: 1,
    appVersion: '1.0.0',
    exportedAt: '2026-12-23T00:00:00.000Z',
  }),
  'settings.json': '{}',
  'browser-data.json': '{}',
};

/** Every file under a folder with its bytes. */
async function snapshot(root: string): Promise<Record<string, string>> {
  const entries = await fs.readdir(root, {
    recursive: true,
    withFileTypes: true,
  });
  const files: Record<string, string> = {};
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    files[path.relative(root, file)] = (await fs.readFile(file)).toString(
      'base64',
    );
  }
  return files;
}

function query(file: string, sql: string) {
  const db = new DatabaseSync(file);
  try {
    return db.prepare(sql).all();
  } finally {
    db.close();
  }
}

/** To the letter as `DEVICE_SCHEMA` in `homeDeviceBook.ts`: any other is refused. */
const DEVICE_TABLE = `CREATE TABLE IF NOT EXISTS mp_home_devices (
    device_id TEXT PRIMARY KEY NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('browser', 'mekstation')),
    proof TEXT NOT NULL,
    display_name TEXT NOT NULL,
    first_seen_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    revoked_at TEXT,
    sessions TEXT NOT NULL CHECK(json_valid(sessions)),
    UNIQUE(kind, proof)
  )`;
const DEVICE_COLUMNS =
  'device_id, kind, proof, display_name, first_seen_at, last_seen_at, sessions';
const addDevice = (id: string, proof: string) =>
  `INSERT INTO mp_home_devices (${DEVICE_COLUMNS})
   VALUES ('${id}', 'browser', '${proof}', 'Bea', 'now', 'now', '{}')`;

describe('data import', () => {
  let root: string;
  let zip: string;

  /** A profile as the packaged app lays it out. */
  /** The app's own seat tables; `tsc` keeps this project to its own folder. */
  const { LOCAL_SEAT_CREDENTIALS_MIGRATION: seatTables } = jest.requireActual<{
    LOCAL_SEAT_CREDENTIALS_MIGRATION: { up: string };
  }>(
    '../../../../packages/server/src/services/persistence/SQLiteService.localSeatCredentials.migration',
  );
  async function profile(name: string, unit: string, secret: string) {
    const userData = path.join(root, name);
    const data = path.join(userData, 'data');
    await fs.mkdir(path.join(data, 'units'), { recursive: true });
    await fs.mkdir(path.join(userData, 'matches'), { recursive: true });
    const main = new DatabaseSync(path.join(data, 'mekstation.db'));
    main.exec(`
      CREATE TABLE migrations (version INTEGER); INSERT INTO migrations VALUES (7);
      CREATE TABLE custom_units (id TEXT); INSERT INTO custom_units VALUES ('${unit}');
      CREATE TABLE solo_campaign_owners (campaign_id TEXT, instance_id TEXT, owner_id TEXT, credential_hash BLOB);
      INSERT INTO solo_campaign_owners VALUES ('c1', 'i1', 'o1', CAST('${secret}' AS BLOB));
    `);
    main.close();
    const matches = new DatabaseSync(
      path.join(userData, 'matches', 'multiplayer-matches.db'),
    );
    matches.exec(
      `CREATE TABLE mp_matches (match_id TEXT); INSERT INTO mp_matches VALUES ('${unit}-match');
      CREATE TABLE mp_device_signing_key (id INTEGER PRIMARY KEY, private_key TEXT);
      INSERT INTO mp_device_signing_key VALUES (1, 'key of ${name}');
      CREATE TABLE mp_home_guests (match_id TEXT, player_id TEXT, private_key TEXT, PRIMARY KEY (match_id, player_id));
      INSERT INTO mp_home_guests VALUES ('${unit}-match', 'pid_friend', 'guest of ${name}');
      ${DEVICE_TABLE};
      ${addDevice('friend', `proof of ${name}`)};
      CREATE TABLE mp_away_games (match_id TEXT PRIMARY KEY, session TEXT);
      INSERT INTO mp_away_games VALUES ('away-${name}', 'seat of ${name}'); PRAGMA user_version = 1;`,
    );
    matches.close();
    await fs.writeFile(path.join(data, 'units', `${unit}.mtf`), unit);
    await fs.writeFile(
      path.join(data, `recent-files-${'a'.repeat(32)}.json`),
      name,
    );
    return userData;
  }

  async function sourcesOf(userData: string): Promise<IExportSources> {
    const browserDataFile = path.join(
      root,
      `${path.basename(userData)}-page.json`,
    );
    await fs.writeFile(
      browserDataFile,
      `{"from":"${path.basename(userData)}"}`,
    );
    return {
      appVersion: '1.0.0',
      browserDataFile,
      databases: {
        main: path.join(userData, 'data', 'mekstation.db'),
        matches: path.join(userData, 'matches', 'multiplayer-matches.db'),
        olderMatches: [],
      },
      settings: DEFAULT_DESKTOP_SETTINGS,
      userDataPath: userData,
    };
  }

  const stagingOf = (userData: string) => path.join(userData, STAGING_DIR);

  async function journalFor(userData: string): Promise<IImportJournal> {
    return {
      state: 'apply',
      items: await planSwap(userData),
      previous: 'previous-data',
      backup: '',
    };
  }

  const units = (userData: string) =>
    query(
      path.join(userData, 'data', 'mekstation.db'),
      'SELECT id FROM custom_units',
    );
  const signIn = (userData: string) =>
    query(
      path.join(userData, 'data', 'mekstation.db'),
      'SELECT CAST(credential_hash AS TEXT) AS hash FROM solo_campaign_owners',
    );

  const signingKey = (userData: string) =>
    query(
      path.join(userData, 'matches', 'multiplayer-matches.db'),
      'SELECT private_key AS key FROM mp_device_signing_key',
    );

  const awaySeats = (userData: string) =>
    query(
      path.join(userData, 'matches', 'multiplayer-matches.db'),
      'SELECT session FROM mp_away_games',
    );

  const devices = (userData: string) =>
    query(
      path.join(userData, 'matches', 'multiplayer-matches.db'),
      'SELECT proof FROM mp_home_devices',
    );

  const guestKeys = (userData: string) =>
    query(
      path.join(userData, 'matches', 'multiplayer-matches.db'),
      'SELECT private_key AS key FROM mp_home_guests',
    );

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'mekstation-import-'));
    zip = path.join(root, 'export.zip');
  });

  afterEach(() => fs.rm(root, { recursive: true, force: true }));

  it('carries the map of an encounter, its board and origin, unchanged', async () => {
    const source = await profile('source', 'mine', 'secret');
    const database = (userData: string) =>
      path.join(userData, 'data', 'mekstation.db');
    const mapConfig = JSON.stringify({
      radius: 17,
      board: {
        name: 'Map 773832',
        radius: 17,
        hexes: [{ coordinate: { q: 1, r: -2 }, elevation: 3, features: [] }],
      },
      origin: { recipe: { seed: 773832 }, hexesHash: '0123abcd' },
    });
    const main = new DatabaseSync(database(source));
    main.exec('CREATE TABLE encounters (map_config_json TEXT)');
    main.prepare('INSERT INTO encounters VALUES (?)').run(mapConfig);
    main.close();
    await exportUserData(await sourcesOf(source), zip);

    const staging = path.join(root, 'staging');
    await stageImport(zip, staging, { versionRefusal: anyVersion });
    expect(
      query(
        path.join(staging, 'new', 'data', 'mekstation.db'),
        'SELECT map_config_json FROM encounters',
      ),
    ).toEqual([{ map_config_json: mapConfig }]);
  });

  it('gives an empty profile the same data as the one exported', async () => {
    const from = await profile('from', 'atlas', 'from-secret');
    await exportUserData(await sourcesOf(from), zip);
    const empty = path.join(root, 'empty');
    await fs.mkdir(empty);

    const staged = await stageImport(zip, stagingOf(empty), {
      versionRefusal: anyVersion,
    });
    expect(staged.browserDataSize).toBe('{"from":"from"}'.length);
    expect(
      await fs.readFile(
        path.join(stagingOf(empty), STAGED_BROWSER_DATA),
        'utf8',
      ),
    ).toBe('{"from":"from"}');
    expect(staged.counts).toEqual(await countStored(from));
    expect(staged.counts).toMatchObject({ customUnits: 1, matches: 1 });
    await swapIn(empty, await journalFor(empty));

    expect(units(empty)).toEqual([{ id: 'atlas' }]);
    expect(
      query(
        path.join(empty, 'matches', 'multiplayer-matches.db'),
        'SELECT match_id AS id FROM mp_matches',
      ),
    ).toEqual([{ id: 'atlas-match' }]);
    expect(
      await fs.readFile(path.join(empty, 'data', 'units', 'atlas.mtf'), 'utf8'),
    ).toBe('atlas');
    // Exports carry no sign-ins, so there is none to give.
    expect(signIn(empty)).toEqual([{ hash: null }]);
    expect(signingKey(empty)).toEqual([]);
    expect(guestKeys(empty)).toEqual([]);
    expect(devices(empty)).toEqual([]);
    expect(awaySeats(empty)).toEqual([{ session: '' }]);
  });

  it('replaces existing data, keeps it aside and keeps its sign-ins', async () => {
    const from = await profile('from', 'atlas', 'secret');
    await exportUserData(await sourcesOf(from), zip);
    const mine = await profile('mine', 'locust', 'secret');

    await stageImport(zip, stagingOf(mine), { versionRefusal: anyVersion });
    // Staging alone changes nothing: the player has not said yes yet.
    expect(units(mine)).toEqual([{ id: 'locust' }]);
    const journal = await journalFor(mine);
    await swapIn(mine, journal);

    expect(units(mine)).toEqual([{ id: 'atlas' }]);
    expect(signIn(mine)).toEqual([{ hash: 'secret' }]);
    expect(signingKey(mine)).toEqual([{ key: 'key of mine' }]);
    // The imported data does not hold the game that friend joined.
    expect(guestKeys(mine)).toEqual([]);
    expect(devices(mine)).toEqual([{ proof: 'proof of mine' }]);
    await expect(
      fs.access(path.join(mine, 'data', 'units', 'locust.mtf')),
    ).rejects.toThrow();
    // The app's own files stay with this computer.
    expect(
      await fs.readFile(
        path.join(mine, 'data', `recent-files-${'a'.repeat(32)}.json`),
        'utf8',
      ),
    ).toBe('mine');
    expect(units(path.join(mine, 'previous-data'))).toEqual([{ id: 'locust' }]);
    // A second run after a crash changes nothing.
    await swapIn(mine, journal);
    expect(units(mine)).toEqual([{ id: 'atlas' }]);
    expect(units(path.join(mine, 'previous-data'))).toEqual([{ id: 'locust' }]);
  });

  it('keeps only local grants when restoring a version before remembered devices', async () => {
    const from = await profile('from', 'atlas', 'secret');
    const sources = await sourcesOf(from);
    const older = new DatabaseSync(sources.databases.matches);
    older.exec('DROP TABLE mp_home_devices');
    older.close();
    await exportUserData(sources, zip);
    const mine = await profile('mine', 'locust', 'secret');
    await stageImport(zip, stagingOf(mine), { versionRefusal: anyVersion });
    await swapIn(mine, await journalFor(mine));
    expect(devices(mine)).toEqual([{ proof: 'proof of mine' }]);
  });

  const theirs = (sources: IExportSources) =>
    fs.readFile(sources.databases.matches);
  const matchIds = (userData: string) =>
    query(
      path.join(userData, 'matches', 'multiplayer-matches.db'),
      "SELECT name FROM sqlite_master WHERE name = 'mp_matches'",
    ).length === 0
      ? []
      : query(
          path.join(userData, 'matches', 'multiplayer-matches.db'),
          'SELECT match_id AS id FROM mp_matches',
        );

  it.each([
    ['a match database', ['databases/multiplayer-matches.db'], 'atlas-match'],
    ['no match database', [], null],
    [
      'only older match databases',
      ['databases/older-matches/2.db', 'databases/older-matches/10.db'],
      'atlas-match',
    ],
  ] as const)(
    'keeps exactly this computer’s devices through a crash and a repeat with %s',
    async (_what, names, match) => {
      const sources = await sourcesOf(await profile('from', 'atlas', 's'));
      const bytes = await theirs(sources);
      await writeZip(zip, {
        ...BASICS,
        ...Object.fromEntries(names.map((name) => [name, bytes])),
      });
      const mine = await profile('mine', 'locust', 's');
      const all = 'SELECT * FROM mp_home_devices';
      const file = path.join(mine, 'matches', 'multiplayer-matches.db');
      query(file, addDevice('second', 'tablet'));
      const before = query(file, all);

      for (const previous of ['first', 'second']) {
        await stageImport(zip, stagingOf(mine), { versionRefusal: anyVersion });
        const journal = { ...(await journalFor(mine)), previous };
        // The power goes after every single move in turn.
        for (let cuts = 0; ; cuts += 1) {
          let moved = false;
          try {
            await swapIn(mine, journal, async (source, target) => {
              await fs.rename(source, target);
              moved = true;
              throw new Error('power cut');
            });
            expect(cuts).toBeGreaterThan(2);
            break;
          } catch (error) {
            if (!moved) throw error;
          }
        }
        expect(query(file, all)).toEqual(before);
        expect(matchIds(mine)).toEqual(match ? [{ id: match }] : []);
        expect(
          query(
            path.join(mine, previous, 'matches', 'multiplayer-matches.db'),
            all,
          ),
        ).toEqual(before);
      }
    },
  );

  it('brings no device to a new computer', async () => {
    const sources = await sourcesOf(await profile('from', 'atlas', 's'));
    const empty = path.join(root, 'empty');
    await fs.mkdir(empty);
    await writeZip(zip, BASICS);
    await stageImport(zip, stagingOf(empty), { versionRefusal: anyVersion });
    await swapIn(empty, await journalFor(empty));
    expect(await fs.readdir(path.join(empty, 'matches'))).toEqual([]);

    await writeZip(zip, {
      ...BASICS,
      'databases/multiplayer-matches.db': await theirs(sources),
    });
    await stageImport(zip, stagingOf(empty), { versionRefusal: anyVersion });
    await swapIn(empty, { ...(await journalFor(empty)), previous: 'second' });
    expect(devices(empty)).toEqual([]);
  });

  it('makes no match database for a computer without remembered devices', async () => {
    await writeZip(zip, BASICS);
    const mine = await profile('mine', 'locust', 's');
    query(
      path.join(mine, 'matches', 'multiplayer-matches.db'),
      'DELETE FROM mp_home_devices',
    );
    await stageImport(zip, stagingOf(mine), { versionRefusal: anyVersion });
    await swapIn(mine, await journalFor(mine));
    expect(await fs.readdir(path.join(mine, 'matches'))).toEqual([]);
  });

  it('changes no device when an import without matches is refused or undone', async () => {
    const mine = await profile('mine', 'locust', 's');
    const live = async () => ({
      ...(await snapshot(path.join(mine, 'data'))),
      ...(await snapshot(path.join(mine, 'matches'))),
    });
    const before = await live();
    await writeZip(zip, BASICS);
    await expect(
      stageImport(zip, stagingOf(mine), {
        versionRefusal: async () => 'too new',
      }),
    ).rejects.toThrow('too new');
    expect(await live()).toEqual(before);

    await stageImport(zip, stagingOf(mine), { versionRefusal: anyVersion });
    const journal = await journalFor(mine);
    await swapIn(mine, journal);
    await swapBack(mine, journal);
    expect(await live()).toEqual(before);
  });

  it('leaves out the devices that an older app kept in its export', async () => {
    const from = await profile('from', 'atlas', 'secret');
    const sources = await sourcesOf(from);
    await writeZip(zip, {
      ...BASICS,
      'databases/multiplayer-matches.db': await fs.readFile(
        sources.databases.matches,
      ),
    });
    const exported = await fs.readFile(zip);
    const empty = path.join(root, 'empty');
    await fs.mkdir(empty);
    const mine = await profile('mine', 'locust', 'secret');
    for (const userData of [empty, mine]) {
      await stageImport(zip, stagingOf(userData), {
        versionRefusal: anyVersion,
      });
      const staged = await fs.readdir(stagingOf(userData), { recursive: true });
      for (const name of staged.filter((file) => file.endsWith('.db')))
        expect(
          (await fs.readFile(path.join(stagingOf(userData), name))).includes(
            'proof of from',
          ),
        ).toBe(false);
      await swapIn(userData, await journalFor(userData));
    }
    expect(devices(empty)).toEqual([]);
    expect(devices(mine)).toEqual([{ proof: 'proof of mine' }]);
    expect(await fs.readFile(zip)).toEqual(exported);
  });

  it.each([
    [
      'puts a device back',
      `AFTER DELETE ON mp_home_devices WHEN old.device_id = 'friend' BEGIN ${addDevice('again', 'x')}; END`,
    ],
    [
      'keeps a device',
      'BEFORE DELETE ON MP_HOME_DEVICES BEGIN SELECT RAISE(IGNORE); END',
    ],
    [
      'adds a device later',
      `AFTER INSERT ON mp_matches BEGIN ${addDevice('later', 'x')}; END`,
    ],
  ])('refuses an export with a trigger that %s', async (_, trigger) => {
    const sources = await sourcesOf(await profile('from', 'atlas', 'secret'));
    const altered = new DatabaseSync(sources.databases.matches);
    altered.exec(`CREATE TRIGGER extra ${trigger}`);
    altered.close();
    await writeZip(zip, {
      ...BASICS,
      'databases/multiplayer-matches.db': await fs.readFile(
        sources.databases.matches,
      ),
    });
    const mine = await profile('mine', 'locust', 'secret');
    await expect(
      stageImport(zip, stagingOf(mine), { versionRefusal: anyVersion }),
    ).rejects.toThrow(
      /^This file was changed or is damaged\. Nothing was imported\.$/,
    );
    await expect(fs.access(stagingOf(mine))).rejects.toThrow();
    expect(devices(mine)).toEqual([{ proof: 'proof of mine' }]);
  });

  it.each([
    [
      'a device view',
      'multiplayer-matches.db',
      "DROP TABLE mp_home_devices; CREATE VIEW mp_home_devices AS SELECT 'x' AS device_id",
    ],
    [
      'another device column',
      'multiplayer-matches.db',
      "ALTER TABLE mp_home_devices ADD extra TEXT DEFAULT 'x'",
    ],
    [
      'the device table in capitals',
      'multiplayer-matches.db',
      'ALTER TABLE mp_home_devices RENAME TO other; ALTER TABLE other RENAME TO MP_HOME_DEVICES',
    ],
    [
      'a device trigger in an older match database',
      'older-matches/1.db',
      `CREATE TRIGGER extra AFTER INSERT ON mp_matches BEGIN ${addDevice('later', 'x')}; END`,
    ],
    ['the device table in the main database', 'mekstation.db', ''],
    [
      'seat tables in a match database',
      'multiplayer-matches.db',
      seatTables.up,
    ],
    [
      'seat tables in an older match database',
      'older-matches/1.db',
      seatTables.up,
    ],
  ])('refuses an altered file with %s', async (_what, name, change) => {
    const { databases } = await sourcesOf(await profile('from', 'atlas', 's'));
    const altered = new DatabaseSync(databases.matches);
    altered.exec(change);
    altered.close();
    await writeZip(zip, {
      ...BASICS,
      [`databases/${name}`]: await fs.readFile(databases.matches),
    });
    const mine = await profile('mine', 'locust', 's');
    const before = await snapshot(mine);
    await expect(
      stageImport(zip, stagingOf(mine), { versionRefusal: anyVersion }),
    ).rejects.toThrow(
      /^This file was changed or is damaged\. Nothing was imported\.$/,
    );
    expect(await snapshot(mine)).toEqual(before);
  });

  it('removes devices from an older match database in the file', async () => {
    const sources = await sourcesOf(await profile('from', 'atlas', 's'));
    await writeZip(zip, {
      ...BASICS,
      'databases/multiplayer-matches.db': await theirs(sources),
      'databases/older-matches/1.db': await theirs(sources),
    });
    const mine = await profile('mine', 'locust', 's');
    await stageImport(zip, stagingOf(mine), { versionRefusal: anyVersion });
    await swapIn(mine, await journalFor(mine));
    expect(
      query(
        path.join(mine, 'pre-update-matches-1', 'multiplayer-matches.db'),
        'SELECT proof FROM mp_home_devices',
      ),
    ).toEqual([]);
    expect(devices(mine)).toEqual([{ proof: 'proof of mine' }]);
  });

  /** A replay library holding these files, each with its owner's name. */
  async function saveReplays(userData: string, names: readonly string[]) {
    for (const name of names) {
      const file = path.join(userData, 'simulation-reports', name);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, path.basename(userData));
    }
  }

  const COPIED_LIST = 'older-replays-copied.json';

  it('replaces the replays, keeps the old ones aside and can go back', async () => {
    const from = await profile('from', 'atlas', 's');
    const exported = [
      'replay-index.json',
      path.join('quick', 'theirs.jsonl'),
      path.join('games', '2026-05-01T10-00-00', 'swarm_1.jsonl'),
    ];
    await saveReplays(from, [
      ...exported,
      COPIED_LIST,
      'replay-index.json.tmp',
    ]);
    await exportUserData(await sourcesOf(from), zip);
    const mine = await profile('mine', 'locust', 's');
    await saveReplays(mine, [
      'replay-index.json',
      path.join('quick', 'mine.jsonl'),
      COPIED_LIST,
    ]);
    const library = path.join(mine, 'simulation-reports');
    const before = await snapshot(library);

    const staged = await stageImport(zip, stagingOf(mine), {
      versionRefusal: anyVersion,
    });
    expect(staged.counts.replays).toBe(2);
    expect((await countStored(mine)).replays).toBe(1);
    const journal = await journalFor(mine);
    await swapIn(mine, journal);

    const text = (name: string) => Buffer.from(name).toString('base64');
    const after = {
      ...Object.fromEntries(exported.map((name) => [name, text('from')])),
      // What this computer already copied is not copied again.
      [COPIED_LIST]: text('mine'),
    };
    expect(await snapshot(library)).toEqual(after);
    expect(
      await snapshot(path.join(mine, 'previous-data', 'simulation-reports')),
    ).toEqual(before);
    // A second run after a crash changes nothing.
    await swapIn(mine, journal);
    expect(await snapshot(library)).toEqual(after);

    await swapBack(mine, journal);
    expect(await snapshot(library)).toEqual(before);
  });

  it('leaves the replays alone when the file holds none', async () => {
    const from = await profile('from', 'atlas', 's');
    await exportUserData(await sourcesOf(from), zip);
    const mine = await profile('mine', 'locust', 's');
    await saveReplays(mine, [path.join('quick', 'mine.jsonl')]);

    await stageImport(zip, stagingOf(mine), { versionRefusal: anyVersion });
    await swapIn(mine, await journalFor(mine));

    expect(units(mine)).toEqual([{ id: 'atlas' }]);
    expect((await countStored(mine)).replays).toBe(1);
  });

  const key = (owner: string) =>
    `{"ciphertext":"${owner}-key","iv":"i","salt":"s","algorithm":"a"}`;
  const operation = (id: string, kind: string, generation: number) =>
    `INSERT INTO local_seat_credential_operations
     VALUES ('${id}', 'local-seat-1', '${kind}', '${'a'.repeat(64)}', ${generation}, 'now')`;

  function addSeat(file: string, owner: string) {
    const db = new DatabaseSync(file);
    try {
      db.exec(`${seatTables.up};
        INSERT INTO local_seat_credentials
        VALUES ('local-seat-1', 'Seat', 'public', '${key(owner)}', 1, NULL, 0, 0, 'now');
        ${operation(`${owner}-create`, 'provision', 1)};`);
    } finally {
      db.close();
    }
  }

  const operations =
    'SELECT operation_id FROM local_seat_credential_operations';

  it.each(['no database', 'no seat tables', 'legacy seat history'])(
    'keeps this computer’s seat and history through a restart with %s',
    async (incoming) => {
      const mine = await profile('mine', 'locust', 's');
      const file = (await sourcesOf(mine)).databases.main;
      addSeat(file, 'mine');
      const from = await profile('from', 'atlas', 's');
      const source = (await sourcesOf(from)).databases.main;
      if (incoming === 'legacy seat history') {
        addSeat(source, 'their');
        query(source, operation('their-revoke', 'revoke', 2));
      }
      await writeZip(zip, {
        ...BASICS,
        ...(incoming === 'no database'
          ? {}
          : { 'databases/mekstation.db': await fs.readFile(source) }),
      });
      await stageImport(zip, stagingOf(mine), { versionRefusal: anyVersion });
      const journal = await journalFor(mine);
      await expect(
        swapIn(mine, journal, async (source, target) => {
          await fs.rename(source, target);
          throw new Error('power cut');
        }),
      ).rejects.toThrow('power cut');
      await swapIn(mine, journal);
      expect(
        query(file, 'SELECT encrypted_private_key FROM local_seat_credentials'),
      ).toEqual([{ encrypted_private_key: key('mine') }]);
      expect(query(file, operations)).toEqual([
        { operation_id: 'mine-create' },
      ]);
      query(file, operation('mine-revoke', 'revoke', 2));
      expect(() => query(file, operation('duplicate', 'revoke', 2))).toThrow(
        /UNIQUE/,
      );
      if (incoming !== 'no database')
        expect(units(mine)).toEqual([{ id: 'atlas' }]);
    },
  );

  it('keeps later seat changes when restoring the same backup twice', async () => {
    const mine = await profile('mine', 'locust', 's');
    const sources = await sourcesOf(mine);
    const file = sources.databases.main;
    addSeat(file, 'mine');
    await exportUserData(sources, zip, { ownBackup: true });
    query(file, operation('mine-revoke', 'revoke', 2));
    query(
      file,
      `UPDATE local_seat_credentials SET encrypted_private_key = '${key('new')}'`,
    );
    for (const previous of ['first', 'second']) {
      await stageImport(zip, stagingOf(mine), { versionRefusal: anyVersion });
      await swapIn(mine, { ...(await journalFor(mine)), previous });
      expect(
        query(file, 'SELECT encrypted_private_key FROM local_seat_credentials'),
      ).toEqual([{ encrypted_private_key: key('new') }]);
      expect(query(file, operations + ' ORDER BY result_generation')).toEqual([
        { operation_id: 'mine-create' },
        { operation_id: 'mine-revoke' },
      ]);
    }
  });

  // See `OWN_DEFINITIONS`: whoever adds a seat column makes this import work.
  it('loses no seat when this computer has a seat column the file lacks', async () => {
    const from = await profile('from', 'atlas', 's');
    addSeat((await sourcesOf(from)).databases.main, 'their');
    await exportUserData(await sourcesOf(from), zip);
    const mine = await profile('mine', 'locust', 's');
    const file = (await sourcesOf(mine)).databases.main;
    addSeat(file, 'mine');
    query(file, "ALTER TABLE local_seat_credentials ADD note DEFAULT 'kept'");
    await stageImport(zip, stagingOf(mine), { versionRefusal: anyVersion });
    const journal = await journalFor(mine);
    await expect(swapIn(mine, journal)).rejects.toThrow(/no column named note/);
    await swapBack(mine, journal);
    expect(
      query(
        file,
        'SELECT encrypted_private_key, note FROM local_seat_credentials',
      ),
    ).toEqual([{ encrypted_private_key: key('mine'), note: 'kept' }]);
    expect(query(file, operations)).toEqual([{ operation_id: 'mine-create' }]);
  });

  it('discards legacy seat history even on a new computer', async () => {
    const from = await profile('from', 'atlas', 's');
    const source = (await sourcesOf(from)).databases.main;
    addSeat(source, 'their');
    query(source, 'DELETE FROM local_seat_credentials');
    await writeZip(zip, {
      ...BASICS,
      'databases/mekstation.db': await fs.readFile(source),
    });
    const empty = path.join(root, 'empty');
    await stageImport(zip, stagingOf(empty), { versionRefusal: anyVersion });
    await swapIn(empty, await journalFor(empty));
    const file = (await sourcesOf(empty)).databases.main;
    query(file, operation('mine-create', 'provision', 1));
    expect(query(file, operations)).toEqual([{ operation_id: 'mine-create' }]);
  });

  it.each([
    [
      'a trigger that puts a seat back',
      'CREATE TRIGGER "ex""tra" AFTER DELETE ON local_seat_credentials BEGIN INSERT INTO local_seat_credentials VALUES (\'two\', \'their-key\'); END',
    ],
    [
      'a trigger that adds a seat later',
      "CREATE TRIGGER extra AFTER INSERT ON custom_units BEGIN INSERT INTO LOCAL_SEAT_CREDENTIALS VALUES ('two', 'their-key'); END",
    ],
    [
      'its seat table named in capitals',
      'ALTER TABLE local_seat_credentials RENAME TO other; ALTER TABLE other RENAME TO LOCAL_SEAT_CREDENTIALS',
    ],
    [
      'only one of the two seat tables',
      'DROP TABLE local_seat_credential_operations',
    ],
  ])('refuses an altered file with %s', async (_what, change) => {
    const from = await profile('from', 'atlas', 's');
    const source = (await sourcesOf(from)).databases.main;
    addSeat(source, 'their');
    const altered = new DatabaseSync(source);
    altered.exec(change);
    altered.close();
    await writeZip(zip, {
      ...BASICS,
      'databases/mekstation.db': await fs.readFile(source),
    });
    const mine = await profile('mine', 'locust', 's');
    addSeat((await sourcesOf(mine)).databases.main, 'mine');
    const before = await snapshot(mine);
    await expect(
      stageImport(zip, stagingOf(mine), { versionRefusal: anyVersion }),
    ).rejects.toThrow(
      /^This file was changed or is damaged\. Nothing was imported\.$/,
    );
    expect(await snapshot(mine)).toEqual(before);
  });

  it('keeps the keys of friends for a game both sides hold', async () => {
    // The same game on both sides, as after playing on from an export.
    const from = await profile('from', 'atlas', 's');
    await exportUserData(await sourcesOf(from), zip);
    const mine = await profile('mine', 'atlas', 's');

    await stageImport(zip, stagingOf(mine), { versionRefusal: anyVersion });
    await swapIn(mine, await journalFor(mine));

    expect(guestKeys(mine)).toEqual([{ key: 'guest of mine' }]);
    expect(awaySeats(mine)).toEqual([
      { session: '' },
      { session: 'seat of mine' },
    ]);
  });

  it('imports into data saved before friends were kept', async () => {
    const from = await profile('from', 'atlas', 's');
    await exportUserData(await sourcesOf(from), zip);
    const mine = await profile('mine', 'locust', 's');
    const older = new DatabaseSync(
      path.join(mine, 'matches', 'multiplayer-matches.db'),
    );
    older.exec('DROP TABLE mp_home_guests; DROP TABLE mp_away_games');
    older.close();

    await stageImport(zip, stagingOf(mine), { versionRefusal: anyVersion });
    await swapIn(mine, await journalFor(mine));

    expect(guestKeys(mine)).toEqual([]);
    expect(devices(mine)).toEqual([{ proof: 'proof of mine' }]);
    expect(signingKey(mine)).toEqual([{ key: 'key of mine' }]);
  });

  it.each([1, 2, 3, 4])(
    'leaves the old data when move %i of the swap fails',
    async (failing) => {
      const from = await profile('from', 'atlas', 's');
      await exportUserData(await sourcesOf(from), zip);
      const mine = await profile('mine', 'locust', 's');
      await stageImport(zip, stagingOf(mine), { versionRefusal: anyVersion });
      const journal = await journalFor(mine);
      let moves = 0;

      await expect(
        swapIn(mine, journal, async (source, target) => {
          moves += 1;
          if (moves === failing) throw new Error('disk trouble');
          await fs.rename(source, target);
        }),
      ).rejects.toThrow('disk trouble');
      await swapBack(mine, journal);

      expect(units(mine)).toEqual([{ id: 'locust' }]);
      expect(
        query(
          path.join(mine, 'matches', 'multiplayer-matches.db'),
          'SELECT match_id AS id FROM mp_matches',
        ),
      ).toEqual([{ id: 'locust-match' }]);
      expect((await fs.readdir(mine)).sort()).toEqual([
        'data',
        STAGING_DIR,
        'matches',
      ]);
    },
  );

  it.each([
    'files/../escape.txt',
    'files/units/../../escape.txt',
    '/etc/escape.txt',
    'files//escape.txt',
    'files\\escape.txt',
    'files/C:/escape.txt',
    'files/units/NUL.txt',
    'files/mekstation.db',
    'files/mekstation.db-wal',
    `files/desktop-settings-${'a'.repeat(32)}.json`,
    'files/.metadata/index.json',
    'databases/other.db',
    'replays/../escape.txt',
    'replays/quick/../../escape.jsonl',
    'replays/quick/nul.jsonl',
    'replays/quick/notes.txt',
    'replays/older-replays-copied.json',
    'surprise.txt',
  ])('refuses the entry %s and changes nothing', async (name) => {
    const mine = await profile('mine', 'locust', 's');
    const before = await snapshot(mine);
    await writeZip(zip, { ...BASICS, [name]: 'x' });

    await expect(
      stageImport(zip, stagingOf(mine), { versionRefusal: anyVersion }),
    ).rejects.toThrow('never does');
    expect(await snapshot(mine)).toEqual(before);
    await expect(fs.access(path.join(root, 'escape.txt'))).rejects.toThrow();
  });

  it('refuses a missing or wrong manifest and damaged content', async () => {
    const mine = await profile('mine', 'locust', 's');
    const before = await snapshot(mine);
    const refuse = async (message: RegExp) => {
      await expect(
        stageImport(zip, stagingOf(mine), { versionRefusal: anyVersion }),
      ).rejects.toThrow(message);
      expect(await snapshot(mine)).toEqual(before);
    };

    const { 'export-info.json': _info, ...noInfo } = BASICS;
    await writeZip(zip, noInfo);
    await refuse(/damaged or is not/);
    await writeZip(zip, { ...BASICS, 'export-info.json': '{"format":"x"}' });
    await refuse(/damaged or is not/);
    await writeZip(zip, {
      ...BASICS,
      'export-info.json': '{"format":"mekstation-export","formatVersion":2}',
    });
    await refuse(/newer version/);
    await writeZip(zip, { ...BASICS, 'databases/mekstation.db': 'not sqlite' });
    await refuse(/changed or is damaged/);
    await fs.writeFile(zip, 'not a zip at all, but long enough to hold one');
    await refuse(/damaged or is not/);

    // One flipped byte in the packed data of an otherwise good export.
    await writeZip(zip, { ...BASICS, 'files/a.txt': 'a'.repeat(4000) });
    const bytes = await fs.readFile(zip);
    bytes[bytes.indexOf('files/a.txt') + 'files/a.txt'.length + 2] ^= 0xff;
    await fs.writeFile(zip, bytes);
    await refuse(/damaged or is not/);
  });

  it('refuses data larger than the free space, declared or real', async () => {
    await writeZip(zip, { ...BASICS, 'files/a.txt': 'a'.repeat(100_000) });
    const staging = path.join(root, 'staging');
    await expect(
      stageImport(zip, staging, {
        versionRefusal: anyVersion,
        freeBytes: async () => 1000,
      }),
    ).rejects.toThrow('not enough free disk space');

    // The table of contents claims 10 bytes; the data unpacks to 100,000.
    const bytes = await fs.readFile(zip);
    const entry = bytes.lastIndexOf('files/a.txt') - 46;
    bytes.writeUInt32LE(10, entry + 24);
    await fs.writeFile(zip, bytes);
    await expect(
      stageImport(zip, staging, {
        versionRefusal: anyVersion,
        freeBytes: async () => 1000,
      }),
    ).rejects.toThrow('damaged or is not');
    await expect(fs.access(staging)).rejects.toThrow();
  });

  it('stops unpacking at the declared size instead of writing a bomb', async () => {
    await writeZip(zip, { 'files/a.txt': 'a'.repeat(1_000_000) });
    const [entry] = await readZipEntries(zip);
    const target = path.join(root, 'unpacked');

    await expect(
      extractZipEntry(zip, { ...entry, size: 10 }, target),
    ).rejects.toThrow('damaged or is not');
    expect((await fs.stat(target)).size).toBe(0);
  });

  it('refuses databases the app says are too new, with its words', async () => {
    const from = await profile('from', 'atlas', 's');
    await exportUserData(await sourcesOf(from), zip);
    const mine = await profile('mine', 'locust', 's');
    const before = await snapshot(mine);
    const versionRefusal = jest.fn(async () => 'Saved by a newer version.');

    await expect(
      stageImport(zip, stagingOf(mine), { versionRefusal }),
    ).rejects.toThrow('Saved by a newer version.');
    expect(versionRefusal).toHaveBeenCalledWith({ main: 7, matches: 1 });
    expect(await snapshot(mine)).toEqual(before);
  });
});
