import Database from 'better-sqlite3';
import {
  accessSync,
  constants,
  copyFileSync,
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { saveOrdinaryCampaign } from '@/lib/campaign/authority/newCampaignRules';
import { buildSoloEnrollment } from '@/lib/campaign/authority/soloEnrollment';
import { twoUnitCompany } from '@/lib/campaign/battle/__tests__/soloOperationsFixture';
import {
  captureBrowserStores,
  serializeBrowserSnapshot,
} from '@/services/persistence/cutover/browser';
import { GameSide } from '@/types/gameplay';
import {
  createGameSession,
  startGame,
  endGame,
} from '@/utils/gameplay/gameSession';

import type { IRehearsalInput } from '../rehearsalSources';

import {
  openArchive,
  closeArchive,
} from '../../campaign/__tests__/campaignArchiveFixture';
import { FileRecordKind } from '../../files';

/**
 * A new folder in memory where Linux offers one. A rehearsal waits for the disk
 * after every copy and manifest, and no test here cuts the power.
 */
export function memoryDir(prefix: string): string {
  let parent = '/dev/shm';
  try {
    accessSync(parent, constants.W_OK);
  } catch {
    parent = tmpdir();
  }
  return mkdtempSync(join(parent, prefix));
}

/** The copies of an offline company; its database is new, or `company`. */
export async function makeCopies(company?: string) {
  const base = memoryDir('mekstation-offline-');
  const source = join(base, 'copies');
  const files = join(source, 'files');
  mkdirSync(files, { recursive: true });
  const campaign = join(source, 'company.db');
  const matches = join(source, 'hosted.db');
  const browser = join(source, 'browser.json');
  if (company) copyFileSync(company, campaign);
  else {
    openArchive(campaign);
    closeArchive();
  }
  const server = new Database(matches);
  server.exec(
    "CREATE TABLE retained_unknown(id INTEGER PRIMARY KEY, data BLOB); INSERT INTO retained_unknown VALUES(1, X'002dff');",
  );
  server.close();
  const snapshot = await captureBrowserStores({
    localStorage: null,
    indexedDB: null,
  });
  if (!snapshot.ok) throw new Error('Could not capture empty profile');
  writeFileSync(browser, serializeBrowserSnapshot(snapshot.snapshot));
  const paths = [{ path: 'review.jsonl', kind: FileRecordKind.ReplayLog }];
  const recording = join(files, paths[0].path);
  const session = startGame(
    createGameSession(
      {
        mapRadius: 7,
        turnLimit: 8,
        victoryConditions: ['elimination'],
        optionalRules: [],
        seed: 71,
      },
      [],
      { id: 'review' },
    ),
    GameSide.Player,
  );
  const events = endGame(session, GameSide.Player, 'concede').events;
  writeFileSync(
    recording,
    events.map((event) => JSON.stringify(event) + '\n').join(''),
  );
  const input = {
    copiesOnly: true,
    writersStopped: true,
    campaign,
    matches,
    browser,
    files: { root: files, records: paths },
    output: join(base, 'results'),
  } as const satisfies IRehearsalInput;
  return {
    input,
    base,
    recording,
    events,
    dispose: () => {
      closeArchive();
      rmSync(base, { recursive: true, force: true });
    },
  };
}

/** Opens `database` with an ordinary campaign saved in it; the caller closes it. */
export function ordinarySnapshot(database: string, id = 'ordinary') {
  const db = openArchive(database);
  const saved = db
    .transaction(() =>
      saveOrdinaryCampaign(buildSoloEnrollment(id, twoUnitCompany()), 0),
    )
    .immediate();
  if (saved.kind !== 'ok')
    throw new Error('Could not create an ordinary campaign');
  expect(saved.record.body.houseRules?.revision).toBe(1);
  return { db, rules: saved.record.body.houseRules };
}
