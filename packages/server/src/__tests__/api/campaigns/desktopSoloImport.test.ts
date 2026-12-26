/**
 * The desktop import gives this computer the solo campaigns of an export. It
 * writes the owner hash and the cookie itself, so this holds it to what the
 * real route accepts, on databases the real server wrote.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import Database from 'better-sqlite3';
import { createMocks } from 'node-mocks-http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  operationSettings,
  twoUnitCompany,
} from '@/lib/campaign/battle/__tests__/soloOperationsFixture';
import handler from '@/pages/api/campaigns/[id]/solo';
import { newSoloCredential } from '@/services/campaignPersistence/SoloCampaignStore';
import { resetEncounterRepository } from '@/services/encounter/EncounterRepository';
import { resetEncounterService } from '@/services/encounter/EncounterService';
import { resetForceRepository } from '@/services/forces/ForceRepository';
import { installNodeCanonicalUnitStatsResolver } from '@/services/forces/ForceRepository.helpers.server';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { resetPilotRepository } from '@/services/pilots/PilotRepository';

import { exportUserData } from '../../../../../../desktop/services/local/dataExport';
import { stageImport } from '../../../../../../desktop/services/local/dataImport';
import {
  planSwap,
  SOLO_SIGN_INS,
  STAGING_DIR,
  swapIn,
} from '../../../../../../desktop/services/local/dataSwap';
import {
  countOwnableCampaigns,
  soloCookies,
} from '../../../../../../desktop/services/local/soloOwnership';
import { DEFAULT_DESKTOP_SETTINGS } from '../../../../../../desktop/types/BaseTypes';

const ID = 'red-thunder';
let root: string;

const databaseOf = (computer: string) =>
  path.join(root, computer, 'data', 'mekstation.db');

function shutDown() {
  resetEncounterService();
  resetEncounterRepository();
  resetForceRepository();
  resetPilotRepository();
  resetSQLiteService();
}

/** Starts the server on one computer's data. */
async function runOn(computer: string) {
  shutDown();
  await mkdir(path.dirname(databaseOf(computer)), { recursive: true });
  getSQLiteService({ path: databaseOf(computer) }).initialize();
  installNodeCanonicalUnitStatsResolver();
}

async function call(body?: object, credential?: string, query = {}) {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: body ? 'POST' : 'GET',
    query: { id: ID, ...query },
    headers: {
      host: '127.0.0.1:3001',
      origin: 'http://127.0.0.1:3001',
      'content-type': 'application/json',
    },
    cookies: credential ? { 'mekstation-solo': credential } : {},
    body: body as never,
  });
  await handler(req, res);
  return {
    status: res.statusCode,
    body: JSON.parse(res._getData()),
    cookie: String(res.getHeader('Set-Cookie')),
  };
}

async function createCampaign(): Promise<string> {
  const { cookie } = await call({ kind: 'Begin' });
  const credential = /=([a-f0-9]{64});/.exec(cookie)![1];
  const created = await call(
    { kind: 'Create', enrollment: twoUnitCompany() },
    credential,
  );
  expect(created.status).toBe(200);
  return credential;
}

