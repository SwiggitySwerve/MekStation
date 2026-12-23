import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import * as fs from 'fs/promises';
import * as path from 'path';

import type { DataImport } from './main.import';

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
  RECENT_FILES_IPC_CHANNELS,
  SETTINGS_IPC_CHANNELS,
} from '../types/BaseTypes';
import { MenuManager } from './MenuManager';
import { resolveWithinSandbox } from './pathSandbox';

interface IMainIpcContext {
  readonly checkForUpdates: () => Promise<void>;
  readonly developmentMode: boolean;
  readonly exportData: (browserData: unknown) => Promise<IExportDataResult>;
  readonly dataImport: Pick<
    DataImport,
    'inspect' | 'apply' | 'cancel' | 'pendingPageData' | 'finishPageData'
  >;
  readonly getMainWindow: () => BrowserWindow | null;
  readonly getMenuManager: () => MenuManager | null;
  readonly getRecentFilesService: () => RecentFilesService | null;
  readonly getSettingsService: () => SettingsService | null;
  readonly userDataPath: string;
}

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
  developmentMode,
  exportData,
  dataImport,
  getMainWindow,
  getMenuManager,
  getRecentFilesService,
  getSettingsService,
  userDataPath,
}: IMainIpcContext): void {
  console.log('Setting up IPC handlers...');

  const dataRoots = [path.join(userDataPath, 'data')];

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

  ipcMain.handle(
    SETTINGS_IPC_CHANNELS.GET_VALUE,
    (_event, key: keyof IDesktopSettings) => {
      return getSettingsService()?.get(key) ?? null;
    },
  );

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

  ipcMain.handle(RECENT_FILES_IPC_CHANNELS.CLEAR, async () => {
    const recentFilesService = getRecentFilesService();
    if (!recentFilesService) {
      return {
        success: false,
        error: 'Recent files service not initialized',
      };
    }
    return await recentFilesService.clear();
  });

  ipcMain.handle(
    MENU_IPC_CHANNELS.SET_PAGE_COMMANDS,
    (_event, commands: unknown) => {
      const requested: readonly unknown[] = Array.isArray(commands)
        ? commands
        : [];
      getMenuManager()?.setPageCommands(
        PAGE_MENU_COMMANDS.filter((command) => requested.includes(command)),
      );
    },
  );

  ipcMain.handle(
    'save-file',
    async (_event, defaultPath: string, filters: Electron.FileFilter[]) => {
      const mainWindow = getMainWindow();
      if (!mainWindow) return { canceled: true };
      return await dialog.showSaveDialog(mainWindow, {
        defaultPath,
        filters,
      });
    },
  );

  ipcMain.handle(
    'open-file',
    async (_event, filters: Electron.FileFilter[]) => {
      const mainWindow = getMainWindow();
      if (!mainWindow) return { canceled: true, filePaths: [] };
      return await dialog.showOpenDialog(mainWindow, {
        filters,
        properties: ['openFile'],
      });
    },
  );

  ipcMain.handle('read-file', async (_event, filePath: string) => {
    try {
      const safePath = await resolveWithinSandbox(filePath, dataRoots, {
        targetMustExist: true,
      });
      const data = await fs.readFile(safePath, 'utf-8');
      return { success: true, data };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to read file',
      };
    }
  });

  ipcMain.handle(
    'write-file',
    async (_event, filePath: string, data: unknown) => {
      try {
        // Text only: the settings are stored compressed, so a page that could
        // write bytes could replace them unchecked.
        if (typeof data !== 'string')
          throw new Error('Only text can be written');
        const safePath = await resolveWithinSandbox(filePath, dataRoots);
        await fs.writeFile(safePath, data, 'utf-8');
        return { success: true };
      } catch (error) {
        return {
          success: false,
          error:
            error instanceof Error ? error.message : 'Failed to write file',
        };
      }
    },
  );

  ipcMain.handle('select-directory', async () => {
    const mainWindow = getMainWindow();
    if (!mainWindow) return { canceled: true, filePaths: [] };
    return await dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory', 'createDirectory'],
    });
  });

  ipcMain.handle('get-app-info', () => ({
    version: app.getVersion(),
    platform: process.platform,
    userDataPath,
    developmentMode,
  }));

  ipcMain.handle('minimize-window', () => {
    getMainWindow()?.minimize();
  });

  ipcMain.handle('maximize-window', () => {
    const mainWindow = getMainWindow();
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
  });

  ipcMain.handle('close-window', () => {
    getMainWindow()?.close();
  });

  ipcMain.handle('service-call', async (_event, method: string) => {
    try {
      switch (method) {
        case 'checkForUpdates':
          await checkForUpdates();
          return { success: true };
        case 'clearCache': {
          // Clears only the HTTP web cache. Saved data, the database and
          // storage (clearStorageData) are never touched here.
          const mainWindow = getMainWindow();
          if (!mainWindow || mainWindow.isDestroyed()) {
            return {
              success: false,
              error: 'Web cache is unavailable: no open application window.',
            };
          }
          await mainWindow.webContents.session.clearCache();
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

  ipcMain.handle('export-data', async (_event, browserData: unknown) => {
    return await exportData(browserData);
  });

  // The page never names a file here; the main process asks the player.
  ipcMain.handle('import-data:inspect', () => dataImport.inspect());
  ipcMain.handle('import-data:apply', (_event, browserData: unknown) =>
    dataImport.apply(browserData),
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
