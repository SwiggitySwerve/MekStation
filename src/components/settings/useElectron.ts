/**
 * useElectron Hook
 *
 * Provides access to Electron APIs in the renderer process.
 * Returns null when running in web browser (non-Electron) mode.
 */

import type { IElectronAPI } from '../../../desktop/types/ElectronApi';

// The desktop app owns the contract; both sides read it as types only.
export type {
  IElectronAPI,
  IServiceResult,
} from '../../../desktop/types/ElectronApi';
export type {
  IDataCounts,
  IDesktopSettings,
  IExportDataResult,
  IImportInspection,
  IImportStartResult,
  IPageDataResult,
  IPageDataStart,
  IRecentFile,
  ISettingsChangeEvent,
  PageMenuCommand,
  UnitType as RecentFileUnitType,
  UpdateChannel,
} from '../../../desktop/types/BaseTypes';

/**
 * Extend Window interface to include electronAPI
 */
declare global {
  interface Window {
    electronAPI?: IElectronAPI;
  }
}

/** The desktop bridge, or null in a browser. */
function getElectronAPI(): IElectronAPI | null {
  if (typeof window !== 'undefined' && 'electronAPI' in window) {
    return window.electronAPI ?? null;
  }
  return null;
}

export function isElectron(): boolean {
  return getElectronAPI() !== null;
}

export const useElectron = getElectronAPI;
