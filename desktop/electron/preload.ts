/**
 * MekStation - Electron Preload Script
 *
 * This script runs in the renderer process and provides a secure bridge
 * between the main process and the web content. It exposes a limited
 * set of APIs to the renderer while maintaining security.
 *
 * Security Features:
 * - Context isolation enabled
 * - Node integration disabled
 * - Limited API surface
 * - Type-safe IPC communication
 */

import { contextBridge, ipcRenderer } from 'electron';

// Type-only: a sandboxed preload cannot require relative modules at runtime.
import type * as SharedTypes from '../types/BaseTypes';
import type {
  IDesktopSettings,
  IExportDataResult,
  IImportInspection,
  IImportStartResult,
  IRecentFile,
  ISettingsChangeEvent,
  PageMenuCommand,
  UnitType,
} from '../types/BaseTypes';

// IPC channel names inlined from ../types/BaseTypes; `satisfies` keeps them
// identical to the shared constants at compile time.
const SETTINGS_IPC_CHANNELS = {
  GET: 'settings:get',
  SET: 'settings:set',
  RESET: 'settings:reset',
  GET_VALUE: 'settings:get-value',
  ON_CHANGE: 'settings:on-change',
} as const satisfies typeof SharedTypes.SETTINGS_IPC_CHANNELS;

const RECENT_FILES_IPC_CHANNELS = {
  LIST: 'recent-files:list',
  ADD: 'recent-files:add',
  REMOVE: 'recent-files:remove',
  CLEAR: 'recent-files:clear',
  ON_UPDATE: 'recent-files:on-update',
} as const satisfies typeof SharedTypes.RECENT_FILES_IPC_CHANNELS;

const MENU_IPC_CHANNELS = {
  COMMAND: 'menu:command',
  SET_PAGE_COMMANDS: 'menu:set-page-commands',
} as const satisfies typeof SharedTypes.MENU_IPC_CHANNELS;

const APP_IPC_CHANNELS = {
  OPEN_SETTINGS: 'app:open-settings',
  SHOW_ABOUT: 'app:show-about',
  GET_INFO: 'app:get-info',
} as const satisfies typeof SharedTypes.APP_IPC_CHANNELS;

// Recent file params type for add operation
interface IAddRecentFileParams {
  id: string;
  name: string;
  path: string;
  unitType: UnitType;
  tonnage?: number;
  variant?: string;
}

// Define the API that will be exposed to the renderer
interface IElectronAPI {
  // Application info
  getAppInfo(): Promise<IAppInfo>;

  // Window operations
  minimizeWindow(): Promise<void>;
  maximizeWindow(): Promise<void>;
  closeWindow(): Promise<void>;

  // File operations
  saveFile(
    defaultPath: string,
    filters: IFileFilter[],
  ): Promise<ISaveDialogResult>;
  openFile(filters: IFileFilter[]): Promise<IOpenDialogResult>;
  readFile(filePath: string): Promise<IFileResult>;
  writeFile(filePath: string, data: string): Promise<IFileResult>;
  selectDirectory(): Promise<IOpenDialogResult>;

  // Settings operations
  getSettings(): Promise<IDesktopSettings | null>;
  setSettings(updates: Partial<IDesktopSettings>): Promise<IServiceResult>;
  resetSettings(): Promise<IServiceResult>;
  getSettingValue<K extends keyof IDesktopSettings>(
    key: K,
  ): Promise<IDesktopSettings[K] | null>;
  onSettingsChange(callback: (event: ISettingsChangeEvent) => void): void;

  // Recent files operations
  getRecentFiles(): Promise<readonly IRecentFile[]>;
  addRecentFile(params: IAddRecentFileParams): Promise<IServiceResult>;
  removeRecentFile(id: string): Promise<IServiceResult>;
  clearRecentFiles(): Promise<IServiceResult>;
  onRecentFilesUpdate(callback: (files: readonly IRecentFile[]) => void): void;

  // Menu operations
  setPageMenuCommands(commands: readonly PageMenuCommand[]): void;
  onMenuCommand(callback: (command: PageMenuCommand) => void): void;

