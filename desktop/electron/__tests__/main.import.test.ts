import * as fs from 'fs/promises';
import { DatabaseSync } from 'node:sqlite';
import * as os from 'os';
import * as path from 'path';

const mockShowOpenDialog = jest.fn();
const mockShowMessageBox = jest.fn(async () => ({ response: 0 }));
jest.mock('electron', () => ({
  app: { whenReady: () => Promise.resolve() },
  BrowserWindow: jest.fn(),
  dialog: {
    showOpenDialog: mockShowOpenDialog,
    showMessageBox: mockShowMessageBox,
  },
}));

import { exportUserData } from '../../services/local/dataExport';
import { readJournal, STAGING_DIR } from '../../services/local/dataSwap';
import {
  DEFAULT_DESKTOP_SETTINGS,
  Result,
  ResultType,
} from '../../types/BaseTypes';
import { DataImport, resumeImport } from '../main.import';

describe('desktop data import', () => {
  let root: string;
  let mine: string;
  let zip: string;
  const restart = jest.fn();
  const applySettings = jest.fn(
    async (): Promise<ResultType<void, string>> => Result.success(undefined),
  );
  const setCookies = jest.fn(async (_: unknown) => undefined);
  const asking = {} as never;
  const release = jest.fn();
  const holdOtherWindows = jest.fn(() => release);

  const databasesOf = (userData: string) => ({
    main: path.join(userData, 'data', 'mekstation.db'),
    matches: path.join(userData, 'matches', 'multiplayer-matches.db'),
    olderMatches: [],
  });

  async function profile(name: string, unit: string) {
    const userData = path.join(root, name);
    await fs.mkdir(path.join(userData, 'data'), { recursive: true });
    const db = new DatabaseSync(databasesOf(userData).main);
    db.exec(
      `CREATE TABLE custom_units (id TEXT); INSERT INTO custom_units VALUES ('${unit}')`,
    );
    db.close();
    return userData;
  }

  /** A page's browser storage as it lies on the disk before it is used. */
  async function pageData(text: string) {
    const file = path.join(root, `page-${Math.random()}.json`);
    await fs.writeFile(file, text);
    return file;
  }

  /** What the restore page reads, in parts, or null. */
  async function pendingText(importing: DataImport) {
    const size = await importing.pendingPageData();
    if (size === null) return null;
    const parts: Uint8Array[] = [];
    for (let at = 0; ; ) {
      const part = await importing.readPageData(at, null);
      if (part.length === 0) break;
      parts.push(part);
      at += part.length;
    }
    expect(Buffer.concat(parts)).toHaveLength(size);
    return Buffer.concat(parts).toString('utf8');
  }

  /** Adds a solo campaign as the server stores one, signed in or not. */
  function addSolo(userData: string, id: string) {
    const db = new DatabaseSync(databasesOf(userData).main);
    const payload = JSON.stringify({
      campaignId: id,
      instanceId: 'host',
      authority: { role: 'source' },
      body: { id, activePreset: 'standard' },
    });
    db.exec(`
      CREATE TABLE campaigns (id TEXT, payload TEXT);
      CREATE TABLE campaign_host_instance (id INTEGER, instance_id TEXT);
      CREATE TABLE solo_campaign_owners (campaign_id TEXT, instance_id TEXT, owner_id TEXT, credential_hash BLOB);
      CREATE TABLE solo_campaign_workspaces (campaign_id TEXT, owner_id TEXT);
      INSERT INTO campaigns VALUES ('${id}', '${payload}');
      INSERT INTO campaign_host_instance VALUES (1, 'host');
      INSERT INTO solo_campaign_owners VALUES ('${id}', 'host', 'owner', x'01');
      INSERT INTO solo_campaign_workspaces VALUES ('${id}', 'owner');`);
    db.close();
  }

  function units(userData: string) {
    const db = new DatabaseSync(databasesOf(userData).main);
    try {
      return db.prepare('SELECT id FROM custom_units').all();
    } finally {
      db.close();
    }
  }

  function campaignBodies(userData: string): unknown[] {
    const db = new DatabaseSync(databasesOf(userData).main);
    try {
      return db
        .prepare('SELECT payload FROM campaigns')
        .all()
        .map(({ payload }) => JSON.parse(String(payload)).body);
    } finally {
      db.close();
    }
  }

  const importer = (freeBytes?: () => Promise<number>) =>
    new DataImport(
      {
        freeBytes,
        appOrigin: 'http://127.0.0.1:3001',
        appVersion: '1.0.0',
        applySettings,
        databases: async () => databasesOf(mine),
        holdOtherWindows,
        getSettings: () => DEFAULT_DESKTOP_SETTINGS,
        setCookies,
        userDataPath: mine,
        versionRefusal: async () => null,
      },
      restart,
    );

  /** Confirms the picked export and runs what the next start runs. */
  async function confirmAndRestart(): Promise<DataImport> {
    const first = importer();
    await expect(first.inspect(asking)).resolves.toMatchObject({
      status: 'ready',
      incoming: { customUnits: 1 },
      current: { customUnits: 1 },
    });
    await expect(
      first.apply(await pageData('{"old":true}'), asking),
    ).resolves.toEqual({
      status: 'restarting',
    });
    await resumeImport(mine);
    return importer();
  }

  beforeEach(async () => {
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'mekstation-import-'));
    zip = path.join(root, 'theirs.zip');
    const theirs = await profile('theirs', 'atlas');
    await exportUserData(
      {
        appVersion: '1.0.0',
        browserDataFile: await pageData('{"new":true}'),
        databases: databasesOf(theirs),
        settings: { ...DEFAULT_DESKTOP_SETTINGS, maxRecentFiles: 33 },
        userDataPath: theirs,
      },
      zip,
    );
    mine = await profile('mine', 'locust');
    mockShowOpenDialog.mockResolvedValue({ canceled: false, filePaths: [zip] });
  });

  afterEach(() => fs.rm(root, { recursive: true, force: true }));

  it('changes nothing until confirmed, and nothing after a cancel', async () => {
    const asked = importer();
    await asked.inspect(asking);
    expect(units(mine)).toEqual([{ id: 'locust' }]);
    await asked.cancel();
    expect(await fs.readdir(mine)).toEqual(['data']);
    await expect(
      asked.apply(await pageData('{}'), asking),
    ).resolves.toMatchObject({
      status: 'failed',
    });
    expect(restart).not.toHaveBeenCalled();
  });

  it('changes nothing when the disk has no room for the page data', async () => {
    const asked = importer(async () => 11);
    await asked.inspect(asking);
    await expect(
      asked.apply(await pageData('{}'), asking),
    ).resolves.toMatchObject({
      status: 'failed',
      error: expect.stringContaining('not enough free disk space'),
    });
    expect(release).toHaveBeenCalledTimes(1);
    expect(restart).not.toHaveBeenCalled();
    expect(await readJournal(mine)).toBeNull();
    expect(units(mine)).toEqual([{ id: 'locust' }]);
  });

  it('shows page data only of a checked file, and only to the window that asked', async () => {
    const asked = importer();
    const none = 'There is no page data to read.';
    await expect(asked.readPageData(0, asking)).rejects.toThrow(none);
    await asked.inspect(asking);
    const part = await asked.readPageData(5, asking);
    expect(Buffer.from(part).toString()).toBe('":true}');
    expect(await asked.readPageData(12, asking)).toHaveLength(0);
    await expect(asked.readPageData(0, {} as never)).rejects.toThrow(none);
    await expect(asked.readPageData('0', asking)).rejects.toThrow(none);
    await asked.cancel();
    await expect(asked.readPageData(0, asking)).rejects.toThrow(none);
  });

  it('holds the other windows before anything is written, and lets them go when it fails', async () => {
    const asked = importer();
    await expect(
      asked.apply(await pageData('{}'), asking),
    ).resolves.toMatchObject({
      status: 'failed',
    });
    expect(holdOtherWindows).not.toHaveBeenCalled();

    await asked.inspect(asking);
    // Another window never saw this file, so it cannot confirm it.
    await expect(
      asked.apply(await pageData('{}'), {} as never),
    ).resolves.toMatchObject({
      status: 'failed',
    });
    expect(holdOtherWindows).not.toHaveBeenCalled();
    // A file where the backup folder goes makes the first write fail.
    await fs.writeFile(path.join(mine, 'import-backups'), 'in the way');
    await expect(
      asked.apply(await pageData('{}'), asking),
    ).resolves.toMatchObject({
      status: 'failed',
    });
    expect(holdOtherWindows).toHaveBeenCalledWith(asking);
    expect(release).toHaveBeenCalledTimes(1);

    await fs.rm(path.join(mine, 'import-backups'));
    await expect(asked.apply(await pageData('{}'), asking)).resolves.toEqual({
      status: 'restarting',
    });
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('keeps a backup, replaces the files and hands the page its data', async () => {
    const after = await confirmAndRestart();

    expect(units(mine)).toEqual([{ id: 'atlas' }]);
    expect(await pendingText(after)).toBe('{"new":true}');
    const backups = await fs.readdir(path.join(mine, 'import-backups'));
    expect(backups).toEqual([expect.stringMatching(/^before-import-.*\.zip$/)]);

    await after.finishPageData(null);
    expect(applySettings).toHaveBeenCalledWith(
      expect.objectContaining({ maxRecentFiles: 33 }),
    );
    expect(applySettings).toHaveBeenCalledWith(
      expect.not.objectContaining({ windowBounds: expect.anything() }),
    );
    expect(await readJournal(mine)).toBeNull();
    await expect(fs.access(path.join(mine, STAGING_DIR))).rejects.toThrow();

    // The backup holds what was there before and imports like any export.
    mockShowOpenDialog.mockResolvedValue({
      canceled: false,
      filePaths: [path.join(mine, 'import-backups', backups[0])],
    });
    await (await confirmAndRestart()).finishPageData(null);
    expect(units(mine)).toEqual([{ id: 'locust' }]);
  });

  it('says why imported settings were not applied, and keeps the data', async () => {
    const after = await confirmAndRestart();
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {});
    applySettings.mockResolvedValueOnce(Result.error('disk is full'));

    await after.finishPageData(null);

    expect(logged).toHaveBeenCalledWith(
      'Imported settings were not applied:',
      new Error('disk is full'),
    );
    logged.mockRestore();
    expect(units(mine)).toEqual([{ id: 'atlas' }]);
    expect(await readJournal(mine)).toBeNull();
  });

  it('signs this app in to the solo campaigns of the file, and undoes the import when it cannot', async () => {
    const theirs = path.join(root, 'theirs');
    addSolo(theirs, 'red:1');
    zip = path.join(root, 'solo.zip');
    await exportUserData(
      {
        appVersion: '1.0.0',
        browserDataFile: await pageData('{}'),
        databases: databasesOf(theirs),
        settings: DEFAULT_DESKTOP_SETTINGS,
        userDataPath: theirs,
      },
      zip,
    );
    mockShowOpenDialog.mockResolvedValue({ canceled: false, filePaths: [zip] });
    const asked = importer();
    await expect(asked.inspect(asking)).resolves.toMatchObject({
      soloCampaigns: 1,
    });
    await asked.cancel();
    expect(setCookies).not.toHaveBeenCalled();

    setCookies.mockRejectedValueOnce(new Error('jar is locked'));
    await (await confirmAndRestart()).finishPageData(null);
    expect(applySettings).not.toHaveBeenCalled();
    expect(await readJournal(mine)).toMatchObject({
      state: 'rollback',
      error: expect.stringContaining('jar is locked'),
    });
    await resumeImport(mine);
    expect(units(mine)).toEqual([{ id: 'locust' }]);
    await importer().finishPageData(null);

    setCookies.mockClear();
    await (await confirmAndRestart()).finishPageData(null);
    expect(setCookies).toHaveBeenCalledWith([
      expect.objectContaining({
        url: 'http://127.0.0.1:3001/api/campaigns/red%3A1/solo',
        path: '/api/campaigns/red%3A1/solo',
        httpOnly: true,
        sameSite: 'strict',
        value: expect.stringMatching(/^[a-f0-9]{64}$/),
      }),
    ]);
    // What a campaign was made from comes along with it.
    expect(campaignBodies(mine)).toEqual([
      { id: 'red:1', activePreset: 'standard' },
    ]);
    // The sign-in is in the cookie jar alone once the import is over.
    await expect(fs.access(path.join(mine, STAGING_DIR))).rejects.toThrow();
  });

  it('puts everything back when the page data cannot be written', async () => {
    const after = await confirmAndRestart();
    await after.finishPageData('Storage is full');
    expect(restart).toHaveBeenCalledTimes(2);

    await resumeImport(mine);
    expect(units(mine)).toEqual([{ id: 'locust' }]);
    const undone = importer();
    expect(await pendingText(undone)).toBe('{"old":true}');
    await undone.finishPageData(null);
    expect(await readJournal(mine)).toBeNull();
    expect(applySettings).not.toHaveBeenCalled();
  });
});
