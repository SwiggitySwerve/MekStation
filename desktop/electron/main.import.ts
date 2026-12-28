/**
 * Importing an export back, in the main process.
 *
 * Nothing is replaced while the app runs. The page asks to inspect a file,
 * then confirms; the current data is exported as a backup, a journal is
 * written and the app restarts. The next start moves the files before anything
 * opens them (`resumeImport`), and a bare page writes the browser storage
 * before the app's own screens load. A failure at any step puts the old data
 * back. The other windows are closed before anything is written.
 */
import { app, BrowserWindow, dialog } from 'electron';
import * as fs from 'fs/promises';
import * as path from 'path';

import type {
  IDesktopSettings,
  IImportInspection,
  IImportStartResult,
  ResultType,
} from '../types/BaseTypes';

import {
  exists,
  exportUserData,
  IExportDatabases,
} from '../services/local/dataExport';
import {
  assertRoomForPageData,
  countStored,
  IDatabaseVersions,
  MAIN_DB,
  MATCHES_DB,
  STAGED_BROWSER_DATA,
  STAGED_FILES,
  STAGED_SETTINGS,
  stageImport,
} from '../services/local/dataImport';
import {
  clearImport,
  IImportJournal,
  planSwap,
  readJournal,
  SOLO_SIGN_INS,
  STAGING_DIR,
  swapBack,
  swapIn,
  writeJournal,
} from '../services/local/dataSwap';
import { failureText, readFilePart } from '../services/local/pageDataFile';
import {
  countOwnableCampaigns,
  ISoloCookie,
  soloCookies,
} from '../services/local/soloOwnership';
import { DEFAULT_DESKTOP_SETTINGS } from '../types/BaseTypes';

const BACKUPS_DIR = 'import-backups';
const OLD_BROWSER_DATA = 'old-browser-data.json';

/** Settings that describe this computer, so an import leaves them alone. */
const MACHINE_SETTINGS: readonly string[] = [
  'version',
  'windowBounds',
  'dataDirectory',
  'defaultSaveDirectory',
];

export interface IDataImportContext {
  readonly appVersion: string;
  /** Null while the server that owns the databases is not running. */
  readonly databases: () => Promise<IExportDatabases | null>;
  /** Where the app's pages come from; its cookies belong there. */
  readonly appOrigin: string;
  /** Closes every other window and returns what lets new ones open again. */
  readonly holdOtherWindows: (keep: BrowserWindow) => () => void;
  readonly getSettings: () => IDesktopSettings | null;
  readonly applySettings: (
    settings: Partial<IDesktopSettings>,
  ) => Promise<ResultType<void, string>>;
  readonly setCookies: (cookies: readonly ISoloCookie[]) => Promise<void>;
  /** Why the server cannot open databases of these versions, or null. */
  readonly versionRefusal: (
    versions: IDatabaseVersions,
  ) => Promise<string | null>;
  readonly userDataPath: string;
  /** Free bytes on the disk that holds a folder; measured when left out. */
  readonly freeBytes?: (folder: string) => Promise<number>;
}

/** Restarts the app, so that files can be moved while nothing has them open. */
export function restartApp(): void {
  app.relaunch();
  app.quit();
}

/** Asks the running server, which owns the database versions it can open. */
export async function serverVersionRefusal(
  origin: string,
  { main, matches }: IDatabaseVersions,
): Promise<string | null> {
  const response = await fetch(
    `${origin}/api/database-version?main=${main}&matches=${matches}`,
  );
  if (!response.ok) {
    throw new Error('MekStation could not check the database version.');
  }
  return ((await response.json()) as { refusal: string | null }).refusal;
}

export class DataImport {
  private busy = false;
  /** The window that was shown the checked file; only it may confirm. */
  private inspected: BrowserWindow | null = null;

  constructor(
    private readonly context: IDataImportContext,
    private readonly restart: () => void = restartApp,
  ) {}

  /** Lets the player pick a file, checks it and says what both sides hold. */
  async inspect(window: BrowserWindow | null): Promise<IImportInspection> {
    return this.once(async () => {
      this.inspected = null;
      const { userDataPath } = this.context;
      const { main } = await this.replaceableDatabases();
      if (!window) throw new Error(STARTING);
      const { canceled, filePaths } = await dialog.showOpenDialog(window, {
        title: 'Import Data',
        properties: ['openFile'],
        filters: [{ name: 'Zip Files', extensions: ['zip'] }],
      });
      if (canceled || !filePaths[0]) return { status: 'cancelled' } as const;
      const staged = await stageImport(filePaths[0], this.staging, {
        versionRefusal: this.context.versionRefusal,
      });
      this.inspected = window;
      return {
        status: 'ready',
        fileName: path.basename(filePaths[0]),
        appVersion: staged.appVersion,
        exportedAt: staged.exportedAt,
        pageDataSize: staged.browserDataSize,
        incoming: staged.counts,
        current: await countStored(userDataPath),
        soloCampaigns: await this.ownableCampaigns(main),
      } as const;
    });
  }

