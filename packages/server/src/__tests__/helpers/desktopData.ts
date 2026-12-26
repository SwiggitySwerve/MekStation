/**
 * Computers with the desktop app, each a folder below `root`, whose data goes
 * from one to the other through the app's own export, import and swap. No
 * database may be open during an import.
 */
import { rmSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { exportUserData } from '../../../../../desktop/services/local/dataExport';
import { stageImport } from '../../../../../desktop/services/local/dataImport';
import {
  planSwap,
  SOLO_SIGN_INS,
  STAGING_DIR,
  swapIn,
} from '../../../../../desktop/services/local/dataSwap';
import {
  type ISoloCookie,
  soloCookies,
} from '../../../../../desktop/services/local/soloOwnership';
import { DEFAULT_DESKTOP_SETTINGS } from '../../../../../desktop/types/BaseTypes';

export const computerDatabase = (root: string, computer: string): string =>
  path.join(root, computer, 'data', 'mekstation.db');

/** Exports one computer's data and returns the file. */
export async function exportComputer(
  root: string,
  computer: string,
): Promise<string> {
  const file = path.join(root, `${computer}.zip`);
  const browserDataFile = path.join(root, `${computer}.json`);
  await writeFile(browserDataFile, '{}');
  await exportUserData(
    {
      appVersion: '1.0.0',
      browserDataFile,
      databases: {
        main: computerDatabase(root, computer),
        matches: path.join(root, computer, 'none.db'),
        olderMatches: [],
      },
      settings: DEFAULT_DESKTOP_SETTINGS,
      userDataPath: path.join(root, computer),
    },
    file,
  );
  return file;
}

/** Imports the file and returns the new sign-ins for its solo campaigns. */
export async function importInto(
  root: string,
  computer: string,
  file: string,
  crashes = false,
): Promise<ISoloCookie[]> {
  const userData = path.join(root, computer);
  await mkdir(userData, { recursive: true });
  const staging = path.join(userData, STAGING_DIR);
  await stageImport(file, staging, { versionRefusal: async () => null });
  const journal = {
    state: 'apply' as const,
    items: await planSwap(userData),
    previous: `previous-${Math.random()}`,
    backup: '',
  };
  if (crashes) {
    await expect(
      swapIn(userData, journal, async () => {
        throw new Error('power cut');
      }),
    ).rejects.toThrow('power cut');
  }
  await swapIn(userData, journal);
  const cookies = await soloCookies(
    path.join(staging, SOLO_SIGN_INS),
    'http://127.0.0.1:3001',
  );
  rmSync(staging, { recursive: true });
  return cookies;
}
