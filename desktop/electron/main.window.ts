import { app, BrowserWindow, dialog, screen, session, shell } from 'electron';
import * as fs from 'fs/promises';
import * as path from 'path';

import type { EmbeddedServer } from './main.server';
import type { AppWindows } from './main.windows';

import { RecentFilesService } from '../services/local/RecentFilesService';
import { SettingsService } from '../services/local/SettingsService';
import { IDesktopAppConfig } from './main.config';
import { pendingPageDataFile, restartApp, undoImport } from './main.import';
import { MATCHES_DIR, prepareMatchStorage } from './main.matchStorage';
import { miniatureDirectory } from './main.miniatures';
import { adoptOlderReplays } from './main.replayStorage';
import {
  getEmbeddedServer,
  isEmbeddedServerReady,
  SERVER_READY_TIMEOUT_MS,
} from './main.server';
import { buildSecurityHeaders } from './securityPolicy';

interface IAppWindowContext {
  readonly appPath: string;
  readonly config: IDesktopAppConfig;
  readonly getAppIcon: () => string;
  readonly settingsService: SettingsService | null;
  readonly userDataPath: string;
  readonly windows: AppWindows;
}

interface ICreateMainWindowContext extends IAppWindowContext {
  readonly recentFilesService: RecentFilesService | null;
}

export const PACKAGED_APP_ORIGIN = 'http://127.0.0.1:3001';
/** How far a new window sits from the one in front. */
const NEW_WINDOW_OFFSET = 30;
/** The bare page that writes imported browser storage; see main.import.ts. */
const RESTORE_PATH = '/data-restore';
const LOADING_PAGE_URL = `data:text/html;charset=utf-8,${encodeURIComponent(
  '<!doctype html><html><head><meta charset="utf-8"><title>MekStation</title></head>' +
    '<body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;' +
    'background:#0f172a;color:#e2e8f0;font-family:system-ui,sans-serif;text-align:center">' +
    '<div><h1 style="font-weight:600">MekStation</h1>' +
    '<p style="opacity:.75">Starting the local server&hellip; the first launch can take a minute.</p>' +
    '</div></body></html>',
)}`;

let securityHeadersInstalled = false;

/** The window opened at start, and again on macOS once all are closed. */
export async function createMainWindow(
  context: ICreateMainWindowContext,
): Promise<BrowserWindow> {
  const { appPath, config, recentFilesService, settingsService } = context;
  const { userDataPath } = context;
  console.log('Creating main window...');
  const appOrigin = originOf(config);

  installDesktopSecurityHeaders(config.developmentMode);
  const restoring =
    !config.developmentMode &&
    (await pendingPageDataFile(userDataPath)) !== null;

  const savedBounds = savedWindowBounds(settingsService);
  const mainWindow = buildAppWindow(context, startBounds(config, savedBounds));

  if (savedBounds?.isMaximized) {
    mainWindow.maximize();
  }

  if (settingsService && recentFilesService) {
    const currentSettings = settingsService.getAll();
    if (currentSettings.reopenLastUnit && !restoring) {
      const lastUnit = recentFilesService.getMostRecent();
      if (lastUnit) {
        // The packaged window first shows a local loading page; wait for the app.
        const onLoad = (): void => {
          if (!mainWindow.webContents.getURL().startsWith(appOrigin)) return;
          mainWindow.webContents.off('did-finish-load', onLoad);
          setTimeout(() => {
            if (mainWindow.isDestroyed()) return;
            mainWindow.webContents.send('open-unit', lastUnit.id);
          }, 1000);
        };
        mainWindow.webContents.on('did-finish-load', onLoad);
      }
    }
  }

  // An import goes on at the next start, so closing its page ends the app on
  // macOS too.
  let unfinishedImport = false;
  mainWindow.webContents.on('did-navigate', (_event, url) => {
    unfinishedImport = url.endsWith(RESTORE_PATH);
  });
  mainWindow.on('closed', () => {
    if (unfinishedImport) app.quit();
  });

  mainWindow.once('ready-to-show', () => {
    const startMinimized = settingsService?.get('startMinimized') ?? false;
    if (!startMinimized) showAndFocus(mainWindow);
  });

  if (config.developmentMode) {
    await mainWindow.loadURL(appOrigin);
    mainWindow.webContents.openDevTools();
  } else {
    // Not awaited: tray and IPC setup must not wait for the server cold start.
    void loadPackagedUi(mainWindow, packagedServer(appPath, userDataPath), {
      startUrl: restoring
        ? `${PACKAGED_APP_ORIGIN}${RESTORE_PATH}`
        : PACKAGED_APP_ORIGIN,
      // An imported database the server cannot start on is taken out again.
      onStartFailed: async (error) => {
        const undone = await undoImport(userDataPath, error);
        if (undone) restartApp();
        return undone;
      },
    });
  }

  console.log('Main window created successfully');
  return mainWindow;
}

