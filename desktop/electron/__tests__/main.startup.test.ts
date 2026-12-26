const mockShowMessageBox = jest.fn();
const mockAsk = jest.fn();
const mockStopEmbeddedServer = jest.fn();
const mockFinishEmbeddedServer = jest.fn();
const mockHandlers: Record<string, (...args: unknown[]) => unknown> = {};
let mockWindows: { close: jest.Mock; destroy: jest.Mock }[] = [];
const mockApp = {
  isPackaged: true,
  on: jest.fn((event: string, handler: (...args: unknown[]) => unknown) => {
    mockHandlers[event] = handler;
  }),
  quit: jest.fn(),
  requestSingleInstanceLock: jest.fn(() => true),
};

jest.mock('electron', () => ({
  app: mockApp,
  BrowserWindow: {
    getAllWindows: jest.fn(() => mockWindows),
    fromWebContents: jest.fn(() => 'the window'),
  },
  dialog: { showMessageBox: mockShowMessageBox, showMessageBoxSync: mockAsk },
}));
jest.mock('../main.server', () => ({
  ...jest.requireActual('../main.server'),
  stopEmbeddedServer: () => mockStopEmbeddedServer(),
  finishEmbeddedServer: () => mockFinishEmbeddedServer(),
}));

import { EventEmitter } from 'events';

import { cleanupServices } from '../main.cleanup';
import { registerAppEvents } from '../main.lifecycle';
import { loadPackagedUi } from '../main.window';

const APP_URL = 'http://127.0.0.1:3001';
const flush = () => new Promise((resolve) => setImmediate(resolve));
const fakeWindow = () => ({
  isDestroyed: jest.fn(() => false),
  loadURL: jest.fn(async (_url: string) => undefined),
});
const load = (window: object, waitUntilReady: jest.Mock) =>
  loadPackagedUi(window as never, { waitUntilReady }, { retryDelayMs: 0 });

describe('packaged UI startup', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('shows a loading page and loads the app only once the server is ready', async () => {
    const window = fakeWindow();
    let markReady!: () => void;
    const wait = jest.fn(() => new Promise<void>((r) => (markReady = r)));
    const loading = load(window, wait);
    await flush();
    expect(window.loadURL.mock.calls).toEqual([
      [expect.stringMatching(/^data:text\/html/)],
    ]);
    expect(wait).toHaveBeenCalledWith(120_000);

    markReady();
    await loading;
    expect(window.loadURL).toHaveBeenLastCalledWith(APP_URL);
    expect(mockShowMessageBox).not.toHaveBeenCalled();
  });

  it('offers Retry after a readiness timeout and loads when the retry succeeds', async () => {
    const window = fakeWindow();
    const wait = jest
      .fn()
      .mockRejectedValueOnce(new Error('did not become ready within 120 s'))
      .mockResolvedValueOnce(undefined);
    mockShowMessageBox.mockResolvedValueOnce({ response: 0 });
    await load(window, wait);
    expect(mockShowMessageBox).toHaveBeenCalledWith(
      window,
      expect.objectContaining({
        buttons: ['Retry', 'Quit'],
        detail: expect.stringContaining('did not become ready within 120 s'),
      }),
    );
    expect(wait).toHaveBeenCalledTimes(2);
    expect(window.loadURL).toHaveBeenLastCalledWith(APP_URL);
  });

  it('quits when the user chooses Quit', async () => {
    const window = fakeWindow();
    mockShowMessageBox.mockResolvedValueOnce({ response: 1 });
    await load(window, jest.fn().mockRejectedValue(new Error('exited')));
    expect(mockApp.quit).toHaveBeenCalledTimes(1);
    expect(window.loadURL).not.toHaveBeenCalledWith(APP_URL);
  });

  it('retries a transient connection refusal without a dialog', async () => {
    const window = fakeWindow();
    window.loadURL.mockRejectedValueOnce(undefined); // loading page (ignored)
    window.loadURL.mockRejectedValueOnce(new Error('ERR_CONNECTION_REFUSED'));
    await load(
      window,
      jest.fn(async () => undefined),
    );
    expect(window.loadURL).toHaveBeenCalledTimes(3);
    expect(window.loadURL).toHaveBeenLastCalledWith(APP_URL);
    expect(mockShowMessageBox).not.toHaveBeenCalled();
  });
});

