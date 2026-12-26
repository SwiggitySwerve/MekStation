import { BrowserWindow, dialog } from 'electron';

import type { IDesktopSettings, IExportDataResult } from '../types/BaseTypes';

import { exportUserData, IExportDatabases } from '../services/local/dataExport';
import { failureText } from '../services/local/pageDataFile';

interface IExportDataContext {
  readonly appVersion: string;
  /** The file the page's parts went to, or null when it sent none. */
  readonly browserDataFile: string | null;
  /** Null while the server that owns the databases is not running. */
  readonly databases: IExportDatabases | null;
  /** Asks the server which matches hide something and are not over. */
  readonly hiddenMatches: () => Promise<readonly string[]>;
  /** The window that asked; the save dialog opens over it. */
  readonly ownerWindow: BrowserWindow | null;
  readonly settings: IDesktopSettings | null;
  readonly userDataPath: string;
}

/** Asks the running server, which knows what a match hides. */
export async function serverHiddenMatches(
  origin: string,
): Promise<readonly string[]> {
  const response = await fetch(`${origin}/api/multiplayer/closed-records`);
  if (!response.ok) {
    throw new Error('MekStation could not check which battles still run.');
  }
  return ((await response.json()) as { matchIds: string[] }).matchIds;
}

/**
 * Exports the player's data to a file they pick here. The page never names
 * the file, so it cannot use the export to write somewhere else.
 */
export async function exportData({
  browserDataFile,
  databases,
  hiddenMatches,
  ownerWindow,
  settings,
  ...sources
}: IExportDataContext): Promise<IExportDataResult> {
  if (!ownerWindow || !databases || !settings) {
    return failed('MekStation is still starting. Try again in a moment.');
  }
  if (browserDataFile === null) {
    return failed('The page data could not be read.');
  }

  let target: string | undefined;
  try {
    const { canceled, filePath } = await dialog.showSaveDialog(ownerWindow, {
      title: 'Export Data',
      defaultPath: `mekstation-export-${localDate(new Date())}.zip`,
      filters: [{ name: 'Zip Files', extensions: ['zip'] }],
    });
    if (canceled || !filePath) return { status: 'cancelled' };
    target = filePath;
    const { leftOut } = await exportUserData(
      { ...sources, browserDataFile, databases, settings },
      filePath,
      { hiddenMatches: await hiddenMatches() },
    );
    return { status: 'saved', filePath, leftOut };
  } catch (error) {
    console.error('Data export failed:', error);
    return failed(failureText(error, target));
  }
}

function failed(error: string): IExportDataResult {
  return { status: 'failed', error };
}

function localDate(now: Date): string {
  const two = (value: number): string => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}
