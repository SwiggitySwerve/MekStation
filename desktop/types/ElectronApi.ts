/**
 * The API the preload script exposes to the page as `window.electronAPI`.
 *
 * Types only, read by both sides with `import type`: a sandboxed preload
 * cannot load a module at runtime, and the web build has no desktop files.
 */

import type {
  IDesktopSettings,
  IExportDataResult,
  IImportInspection,
  IImportStartResult,
  IRecentFile,
  ISettingsChangeEvent,
  PageMenuCommand,
  UnitType,
} from './BaseTypes';

export interface IElectronAPI {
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

export interface IAddRecentFileParams {
  id: string;
  name: string;
  path: string;
  unitType: UnitType;
  tonnage?: number;
  variant?: string;
}

export interface IAppInfo {
  version: string;
  platform: string;
  userDataPath: string;
  developmentMode: boolean;
}

export interface IFileFilter {
  name: string;
  extensions: string[];
}

export interface ISaveDialogResult {
  canceled: boolean;
  filePath?: string;
}

export interface IOpenDialogResult {
  canceled: boolean;
  filePaths: string[];
}

export interface IFileResult {
  success: boolean;
  data?: string;
  error?: string;
}

export interface IServiceResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
}
