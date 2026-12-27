const mockIpcHandle = jest.fn();
const mockFromWebContents = jest.fn();

jest.mock('electron', () => ({
  BrowserWindow: { fromWebContents: mockFromWebContents },
  ipcMain: { handle: mockIpcHandle },
}));

import { setupIpcHandlers } from '../main.ipc';

type Handler = (
  _event: unknown,
  ...args: readonly unknown[]
) => Promise<unknown>;

interface IWindowDouble {
  readonly isDestroyed: jest.Mock<boolean, []>;
  readonly webContents: {
    readonly session: {
      readonly clearCache: jest.Mock<Promise<void>, []>;
      readonly clearStorageData: jest.Mock<Promise<void>, unknown[]>;
    };
  };
}

function windowDouble(destroyed = false): IWindowDouble {
  return {
    isDestroyed: jest.fn(() => destroyed),
    webContents: {
      session: {
        clearCache: jest.fn(async () => undefined),
        clearStorageData: jest.fn(async () => undefined),
      },
    },
  };
}

function serviceCall(sender: IWindowDouble | null): Handler {
  mockFromWebContents.mockReturnValue(sender);
  const handlers = new Map<string, Handler>();
  mockIpcHandle.mockImplementation((channel: string, handler: Handler) => {
    handlers.set(channel, handler);
  });
  const context = {
    checkForUpdates: jest.fn(),
    setPageCommands: jest.fn(),
    getRecentFilesService: jest.fn(() => null),
    getSettingsService: jest.fn(() => null),
  };
  setupIpcHandlers(context as never);
  const handler = handlers.get('service-call');
  if (!handler) throw new Error('Missing service-call handler');
  return (_event, ...args) => handler({ sender: {} }, ...args);
}

describe('desktop clearCache service call', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('clears only the web cache of the window that asks', async () => {
    const mainWindow = windowDouble();

    await expect(serviceCall(mainWindow)(null, 'clearCache')).resolves.toEqual({
      success: true,
    });

    expect(mainWindow.webContents.session.clearCache).toHaveBeenCalledTimes(1);
    expect(
      mainWindow.webContents.session.clearStorageData,
    ).not.toHaveBeenCalled();
  });

  it('fails clearly without a window and deletes nothing', async () => {
    const result = (await serviceCall(null)(null, 'clearCache')) as {
      success: boolean;
      error?: string;
    };

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/cache.*unavailable/i);
  });

  it('fails clearly when the window is destroyed', async () => {
    const mainWindow = windowDouble(true);

    const result = (await serviceCall(mainWindow)(null, 'clearCache')) as {
      success: boolean;
      error?: string;
    };

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/cache.*unavailable/i);
    expect(mainWindow.webContents.session.clearCache).not.toHaveBeenCalled();
    expect(
      mainWindow.webContents.session.clearStorageData,
    ).not.toHaveBeenCalled();
  });

  it('reports a session cache failure', async () => {
    const mainWindow = windowDouble();
    mainWindow.webContents.session.clearCache.mockRejectedValue(
      new Error('cache locked'),
    );

    await expect(serviceCall(mainWindow)(null, 'clearCache')).resolves.toEqual({
      success: false,
      error: 'cache locked',
    });
    expect(
      mainWindow.webContents.session.clearStorageData,
    ).not.toHaveBeenCalled();
  });
});
