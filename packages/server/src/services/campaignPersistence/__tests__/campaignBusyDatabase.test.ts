/**
 * Another program writing to the campaign database: a campaign write waits
 * for it. A transaction that reads first and writes later would fail at once
 * with "database is locked", which closed a joining guest's connection.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { SQLiteCampaignGrantStore } from '@/lib/campaign/grants/SQLiteCampaignGrantStore';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

import {
  readCampaign,
  saveCampaign,
  storeRedeemedReplica,
} from '../CampaignPersistenceService';
import { claimCampaignSessionForce } from '../CampaignSessionForceClaimStore';
import { bindCampaignSessionParticipant } from '../CampaignSessionParticipantStore';

const CAMPAIGN = 'campaign-busy';
const NOW = '3025-01-01T00:00:00.000Z';
const LOCK_MS = 150;
const REPLICA: SerializedCampaign['authority'] = {
  role: 'replica',
  sourceInstanceId: 'another-host',
  grantId: 'grant-1',
  scopes: ['campaign'],
};

/** Takes the write lock, says so, and commits LOCK_MS later. */
const OTHER_WRITER = `
  const { workerData } = require('node:worker_threads');
  const Database = require(workerData.driver);
  const db = new Database(workerData.file);
  const signal = new Int32Array(workerData.signal);
  db.exec('BEGIN IMMEDIATE');
  Atomics.store(signal, 0, 1);
  Atomics.notify(signal, 0);
  Atomics.wait(signal, 1, 0, workerData.lockMs);
  db.exec('COMMIT');
  db.close();
`;

let directory: string;
let file: string;

function envelope(): SerializedCampaign {
  return buildSerializedCampaign(
    { ...buildPopulatedCampaign(), id: CAMPAIGN },
    'device-test',
    1,
  );
}

/** Runs `write` while another connection holds the write lock. */
async function whileLocked<T>(write: () => T): Promise<T> {
  const signal = new SharedArrayBuffer(8);
  const other = new Worker(OTHER_WRITER, {
    eval: true,
    workerData: {
      driver: require.resolve('better-sqlite3'),
      file,
      signal,
      lockMs: LOCK_MS,
    },
  });
  const ended = new Promise<void>((resolve, reject) => {
    other.once('error', reject);
    other.once('exit', () => resolve());
  });
  const flags = new Int32Array(signal);
  expect(Atomics.wait(flags, 0, 0, 10_000)).not.toBe('timed-out');
  try {
    return write();
  } finally {
    await ended;
  }
}

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'campaign-busy-'));
  file = path.join(directory, 'mekstation.db');
  resetSQLiteService();
  getSQLiteService({ path: file }).initialize();
});

afterEach(() => {
  resetSQLiteService();
  fs.rmSync(directory, { recursive: true, force: true });
});

describe('a campaign write while another program writes', () => {
  it('seats a joining guest', async () => {
    const seat = await whileLocked(() =>
      bindCampaignSessionParticipant({
        campaignId: CAMPAIGN,
        sessionId: 'session-1',
        participantId: 'pid_guest',
        seat: 'player',
        boundAt: NOW,
      }),
    );
    expect(seat.kind).toBe('bound');
  });

  it('records who fields a force', async () => {
    const claim = await whileLocked(() =>
      claimCampaignSessionForce({
        campaignId: CAMPAIGN,
        sessionId: 'session-1',
        missionId: 'mission-1',
        forceId: 'force-1',
        participantId: 'pid_guest',
        claimedAt: NOW,
      }),
    );
    expect(claim).toEqual({ kind: 'claimed' });
  });

  it('withdraws a grant', async () => {
    const grants = new SQLiteCampaignGrantStore(
      getSQLiteService().getDatabase(),
    );
    const { grantId } = grants.issueGrant({
      campaignId: CAMPAIGN,
      participantId: 'pid_guest',
      issuerPublicKey: 'public-key',
      scopes: ['campaign'],
      issuedAt: NOW,
      expiresAt: '3026-01-01T00:00:00.000Z',
    });
    const revoked = await whileLocked(() => grants.revokeGrant(grantId, NOW));
    expect(revoked.revokedAt).toBe(NOW);
  });

  it('saves a campaign over the one stored', async () => {
    expect(saveCampaign(envelope(), 0).kind).toBe('ok');
    const saved = await whileLocked(() => saveCampaign(envelope(), 1));
    expect(saved.kind).toBe('ok');
    expect(readCampaign(CAMPAIGN)).toMatchObject({ record: { version: 2 } });
  });

  it('stores the copy a player redeemed', async () => {
    const stored = await whileLocked(() =>
      storeRedeemedReplica({ ...envelope(), authority: REPLICA }),
    );
    expect(stored.kind).toBe('ok');
  });
});
