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
import { DEFAULT_DESKTOP_SETTINGS } from '../../types/BaseTypes';
import { DataImport, resumeImport } from '../main.import';

describe('desktop data import', () => {
  let root: string;
  let mine: string;
  let zip: string;
  const restart = jest.fn();
  const applySettings = jest.fn(async () => undefined);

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

  function units(userData: string) {
    const db = new DatabaseSync(databasesOf(userData).main);
    try {
      return db.prepare('SELECT id FROM custom_units').all();
    } finally {
      db.close();
    }
  }

  const importer = () =>
    new DataImport(
      {
        appVersion: '1.0.0',
        applySettings,
        databases: async () => databasesOf(mine),
        getMainWindow: () => ({}) as never,
        getSettings: () => DEFAULT_DESKTOP_SETTINGS,
        userDataPath: mine,
        versionRefusal: async () => null,
      },
      restart,
    );

  /** Confirms the picked export and runs what the next start runs. */
  async function confirmAndRestart(): Promise<DataImport> {
    const first = importer();
    await expect(first.inspect()).resolves.toMatchObject({
      status: 'ready',
      incoming: { customUnits: 1 },
      current: { customUnits: 1 },
    });
    await expect(first.apply('{"old":true}')).resolves.toEqual({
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
        browserData: '{"new":true}',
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
    await asked.inspect();
    expect(units(mine)).toEqual([{ id: 'locust' }]);
    await asked.cancel();
    expect(await fs.readdir(mine)).toEqual(['data']);
    await expect(asked.apply('{}')).resolves.toMatchObject({
      status: 'failed',
    });
    expect(restart).not.toHaveBeenCalled();
  });

  it('keeps a backup, replaces the files and hands the page its data', async () => {
    const after = await confirmAndRestart();

    expect(units(mine)).toEqual([{ id: 'atlas' }]);
    expect(await after.pendingPageData()).toBe('{"new":true}');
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
    (await confirmAndRestart()).finishPageData(null);
    expect(units(mine)).toEqual([{ id: 'locust' }]);
  });

  it('puts everything back when the page data cannot be written', async () => {
    const after = await confirmAndRestart();
    await after.finishPageData('Storage is full');
    expect(restart).toHaveBeenCalledTimes(2);

    await resumeImport(mine);
    expect(units(mine)).toEqual([{ id: 'locust' }]);
    const undone = importer();
    expect(await undone.pendingPageData()).toBe('{"old":true}');
    await undone.finishPageData(null);
    expect(await readJournal(mine)).toBeNull();
    expect(applySettings).not.toHaveBeenCalled();
  });
});
