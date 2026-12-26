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

describe('data import', () => {
  let root: string;
  let zip: string;

  /** A profile as the packaged app lays it out. */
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

  function addSeat(file: string, owner: string) {
    const db = new DatabaseSync(file);
    try {
      db.exec(`
        CREATE TABLE local_seat_credentials (seat_id TEXT PRIMARY KEY, encrypted_private_key TEXT);
        CREATE TABLE local_seat_credential_operations (operation_id TEXT PRIMARY KEY, seat_id TEXT, result_generation INTEGER);
        CREATE UNIQUE INDEX seat_generation ON local_seat_credential_operations (seat_id, result_generation);
        INSERT INTO local_seat_credentials VALUES ('one', '${owner}-key');
        INSERT INTO local_seat_credential_operations VALUES ('${owner}-create', 'one', 1);
      `);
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
        query(
          source,
          "INSERT INTO local_seat_credential_operations VALUES ('their-revoke', 'one', 2)",
        );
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
      ).toEqual([{ encrypted_private_key: 'mine-key' }]);
      expect(query(file, operations)).toEqual([
        { operation_id: 'mine-create' },
      ]);
      query(
        file,
        "INSERT INTO local_seat_credential_operations VALUES ('mine-revoke', 'one', 2)",
      );
      expect(() =>
        query(
          file,
          "INSERT INTO local_seat_credential_operations VALUES ('duplicate', 'one', 2)",
        ),
      ).toThrow(/UNIQUE/);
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
    query(
      file,
      "INSERT INTO local_seat_credential_operations VALUES ('mine-revoke', 'one', 2)",
    );
    query(
      file,
      "UPDATE local_seat_credentials SET encrypted_private_key = 'new-key'",
    );
    for (const previous of ['first', 'second']) {
      await stageImport(zip, stagingOf(mine), { versionRefusal: anyVersion });
      await swapIn(mine, { ...(await journalFor(mine)), previous });
      expect(
        query(file, 'SELECT encrypted_private_key FROM local_seat_credentials'),
      ).toEqual([{ encrypted_private_key: 'new-key' }]);
      expect(query(file, operations + ' ORDER BY result_generation')).toEqual([
        { operation_id: 'mine-create' },
        { operation_id: 'mine-revoke' },
      ]);
    }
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
    query(
      file,
      "INSERT INTO local_seat_credential_operations VALUES ('mine-create', 'one', 1)",
    );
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
  ])('takes no seat from an altered file with %s', async (_what, change) => {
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
    for (const [userData, seats] of [
      [path.join(root, 'empty'), []],
      [mine, [{ encrypted_private_key: 'mine-key' }]],
    ] as const) {
      await stageImport(zip, stagingOf(userData), {
        versionRefusal: anyVersion,
      });
      await swapIn(userData, await journalFor(userData));
      const file = (await sourcesOf(userData)).databases.main;
      query(file, "INSERT INTO custom_units VALUES ('later')");
      expect(
        query(file, 'SELECT encrypted_private_key FROM local_seat_credentials'),
      ).toEqual(seats);
    }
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
    await refuse(/database in the export is damaged/);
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
