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
  IPageDataResult,
  IPageDataStart,
  IRecentFile,
  ISettingsChangeEvent,
  PageMenuCommand,
} from '../types/BaseTypes';
import type {
  IAddRecentFileParams,
  IElectronAPI,
  IServiceResult,
} from '../types/ElectronApi';

// IPC channel names inlined from ../types/BaseTypes; `satisfies` keeps them
// identical to the shared constants at compile time.
const SETTINGS_IPC_CHANNELS = {
  GET: 'settings:get',
  SET: 'settings:set',
  RESET: 'settings:reset',
  ON_CHANGE: 'settings:on-change',
} as const satisfies typeof SharedTypes.SETTINGS_IPC_CHANNELS;

const RECENT_FILES_IPC_CHANNELS = {
  LIST: 'recent-files:list',
  ADD: 'recent-files:add',
  REMOVE: 'recent-files:remove',
} as const satisfies typeof SharedTypes.RECENT_FILES_IPC_CHANNELS;

const MENU_IPC_CHANNELS = {
  COMMAND: 'menu:command',
  SET_PAGE_COMMANDS: 'menu:set-page-commands',
} as const satisfies typeof SharedTypes.MENU_IPC_CHANNELS;

const APP_IPC_CHANNELS = {
  OPEN_SETTINGS: 'app:open-settings',
} as const satisfies typeof SharedTypes.APP_IPC_CHANNELS;

/**
 * Electron API implementation
 */
const electronAPI: IElectronAPI = {
  ...(process.argv.includes('--desktop-miniatures')
    ? ({
        onMiniaturesArrived: (callback) => {
          const listener = (_event: Electron.IpcRendererEvent, kind: unknown) =>
            callback(kind === 'previews');
          ipcRenderer.on('miniatures:arrived', listener);
          return () => {
            ipcRenderer.removeListener('miniatures:arrived', listener);
          };
        },
        miniatures: (action) =>
          ipcRenderer.invoke('miniatures:command', action),
        miniatureNotice: (which) =>
          ipcRenderer.invoke('miniatures:notice', which),
      } satisfies Pick<
        IElectronAPI,
        'miniatures' | 'miniatureNotice' | 'onMiniaturesArrived'
      >)
    : {}),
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

  // The page's own data, in parts
  async beginPageData(): Promise<IPageDataStart> {
    return await ipcRenderer.invoke('page-data:begin');
  },
  async addPageData(part: string): Promise<IPageDataResult> {
    return await ipcRenderer.invoke('page-data:add', part);
  },
  async dropPageData(): Promise<void> {
    return await ipcRenderer.invoke('page-data:drop');
  },

  // Data export
  async exportData(): Promise<IExportDataResult> {
    return await ipcRenderer.invoke('export-data');
  },

  // Data import
  async inspectImport(): Promise<IImportInspection> {
    return await ipcRenderer.invoke('import-data:inspect');
  },
  async readPageData(at: number): Promise<Uint8Array> {
    return await ipcRenderer.invoke('import-data:read-page', at);
  },
  async applyImport(): Promise<IImportStartResult> {
    return await ipcRenderer.invoke('import-data:apply');
  },
  async cancelImport(): Promise<void> {
    return await ipcRenderer.invoke('import-data:cancel');
  },
  async getPendingPageData(): Promise<number | null> {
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

export type { IElectronAPI, IServiceResult, IAddRecentFileParams };