  /** The next bytes of the checked file's page data, or of the pending one. */
  async readPageData(
    at: unknown,
    window: BrowserWindow | null,
  ): Promise<Uint8Array> {
    const inspected = window !== null && this.inspected === window;
    const file =
      (await pendingPageDataFile(this.context.userDataPath)) ??
      (inspected ? path.join(this.staging, STAGED_BROWSER_DATA) : null);
    if (file === null || typeof at !== 'number' || !Number.isSafeInteger(at)) {
      throw new Error('There is no page data to read.');
    }
    return readFilePart(file, at);
  }

  /**
   * The player said to replace everything. The file holds the page's current
   * storage, for the backup and for undoing.
   */
  async apply(
    browserDataFile: string | null,
    window: BrowserWindow | null,
  ): Promise<IImportStartResult> {
    return this.once(async () => {
      const { appVersion, userDataPath } = this.context;
      const settings = this.context.getSettings();
      const databases = await this.replaceableDatabases();
      if (!window || this.inspected !== window) {
        throw new Error('Choose the file to import again.');
      }
      if (browserDataFile === null || !settings) {
        throw new Error('The page data could not be read.');
      }

      // No other window may write once the backup is taken. The page that asked
      // can still save as it closes; that goes to the data set aside.
      const release = this.context.holdOtherWindows(window);
      try {
        const folder = path.join(userDataPath, BACKUPS_DIR);
        await fs.mkdir(folder, { recursive: true, mode: 0o700 });
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        const backup = path.join(folder, `before-import-${stamp}.zip`);
        await exportUserData(
          { appVersion, browserDataFile, databases, settings, userDataPath },
          backup,
          { ownBackup: true },
        );
        await fs.rename(
          browserDataFile,
          path.join(this.staging, OLD_BROWSER_DATA),
        );
        await assertRoomForPageData(this.staging, this.context.freeBytes);
        await writeJournal(userDataPath, {
          state: 'apply',
          items: await planSwap(userDataPath),
          previous: `previous-data-${stamp}`,
          backup,
        });
      } catch (error) {
        release();
        throw error;
      }
      this.restart();
      return { status: 'restarting' } as const;
    });
  }

  /** Drops a checked file that the player decided not to import. */
  async cancel(): Promise<void> {
    if (this.busy || (await readJournal(this.context.userDataPath))) return;
    this.inspected = null;
    await fs.rm(this.staging, { recursive: true, force: true });
  }

  /** How much browser storage the restore page has to write, or null. */
  async pendingPageData(): Promise<number | null> {
    const file = await pendingPageDataFile(this.context.userDataPath);
    return file === null ? null : (await fs.stat(file)).size;
  }

  /** The restore page is done; `error` says why it could not write. */
  async finishPageData(error: unknown): Promise<void> {
    const { userDataPath } = this.context;
    const journal = await readJournal(userDataPath);
    const failure = typeof error === 'string' ? error : null;
    if (journal?.state === 'page-data') {
      const problem = failure ?? (await this.signInToSoloCampaigns());
      if (problem !== null) {
        await undoImport(userDataPath, problem);
        this.restart();
        return;
      }
      await this.applyStagedSettings();
      await clearImport(userDataPath);
      report(
        'info',
        'Your data was imported.',
        `What you had before was saved to:\n${journal.backup}\n\nThe replaced files, including keys and sign-ins, are kept in:\n${path.join(userDataPath, journal.previous)}`,
      );
    } else if (journal?.state === 'old-page-data') {
      if (failure !== null) {
        report(
          'error',
          'Some page data could not be put back.',
          `${failure}\n\nMekStation tries again at the next start. A backup is at:\n${journal.backup}`,
        );
        return;
      }
      await clearImport(userDataPath);
      reportFailedImport(journal);
    }
  }

  private get staging(): string {
    return path.join(this.context.userDataPath, STAGING_DIR);
  }

  /** Solo campaigns in the checked file that this computer will own. */
  private async ownableCampaigns(current: string): Promise<number> {
    const staged = path.join(this.staging, STAGED_FILES, MAIN_DB);
    if (!(await exists(staged))) return 0;
    return countOwnableCampaigns(
      staged,
      (await exists(current)) ? current : null,
    );
  }

  /**
   * Hands this app the sign-ins of the solo campaigns the import took, or
   * says why it could not. They stay in the staging folder until it is
   * cleared, so a crash before that repeats this step.
   */
  private async signInToSoloCampaigns(): Promise<string | null> {
    try {
      const cookies = await soloCookies(
        path.join(this.staging, SOLO_SIGN_INS),
        this.context.appOrigin,
      );
      if (cookies.length > 0) await this.context.setCookies(cookies);
      return null;
    } catch (error) {
      return `This computer could not sign in to the solo campaigns: ${String(error)}`;
    }
  }

