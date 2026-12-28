const mockQuit = jest.fn();
const mockOpenExternal = jest.fn();
const mockSetLoginItemSettings = jest.fn();
const mockShowMessageBox = jest.fn();

jest.mock('electron', () => ({
  app: {
    getVersion: jest.fn(() => '0.0.0-test'),
    quit: mockQuit,
    setLoginItemSettings: mockSetLoginItemSettings,
  },
  BrowserWindow: jest.fn(),
  dialog: {
    showMessageBox: mockShowMessageBox,
  },
  shell: {
    openExternal: mockOpenExternal,
  },
}));

jest.mock('fs/promises', () => ({
  mkdir: jest.fn(),
  writeFile: jest.fn(),
  unlink: jest.fn(),
}));

import { writeFile } from 'fs/promises';

import {
  APP_IPC_CHANNELS,
  MENU_IPC_CHANNELS,
  SETTINGS_IPC_CHANNELS,
} from '../../types/BaseTypes';
import {
  handleMenuCommand,
  handleSettingsChange,
  updateLinuxAutostart,
} from '../main.behavior';

function menuContext(overrides: Record<string, unknown> = {}) {
  return {
    checkForUpdates: jest.fn(async () => undefined),
    command: 'file:quit',
    mainWindow: null,
    menuManager: null,
    openNewWindow: jest.fn(),
    recentFilesService: null,
    sendToRenderer: jest.fn(),
    showAboutDialog: jest.fn(),
    ...overrides,
  } as never;
}

describe('desktop main behavior dispatch', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('sends page commands to the page and handles the rest itself', () => {
    const sendToRenderer = jest.fn();

    handleMenuCommand(menuContext({ command: 'file:save', sendToRenderer }));
    handleMenuCommand(
      menuContext({ command: 'file:preferences', sendToRenderer }),
    );

    expect(sendToRenderer.mock.calls).toEqual([
      [MENU_IPC_CHANNELS.COMMAND, 'file:save'],
      [APP_IPC_CHANNELS.OPEN_SETTINGS],
    ]);
  });

  it('runs local side effects for supported menu commands', () => {
    const menuManager = { updateRecentFiles: jest.fn() };
    const recentFilesService = { clear: jest.fn() };
    const mainWindow = {
      isFullScreen: jest.fn(() => false),
      setFullScreen: jest.fn(),
      webContents: { toggleDevTools: jest.fn() },
    };
    const checkForUpdates = jest.fn(async () => undefined);
    const showAboutDialog = jest.fn();

    handleMenuCommand(
      menuContext({
        command: 'file:clear-recent',
        menuManager,
        recentFilesService,
      }),
    );
    handleMenuCommand(menuContext({ command: 'view:fullscreen', mainWindow }));
    handleMenuCommand(menuContext({ command: 'view:dev-tools', mainWindow }));
    handleMenuCommand(
      menuContext({ command: 'help:check-updates', checkForUpdates }),
    );
    handleMenuCommand(menuContext({ command: 'help:about', showAboutDialog }));

    expect(recentFilesService.clear).toHaveBeenCalled();
    // The list announces its own change, and only once it is saved.
    expect(menuManager.updateRecentFiles).not.toHaveBeenCalled();
    expect(mainWindow.setFullScreen).toHaveBeenCalledWith(true);
    expect(mainWindow.webContents.toggleDevTools).toHaveBeenCalled();
    expect(checkForUpdates).toHaveBeenCalled();
    expect(showAboutDialog).toHaveBeenCalled();
  });

  it('opens a new window itself', () => {
    const openNewWindow = jest.fn();
    const sendToRenderer = jest.fn();

    handleMenuCommand(
      menuContext({ command: 'window:new', openNewWindow, sendToRenderer }),
    );

    expect(openNewWindow).toHaveBeenCalledTimes(1);
    expect(sendToRenderer).not.toHaveBeenCalled();
  });

  it('opens known help links externally', () => {
    handleMenuCommand(menuContext({ command: 'help:documentation' }));
    handleMenuCommand(menuContext({ command: 'help:report-issue' }));

    expect(mockOpenExternal).toHaveBeenCalledWith(
      'https://github.com/SwiggitySwerve/MekStation/wiki',
    );
    expect(mockOpenExternal).toHaveBeenCalledWith(
      'https://github.com/SwiggitySwerve/MekStation/issues/new',
    );
  });

  it('applies settings side effects and notifies the renderer', () => {
    const recentFilesService = { setMaxRecentFiles: jest.fn() };
    const sendToRenderer = jest.fn();
    const event = {
      key: 'maxRecentFiles',
      oldValue: 15,
      newValue: 25,
    } as const;

    handleSettingsChange({
      event,
      menuManager: null,
      recentFilesService: recentFilesService as never,
      sendToRenderer,
      settingsService: null,
    });

    expect(recentFilesService.setMaxRecentFiles).toHaveBeenCalledWith(25);
    expect(sendToRenderer).toHaveBeenCalledWith(
      SETTINGS_IPC_CHANNELS.ON_CHANGE,
      event,
    );
  });

  it('still notifies the renderer for settings without local side effects', () => {
    const sendToRenderer = jest.fn();
    const event = {
      key: 'enableDevTools',
      oldValue: false,
      newValue: true,
    } as const;

    handleSettingsChange({
      event,
      menuManager: null,
      recentFilesService: null,
      sendToRenderer,
      settingsService: null,
    });

    expect(sendToRenderer).toHaveBeenCalledWith(
      SETTINGS_IPC_CHANNELS.ON_CHANGE,
      event,
    );
  });
});

describe('Linux autostart file', () => {
  const appImage = process.env.APPIMAGE;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    if (appImage === undefined) delete process.env.APPIMAGE;
    else process.env.APPIMAGE = appImage;
  });

  const written = () => jest.mocked(writeFile).mock.calls[0]?.[1];

  it('starts an AppImage from its own file, not from the mount it runs in', async () => {
    process.env.APPIMAGE = '/home/pilot/Apps/MekStation.AppImage';

    await updateLinuxAutostart(true);

    expect(written()).toContain(
      '\nExec=/home/pilot/Apps/MekStation.AppImage\n',
    );
  });

  it('starts an installed app from its executable', async () => {
    delete process.env.APPIMAGE;

    await updateLinuxAutostart(true);

    expect(written()).toContain(`\nExec=${process.execPath}\n`);
  });
});
