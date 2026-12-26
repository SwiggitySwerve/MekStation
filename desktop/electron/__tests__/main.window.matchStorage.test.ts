import { EventEmitter } from 'events';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import type * as MainWindow from '../main.window';
import type * as MainWindows from '../main.windows';

const mockSpawn = jest.fn();
const mockShowMessageBox = jest.fn(async (..._args: unknown[]) => ({
  response: 0,
}));
jest.mock('child_process', () => ({
  spawn: (...args: unknown[]) => mockSpawn(...args),
  spawnSync: jest.fn(),
}));

jest.mock('electron', () => ({
  app: { isPackaged: true, quit: jest.fn() },
  BrowserWindow: jest.fn(() => ({
    isDestroyed: () => false,
    loadURL: jest.fn(async () => undefined),
    on: jest.fn(),
    once: jest.fn(),
    webContents: { on: jest.fn(), setWindowOpenHandler: jest.fn() },
  })),
  dialog: {
    showMessageBox: (...args: unknown[]) => mockShowMessageBox(...args),
  },
  screen: {},
  session: {
    defaultSession: { webRequest: { onHeadersReceived: jest.fn() } },
  },
  shell: {},
}));

const DB = 'multiplayer-matches.db';

let root: string;
let userDataPath: string;
let installedData: string;
const resourcesPath = Object.getOwnPropertyDescriptor(process, 'resourcesPath');
const inheritedOverride = process.env.MULTIPLAYER_DB_PATH;

/** Launches the packaged window and returns the server's environment. */
async function launchedServerEnv(): Promise<NodeJS.ProcessEnv> {
  // The embedded server and the resolved path live for one app run.
  jest.resetModules();
  const { createMainWindow } =
    jest.requireActual<typeof MainWindow>('../main.window');
  const { AppWindows } =
    jest.requireActual<typeof MainWindows>('../main.windows');
  const spawned = new Promise<NodeJS.ProcessEnv>((resolve) => {
    mockSpawn.mockImplementation(
      (_exe: string, _args: string[], options: { env: NodeJS.ProcessEnv }) => {
        resolve(options.env);
        return Object.assign(new EventEmitter(), {
          stdout: new EventEmitter(),
        });
      },
    );
  });
  await createMainWindow({
    appPath: path.join(root, 'app'),
    config: {
      autoSaveInterval: 30000,
      developmentMode: false,
      enableAutoUpdater: false,
      enableSystemTray: false,
      updateCheckIntervalMs: 3600000,
      windowBounds: {
        width: 1280,
        height: 800,
        minWidth: 1024,
        minHeight: 720,
      },
    },
    getAppIcon: () => 'icon.png',
    windows: new AppWindows(jest.fn()),
    recentFilesService: null,
    settingsService: null,
    userDataPath,
  });
  return spawned;
}

describe('packaged multiplayer match storage', () => {
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'match-storage-'));
    userDataPath = path.join(root, 'userData');
    installedData = path.join(root, 'resources', 'next-standalone', 'data');
    Object.defineProperty(process, 'resourcesPath', {
      configurable: true,
      value: path.join(root, 'resources'),
    });
    delete process.env.MULTIPLAYER_DB_PATH;
    mockShowMessageBox.mockClear();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    if (resourcesPath) {
      Object.defineProperty(process, 'resourcesPath', resourcesPath);
    } else {
      Reflect.deleteProperty(process, 'resourcesPath');
    }
    if (inheritedOverride === undefined) delete process.env.MULTIPLAYER_DB_PATH;
    else process.env.MULTIPLAYER_DB_PATH = inheritedOverride;
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('stores matches in user data, outside the install and backed-up folders', async () => {
    const env = await launchedServerEnv();
    expect(env.DATABASE_PATH).toBe(
      path.join(userDataPath, 'data', 'mekstation.db'),
    );
    expect(env.MULTIPLAYER_DB_PATH).toBe(
      path.join(userDataPath, 'matches', DB),
    );
  });

  it('adopts matches an earlier version saved in the install folder before the server starts', async () => {
    fs.mkdirSync(installedData, { recursive: true });
    fs.writeFileSync(path.join(installedData, DB), 'old matches');
    fs.writeFileSync(path.join(installedData, `${DB}-wal`), 'latest turns');

    const env = await launchedServerEnv();

    const target = path.join(userDataPath, 'matches', DB);
    expect(env.MULTIPLAYER_DB_PATH).toBe(target);
    expect(fs.readFileSync(target, 'utf8')).toBe('old matches');
    expect(fs.readFileSync(`${target}-wal`, 'utf8')).toBe('latest turns');
  });

  it('keeps replays in user data and adopts those saved in the install folder before the server starts', async () => {
    const recording = path.join('simulation-reports', 'quick', 'one.jsonl');
    const old = path.join(installedData, '..', recording);
    fs.mkdirSync(path.dirname(old), { recursive: true });
    fs.writeFileSync(old, 'replay');

    const env = await launchedServerEnv();

    expect(env.REPLAY_LIBRARY_ROOT).toBe(userDataPath);
    expect(fs.readFileSync(path.join(userDataPath, recording), 'utf8')).toBe(
      'replay',
    );
  });

  it('tells the player once where matches it did not adopt are kept', async () => {
    const rescued = path.join(userDataPath, 'pre-update-matches');
    for (const dir of [rescued, path.join(userDataPath, 'matches')]) {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, DB), dir);
    }
    await launchedServerEnv();
    await launchedServerEnv();
    expect(mockShowMessageBox).toHaveBeenCalledTimes(1);
    expect(mockShowMessageBox).toHaveBeenCalledWith(
      expect.objectContaining({ detail: expect.stringContaining(rescued) }),
    );
  });

  it('keeps an explicit MULTIPLAYER_DB_PATH', async () => {
    const chosen = path.join(root, 'elsewhere', 'matches.db');
    process.env.MULTIPLAYER_DB_PATH = chosen;
    const env = await launchedServerEnv();
    expect(env.MULTIPLAYER_DB_PATH).toBe(chosen);
  });
});
