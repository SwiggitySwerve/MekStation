/**
 * Base Types for Desktop Services
 *
 * Local copy of core types needed by Electron services.
 * The desktop app is built on its own, so it does not import them.
 */

// ============================================================================
// SERVICE INTERFACE
// ============================================================================

/**
 * Base interface for all services
 */
export interface IService {
  /**
   * Initialize the service
   */
  initialize(): Promise<void>;

  /**
   * Cleanup service resources
   */
  cleanup(): Promise<void>;
}

// ============================================================================
// DESKTOP SETTINGS TYPES
// ============================================================================

/**
 * Window bounds and state
 */
export interface IWindowBounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly isMaximized: boolean;
}

/**
 * Update channel options
 */
export type UpdateChannel = 'stable' | 'beta';

/**
 * Desktop settings schema version for migrations
 */
export const DESKTOP_SETTINGS_VERSION = 1;

/**
 * Complete desktop settings interface
 * All settings are stored and managed by the SettingsService
 */
export interface IDesktopSettings {
  /** Schema version for migrations */
  readonly version: number;

  // General Settings
  /** Start application when user logs in */
  readonly launchAtLogin: boolean;
  /** Start minimized to system tray */
  readonly startMinimized: boolean;
  /** Reopen the last opened unit on startup */
  readonly reopenLastUnit: boolean;
  /** Default directory for save dialogs */
  readonly defaultSaveDirectory: string;
  /** Remember window position and size */
  readonly rememberWindowState: boolean;

  // Window State
  /** Last known window bounds */
  readonly windowBounds: IWindowBounds;

  // Update Settings
  /** Automatically check for updates */
  readonly checkForUpdatesAutomatically: boolean;
  /** Update channel preference */
  readonly updateChannel: UpdateChannel;

  // Recent Files Settings
  /** Maximum number of recent files to track */
  readonly maxRecentFiles: number;

  // Advanced Settings
  /** Custom data directory (empty = default) */
  readonly dataDirectory: string;
  /** Enable developer tools in production */
  readonly enableDevTools: boolean;
}

/**
 * Default settings values
 */
export const DEFAULT_DESKTOP_SETTINGS: IDesktopSettings = {
  version: DESKTOP_SETTINGS_VERSION,

  // General
  launchAtLogin: false,
  startMinimized: false,
  reopenLastUnit: false,
  defaultSaveDirectory: '',
  rememberWindowState: true,

  // Window
  windowBounds: {
    x: 100,
    y: 100,
    width: 1400,
    height: 900,
    isMaximized: false,
  },

  // Updates
  checkForUpdatesAutomatically: true,
  updateChannel: 'stable',

  // Recent Files
  maxRecentFiles: 15,

  // Advanced
  dataDirectory: '',
  enableDevTools: false,
};

// ============================================================================
// DATA EXPORT TYPES
// ============================================================================

/** Whether a part of the page's data was stored, or why not */
export type IPageDataResult =
  | { readonly success: true }
  | { readonly success: false; readonly error: string };

/** Whether the page may send its data, or another export or import runs */
export type IPageDataStart = IPageDataResult | { readonly busy: true };

/** Outcome of exporting the player's data to one file */
export type IExportDataResult =
  | {
      readonly status: 'saved';
      readonly filePath: string;
      /** What the file does not contain, in words for the player */
      readonly leftOut: readonly string[];
    }
  | { readonly status: 'cancelled' }
  | { readonly status: 'failed'; readonly error: string };

// ============================================================================
// DATA IMPORT TYPES
// ============================================================================

/** How much of each kind a set of data holds */
export interface IDataCounts {
  readonly customUnits: number;
  readonly campaigns: number;
  readonly pilots: number;
  readonly forces: number;
  readonly encounters: number;
  readonly matches: number;
  readonly replays: number;
}

/** Outcome of picking and checking a file to import */
export type IImportInspection =
  | {
      readonly status: 'ready';
      readonly fileName: string;
      readonly appVersion: string;
      readonly exportedAt: string;
      /** Bytes of browser storage in the file, for the page to check */
      readonly pageDataSize: number;
      readonly incoming: IDataCounts;
      readonly current: IDataCounts;
      /** Solo campaigns in the file that this computer will own */
      readonly soloCampaigns: number;
    }
  | { readonly status: 'cancelled' }
  | { readonly status: 'busy' }
  | { readonly status: 'failed'; readonly error: string };

/** Outcome of confirming an import */
export type IImportStartResult =
  | { readonly status: 'restarting' }
  | { readonly status: 'busy' }
  | { readonly status: 'failed'; readonly error: string };

// ============================================================================
// RECENT FILES TYPES
// ============================================================================