describe('desktop quit lifecycle', () => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform');
  beforeEach(() => jest.clearAllMocks());
  afterEach(() => {
    if (platform) Object.defineProperty(process, 'platform', platform);
  });

  it('quits when the last window closes, after cleanup, without orphaning the server', async () => {
    Object.defineProperty(process, 'platform', { value: 'win32' });
    let finishCleanup!: () => void;
    const cleanup = jest.fn(
      () => new Promise<void>((r) => (finishCleanup = r)),
    );
    registerAppEvents({
      cleanup,
      createMainWindow: jest.fn(),
      getMainWindow: () => null,
    });

    mockHandlers['window-all-closed']();
    expect(mockApp.quit).toHaveBeenCalledTimes(1);

    const firstQuit = { preventDefault: jest.fn() };
    mockHandlers['before-quit'](firstQuit);
    expect(firstQuit.preventDefault).toHaveBeenCalled();
    finishCleanup();
    await flush();
    expect(mockApp.quit).toHaveBeenCalledTimes(2);

    const secondQuit = { preventDefault: jest.fn() };
    mockHandlers['before-quit'](secondQuit);
    expect(secondQuit.preventDefault).not.toHaveBeenCalled();
    expect(cleanup).toHaveBeenCalledTimes(1);

    const willQuit = { preventDefault: jest.fn() };
    mockHandlers['will-quit'](willQuit);
    expect(willQuit.preventDefault).not.toHaveBeenCalled();
    expect(mockStopEmbeddedServer).toHaveBeenCalled();
  });

  // A page saves its last change as it closes, which needs the server.
  it.each(['win32', 'darwin'])(
    'closes the windows before it stops the server on %s',
    async (value) => {
      Object.defineProperty(process, 'platform', { value });
      jest.useFakeTimers();
      const cleanup = jest.fn(async () => undefined);
      registerAppEvents({
        cleanup,
        createMainWindow: jest.fn(),
        getMainWindow: () => null,
      });
      const page = { close: jest.fn(), destroy: jest.fn() };
      mockWindows = [page];
      const quit = () => {
        const event = { preventDefault: jest.fn() };
        mockHandlers['before-quit'](event);
        return event.preventDefault.mock.calls.length > 0;
      };

      expect(quit()).toBe(true);
      // Asked again meanwhile, it goes on as before.
      expect(quit()).toBe(true);
      expect(page.close).toHaveBeenCalledTimes(1);
      expect(cleanup).not.toHaveBeenCalled();

      // The player decides about a page that does not answer.
      mockShowMessageBox.mockResolvedValueOnce({ response: 0 });
      await jest.advanceTimersByTimeAsync(5_000);
      expect(page.destroy).not.toHaveBeenCalled();
      mockShowMessageBox.mockResolvedValueOnce({ response: 1 });
      await jest.advanceTimersByTimeAsync(5_000);
      expect(mockShowMessageBox).toHaveBeenLastCalledWith(
        expect.objectContaining({ buttons: ['Keep Waiting', 'Quit Anyway'] }),
      );
      expect(page.destroy).toHaveBeenCalledTimes(1);

      mockWindows = [];
      mockHandlers['window-all-closed']();
      expect(mockApp.quit).toHaveBeenCalledTimes(1);
      expect(quit()).toBe(true);
      expect(cleanup).toHaveBeenCalledTimes(1);
      jest.useRealTimers();
      await flush();
      expect(mockApp.quit).toHaveBeenCalledTimes(2);
      expect(quit()).toBe(false);
    },
  );

  it.each(['Keep Waiting', 'Quit Anyway'])(
    'waits for a slow save, says so, and on %s does as told',
    async (choice) => {
      jest.useFakeTimers();
      let save!: () => void;
      registerAppEvents({
        cleanup: () => new Promise((resolve) => (save = resolve)),
        createMainWindow: jest.fn(),
        getMainWindow: () => null,
      });
      const quit = () => mockHandlers['before-quit']({ preventDefault() {} });
      quit();
      await jest.advanceTimersByTimeAsync(4_900);
      expect(mockShowMessageBox).not.toHaveBeenCalled();
      const stays = choice === 'Keep Waiting';
      mockShowMessageBox.mockResolvedValueOnce({ response: stays ? 0 : 1 });
      // Asked again later, and closed by itself once all is saved.
      mockShowMessageBox.mockReturnValueOnce(new Promise(() => {}));
      await jest.advanceTimersByTimeAsync(10_000);
      expect(mockApp.quit).toHaveBeenCalledTimes(stays ? 0 : 1);
      expect(mockShowMessageBox).toHaveBeenCalledTimes(stays ? 2 : 1);
      if (stays) {
        const [{ signal }] = mockShowMessageBox.mock.lastCall!;
        expect(signal.aborted).toBe(false);
        save();
        await jest.advanceTimersByTimeAsync(0);
        expect(signal.aborted).toBe(true);
        expect(mockApp.quit).toHaveBeenCalledTimes(1);
      }
      jest.useRealTimers();
      mockShowMessageBox.mockReset();
    },
  );

  // Such a page, as one with a running battle, held the window of an app whose
  // server was gone already.
  it('asks before it closes a running battle, but not once the app quits', () => {
    registerAppEvents({
      cleanup: () => new Promise(() => {}),
      createMainWindow: jest.fn(),
      getMainWindow: () => null,
    });
    const page = new EventEmitter();
    mockHandlers['web-contents-created']({}, page);
    const refuse = () => {
      const letGo = jest.fn();
      page.emit('will-prevent-unload', { preventDefault: letGo });
      return letGo;
    };

    mockAsk.mockReturnValueOnce(0);
    expect(refuse()).not.toHaveBeenCalled();
    expect(mockAsk).toHaveBeenCalledWith(
      'the window',
      expect.objectContaining({ buttons: ['Stay', 'Close'], cancelId: 0 }),
    );
    mockAsk.mockReturnValueOnce(1);
    expect(refuse()).toHaveBeenCalled();

    mockHandlers['before-quit']({ preventDefault: jest.fn() });
    expect(refuse()).toHaveBeenCalled();
    expect(mockAsk).toHaveBeenCalledTimes(2);
  });

  it('lets the embedded server finish as part of service cleanup', async () => {
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    await cleanupServices({
      localStorage: null,
      recentFilesService: null,
      settingsService: null,
    });
    expect(mockFinishEmbeddedServer).toHaveBeenCalledTimes(1);
  });
});
