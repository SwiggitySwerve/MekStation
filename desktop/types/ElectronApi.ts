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
  IPageDataResult,
  IPageDataStart,
  IRecentFile,
  ISettingsChangeEvent,
  PageMenuCommand,
  UnitType,
} from './BaseTypes';
import type {
  IMiniatureStatus,
  MiniatureAction,
  MiniatureNotice,
} from './Miniatures';

export interface IElectronAPI {
  onMiniaturesArrived?(callback: (previews: boolean) => void): () => void;
  miniatures?(action: MiniatureAction): Promise<IMiniatureStatus>;
  miniatureNotice?(which: MiniatureNotice): Promise<string>;
  // Settings operations
  getSettings(): Promise<IDesktopSettings | null>;
  setSettings(updates: Partial<IDesktopSettings>): Promise<IServiceResult>;
  resetSettings(): Promise<IServiceResult>;
  onSettingsChange(callback: (event: ISettingsChangeEvent) => void): void;

  // Recent files operations
  getRecentFiles(): Promise<readonly IRecentFile[]>;
  addRecentFile(params: IAddRecentFileParams): Promise<IServiceResult>;
  removeRecentFile(id: string): Promise<IServiceResult>;

  // Menu operations
  setPageMenuCommands(commands: readonly PageMenuCommand[]): void;
  onMenuCommand(callback: (command: PageMenuCommand) => void): void;

  // Service operations
  serviceCall(method: string, ...args: unknown[]): Promise<IServiceResult>;

  // What this page keeps in browser storage, handed over in parts: a long
  // history does not fit in one text. `exportData` and `applyImport` use the
  // parts added since the last begin.
  beginPageData(): Promise<IPageDataStart>;
  addPageData(part: string): Promise<IPageDataResult>;
  dropPageData(): Promise<void>;

  // Data export
  exportData(): Promise<IExportDataResult>;

  // Data import
  inspectImport(): Promise<IImportInspection>;
  /** Bytes of the inspected or pending page data from `at` on; none at its end. */
  readPageData(at: number): Promise<Uint8Array>;
  applyImport(): Promise<IImportStartResult>;
  cancelImport(): Promise<void>;
  /** The size of the page data an import still has to write, or null. */
  getPendingPageData(): Promise<number | null>;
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

export interface IServiceResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
}