  // Service operations
  serviceCall(method: string, ...args: unknown[]): Promise<IServiceResult>;

  // Data export
  exportData(browserData: string): Promise<IExportDataResult>;

  // Data import
  inspectImport(): Promise<IImportInspection>;
  applyImport(browserData: string): Promise<IImportStartResult>;
  cancelImport(): Promise<void>;
  getPendingPageData(): Promise<string | null>;
  finishPageData(error: string | null): Promise<void>;

  // Event listeners
  onOpenUnit(callback: (unitId: string) => void): void;
  onOpenSettings(callback: () => void): void;

  // Remove event listeners
  removeAllListeners(channel: string): void;
}

// Type definitions for the exposed API
interface IAppInfo {
  version: string;
  platform: string;
  userDataPath: string;
  developmentMode: boolean;
}

interface IFileFilter {
  name: string;
  extensions: string[];
}

interface ISaveDialogResult {
  canceled: boolean;
  filePath?: string;
}

interface IOpenDialogResult {
  canceled: boolean;
  filePaths: string[];
}

interface IFileResult {
  success: boolean;
  data?: string;
  error?: string;
}

interface IServiceResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
}

/**
 * Electron API implementation
 */
const electronAPI: IElectronAPI = {
  // Application info
  async getAppInfo(): Promise<IAppInfo> {
    return await ipcRenderer.invoke('get-app-info');
  },

  // Window operations
  async minimizeWindow(): Promise<void> {
    return await ipcRenderer.invoke('minimize-window');
  },

  async maximizeWindow(): Promise<void> {
    return await ipcRenderer.invoke('maximize-window');
  },

  async closeWindow(): Promise<void> {
    return await ipcRenderer.invoke('close-window');
  },

  // File operations
  async saveFile(
    defaultPath: string,
    filters: IFileFilter[],
  ): Promise<ISaveDialogResult> {
    return await ipcRenderer.invoke('save-file', defaultPath, filters);
  },

  async openFile(filters: IFileFilter[]): Promise<IOpenDialogResult> {
    return await ipcRenderer.invoke('open-file', filters);
  },

  async readFile(filePath: string): Promise<IFileResult> {
    return await ipcRenderer.invoke('read-file', filePath);
  },

  async writeFile(filePath: string, data: string): Promise<IFileResult> {
    return await ipcRenderer.invoke('write-file', filePath, data);
  },

  async selectDirectory(): Promise<IOpenDialogResult> {
    return await ipcRenderer.invoke('select-directory');
  },

  // Settings operations
  async getSettings(): Promise<IDesktopSettings | null> {
    return await ipcRenderer.invoke(SETTINGS_IPC_CHANNELS.GET);
  },

  async setSettings(
    updates: Partial<IDesktopSettings>,
  ): Promise<IServiceResult> {
    return await ipcRenderer.invoke(SETTINGS_IPC_CHANNELS.SET, updates);
  },

  async resetSettings(): Promise<IServiceResult> {
    return await ipcRenderer.invoke(SETTINGS_IPC_CHANNELS.RESET);
  },

  async getSettingValue<K extends keyof IDesktopSettings>(
    key: K,
  ): Promise<IDesktopSettings[K] | null> {
    return await ipcRenderer.invoke(SETTINGS_IPC_CHANNELS.GET_VALUE, key);
  },

  onSettingsChange(callback: (event: ISettingsChangeEvent) => void): void {
    ipcRenderer.on(SETTINGS_IPC_CHANNELS.ON_CHANGE, (_event, changeEvent) =>
      callback(changeEvent),
    );
  },

  // Recent files operations
  async getRecentFiles(): Promise<readonly IRecentFile[]> {
    return await ipcRenderer.invoke(RECENT_FILES_IPC_CHANNELS.LIST);
  },

  async addRecentFile(params: IAddRecentFileParams): Promise<IServiceResult> {
    return await ipcRenderer.invoke(RECENT_FILES_IPC_CHANNELS.ADD, params);
  },

  async removeRecentFile(id: string): Promise<IServiceResult> {
    return await ipcRenderer.invoke(RECENT_FILES_IPC_CHANNELS.REMOVE, id);
  },

  async clearRecentFiles(): Promise<IServiceResult> {
    return await ipcRenderer.invoke(RECENT_FILES_IPC_CHANNELS.CLEAR);
  },

  onRecentFilesUpdate(callback: (files: readonly IRecentFile[]) => void): void {
    ipcRenderer.on(RECENT_FILES_IPC_CHANNELS.ON_UPDATE, (_event, files) =>
      callback(files),
    );
  },

  // Menu operations
  setPageMenuCommands(commands: readonly PageMenuCommand[]): void {
    void ipcRenderer.invoke(MENU_IPC_CHANNELS.SET_PAGE_COMMANDS, commands);
  },

  onMenuCommand(callback: (command: PageMenuCommand) => void): void {
    ipcRenderer.on(MENU_IPC_CHANNELS.COMMAND, (_event, command) =>
      callback(command),
    );
  },

  // Service operations
  async serviceCall(
    method: string,
    ...args: unknown[]
  ): Promise<IServiceResult> {
    return await ipcRenderer.invoke('service-call', method, ...args);
  },

  // Data export
  async exportData(browserData: string): Promise<IExportDataResult> {
    return await ipcRenderer.invoke('export-data', browserData);
  },

  // Data import
  async inspectImport(): Promise<IImportInspection> {
    return await ipcRenderer.invoke('import-data:inspect');
  },
  async applyImport(browserData: string): Promise<IImportStartResult> {
    return await ipcRenderer.invoke('import-data:apply', browserData);
  },
  async cancelImport(): Promise<void> {
    return await ipcRenderer.invoke('import-data:cancel');
  },
  async getPendingPageData(): Promise<string | null> {
    return await ipcRenderer.invoke('import-data:pending-page');
  },
  async finishPageData(error: string | null): Promise<void> {
    return await ipcRenderer.invoke('import-data:finish-page', error);
  },

  // Event listeners
  onOpenUnit(callback: (unitId: string) => void): void {
    ipcRenderer.on('open-unit', (_event, unitId) => callback(unitId));
  },

  onOpenSettings(callback: () => void): void {
    ipcRenderer.on(APP_IPC_CHANNELS.OPEN_SETTINGS, callback);
  },

  // Remove event listeners
  removeAllListeners(channel: string): void {
    ipcRenderer.removeAllListeners(channel);
  },
};

