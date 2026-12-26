const mockOpenExternal = jest.fn();
const mockOnHeadersReceived = jest.fn();
const mockBrowserWindowConstructor = jest.fn();
const mockShowMessageBox = jest.fn();
const mockDockShow = jest.fn();
const mockApp: {
  dock?: { show: jest.Mock };
  isPackaged: boolean;
  quit: jest.Mock;
} = {
  dock: { show: mockDockShow },
  isPackaged: false,
  quit: jest.fn(),
};

const mockWebContents = {
  on: jest.fn(),
  once: jest.fn(),
  openDevTools: jest.fn(),
  setWindowOpenHandler: jest.fn(),
};

const mockWindow = {
  close: jest.fn(),
  focus: jest.fn(),
  getBounds: jest.fn(() => ({ x: 0, y: 0, width: 1280, height: 800 })),
  hide: jest.fn(),
  isDestroyed: jest.fn(() => false),
  isMaximized: jest.fn(() => false),
  loadURL: jest.fn(async () => undefined),
  maximize: jest.fn(),
  minimize: jest.fn(),
  on: jest.fn(),
  once: jest.fn(),
  show: jest.fn(),
  unmaximize: jest.fn(),
  webContents: mockWebContents,
};

jest.mock('electron', () => ({
  app: mockApp,
  BrowserWindow: mockBrowserWindowConstructor,
  dialog: {
    showMessageBox: mockShowMessageBox,
  },
  screen: {
    getAllDisplays: jest.fn(() => [
      { bounds: { x: 0, y: 0, width: 1920, height: 1080 } },
    ]),
    getPrimaryDisplay: jest.fn(() => ({
      bounds: { x: 0, y: 0, width: 1920, height: 1080 },
    })),
  },
  session: {
    defaultSession: {
      webRequest: {
        onHeadersReceived: mockOnHeadersReceived,
      },
    },
  },
  shell: {
    openExternal: mockOpenExternal,
  },
}));

import { createMainWindow } from '../main.window';
import { AppWindows } from '../main.windows';

