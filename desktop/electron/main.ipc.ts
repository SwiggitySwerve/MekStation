import { BrowserWindow, ipcMain, type WebContents } from 'electron';

import type { DataImport } from './main.import';

import { PageDataFile } from '../services/local/pageDataFile';
import {
  IAddRecentFileParams,
  RecentFilesService,
} from '../services/local/RecentFilesService';
import { SettingsService } from '../services/local/SettingsService';
import {
  APP_IPC_CHANNELS,
  IDesktopSettings,
  IExportDataResult,
  MENU_IPC_CHANNELS,
  PAGE_MENU_COMMANDS,
  PageMenuCommand,
  RECENT_FILES_IPC_CHANNELS,
  SETTINGS_IPC_CHANNELS,
} from '../types/BaseTypes';

interface IMainIpcContext {
  readonly checkForUpdates: () => Promise<void>;
  readonly exportData: (
    browserDataFile: string | null,
    owner: BrowserWindow | null,
  ) => Promise<IExportDataResult>;
  readonly pageData: PageDataFile;
  readonly dataImport: Pick<
    DataImport,
    | 'inspect'
    | 'apply'
    | 'cancel'
    | 'pendingPageData'
    | 'readPageData'
    | 'finishPageData'
  >;
  readonly getRecentFilesService: () => RecentFilesService | null;
  readonly getSettingsService: () => SettingsService | null;
  readonly setPageCommands: (
    window: BrowserWindow | null,
    commands: readonly PageMenuCommand[],
  ) => void;
}

/** The window whose page sent a message; that is the one it acts on. */
const senderWindow = ({
  sender,
}: Electron.IpcMainInvokeEvent): BrowserWindow | null =>
  BrowserWindow.fromWebContents(sender);

/** The menus print these values, so the page may only send plain ones. */
function isRecentFileParams(value: unknown): value is IAddRecentFileParams {
  if (typeof value !== 'object' || value === null) return false;
  const params = value as Record<string, unknown>;
  return (
    ['id', 'name', 'path', 'unitType'].every(
      (key) => typeof params[key] === 'string',
    ) &&
    ['undefined', 'string'].includes(typeof params.variant) &&
    ['undefined', 'number'].includes(typeof params.tonnage)
  );
}

export function setupIpcHandlers({
  checkForUpdates,
  exportData,
  pageData,
  dataImport,
  getRecentFilesService,
  getSettingsService,
  setPageCommands,
}: IMainIpcContext): void {
  console.log('Setting up IPC handlers...');

  ipcMain.handle(SETTINGS_IPC_CHANNELS.GET, () => {
    return getSettingsService()?.getAll() ?? null;
  });

  ipcMain.handle(
    SETTINGS_IPC_CHANNELS.SET,
    async (_event, updates: Partial<IDesktopSettings>) => {
      const settingsService = getSettingsService();
      if (!settingsService) {
        return { success: false, error: 'Settings service not initialized' };
      }
      return await settingsService.setMultiple(updates);
    },
  );

  ipcMain.handle(SETTINGS_IPC_CHANNELS.RESET, async () => {
    const settingsService = getSettingsService();
    if (!settingsService) {
      return { success: false, error: 'Settings service not initialized' };
    }
    return await settingsService.reset();
  });

  ipcMain.handle(RECENT_FILES_IPC_CHANNELS.LIST, () => {
    return getRecentFilesService()?.list() ?? [];
  });

  ipcMain.handle(
    RECENT_FILES_IPC_CHANNELS.ADD,
    async (_event, params: unknown) => {
      if (!isRecentFileParams(params)) {
        return { success: false, error: 'Invalid recent file' };
      }
      const recentFilesService = getRecentFilesService();
      if (!recentFilesService) {
        return {
          success: false,
          error: 'Recent files service not initialized',
        };
      }
      return await recentFilesService.add(params);
    },
  );

  ipcMain.handle(
    RECENT_FILES_IPC_CHANNELS.REMOVE,
    async (_event, id: string) => {
      const recentFilesService = getRecentFilesService();
      if (!recentFilesService) {
        return {
          success: false,
          error: 'Recent files service not initialized',
        };
      }
      return await recentFilesService.remove(id);
    },
  );

  ipcMain.handle(
    MENU_IPC_CHANNELS.SET_PAGE_COMMANDS,
    (event, commands: unknown) => {
      const requested: readonly unknown[] = Array.isArray(commands)
        ? commands
        : [];
      setPageCommands(
        senderWindow(event),
        PAGE_MENU_COMMANDS.filter((command) => requested.includes(command)),
      );
    },
  );

  ipcMain.handle('service-call', async (event, method: string) => {
    try {
      switch (method) {
        case 'checkForUpdates':
          await checkForUpdates();
          return { success: true };
        case 'clearCache': {
          // Clears only the HTTP web cache. Saved data, the database and
          // storage (clearStorageData) are never touched here.
          const window = senderWindow(event);
          if (!window || window.isDestroyed()) {
            return {
              success: false,
              error: 'Web cache is unavailable: no open application window.',
            };
          }
          await window.webContents.session.clearCache();
          return { success: true };
        }
        default:
          return { success: false, error: `Unknown method: ${method}` };
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      return { success: false, error: message };
    }
  });

  // Only the page that began adds parts, and only it can use them.
  const watched = new WeakSet<WebContents>();
  ipcMain.handle('page-data:begin', ({ sender }) => {
    const { id } = sender;
    if (!watched.has(sender)) {
      watched.add(sender);
      const gone = () => void pageData.drop(id);
      sender.on('destroyed', gone);
      sender.on('did-navigate', gone);
      sender.on('render-process-gone', gone);
    }
    return pageData.begin(id);
  });
  ipcMain.handle('page-data:add', ({ sender }, part: unknown) =>
    pageData.add(sender.id, part),
  );
  ipcMain.handle('page-data:drop', ({ sender }) => pageData.drop(sender.id));

  ipcMain.handle('export-data', (event) =>
    pageData.use(event.sender.id, (file) =>
      exportData(file, senderWindow(event)),
    ),
  );

  // The page never names a file here; the main process asks the player.
  ipcMain.handle('import-data:inspect', (event) =>
    pageData.busy
      ? { status: 'busy' }
      : dataImport.inspect(senderWindow(event)),
  );
  ipcMain.handle('import-data:read-page', (event, at: unknown) =>
    dataImport.readPageData(at, senderWindow(event)),
  );
  ipcMain.handle('import-data:apply', (event) =>
    pageData.use(event.sender.id, async (file) => {
      const result = await dataImport.apply(file, senderWindow(event));
      if (result.status === 'restarting') pageData.close();
      return result;
    }),
  );
  ipcMain.handle('import-data:cancel', () => dataImport.cancel());
  ipcMain.handle('import-data:pending-page', () =>
    dataImport.pendingPageData(),
  );
  ipcMain.handle('import-data:finish-page', (_event, error: unknown) =>
    dataImport.finishPageData(error),
  );

  console.log('IPC handlers setup complete');
}