/**
 * Expose the API to the renderer process
 */
contextBridge.exposeInMainWorld('electronAPI', electronAPI);

/**
 * Enhanced API for development mode
 */
if (process.env.NODE_ENV === 'development') {
  const devAPI = {
    // Development utilities
    openDevTools(): void {
      ipcRenderer.send('open-dev-tools');
    },

    reloadWindow(): void {
      ipcRenderer.send('reload-window');
    },

    getEnvironment(): string {
      return process.env.NODE_ENV || 'production';
    },
  };

  contextBridge.exposeInMainWorld('electronDevAPI', devAPI);
}

/**
 * Security hardening - prevent access to Node.js APIs
 */
declare global {
  interface Window {
    electronAPI: IElectronAPI;
    electronDevAPI?: {
      openDevTools(): void;
      reloadWindow(): void;
      getEnvironment(): string;
    };
  }
}

// Security hardening: Remove Node.js globals from the window object
// Type-safe window cleanup for Electron security
interface NodeWindow extends Window {
  global?: unknown;
  process?: unknown;
  Buffer?: unknown;
}

const nodeWindow = window as NodeWindow;
delete nodeWindow.global;
delete nodeWindow.process;
delete nodeWindow.Buffer;

// Log preload script loaded
console.log('🔌 MekStation preload script loaded');

export type {
  IElectronAPI,
  IAppInfo,
  IFileFilter,
  IFileResult,
  IServiceResult,
  IAddRecentFileParams,
};