/** Exports one computer's data and returns the file. */
async function exportFrom(computer: string): Promise<string> {
  const file = path.join(root, `${computer}.zip`);
  const browserDataFile = path.join(root, `${computer}.json`);
  await writeFile(browserDataFile, '{}');
  await exportUserData(
    {
      appVersion: '1.0.0',
      browserDataFile,
      databases: {
        main: databaseOf(computer),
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

/** Imports the file as the desktop app does and returns the new cookies. */
async function importOn(computer: string, file: string, crashes = false) {
  shutDown();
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
  const signIns = path.join(staging, SOLO_SIGN_INS);
  if (crashes) {
    await expect(
      swapIn(userData, journal, async () => {
        throw new Error('power cut');
      }),
    ).rejects.toThrow('power cut');
  }
  await swapIn(userData, journal);
  const cookies = await soloCookies(signIns, 'http://127.0.0.1:3001');
  rmSync(staging, { recursive: true });
  await runOn(computer);
  return cookies;
}

function edit(file: string, sql: string) {
  shutDown();
  const db = new Database(file);
  db.exec(sql);
  db.close();
}

beforeEach(async () => {
  root = mkdtempSync(path.join(tmpdir(), 'desktop-solo-'));
  await runOn('old');
});
afterEach(() => {
  shutDown();
  rmSync(root, { recursive: true, force: true });
});

it('opens the campaign and its running battle on a new computer, and both copies then go their own way', async () => {
  const old = await createCampaign();
  const { desk } = (await call(undefined, old)).body;
  const staged = await call(
    {
      kind: 'Prepare',
      input: {
        ...operationSettings,
        expected: desk.head,
        commandId: 'review',
        offerId: desk.offers[0].id,
        forceId: desk.forces[0].id,
      },
    },
    old,
  );
  const { battle } = (
    await call(
      { kind: 'Launch', request: staged.body.desk.operation.request },
      old,
    )
  ).body;
  const matchId = battle.session.id;
  const advance = {
    kind: 'Action',
    matchId,
    expectedEvents: battle.expectedEvents,
    action: { kind: 'AdvancePhase' },
  };
  const before = (await call(undefined, old)).body;

  const cookies = await importOn('new', await exportFrom('old'), true);
  expect(cookies).toEqual([
    expect.objectContaining({
      name: 'mekstation-solo',
      path: `/api/campaigns/${ID}/solo`,
      url: `http://127.0.0.1:3001/api/campaigns/${ID}/solo`,
    }),
  ]);
  const mine = cookies[0].value;
  expect(mine).not.toBe(old);

  expect((await call(undefined, mine)).body).toEqual(before);
  // The other computer's sign-in and a request without one stay out.
  expect((await call(undefined, old)).status).toBe(403);
  expect((await call({ kind: 'Begin' })).status).toBe(403);
  expect((await call(advance, mine)).status).toBe(200);

  // The old computer still owns its copy, where that turn was not played.
  await runOn('old');
  expect((await call(undefined, mine)).status).toBe(403);
  expect((await call(undefined, old, { matchId })).body).toEqual({ battle });
});

it('keeps the sign-in this computer already has, and puts none in the next export', async () => {
  await createCampaign();
  const [{ value: mine }] = await importOn('new', await exportFrom('old'));

  // The same campaign comes in again: nothing new is given out.
  expect(await importOn('new', await exportFrom('old'))).toEqual([]);
  expect((await call(undefined, mine)).status).toBe(200);

  const file = await exportFrom('new');
  expect(readFileSync(file).includes(mine)).toBe(false);
  await stageImport(file, path.join(root, 'look'), {
    versionRefusal: async () => null,
  });
  const db = new Database(
    path.join(root, 'look', 'new', 'data', 'mekstation.db'),
  );
  expect(
    db
      .prepare('SELECT credential_hash FROM solo_campaign_owners')
      .pluck()
      .all(),
  ).toEqual([null]);
  db.close();
});

it.each([
  [
    'was played with others',
    `INSERT INTO campaign_session (campaign_id, session_id) VALUES ('${ID}', 's1')`,
  ],
  [
    'has a co-op session in its record',
    `UPDATE campaigns SET payload = json_set(payload, '$.body.coopSession', json('{}'))`,
  ],
  [
    'is a copy of another host',
    `UPDATE campaigns SET payload = json_set(payload, '$.authority.role', 'replica')`,
  ],
  [
    'belongs to another host',
    `UPDATE campaign_host_instance SET instance_id = 'elsewhere'`,
  ],
  ['never was a solo workspace', 'DELETE FROM solo_campaign_workspaces'],
])('leaves a campaign alone that %s', async (_why, change) => {
  await createCampaign();
  edit(databaseOf('old'), change);
  expect(countOwnableCampaigns(databaseOf('old'), null)).toBe(0);
  expect(await importOn('new', await exportFrom('old'))).toEqual([]);
  expect((await call(undefined, newSoloCredential())).status).toBe(403);
});

it('leaves a campaign alone that somebody else has on this computer', async () => {
  await createCampaign();
  const file = await exportFrom('old');
  await runOn('new');
  await createCampaign();
  expect(countOwnableCampaigns(databaseOf('old'), databaseOf('new'))).toBe(0);
  expect(await importOn('new', file)).toEqual([]);

  // An ordinary campaign with that ID counts as somebody's too.
  await runOn('third');
  await createCampaign();
  edit(
    databaseOf('third'),
    'DELETE FROM solo_campaign_workspaces; DELETE FROM solo_campaign_owners',
  );
  expect(await importOn('third', file)).toEqual([]);
});