/**
 * Another window on the server already running: no restore, no reopened unit.
 * Null, with a message, while an import is replacing the data.
 */
export async function openAppWindow(
  context: IAppWindowContext,
  url: string = originOf(context.config),
): Promise<BrowserWindow | null> {
  const { appPath, config, settingsService, userDataPath, windows } = context;
  const restoring =
    !config.developmentMode &&
    (await pendingPageDataFile(userDataPath)) !== null;
  if (restoring || windows.held) {
    void dialog.showMessageBox({
      type: 'info',
      title: 'New Window',
      message:
        'MekStation cannot open another window while an import is unfinished.',
      buttons: ['OK'],
      noLink: true,
    });
    return null;
  }

  const front = windows.main;
  const window = buildAppWindow(
    context,
    front
      ? offsetBounds(front.getBounds())
      : startBounds(config, savedWindowBounds(settingsService)),
  );
  window.once('ready-to-show', () => showAndFocus(window));

  if (config.developmentMode || isEmbeddedServerReady()) {
    void window.loadURL(url).catch((error: unknown) => {
      console.warn('Failed to load the new window:', error);
      // A page that never renders must not leave a window nobody can see.
      if (!window.isDestroyed()) showAndFocus(window);
    });
  } else {
    void loadPackagedUi(window, packagedServer(appPath, userDataPath), {
      startUrl: url,
    });
  }
  return window;
}

/** The one place an app window is made, so all have the same limits. */
function buildAppWindow(
  context: IAppWindowContext,
  bounds: Partial<Electron.Rectangle>,
): BrowserWindow {
  const { config, getAppIcon, settingsService, windows } = context;
  const appOrigin = originOf(config);
  const window = new BrowserWindow({
    width: bounds.width,
    height: bounds.height,
    x: bounds.x,
    y: bounds.y,
    minWidth: config.windowBounds.minWidth,
    minHeight: config.windowBounds.minHeight,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
      sandbox: true,
      additionalArguments:
        app.isPackaged && !config.developmentMode
          ? ['--desktop-miniatures']
          : [],
      webSecurity: !config.developmentMode,
    },
    icon: getAppIcon(),
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    show: false,
  });
  windows.add(window);

  // The bounds of the window closed last are the ones kept.
  window.on('close', () => {
    if (!settingsService) return;
    const { x, y, width, height } = window.getBounds();
    const isMaximized = window.isMaximized();
    windows.saveBounds(() =>
      settingsService.updateWindowBounds({
        x,
        y,
        width,
        height,
        isMaximized,
      }),
    );
  });

  window.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedAppNavigation(url, appOrigin)) {
      event.preventDefault();
    }
  });

  window.webContents.setWindowOpenHandler(({ url }) => {
    // Printing a record sheet writes the sheet into a blank popup.
    if (url === 'about:blank') return { action: 'allow' };
    // The prefix, not the origin: a blob: address has the app's origin too.
    if (url.startsWith(`${appOrigin}/`)) {
      void openAppWindow(context, url);
    } else if (isAllowedExternalUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });
  window.webContents.on('did-create-window', (popup) => {
    popup.setMenuBarVisibility(false);
    popup.webContents.on('will-navigate', (event) => event.preventDefault());
    popup.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  });

  return window;
}

function originOf({ developmentMode }: IDesktopAppConfig): string {
  return developmentMode ? 'http://localhost:3600' : PACKAGED_APP_ORIGIN;
}

function showAndFocus(window: BrowserWindow): void {
  window.show();
  if (process.platform === 'darwin') {
    app.dock?.show();
  }
  window.focus();
}

