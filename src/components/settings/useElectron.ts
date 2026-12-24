/**
 * useElectron Hook
 *
 * Provides access to Electron APIs in the renderer process.
 * Returns null when running in web browser (non-Electron) mode.
 */

import { useMemo } from 'react';

/**
 * Electron API type definition
 * Mirrors the IElectronAPI from desktop/electron/preload.ts
 */
export interface IElectronAPI {
  getAppInfo(): Promise<IAppInfo>;
  minimizeWindow(): Promise<void>;
  maximizeWindow(): Promise<void>;
  closeWindow(): Promise<void>;
  saveFile(
    defaultPath: string,
    filters: IFileFilter[],
  ): Promise<ISaveDialogResult>;
  openFile(filters: IFileFilter[]): Promise<IOpenDialogResult>;
  readFile(filePath: string): Promise<IFileResult>;
  writeFile(filePath: string, data: string): Promise<IFileResult>;
  selectDirectory(): Promise<IOpenDialogResult>;
  getSettings(): Promise<IDesktopSettings | null>;
  setSettings(updates: Partial<IDesktopSettings>): Promise<IServiceResult>;
  resetSettings(): Promise<IServiceResult>;
  getSettingValue<K extends keyof IDesktopSettings>(
    key: K,
  ): Promise<IDesktopSettings[K] | null>;
  onSettingsChange(callback: (event: ISettingsChangeEvent) => void): void;
  getRecentFiles(): Promise<readonly IRecentFile[]>;
  addRecentFile(params: IAddRecentFileParams): Promise<IServiceResult>;
  removeRecentFile(id: string): Promise<IServiceResult>;
  clearRecentFiles(): Promise<IServiceResult>;
  onRecentFilesUpdate(callback: (files: readonly IRecentFile[]) => void): void;
  setPageMenuCommands(commands: readonly PageMenuCommand[]): void;
  onMenuCommand(callback: (command: PageMenuCommand) => void): void;
  serviceCall(method: string, ...args: unknown[]): Promise<IServiceResult>;
  exportData(browserData: string): Promise<IExportDataResult>;
  inspectImport(): Promise<IImportInspection>;
  applyImport(browserData: string): Promise<IImportStartResult>;
  cancelImport(): Promise<void>;
  getPendingPageData(): Promise<string | null>;
  finishPageData(error: string | null): Promise<void>;
  onOpenUnit(callback: (unitId: string) => void): void;
  onOpenSettings(callback: () => void): void;
  removeAllListeners(channel: string): void;
}

// Type definitions matching the desktop types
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

export interface IServiceResult {
  success: boolean;
  data?: unknown;
  error?: string;
}

export type IExportDataResult =
  | {
      readonly status: 'saved';
      readonly filePath: string;
      readonly leftOut: readonly string[];
    }
  | { readonly status: 'cancelled' }
  | { readonly status: 'failed'; readonly error: string };

export interface IDataCounts {
  readonly customUnits: number;
  readonly campaigns: number;
  readonly pilots: number;
  readonly forces: number;
  readonly encounters: number;
  readonly matches: number;
}

export type IImportInspection =
  | {
      readonly status: 'ready';
      readonly fileName: string;
      readonly appVersion: string;
      readonly exportedAt: string;
      readonly browserData: string;
      readonly incoming: IDataCounts;
      readonly current: IDataCounts;
      /** Solo campaigns in the file that this computer will own */
      readonly soloCampaigns: number;
    }
  | { readonly status: 'cancelled' }
  | { readonly status: 'failed'; readonly error: string };

export type IImportStartResult =
  | { readonly status: 'restarting' }
  | { readonly status: 'failed'; readonly error: string };

export interface IWindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  isMaximized: boolean;
}

export type UpdateChannel = 'stable' | 'beta';

export interface IDesktopSettings {
  version: number;
  launchAtLogin: boolean;
  startMinimized: boolean;
  reopenLastUnit: boolean;
  defaultSaveDirectory: string;
  rememberWindowState: boolean;
  windowBounds: IWindowBounds;
  checkForUpdatesAutomatically: boolean;
  updateChannel: UpdateChannel;
  maxRecentFiles: number;
  dataDirectory: string;
  enableDevTools: boolean;
}

// UnitType for recent files - uses canonical enum values plus 'Unknown' fallback
// The canonical UnitType enum is in @/types/unit/BattleMechInterfaces but we need
// 'Unknown' as a fallback for the Electron desktop app interface
export type RecentFileUnitType =
  | 'BattleMech'
  | 'Vehicle'
  | 'Infantry'
  | 'ProtoMech'
  | 'Aerospace'
  | 'Unknown';

export interface IRecentFile {
  id: string;
  name: string;
  path: string;
  lastOpened: string;
  unitType: RecentFileUnitType;
  tonnage?: number;
  variant?: string;
}

export interface IAddRecentFileParams {
  id: string;
  name: string;
  path: string;
  unitType: RecentFileUnitType;
  tonnage?: number;
  variant?: string;
}

export interface ISettingsChangeEvent {
  key: keyof IDesktopSettings;
  oldValue: unknown;
  newValue: unknown;
}

/** Desktop menu commands the page carries out. */
export type PageMenuCommand =
  | 'file:new'
  | 'file:open'
  | 'file:save'
  | 'file:import'
  | 'file:export'
  | 'file:print'
  | 'edit:undo'
  | 'edit:redo'
  | 'edit:duplicate-unit';

/**
 * Extend Window interface to include electronAPI
 */
declare global {
  interface Window {
    electronAPI?: IElectronAPI;
  }
}

/**
 * Get the electron API if available
 */
function getElectronAPI(): IElectronAPI | null {
  if (typeof window !== 'undefined' && 'electronAPI' in window) {
    return window.electronAPI ?? null;
  }
  return null;
}

/**
 * Check if running in Electron environment
 */
export function isElectron(): boolean {
  return getElectronAPI() !== null;
}

/**
 * Hook to access Electron APIs
 * Returns null when not running in Electron
 */
export function useElectron(): IElectronAPI | null {
  const api = useMemo(() => getElectronAPI(), []);
  return api;
}