function context() {
  return {
    appPath: 'E:/Projects/MekStation/desktop/dist/electron',
    config: {
      autoSaveInterval: 30000,
      developmentMode: true,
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
    shouldHideToTray: jest.fn(() => false),
    userDataPath: 'E:/tmp/mekstation-user-data',
  };
}

describe('desktop main window security boundaries', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockApp.dock = { show: mockDockShow };
    mockBrowserWindowConstructor.mockImplementation(() => mockWindow);
  });

  it('enables Electron sandboxing and pins CSP headers in the main process', async () => {
    await createMainWindow(context());

    expect(mockBrowserWindowConstructor).toHaveBeenCalledWith(
      expect.objectContaining({
        webPreferences: expect.objectContaining({
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
        }),
      }),
    );
    expect(mockOnHeadersReceived).toHaveBeenCalledWith(expect.any(Function));
  });

  // macOS keeps an app running without windows. A page that closes itself
  // gives its window only `closed`, never `close`.
  it('ends the app when the page of an unfinished import is closed', async () => {
    await createMainWindow(context());
    const emit = (from: { on: jest.Mock }, name: string, ...args: unknown[]) =>
      from.on.mock.calls
        .filter(([event]) => event === name)
        .forEach(([, handler]) => handler(...args));
    const showThenClose = (page: string) => {
      const url = `http://127.0.0.1:3001${page}`;
      emit(mockWebContents, 'did-navigate', {}, url);
      emit(mockWindow, 'closed');
    };

    showThenClose('/');
    expect(mockApp.quit).not.toHaveBeenCalled();
    showThenClose('/data-restore');
    expect(mockApp.quit).toHaveBeenCalledTimes(1);
  });

  it('blocks renderer navigation away from the expected app origin', async () => {
    await createMainWindow(context());

    const willNavigateCall = mockWebContents.on.mock.calls.find(
      ([channel]) => channel === 'will-navigate',
    );
    expect(willNavigateCall).toBeDefined();

    const handler = willNavigateCall?.[1] as
      | ((event: { preventDefault: jest.Mock }, url: string) => void)
      | undefined;
    const event = { preventDefault: jest.fn() };

    handler?.(event, 'file:///C:/Users/example/secrets.txt');

    expect(event.preventDefault).toHaveBeenCalled();
  });

  it('only opens explicitly safe external URL schemes', async () => {
    await createMainWindow(context());

    const handler = mockWebContents.setWindowOpenHandler.mock.calls[0]?.[0] as
      | ((details: { url: string }) => { action: 'deny' })
      | undefined;
    expect(handler).toBeDefined();

    expect(handler?.({ url: 'https://example.com/rules' })).toEqual({
      action: 'deny',
    });
    expect(mockOpenExternal).toHaveBeenCalledTimes(1);

    handler?.({ url: 'file:///C:/Users/example/secrets.txt' });
    handler?.({ url: 'javascript:alert(document.cookie)' });
    for (const address of [
      'http://192.168.1.20:3816/',
      'http://192.168.1.20:3816/door/enter?pass=a&b=c',
      'http://192.168.1.20:80/door/enter?pass=abc',
      'http://8.8.8.8:3816/door/enter?pass=abc',
      'http://192.168.1.20.evil.example:3816/door/enter?pass=abc',
      'http://192.168.1.20:3816@evil.example/door/enter?pass=abc',
    ])
      handler?.({ url: address });

    expect(mockOpenExternal).toHaveBeenCalledTimes(1);

    // A friend's game at home, entered with the one-time pass.
    const game = 'http://192.168.1.20:3816/door/enter?pass=abc_DEF-1';
    handler?.({ url: game });
    expect(mockOpenExternal).toHaveBeenLastCalledWith(game);
  });

  it('allows only a blank popup, for printing, with the same limits', async () => {
    await createMainWindow(context());
    const handler = mockWebContents.setWindowOpenHandler.mock.calls[0]?.[0];
    expect(handler({ url: 'about:blank' })).toEqual({ action: 'allow' });

    const created = mockWebContents.on.mock.calls.find(
      ([channel]) => channel === 'did-create-window',
    )?.[1];
    const popup = {
      setMenuBarVisibility: jest.fn(),
      webContents: { on: jest.fn(), setWindowOpenHandler: jest.fn() },
    };
    created(popup);

    const [channel, navigate] = popup.webContents.on.mock.calls[0];
    const event = { preventDefault: jest.fn() };
    navigate(event, 'http://127.0.0.1:3001/');
    expect(channel).toBe('will-navigate');
    expect(event.preventDefault).toHaveBeenCalled();
    const openFromPopup =
      popup.webContents.setWindowOpenHandler.mock.calls[0][0];
    expect(openFromPopup({ url: 'about:blank' })).toEqual({ action: 'deny' });
    expect(mockOpenExternal).not.toHaveBeenCalled();
  });

  it('shows the window on macOS when Electron does not expose dock controls', async () => {
    const platformDescriptor = Object.getOwnPropertyDescriptor(
      process,
      'platform',
    );
    Object.defineProperty(process, 'platform', { value: 'darwin' });
    mockApp.dock = undefined;

    try {
      await createMainWindow(context());

      const readyToShowCall = mockWindow.once.mock.calls.find(
        ([channel]) => channel === 'ready-to-show',
      );
      expect(readyToShowCall).toBeDefined();

      const handler = readyToShowCall?.[1] as (() => void) | undefined;
      expect(handler).not.toThrow();
      expect(mockWindow.show).toHaveBeenCalled();
      expect(mockWindow.focus).toHaveBeenCalled();
    } finally {
      if (platformDescriptor) {
        Object.defineProperty(process, 'platform', platformDescriptor);
      }
    }
  });
});
