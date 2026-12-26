import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';

type Listener = (...args: unknown[]) => unknown;

const mockWindows: MockWindow[] = [];
const mockOpenExternal = jest.fn();
const mockPendingPageData = jest.fn<Promise<string | null>, []>();
const mockServerReady = jest.fn(() => true);
const mockWaitUntilReady = jest.fn(async () => undefined);
const mockGetEmbeddedServer = jest.fn(() => ({
  waitUntilReady: mockWaitUntilReady,
}));

class MockWindow {
  private readonly listeners: Record<string, Listener[]> = {};
  destroyed = false;
  bounds = { x: 0, y: 0, width: 1400, height: 900 };
  readonly webContents = {
    getURL: () => '',
    off: jest.fn(),
    on: jest.fn(),
    openDevTools: jest.fn(),
    send: jest.fn(),
    setWindowOpenHandler: jest.fn(),
  };
  readonly loadURL = jest.fn(async (_url: string) => undefined);
  readonly show = jest.fn();
  readonly focus = jest.fn();
  readonly maximize = jest.fn();
  constructor(readonly options: Record<string, unknown>) {
    mockWindows.push(this);
  }
  on(event: string, listener: Listener) {
    (this.listeners[event] ??= []).push(listener);
  }
  once(event: string, listener: Listener) {
    this.on(event, listener);
  }
  emit(event: string) {
    for (const listener of this.listeners[event] ?? []) listener();
  }
  destroy() {
    this.destroyed = true;
    this.emit('closed');
  }
  isDestroyed = () => this.destroyed;
  isMaximized = () => false;
  getBounds = () => this.bounds;
  getNormalBounds = () => this.bounds;
}

jest.mock('electron', () => ({
  app: { isPackaged: false, quit: jest.fn() },
  BrowserWindow: jest.fn(
    (options: Record<string, unknown>) => new MockWindow(options),
  ),
  dialog: { showMessageBox: jest.fn() },
  screen: {
    getAllDisplays: () => [
      { bounds: { x: 0, y: 0, width: 1920, height: 1080 } },
    ],
    getPrimaryDisplay: () => ({
      bounds: { x: 0, y: 0, width: 1920, height: 1080 },
    }),
    getDisplayMatching: () => ({
      workArea: { x: 0, y: 0, width: 1920, height: 1040 },
    }),
  },
  session: {
    defaultSession: { webRequest: { onHeadersReceived: jest.fn() } },
  },
  shell: { openExternal: mockOpenExternal },
}));
jest.mock('../main.import', () => ({
  pendingPageDataFile: () => mockPendingPageData(),
  restartApp: jest.fn(),
  undoImport: jest.fn(),
}));
jest.mock('../main.server', () => ({
  getEmbeddedServer: () => mockGetEmbeddedServer(),
  isEmbeddedServerReady: () => mockServerReady(),
  SERVER_READY_TIMEOUT_MS: 1000,
}));

import { createMainWindow, openAppWindow } from '../main.window';
import { AppWindows } from '../main.windows';

const APP = 'http://127.0.0.1:3001';
const flush = () => new Promise((resolve) => setImmediate(resolve));

function context({ developmentMode = false, settingsService = null } = {}) {
  const showPageCommands = jest.fn();
  return {
    appPath: '/nowhere/app',
    config: {
      autoSaveInterval: 30000,
      developmentMode,
      enableAutoUpdater: false,
      enableSystemTray: false,
      updateCheckIntervalMs: 3600000,
      windowBounds: {
        width: 1400,
        height: 900,
        minWidth: 1024,
        minHeight: 768,
      },
    },
    getAppIcon: () => 'icon.png',
    settingsService: settingsService as never,
    showPageCommands,
    userDataPath: '/nowhere/userData',
    windows: new AppWindows(showPageCommands),
  };
}

const open = async (
  ...args: Parameters<typeof openAppWindow>
): Promise<MockWindow> =>
  (await openAppWindow(...args)) as unknown as MockWindow;