/**
 * Unit type classification for recent files
 */
export type UnitType =
  | 'BattleMech'
  | 'Vehicle'
  | 'Infantry'
  | 'ProtoMech'
  | 'Aerospace'
  | 'Unknown';

/**
 * Recent file entry with metadata
 */
export interface IRecentFile {
  /** Unique identifier for the unit */
  readonly id: string;
  /** Display name of the unit */
  readonly name: string;
  /** File path if file-based, or internal reference */
  readonly path: string;
  /** Timestamp of last access */
  readonly lastOpened: string; // ISO date string for serialization
  /** Type of unit */
  readonly unitType: UnitType;
  /** Unit tonnage for quick reference */
  readonly tonnage?: number;
  /** Variant/model name */
  readonly variant?: string;
}

// ============================================================================
// MENU COMMAND TYPES
// ============================================================================

/**
 * Menu commands the page carries out. Each is enabled only while the page
 * says it can run it.
 */
export const PAGE_MENU_COMMANDS = [
  'file:new',
  'file:open',
  'file:save',
  'file:import',
  'file:export',
  'file:print',
  'edit:undo',
  'edit:redo',
  'edit:duplicate-unit',
] as const;
export type PageMenuCommand = (typeof PAGE_MENU_COMMANDS)[number];

/** Menu commands the desktop app carries out itself. */
export type AppMenuCommand =
  | 'file:preferences'
  | 'file:clear-recent'
  | 'file:quit'
  | 'window:new'
  | 'view:fullscreen'
  | 'view:dev-tools'
  | 'help:about'
  | 'help:check-updates'
  | 'help:documentation'
  | 'help:report-issue';

export type MenuCommand = PageMenuCommand | AppMenuCommand;

// ============================================================================
// IPC CHANNEL TYPES
// ============================================================================

/**
 * Settings IPC channels
 */
export const SETTINGS_IPC_CHANNELS = {
  GET: 'settings:get',
  SET: 'settings:set',
  RESET: 'settings:reset',
  ON_CHANGE: 'settings:on-change',
} as const;

/**
 * Recent files IPC channels
 */
export const RECENT_FILES_IPC_CHANNELS = {
  LIST: 'recent-files:list',
  ADD: 'recent-files:add',
  REMOVE: 'recent-files:remove',
} as const;

/**
 * Menu IPC channels
 */
export const MENU_IPC_CHANNELS = {
  COMMAND: 'menu:command',
  SET_PAGE_COMMANDS: 'menu:set-page-commands',
} as const;

/**
 * App IPC channels
 */
export const APP_IPC_CHANNELS = {
  OPEN_SETTINGS: 'app:open-settings',
} as const;

/**
 * All IPC channel names
 */
export type SettingsIPCChannel =
  (typeof SETTINGS_IPC_CHANNELS)[keyof typeof SETTINGS_IPC_CHANNELS];
export type RecentFilesIPCChannel =
  (typeof RECENT_FILES_IPC_CHANNELS)[keyof typeof RECENT_FILES_IPC_CHANNELS];
export type MenuIPCChannel =
  (typeof MENU_IPC_CHANNELS)[keyof typeof MENU_IPC_CHANNELS];
export type AppIPCChannel =
  (typeof APP_IPC_CHANNELS)[keyof typeof APP_IPC_CHANNELS];

// ============================================================================
// EVENT TYPES
// ============================================================================

/**
 * Settings change event payload
 */
export interface ISettingsChangeEvent {
  readonly key: keyof IDesktopSettings;
  readonly oldValue: unknown;
  readonly newValue: unknown;
}

/**
 * Recent files update event payload
 */
export interface IRecentFilesUpdateEvent {
  readonly action: 'add' | 'remove' | 'clear';
  readonly files: readonly IRecentFile[];
}

// ============================================================================
// RESULT TYPE
// ============================================================================

/**
 * Result type for operations that can fail
 */
export type ResultType<T, E = string> =
  | { success: true; data: T; error?: never }
  | { success: false; error: E; data?: never };

/**
 * Result class with static factory methods
 */
export class Result {
  /**
   * Create a successful result
   */
  static success<T>(data: T): ResultType<T, never> {
    return { success: true, data };
  }

  /**
   * Create a failed result
   */
  static error<E = string>(error: E): ResultType<never, E> {
    return { success: false, error };
  }

  /**
   * Check if a result is successful
   */
  static isSuccess<T, E>(
    result: ResultType<T, E>,
  ): result is { success: true; data: T } {
    return result.success === true;
  }

  /**
   * Check if a result is an error
   */
  static isError<T, E>(
    result: ResultType<T, E>,
  ): result is { success: false; error: E } {
    return result.success === false;
  }
}