  private async applyStagedSettings(): Promise<void> {
    try {
      const staged = JSON.parse(
        await fs.readFile(path.join(this.staging, STAGED_SETTINGS), 'utf8'),
      ) as Record<string, unknown>;
      const wanted = Object.keys(DEFAULT_DESKTOP_SETTINGS).filter(
        (key) => key in staged && !MACHINE_SETTINGS.includes(key),
      );
      const applied = await this.context.applySettings(
        Object.fromEntries(wanted.map((key) => [key, staged[key]])),
      );
      if (!applied.success) throw new Error(applied.error);
    } catch (error) {
      // The data is in place; settings are not worth undoing it for.
      console.error('Imported settings were not applied:', error);
    }
  }

  /**
   * The server's databases, when they lie where an import puts its files.
   * A database chosen elsewhere cannot be replaced this way.
   */
  private async replaceableDatabases(): Promise<IExportDatabases> {
    const databases = await this.context.databases();
    if (!databases) throw new Error(STARTING);
    const at = (file: string) => path.resolve(this.context.userDataPath, file);
    if (
      path.resolve(databases.main) !== at(MAIN_DB) ||
      path.resolve(databases.matches) !== at(MATCHES_DB)
    ) {
      throw new Error(
        "MekStation is using a database outside its own folders, so it can't import here.",
      );
    }
    return databases;
  }

  private async once<T>(
    step: () => Promise<T>,
  ): Promise<T | { status: 'busy' } | { status: 'failed'; error: string }> {
    if (this.busy) return { status: 'busy' };
    this.busy = true;
    try {
      return await step();
    } catch (error) {
      console.error('Data import failed:', error);
      return {
        status: 'failed',
        error: failureText(error),
      };
    } finally {
      this.busy = false;
    }
  }
}

const STARTING = 'MekStation is still starting. Try again in a moment.';

/**
 * Runs at start, before anything opens the data: moves the files of a
 * confirmed import into place, or back out of it. False means the files are
 * in neither state and the app must not start on them.
 */
export async function resumeImport(userDataPath: string): Promise<boolean> {
  try {
    await moveImportedFiles(userDataPath);
    return true;
  } catch (error) {
    console.error('Data import could not be finished or undone:', error);
    dialog.showErrorBox(
      'Import Data',
      `MekStation could not finish or undo an import, so it has not started. Nothing was deleted. Close anything that is using the folder and start MekStation again.\n\n${userDataPath}\n\n${String(error)}`,
    );
    return false;
  }
}

async function moveImportedFiles(userDataPath: string): Promise<void> {
  const journal = await readJournal(userDataPath);
  if (journal?.state === 'apply') {
    try {
      await swapIn(userDataPath, journal);
      await writeJournal(userDataPath, { ...journal, state: 'page-data' });
    } catch (error) {
      console.error('Data import failed:', error);
      await swapBack(userDataPath, journal);
      await clearImport(userDataPath);
      reportFailedImport({ ...journal, error: String(error) });
    }
  } else if (journal?.state === 'rollback') {
    await swapBack(userDataPath, journal);
    await writeJournal(userDataPath, { ...journal, state: 'old-page-data' });
  }
}

/** Marks an import whose files are in place to be undone at the next start. */
export async function undoImport(
  userDataPath: string,
  error: string,
): Promise<boolean> {
  const journal = await readJournal(userDataPath);
  if (journal?.state !== 'page-data') return false;
  await writeJournal(userDataPath, { ...journal, state: 'rollback', error });
  return true;
}

/** The browser storage the restore page still has to write, or null. */
export async function pendingPageDataFile(
  userDataPath: string,
): Promise<string | null> {
  const state = (await readJournal(userDataPath))?.state;
  const file =
    state === 'page-data'
      ? STAGED_BROWSER_DATA
      : state === 'old-page-data'
        ? OLD_BROWSER_DATA
        : null;
  return file ? path.join(userDataPath, STAGING_DIR, file) : null;
}

function reportFailedImport({ error, backup }: IImportJournal): void {
  report(
    'error',
    'The import failed. Your data is as it was.',
    `${error ?? ''}\n\nA backup made before the import is at:\n${backup}`,
  );
}

/** Not awaited: the app keeps starting behind the message. */
function report(type: 'info' | 'error', message: string, detail: string): void {
  void app.whenReady().then(() =>
    dialog.showMessageBox({
      type,
      title: 'Import Data',
      message,
      detail,
      buttons: ['OK'],
      noLink: true,
    }),
  );
}