const openHandler = (window: MockWindow) =>
  window.webContents.setWindowOpenHandler.mock.calls[0][0] as (details: {
    url: string;
  }) => { action: string };

beforeEach(() => {
  jest.clearAllMocks();
  mockWindows.length = 0;
  mockPendingPageData.mockResolvedValue(null);
  mockServerReady.mockReturnValue(true);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('new window', () => {
  it('loads the start page of the running server, with no restore or reopened unit', async () => {
    const reopening = {
      get: () => false,
      getAll: () => ({ reopenLastUnit: true, rememberWindowState: false }),
    };
    const ctx = context({
      developmentMode: true,
      settingsService: reopening as never,
    });
    await createMainWindow({
      ...ctx,
      recentFilesService: {
        getMostRecent: () => ({ id: 'atlas' }),
      } as never,
    });
    const second = await open(ctx);

    const reopens = (window: MockWindow) =>
      window.webContents.on.mock.calls.filter(
        ([event]) => event === 'did-finish-load',
      ).length;
    expect(reopens(mockWindows[0])).toBe(1);
    expect(reopens(second)).toBe(0);
    expect(second.loadURL.mock.calls).toEqual([['http://localhost:3600']]);
    expect(mockGetEmbeddedServer).not.toHaveBeenCalled();
  });

  it('sits 30 px from the window in front, at its size and on the display', async () => {
    const ctx = context();
    const first = await open(ctx);
    first.bounds = { x: 100, y: 100, width: 1200, height: 800 };
    const second = await open(ctx);
    expect(second.options).toMatchObject({
      x: 130,
      y: 130,
      width: 1200,
      height: 800,
    });
    expect(second.loadURL.mock.calls).toEqual([[APP]]);
    expect(mockGetEmbeddedServer).not.toHaveBeenCalled();

    second.bounds = { x: 1000, y: 500, width: 1200, height: 800 };
    second.emit('focus');
    expect((await open(ctx)).options).toMatchObject({ x: 720, y: 240 });
  });

  it('is shown when ready even though the app was told to start minimized', async () => {
    const minimized = {
      get: () => true,
      getAll: () => ({ rememberWindowState: false }),
    };
    const window = await open(context({ settingsService: minimized as never }));
    window.emit('ready-to-show');
    expect(window.show).toHaveBeenCalled();
  });

  it('waits behind the loading page while the server is still starting', async () => {
    mockServerReady.mockReturnValue(false);
    process.env.MULTIPLAYER_DB_PATH = '/nowhere/matches.db';
    const userDataPath = await fs.mkdtemp(path.join(os.tmpdir(), 'windows-'));
    const window = await open({ ...context(), userDataPath });
    for (let turn = 0; turn < 200 && window.loadURL.mock.calls.length < 2; ) {
      await new Promise((resolve) => setTimeout(resolve, 5));
      turn++;
    }
    delete process.env.MULTIPLAYER_DB_PATH;
    await fs.rm(userDataPath, { recursive: true, force: true });

    expect(window.loadURL.mock.calls).toEqual([
      [expect.stringMatching(/^data:text\/html/)],
      [APP],
    ]);
  });

  it('is not left unseen when its page cannot load', async () => {
    const BrowserWindow = jest.requireMock('electron').BrowserWindow;
    BrowserWindow.mockImplementationOnce((options: Record<string, unknown>) => {
      const window = new MockWindow(options);
      window.loadURL.mockRejectedValue(new Error('ERR_FAILED'));
      return window;
    });
    const window = await open(context());
    await flush();
    expect(window.show).toHaveBeenCalled();
  });

  it('is refused while an import is replacing the data', async () => {
    const ctx = context();
    const first = await open(ctx);
    mockPendingPageData.mockResolvedValueOnce('/new-browser-data.json');
    expect(await openAppWindow(ctx)).toBeNull();
    expect(
      jest.requireMock('electron').dialog.showMessageBox,
    ).toHaveBeenCalled();

    const other = await open(ctx);
    const release = ctx.windows.holdOthers(first as never);
    expect(other.destroyed).toBe(true);
    expect(first.destroyed).toBe(false);
    expect(await openAppWindow(ctx)).toBeNull();
    release();
    expect(await openAppWindow(ctx)).not.toBeNull();
  });
});

describe('links that ask for a new window', () => {
  it('opens an app address in an app window with the same limits', async () => {
    const first = await open(context());

    expect(openHandler(first)({ url: `${APP}/units` })).toEqual({
      action: 'deny',
    });
    await flush();

    const second = mockWindows[1];
    expect(second.loadURL).toHaveBeenCalledWith(`${APP}/units`);
    expect(second.options.webPreferences).toEqual(first.options.webPreferences);
    expect(second.options.webPreferences).toMatchObject({
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    });
    const navigate = second.webContents.on.mock.calls.find(
      ([event]) => event === 'will-navigate',
    )?.[1];
    const event = { preventDefault: jest.fn() };
    navigate(event, 'file:///etc/passwd');
    expect(event.preventDefault).toHaveBeenCalled();
    openHandler(second)({ url: 'https://example.com/' });
    expect(mockOpenExternal).toHaveBeenCalledWith('https://example.com/');
  });

  it.each([
    'http://127.0.0.1:3001.example.com/',
    'http://127.0.0.1:3002/',
    `blob:${APP}/1234`,
  ])('opens no window for %s', async (url) => {
    const first = await open(context());

    expect(openHandler(first)({ url })).toEqual({ action: 'deny' });
    await flush();

    expect(mockWindows).toHaveLength(1);
    expect(mockOpenExternal).not.toHaveBeenCalled();
  });
});

describe('the windows of the app', () => {
  it('puts the menu and the main window on the one last focused', async () => {
    const ctx = context();
    const first = await open(ctx);
    const second = await open(ctx);
    expect(ctx.windows.main).toBe(first);

    second.emit('focus');
    ctx.windows.setPageCommands(second as never, ['file:print']);
    ctx.windows.setPageCommands(first as never, ['file:save']);
    expect(ctx.windows.main).toBe(second);
    expect(ctx.showPageCommands).toHaveBeenLastCalledWith(['file:print']);

    first.emit('focus');
    expect(ctx.showPageCommands).toHaveBeenLastCalledWith(['file:save']);

    first.destroy();
    expect(second.destroyed).toBe(false);
    expect(ctx.windows.main).toBe(second);
    expect(ctx.showPageCommands).toHaveBeenLastCalledWith(['file:print']);

    second.destroy();
    expect(ctx.windows.main).toBeNull();
    expect(ctx.showPageCommands).toHaveBeenLastCalledWith([]);
  });

  it('sends a broadcast to every window', async () => {
    const ctx = context();
    const first = await open(ctx);
    const second = await open(ctx);

    ctx.windows.broadcast('recent-files:on-update', []);

    for (const window of [first, second]) {
      expect(window.webContents.send).toHaveBeenCalledWith(
        'recent-files:on-update',
        [],
      );
    }
  });

  it('saves the bounds of closing windows one after the other', async () => {
    const saved: number[] = [];
    let finishFirst!: () => void;
    const settings = {
      get: () => false,
      getAll: () => ({ rememberWindowState: false }),
      updateWindowBounds: jest.fn(({ x }: { x: number }) => {
        saved.push(x);
        return saved.length === 1
          ? new Promise<void>((resolve) => (finishFirst = resolve))
          : Promise.resolve();
      }),
    };
    const ctx = context({ settingsService: settings as never });
    const first = await open(ctx);
    const second = await open(ctx);
    first.bounds = { ...first.bounds, x: 1 };
    second.bounds = { ...second.bounds, x: 2 };

    first.emit('close');
    second.emit('close');
    await flush();
    expect(saved).toEqual([1]);
    finishFirst();
    await flush();
    expect(saved).toEqual([1, 2]);
  });
});
