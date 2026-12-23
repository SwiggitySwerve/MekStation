import { EventEmitter } from 'events';

const mockAutoUpdater = Object.assign(new EventEmitter(), {
  allowDowngrade: true,
  allowPrerelease: true,
  autoInstallOnAppQuit: true,
  channel: '',
  checkForUpdates: jest.fn(),
  setFeedURL: jest.fn(),
});
jest.mock('electron', () => ({ app: { getVersion: () => '2.1.1' } }));
// Getter: SWC hoists imports above this file's const initialisers.
jest.mock('electron-updater', () => ({
  get autoUpdater() {
    return mockAutoUpdater;
  },
}));

import { checkForUpdates, initializeAutoUpdater } from '../main.updater';

const context = (settings = {}) => ({
  getSettings: () => ({
    checkForUpdatesAutomatically: true,
    updateChannel: 'stable' as const,
    ...settings,
  }),
  notifyUpdateAvailable: jest.fn(),
  notifyUpdateReady: jest.fn(),
  resetProgressBar: jest.fn(),
  updateCheckIntervalMs: 3_600_000,
  updateDownloadProgress: jest.fn(),
});
const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('desktop auto-updater', () => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform');
  let warn: jest.SpyInstance;
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['setImmediate'] });
    mockAutoUpdater.removeAllListeners();
    mockAutoUpdater.autoInstallOnAppQuit = true;
    mockAutoUpdater.checkForUpdates.mockReset();
    mockAutoUpdater.setFeedURL.mockReset();
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    Object.defineProperty(process, 'platform', { value: 'win32' });
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    if (platform) Object.defineProperty(process, 'platform', platform);
  });

  it('reads the GitHub Release assets and logs a failing background check once, without a dialog', async () => {
    const failure = new Error('Cannot find latest.yml: HttpError: 404');
    mockAutoUpdater.checkForUpdates.mockRejectedValue(failure);
    initializeAutoUpdater(context());
    expect(mockAutoUpdater.setFeedURL).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: 'github',
        owner: 'SwiggitySwerve',
        repo: 'MekStation',
      }),
    );

    mockAutoUpdater.emit('error', failure);
    jest.advanceTimersByTime(3_600_000);
    await flush();
    expect(mockAutoUpdater.checkForUpdates).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('checks in the background only while automatic checks are on', () => {
    const settings = { checkForUpdatesAutomatically: false };
    mockAutoUpdater.checkForUpdates.mockResolvedValue(null);
    initializeAutoUpdater({
      ...context(),
      getSettings: () => ({ ...settings, updateChannel: 'stable' }),
    });
    jest.advanceTimersByTime(3_600_000);
    expect(mockAutoUpdater.checkForUpdates).not.toHaveBeenCalled();

    settings.checkForUpdatesAutomatically = true;
    jest.advanceTimersByTime(3_600_000);
    expect(mockAutoUpdater.checkForUpdates).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['stable', 'latest', false],
    ['beta', 'beta', true],
  ] as const)(
    'follows the %s channel in background and manual checks',
    async (updateChannel, channel, allowPrerelease) => {
      const seen: unknown[] = [];
      mockAutoUpdater.checkForUpdates.mockImplementation(async () => {
        const { allowDowngrade } = mockAutoUpdater;
        seen.push({
          allowDowngrade,
          allowPrerelease: mockAutoUpdater.allowPrerelease,
          channel: mockAutoUpdater.channel,
        });
      });
      initializeAutoUpdater(context({ updateChannel }));
      await checkForUpdates(updateChannel);
      const expected = { allowDowngrade: false, allowPrerelease, channel };
      expect(seen).toEqual([expected, expected]);
    },
  );

  it('does not auto-check or auto-install unsigned macOS builds', () => {
    Object.defineProperty(process, 'platform', { value: 'darwin' });
    initializeAutoUpdater(context());
    expect(mockAutoUpdater.autoInstallOnAppQuit).toBe(false);
    expect(mockAutoUpdater.checkForUpdates).not.toHaveBeenCalled();
  });
});
