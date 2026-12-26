/**
 * Ending a co-op campaign session over HTTP, and hosting the same campaign
 * again afterwards. The create and close routes, the registry, the match
 * store and the campaign database are the real ones.
 */
import type { NextApiHandler } from 'next';

import { createMocks } from 'node-mocks-http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { _resetRateLimitBucketsForTests } from '@/lib/api/security';
import { appendCampaignGenesis } from '@/lib/campaign/authority/campaignSourceGenesis';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { authenticateRequest } from '@/lib/multiplayer/server/auth';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import {
  _resetDefaultMatchStore,
  getDefaultMatchStore,
} from '@/lib/multiplayer/server/getDefaultMatchStore';
import repairHandler from '@/pages/api/campaigns/[id]/repair';
import createHandler from '@/pages/api/multiplayer/matches';
import matchHandler from '@/pages/api/multiplayer/matches/[id]';
import { writeCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import {
  readCampaign,
  saveCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';

import { callId } from './campaigns/campaignJournalEffectsFixture';

jest.mock('@/lib/multiplayer/server/auth', () => ({
  authenticateRequest: jest.fn(),
}));

const AT = '2026-12-22T00:00:00.000Z';

function signInAs(playerId: string): void {
  jest.mocked(authenticateRequest).mockResolvedValue({
    ok: true,
    playerId,
    publicKey: `${playerId}-key`,
    token: {
      playerId,
      issuedAt: AT,
      expiresAt: '2026-12-22T01:00:00.000Z',
      publicKey: `${playerId}-key`,
      signature: 'signature',
    },
  });
}

async function call(
  handler: unknown,
  method: 'POST' | 'DELETE',
  options: { readonly id?: string; readonly body?: object },
): Promise<{ status: number; json: Record<string, unknown> }> {
  const { req, res } = createMocks({
    method,
    query: options.id ? { id: options.id } : {},
    body: options.body,
    headers: { host: 'test.local' },
  });
  await (handler as NextApiHandler)(req as never, res as never);
  return {
    status: res._getStatusCode(),
    json: res._getJSONData() as Record<string, unknown>,
  };
}

/** Save a host campaign with its genesis, as creating one in the app does. */
async function savedCampaign(): Promise<string> {
  const campaign = {
    ...buildPopulatedCampaign(),
    forces: new Map(),
  };
  const envelope = buildSerializedCampaign(campaign, 'device-1', 0, {
    campaignId: campaign.id,
    units: [],
    pilots: [],
    missions: [],
    activeMissionId: null,
    missionCount: 0,
  });
  expect(saveCampaign(envelope, 0).kind).toBe('ok');
  const genesis = await appendCampaignGenesis(
    new SQLiteEventJournal(getSQLiteService().getDatabase(), () => AT),
    writeCampaignMigrationMarker,
    { envelope, occurredAt: AT },
  );
  expect(genesis.kind).toBe('genesis-appended');
  return campaign.id;
}

const hosting = (campaignId: string) => ({
  config: { mapRadius: 8, turnLimit: 20, fogOfWar: false },
  layout: '1v1',
  hostSeatKind: 'spectator',
  displayName: 'Host',
  coopCampaign: {
    campaignId,
    state: createEmptyCampaignState(campaignId),
    arbitrationMode: 'host-review',
  },
});

async function hostSession(campaignId: string): Promise<string> {
  const created = await call(createHandler, 'POST', {
    body: hosting(campaignId),
  });
  expect(created.status).toBe(201);
  return String(created.json.matchId);
}

describe('DELETE /api/multiplayer/matches/:id on a co-op campaign session', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'coop-end-'));
    resetSQLiteService();
    getSQLiteService({ path: path.join(dir, 'end.db') }).initialize();
    _resetDefaultMatchStore();
    _resetCampaignHostRegistry();
    _resetRateLimitBucketsForTests();
    signInAs('pid_host');
  });

  afterEach(async () => {
    _resetCampaignHostRegistry();
    _resetDefaultMatchStore();
    resetSQLiteService();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  it('ends the live session, and the same campaign can be hosted again', async () => {
    const campaignId = await savedCampaign();
    const first = await hostSession(campaignId);

    const ended = await call(matchHandler, 'DELETE', { id: first });

    expect(ended).toEqual({ status: 200, json: { ok: true } });
    expect(getCampaignHostRegistry().get(first)).toBeNull();
    expect(getCampaignHostRegistry().liveEntryFor(campaignId)).toBeNull();
    const second = await hostSession(campaignId);
    expect(second).not.toBe(first);
    expect(getCampaignHostRegistry().liveEntryFor(campaignId)?.matchId).toBe(
      second,
    );
    // Ending twice is harmless, and does not touch the new session.
    expect((await call(matchHandler, 'DELETE', { id: first })).status).toBe(
      200,
    );
    expect(getCampaignHostRegistry().get(second)).not.toBeNull();
  });

  it('carries what the first session did into the next one', async () => {
    const campaignId = await savedCampaign();
    const registry = getCampaignHostRegistry();
    const first = await hostSession(campaignId);
    const host = registry.get(first)!.host;
    const spent = await host.applyHostIntent({
      kind: 'SpendFunds',
      campaignId,
      intentId: 'spend-in-first-session',
      payload: { amount: 1_000, reason: 'repairs' },
    });
    expect(spent.ok).toBe(true);
    const balance = host.getState().balance;

    await call(matchHandler, 'DELETE', { id: first });
    // Between sessions the campaign saves like any single-player one.
    const between = readCampaign(campaignId);
    if (between.kind !== 'ok') throw new Error(between.kind);
    expect(between.record.body.finances.balance).toBe(balance);
    const saved = await callId('PUT', campaignId, {
      envelope: between.record,
      baseVersion: between.record.version,
    });
    expect(saved.status).toBe(200);

    const second = await hostSession(campaignId);
    expect(registry.get(second)?.host.getState().balance).toBe(balance);
  });

  it('nobody goes on in a damaged campaign once it is repaired', async () => {
    const campaignId = await savedCampaign();
    const old = await hostSession(campaignId);
    const db = getSQLiteService().getDatabase();
    // The marker still names a log, and its only step is gone.
    db.pragma('foreign_keys = OFF');
    db.exec('DROP TRIGGER event_journal_events_no_delete');
    db.prepare('DELETE FROM event_journal_events WHERE stream_id = ?').run(
      campaignId,
    );
    const stored = readCampaign(campaignId);
    if (stored.kind !== 'ok') throw new Error(stored.kind);
    const repair = () =>
      call(repairHandler, 'POST', {
        id: campaignId,
        body: { source: 'record', version: stored.record.version },
      });
    expect((await repair()).status).toBe(409);

    // MekStation started again: the session is stored, and nobody is in it.
    _resetCampaignHostRegistry();
    const repaired = await repair();
    expect(repaired.status).toBe(200);
    // A friend's device that comes back finds the old session over.
    expect(await getCampaignHostRegistry().getOrCreate(old)).toBeNull();
    const again = await call(createHandler, 'POST', {
      body: hosting(campaignId),
    });
    expect(again).toMatchObject({
      status: 409,
      json: { code: 'CAMPAIGN_DAMAGED' },
    });
    await hostSession(String(repaired.json.campaignId));
  });

  it('refuses anybody but the host', async () => {
    const matchId = await hostSession(await savedCampaign());
    signInAs('pid_guest');

    expect((await call(matchHandler, 'DELETE', { id: matchId })).status).toBe(
      404,
    );
    expect(getCampaignHostRegistry().get(matchId)).not.toBeNull();
  });

  it('says to finish the battle first while one is being fought', async () => {
    const campaignId = await savedCampaign();
    const matchId = await hostSession(campaignId);
    const store = getDefaultMatchStore();
    const session = await store.getMatchMeta(matchId);
    await store.createMatch({
      ...session,
      matchId: 'match-battle',
      status: 'active',
      roomCode: undefined,
      coopCampaign: undefined,
      coopMission: {
        campaignId,
        sessionId: matchId,
        missionId: 'mission-1',
        acceptedHead: { branchId: 'root', revision: 1, effectiveGeneration: 1 },
        requestFingerprint: 'fingerprint',
      },
    });

    const refused = await call(matchHandler, 'DELETE', { id: matchId });

    expect(refused.status).toBe(409);
    expect(refused.json.error).toMatch(/battle/i);
    expect(getCampaignHostRegistry().get(matchId)).not.toBeNull();
  });

  it('keeps an old co-op session open when its host creates another match', async () => {
    const campaignId = await savedCampaign();
    jest.useFakeTimers({
      now: new Date('2026-12-20T00:00:00.000Z'),
      doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout'],
    });
    let matchId: string;
    try {
      matchId = await hostSession(campaignId);
    } finally {
      jest.useRealTimers();
    }
    const invite = (await getDefaultMatchStore().getMatchMeta(matchId))
      .roomCode;

    const other = await call(createHandler, 'POST', {
      body: {
        config: { mapRadius: 8, turnLimit: 20, fogOfWar: false },
        layout: '1v1',
        displayName: 'Host',
      },
    });

    expect(other.status).toBe(201);
    const meta = await getDefaultMatchStore().getMatchMeta(matchId);
    expect(meta.status).toBe('lobby');
    expect(meta.roomCode).toBe(invite);
  });
  it.each(['listing sessions', 'checking active battles'])(
    'does not end a session when the host reconnects while %s',
    async (phase) => {
      const campaignId = await savedCampaign();
      const old = await hostSession(campaignId);
      const db = getSQLiteService().getDatabase();
      const stored = readCampaign(campaignId);
      if (stored.kind !== 'ok') throw Error(stored.kind);
      const { writeCampaignBackup } =
        await import('@/lib/campaign/authority/campaignBackupFiles');
      const { campaignSaveNow } =
        await import('@/services/campaignPersistence/CampaignBattleSaves');
      writeCampaignBackup(db, {
        ...campaignSaveNow(db, campaignId)!,
        madeAt: AT,
      });
      db.prepare("update campaigns set payload='{' where id=?").run(campaignId);
      _resetCampaignHostRegistry();
      const store = getDefaultMatchStore();
      const list = store.listMatches.bind(store);
      const registry = getCampaignHostRegistry();
      let wasLive = false;
      const matches = jest.spyOn(store, 'listMatches');
      if (phase === 'checking active battles')
        matches.mockImplementationOnce(list);
      matches.mockImplementationOnce(async (...args) => {
        const rows = await list(...args);
        await registry.getOrCreate(old);
        wasLive = registry.liveEntryFor(campaignId)?.matchId === old;
        return rows;
      });
      const result = await call(repairHandler, 'POST', {
        id: campaignId,
        body: { source: 'backup', version: stored.record.version },
      });
      expect([
        wasLive,
        result.status,
        !!(await store.getMatchMeta(old)).coopSessionEndedAt,
        !!registry.liveEntryFor(campaignId),
      ]).toEqual([true, 409, false, true]);
    },
  );
});
