/** @jest-environment node */
/**
 * Remembered home devices stay with the computer that allowed them. Uses the
 * real server storage and exports from before and after the device table.
 */
import * as fs from 'node:fs/promises';
import path from 'node:path';

import { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';
import { resetSQLiteService } from '@/services/persistence/SQLiteService';

import { exportUserData } from '../../../../../../desktop/services/local/dataExport';
import { DEFAULT_DESKTOP_SETTINGS } from '../../../../../../desktop/types/BaseTypes';
import { importInto } from '../../helpers/desktopData';
import {
  box,
  dbOf,
  mint,
  provision,
  runOn,
  start,
  stop,
} from '../../helpers/desktopSeats';

beforeEach(start);
afterEach(stop);

const matchesOf = (computer: string) =>
  path.join(box.root, computer, 'matches', 'multiplayer-matches.db');

/** A computer with a seat and, when it knows the table, a remembered device. */
async function computer(name: string, withDevices = true) {
  const seats = await runOn(name);
  await provision(seats, `${name}-password`);
  const store = new DurableMatchStore({ path: matchesOf(name) });
  try {
    if (withDevices) {
      await store.homeGuests.prepareDevices();
      store.homeGuests.allow('browser', `${name}-proof`, name);
    }
  } finally {
    store.close();
  }
  resetSQLiteService();
}

async function exportOf(name: string) {
  const file = path.join(box.root, `${name}.zip`);
  const browserDataFile = path.join(box.root, `${name}.json`);
  await fs.writeFile(browserDataFile, '{}');
  await exportUserData(
    {
      appVersion: '1.0.0',
      browserDataFile,
      databases: {
        main: dbOf(name),
        matches: matchesOf(name),
        olderMatches: [],
      },
      settings: DEFAULT_DESKTOP_SETTINGS,
      userDataPath: path.join(box.root, name),
    },
    file,
  );
  return file;
}

/** The names of the devices this computer remembers, and its seat's sign-in. */
async function stateOf(name: string, password: string) {
  const store = new DurableMatchStore({ path: matchesOf(name) });
  const known = store.homeGuests.devices().map((row) => row.displayName);
  const theirs = store.homeGuests.device('browser', 'their-proof');
  store.close();
  const signIn = await mint(await runOn(name), password);
  resetSQLiteService();
  return { known, theirs, signIn: signIn.startsWith('pid') };
}

describe.each([
  ['this version', true],
  ['a version before remembered devices', false],
])('an export of %s', (_what, withDevices) => {
  it.each(['fresh', 'mine'])('imports on a %s computer', async (name) => {
    await computer('their', withDevices);
    const file = await exportOf('their');
    const bytes = await fs.readFile(file);
    if (name === 'mine') await computer('mine');
    await importInto(box.root, name, file, true);
    const mine = name === 'mine';
    expect(await stateOf(name, 'mine-password')).toEqual({
      known: mine ? ['mine'] : [],
      theirs: undefined,
      signIn: mine,
    });
    expect((await stateOf(name, 'their-password')).signIn).toBe(false);
    expect(await fs.readFile(file)).toEqual(bytes);
  });
});