function savedWindowBounds(settingsService: SettingsService | null) {
  const settings = settingsService?.getAll();
  return settings?.rememberWindowState ? settings.windowBounds : null;
}

/** The saved bounds, centred when their corner is on no display. */
function startBounds(
  config: IDesktopAppConfig,
  savedBounds: ReturnType<typeof savedWindowBounds>,
): Partial<Electron.Rectangle> {
  const windowBounds = {
    x: savedBounds?.x,
    y: savedBounds?.y,
    width: savedBounds?.width || config.windowBounds.width,
    height: savedBounds?.height || config.windowBounds.height,
  };

  if (savedBounds?.x !== undefined && savedBounds?.y !== undefined) {
    const isVisible = screen.getAllDisplays().some((display) => {
      const { x, y, width, height } = display.bounds;
      return (
        savedBounds.x >= x &&
        savedBounds.x < x + width &&
        savedBounds.y >= y &&
        savedBounds.y < y + height
      );
    });

    if (!isVisible) {
      const primaryDisplay = screen.getPrimaryDisplay();
      windowBounds.x = Math.round(
        (primaryDisplay.bounds.width - windowBounds.width) / 2,
      );
      windowBounds.y = Math.round(
        (primaryDisplay.bounds.height - windowBounds.height) / 2,
      );
    }
  }

  return windowBounds;
}

/** The same size, a step down and right, kept on the display. */
function offsetBounds(front: Electron.Rectangle): Electron.Rectangle {
  const area = screen.getDisplayMatching(front).workArea;
  const width = Math.min(front.width, area.width);
  const height = Math.min(front.height, area.height);
  const within = (value: number, from: number, to: number): number =>
    Math.max(from, Math.min(value, to));
  return {
    x: within(front.x + NEW_WINDOW_OFFSET, area.x, area.x + area.width - width),
    y: within(
      front.y + NEW_WINDOW_OFFSET,
      area.y,
      area.y + area.height - height,
    ),
    width,
    height,
  };
}

function installDesktopSecurityHeaders(developmentMode: boolean): void {
  if (securityHeadersInstalled) return;
  securityHeadersInstalled = true;

  const headers = buildSecurityHeaders(developmentMode);
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const responseHeaders = { ...details.responseHeaders };
    for (const header of headers) {
      responseHeaders[header.key] = [header.value];
    }
    callback({ responseHeaders });
  });
}

function isAllowedAppNavigation(url: string, expectedOrigin: string): boolean {
  try {
    return new URL(url).origin === expectedOrigin;
  } catch {
    return false;
  }
}

/** The one-time way into a game on a friend's computer at home (homeDoor.ts). */
const HOME_DOOR_LINK =
  /^http:\/\/(10\.\d+|172\.(1[6-9]|2\d|3[01])|192\.168)\.\d+\.\d+:\d{4,5}\/door\/enter\?pass=[\w-]+$/;

function isAllowedExternalUrl(url: string): boolean {
  try {
    const { href, protocol } = new URL(url);
    return (
      protocol === 'https:' ||
      protocol === 'mailto:' ||
      HOME_DOOR_LINK.test(href)
    );
  } catch {
    return false;
  }
}

function packagedServer(
  appPath: string,
  userDataPath: string,
): Pick<EmbeddedServer, 'waitUntilReady'> {
  const serverCwd = app.isPackaged
    ? path.join(process.resourcesPath, 'next-standalone')
    : path.join(appPath, '..', '.next', 'standalone');
  const dataDir = path.join(userDataPath, 'data');

  return {
    waitUntilReady: async (timeoutMs) => {
      await fs.mkdir(dataDir, { recursive: true });
      // Once per app run, before the first server start, like the matches.
      replaysAdopted ??= adoptOlderReplays(userDataPath, serverCwd);
      await replaysAdopted;
      const server = getEmbeddedServer({
        cwd: serverCwd,
        env: {
          ...process.env,
          ELECTRON_RUN_AS_NODE: '1',
          PORT: '3001',
          HOSTNAME: '127.0.0.1',
          DATABASE_PATH: path.join(dataDir, 'mekstation.db'),
          MULTIPLAYER_DB_PATH: await resolveMatchDatabase(
            userDataPath,
            // Earlier versions saved matches inside the install folder.
            path.join(serverCwd, 'data'),
          ),
          REPLAY_LIBRARY_ROOT: userDataPath,
          MEKSTATION_MODEL_DIR: app.isPackaged
            ? miniatureDirectory(userDataPath)
            : undefined,
        },
        serverPath: path.join(serverCwd, 'server.js'),
      });
      await server.waitUntilReady(timeoutMs);
    },
  };
}

let replaysAdopted: Promise<void> | null = null;
let matchDatabase: Promise<string> | null = null;

/**
 * Resolved once per app run, before the first server start: a retry or a
 * re-created window (macOS) must not copy a database the server has open.
 */
function resolveMatchDatabase(
  userDataPath: string,
  installedDataDir: string,
): Promise<string> {
  const chosen = process.env.MULTIPLAYER_DB_PATH;
  if (chosen) return Promise.resolve(chosen);
  matchDatabase ??= prepareMatchStorage(userDataPath, installedDataDir).then(
    ({ databasePath, olderMatches }) => {
      // Not awaited: the app keeps starting behind the message.
      const [newest, ...others] = olderMatches;
      if (newest) {
        void reportOlderMatches(
          [newest, ...others],
          path.join(userDataPath, MATCHES_DIR),
        );
      }
      return databasePath;
    },
    (error: unknown) => {
      matchDatabase = null;
      throw error;
    },
  );
  return matchDatabase;
}

async function reportOlderMatches(
  folders: readonly [string, ...string[]],
  matchesDir: string,
): Promise<void> {
  const { response } = await dialog.showMessageBox({
    type: 'info',
    title: 'Older Multiplayer Matches',
    message: 'MekStation found older multiplayer matches.',
    detail: `They were not added, because this version already has its own match file, which may still be empty. Nothing was deleted. The older matches are kept in:\n\n${folders.join('\n')}\n\nTo use them instead, quit MekStation, rename this folder and start MekStation again:\n\n${matchesDir}`,
    buttons: ['OK', 'Open Folder'],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  });
  if (response === 1) await shell.openPath(folders[0]);
}

interface ILoadPackagedUiOptions {
  readonly readyTimeoutMs?: number;
  readonly retryDelayMs?: number;
  readonly startUrl?: string;
  /** Returns true when it has dealt with the failure itself. */
  readonly onStartFailed?: (error: string) => Promise<boolean>;
}

/**
 * Shows a loading page, waits for the embedded server's readiness marker, then
 * loads the app. Failures offer Retry (keep waiting / restart the server) or
 * Quit instead of leaving a blank window behind a one-shot error dialog.
 */
export async function loadPackagedUi(
  mainWindow: BrowserWindow,
  server: Pick<EmbeddedServer, 'waitUntilReady'>,
  {
    readyTimeoutMs = SERVER_READY_TIMEOUT_MS,
    retryDelayMs = 1000,
    startUrl = PACKAGED_APP_ORIGIN,
    onStartFailed,
  }: ILoadPackagedUiOptions = {},
): Promise<void> {
  await mainWindow.loadURL(LOADING_PAGE_URL).catch((error: unknown) => {
    console.warn('Failed to show the startup loading page:', error);
  });

  for (;;) {
    try {
      await server.waitUntilReady(readyTimeoutMs);
      // A just-bound listener can still refuse the first connection.
      for (let attempt = 1; ; attempt++) {
        try {
          await mainWindow.loadURL(startUrl);
          return;
        } catch (error) {
          if (attempt >= 3 || mainWindow.isDestroyed()) throw error;
          await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
        }
      }
    } catch (error) {
      if (mainWindow.isDestroyed()) return;
      const message = error instanceof Error ? error.message : String(error);
      console.error('Failed to load MekStation UI:', message);
      if (await onStartFailed?.(message)) return;
      const { response } = await dialog.showMessageBox(mainWindow, {
        type: 'error',
        title: 'Startup Error',
        message: 'MekStation could not start its local server.',
        detail: `${message}\n\nRetry keeps waiting (restarting the server if it stopped). Quit closes MekStation.`,
        buttons: ['Retry', 'Quit'],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
      });
      if (mainWindow.isDestroyed()) return;
      if (response !== 0) {
        app.quit();
        return;
      }
    }
  }
}
