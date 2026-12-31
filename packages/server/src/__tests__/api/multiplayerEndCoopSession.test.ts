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
import {
  COOP_ROOM_IN_USE,
  END_ONLY_UNUSED_HEADER,
} from '@/lib/campaign/coop/coopParticipants';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { authenticateRequest } from '@/lib/multiplayer/server/auth';
import { bindCampaignSyncConnection } from '@/lib/multiplayer/server/bindCampaignSyncConnection';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import {
  _resetDefaultMatchStore,
  getDefaultMatchStore,
} from '@/lib/multiplayer/server/getDefaultMatchStore';
import commandHandler from '@/pages/api/campaigns/[id]/commands';
import repairHandler from '@/pages/api/campaigns/[id]/repair';
import createHandler from '@/pages/api/multiplayer/matches';
import matchHandler from '@/pages/api/multiplayer/matches/[id]';
import { writeCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import {
  readCampaign,
  saveCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  bindCampaignSessionParticipant,
  isActiveCampaignGm,
} from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

import {
  callId,
  intentOf,
  replayed,
  storedRow,
} from './campaigns/campaignJournalEffectsFixture';
import { gate } from './campaigns/campaignOpeningFixture';
import { coopCreateBody } from './multiplayerCoopHosting.test-helpers';

jest.mock('@/lib/multiplayer/server/auth', () => ({
  ...jest.requireActual('@/lib/multiplayer/server/auth'),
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
  options: {
    readonly id?: string;
    readonly body?: object;
    readonly headers?: Record<string, string>;
  },
): Promise<{ status: number; json: Record<string, unknown> }> {
  const { req, res } = createMocks({
    method,
    query: options.id ? { id: options.id } : {},
    body: options.body,
    headers: { host: 'test.local', ...options.headers },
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

async function backUpThenDamage(campaignId: string) {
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
  return { source: 'backup', version: stored.record.version };
}

async function hostSession(campaignId: string): Promise<string> {
  const created = await call(createHandler, 'POST', {
    body: coopCreateBody(campaignId),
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

  it('leaves no live host when a reconnect arrives just as settlement finishes', async () => {
    const campaignId = await savedCampaign();
    const old = await hostSession(campaignId);
    _resetCampaignHostRegistry();
    const registry = getCampaignHostRegistry();
    const store = getDefaultMatchStore();
    const waiting = gate();
    const finished =
      Promise.withResolvers<Awaited<ReturnType<typeof store.listMatches>>>();
    const spy = jest.spyOn(store, 'listMatches').mockImplementationOnce(() => {
      waiting.open();
      return finished.promise;
    });
    try {
      const ending = registry.endSession(old);
      await waiting.opened;
      expect(spy).toHaveBeenCalledWith({ status: 'completed' });
      // No finished battles. Let the settlement read return, then let End
      // check for a rebuild. Reconnect is next, before any further wait.
      finished.resolve([]);
      await finished.promise;
      await Promise.resolve();
      const joining = registry.getOrCreate(old);
      expect(await ending).toBe('ended');
      const joined = await joining;
      expect(await registry.hasEnded(old)).toBe(true);
      expect(registry.liveEntryFor(campaignId)).toBeNull();
      expect(joined?.host.isClosed() ?? true).toBe(true);
      expect(await registry.getOrCreate(old)).toBeNull();
      expect(await hostSession(campaignId)).not.toBe(old);
    } finally {
      spy.mockRestore();
    }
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
      body: coopCreateBody(campaignId),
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
      const body = await backUpThenDamage(campaignId);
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
        body,
      });
      expect([
        wasLive,
        result.status,
        !!(await store.getMatchMeta(old)).coopSessionEndedAt,
        !!registry.liveEntryFor(campaignId),
      ]).toEqual([true, 409, false, true]);
    },
  );

  describe('one host at a time for a campaign', () => {
    const registry = () => getCampaignHostRegistry();
    const HOSTED = { status: 409, json: { code: 'CAMPAIGN_ALREADY_HOSTED' } };
    const create = (campaignId: string) =>
      call(createHandler, 'POST', { body: coopCreateBody(campaignId) });
    const spend = (campaignId: string, id: string, amount: number) =>
      intentOf(campaignId, id, 'SpendFunds', { amount, reason: 'repairs' });
    const overHttp = (campaignId: string, id: string, amount: number) =>
      call(commandHandler, 'POST', {
        id: campaignId,
        body: { commandId: id, intent: spend(campaignId, id, amount) },
      });
    const rows = (table: string): unknown[] =>
      getSQLiteService().getDatabase().prepare(`SELECT * FROM ${table}`).all();
    /** What creating a session leaves for good. */
    const left = async () => ({
      matches: (await getDefaultMatchStore().listMatches()).length,
      seats: rows('campaign_session_participant').length,
      claims: rows('campaign_session_force_claim').length,
    });

    /** Stops the next matching call before its work until it is released. */
    function hold(
      owner: object,
      method: string,
      matches: (input: unknown[]) => boolean = () => true,
    ) {
      const real = Reflect.get(owner, method) as (
        ...input: unknown[]
      ) => Promise<unknown>;
      const reached = gate();
      const released = gate();
      let held = false;
      const spy = jest.spyOn(
        owner as never,
        method as never,
      ) as jest.SpyInstance;
      spy.mockImplementation(async function (
        this: unknown,
        ...input: unknown[]
      ) {
        if (!held && matches(input)) {
          held = true;
          reached.open();
          await released.opened;
        }
        return real.apply(this, input);
      });
      return {
        reached: reached.opened,
        release: (): void => {
          released.open();
        },
      };
    }

    function connect(matchId: string) {
      const frames: string[] = [];
      const socket = {
        readyState: 1,
        send: (data: string) => {
          frames.push((JSON.parse(data) as { kind: string }).kind);
        },
        close: () => {
          socket.readyState = 3;
        },
        on: () => socket,
      };
      const bound = bindCampaignSyncConnection({
        socket: socket as never,
        matchId,
        verifiedPlayerId: 'pid_guest',
        logger: { error: jest.fn(), warn: jest.fn(), log: jest.fn() },
        grantChannel: null,
      });
      return { bound, isOpen: () => socket.readyState === 1 };
    }

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('loses no order after a creation that was never answered', async () => {
      const campaignId = await savedCampaign();
      const start = storedRow(campaignId).balance!;
      const unheard = await hostSession(campaignId);
      expect(await create(campaignId)).toMatchObject(HOSTED);
      expect(await registry().hasEnded(unheard)).toBe(false);
      // Nobody ever connects, and it is let go of.
      registry().releaseUnattended(unheard);
      const { host } = registry().get(await hostSession(campaignId))!;
      const heard: string[] = [];
      host.subscribe(({ type }) => heard.push(type));

      const http = await overHttp(campaignId, 'http', 1_000);
      const socket = await host.applyHostIntent(
        spend(campaignId, 'socket', 300),
      );

      expect({
        answers: [http.json.kind, socket.ok],
        hosts: registry().size(),
        ended: await registry().hasEnded(unheard),
        heard,
        logSpent: start - (await replayed(campaignId)).balance,
        rowSpent: start - storedRow(campaignId).balance!,
      }).toEqual({
        answers: ['committed', true],
        hosts: 1,
        ended: true,
        heard: ['FundsChanged', 'FundsChanged'],
        logSpent: 1_300,
        rowSpent: 1_300,
      });
    });

    describe.each(['live', 'stored'])('while the old session is %s', (kept) => {
      it.each([
        ['settling its battles', 'listMatches', 'completed'],
        ['looking for a battle', 'listMatches', 'active'],
      ])('keeps whoever connects during %s', async (_, method, status) => {
        const campaignId = await savedCampaign();
        const old = await hostSession(campaignId);
        if (kept === 'stored') _resetCampaignHostRegistry();
        const before = await left();
        const held = hold(
          getDefaultMatchStore(),
          method,
          ([filter]) => (filter as { status?: string })?.status === status,
        );
        const creating = create(campaignId);
        await Promise.race([held.reached, creating]);
        const guest = connect(old);
        // The guest's own opening settles too, and must not wait for this one.
        expect(await guest.bound).not.toBeNull();
        held.release();

        expect(await creating).toMatchObject(HOSTED);
        expect(guest.isOpen()).toBe(true);
        expect(await registry().hasEnded(old)).toBe(false);
        expect(registry().liveEntryFor(campaignId)?.matchId).toBe(old);
        expect(await left()).toEqual(before);
      });

      it('leaves nobody on a closed host who connects during its end', async () => {
        const campaignId = await savedCampaign();
        const old = await hostSession(campaignId);
        if (kept === 'stored') _resetCampaignHostRegistry();
        const held = hold(getDefaultMatchStore(), 'updateMatchMeta');
        const creating = create(campaignId);
        await Promise.race([held.reached, creating]);
        const guest = connect(old);
        await guest.bound;
        held.release();
        const { status } = await creating;

        expect(guest.isOpen()).toBe(status === 409);
        expect(await registry().hasEnded(old)).toBe(status === 201);
        expect(registry().size()).toBe(1);
      });
    });

    it.each(['pid_host', 'pid_other'])(
      'refuses a second start by %s before it writes anything',
      async (second) => {
        const campaignId = await savedCampaign();
        // The first one is stored; its seat comes with its host.
        const held = hold(registry(), 'register');
        const first = create(campaignId);
        await held.reached;
        const before = await left();
        signInAs(second);
        const other = create(campaignId);
        // It is refused at once, or waits for the first one.
        await Promise.race([other, new Promise((go) => setTimeout(go, 50))]);
        held.release();

        expect(await other).toMatchObject(HOSTED);
        const { status, json } = await first;
        expect(status).toBe(201);
        expect(await registry().hasEnded(String(json.matchId))).toBe(false);
        expect(registry().liveEntryFor(campaignId)?.matchId).toBe(json.matchId);
        expect(await left()).toEqual({ ...before, seats: before.seats + 1 });
        expect(isActiveCampaignGm(campaignId, 'pid_other')).toBe(false);
      },
    );

    it('keeps repair from ending a session between its checkpoint and its host', async () => {
      const campaignId = await savedCampaign();
      const held = hold(registry(), 'register');
      const creating = create(campaignId);
      await held.reached;
      const db = getSQLiteService().getDatabase();
      const payload = db
        .prepare('SELECT payload FROM campaigns WHERE id=?')
        .pluck()
        .get(campaignId);
      const repair = await call(repairHandler, 'POST', {
        id: campaignId,
        body: await backUpThenDamage(campaignId),
      });
      db.prepare('UPDATE campaigns SET payload=? WHERE id=?').run(
        payload,
        campaignId,
      );
      held.release();
      const created = await creating;
      expect(created.status).toBe(201);
      const id = String(created.json.matchId);
      expect([repair.status, await registry().hasEnded(id)]).toEqual([
        409,
        false,
      ]);
      _resetCampaignHostRegistry();
      expect((await registry().getOrCreate(id))?.campaignId).toBe(campaignId);
    });

    it('starts again after a start that failed', async () => {
      const campaignId = await savedCampaign();
      jest
        .spyOn(registry(), 'register')
        .mockRejectedValueOnce(new Error('disk full'));
      expect((await create(campaignId)).status).toBe(500);
      const [failed] = await getDefaultMatchStore().listMatches();
      expect(await registry().getOrCreate(failed.matchId)).toBeNull();
      signInAs('pid_other');
      expect((await create(campaignId)).status).toBe(201);
    });

    it("refuses while another player's session is stored after a restart", async () => {
      const campaignId = await savedCampaign();
      const first = await hostSession(campaignId);
      _resetCampaignHostRegistry();
      const before = await left();
      signInAs('pid_other');

      expect(await create(campaignId)).toMatchObject(HOSTED);
      expect(await left()).toEqual(before);
      expect(isActiveCampaignGm(campaignId, 'pid_other')).toBe(false);
      expect((await registry().getOrCreate(first))?.matchId).toBe(first);
    });

    it('waits for the last order of a host that was let go of', async () => {
      const campaignId = await savedCampaign();
      const start = storedRow(campaignId).balance!;
      const old = await hostSession(campaignId);
      const { host } = registry().get(old)!;
      const held = hold(SQLiteEventJournal.prototype, 'appendWithExtension');
      const own = host.applyHostIntent(spend(campaignId, 'own', 1_000));
      await held.reached;
      // Holds the old host's lock next, and needs the campaign's turn there.
      const http = overHttp(campaignId, 'http', 70);
      await new Promise((go) => setTimeout(go, 20));
      registry().dispose(old);
      let answered = false;
      const creating = create(campaignId).finally(() => (answered = true));
      await new Promise((go) => setTimeout(go, 20));
      expect(answered).toBe(false);
      held.release();

      expect((await own).ok).toBe(true);
      expect((await http).json.kind).not.toBe('committed');
      const { status, json } = await creating;
      expect(status).toBe(201);
      const next = registry().get(String(json.matchId))!.host;
      expect(next.getState().balance).toBe(start - 1_000);
      expect((await replayed(campaignId)).balance).toBe(start - 1_000);
    });

    it('opens one host when two stored sessions reconnect after a restart', async () => {
      const campaignId = await savedCampaign();
      const start = storedRow(campaignId).balance!;
      const first = await hostSession(campaignId);
      const store = getDefaultMatchStore();
      // Left behind by a version that let both open.
      const meta = await store.getMatchMeta(first);
      await store.createMatch({
        ...meta,
        coopOpensWithSeat: undefined,
        matchId: 'older',
        roomCode: 'QRS234',
      });
      _resetCampaignHostRegistry();

      const opened = await Promise.allSettled([
        registry().getOrCreate(first),
        registry().getOrCreate('older'),
      ]);
      let sum = 0;
      for (const [index, result] of opened.entries()) {
        if (result.status !== 'fulfilled' || !result.value) continue;
        const amount = 1_000 + index;
        const answer = await result.value.host.applyHostIntent(
          spend(campaignId, `order-${index}`, amount),
        );
        if (answer.ok) sum += amount;
      }

      expect({
        hosts: registry().size(),
        lost: sum - (start - (await replayed(campaignId)).balance),
      }).toEqual({ hosts: 1, lost: 0 });
      // The other one opens once the first has ended.
      const [live] = [first, 'older'].filter((id) => registry().get(id));
      await registry().endSession(live);
      const other = live === first ? 'older' : first;
      expect((await registry().getOrCreate(other))?.matchId).toBe(other);
    });

    it('never ends a stored session whose battle is being fought', async () => {
      const campaignId = await savedCampaign();
      const first = await hostSession(campaignId);
      const store = getDefaultMatchStore();
      await store.createMatch({
        ...(await store.getMatchMeta(first)),
        matchId: 'match-battle',
        status: 'active',
        roomCode: undefined,
        coopCampaign: undefined,
        coopMission: {
          campaignId,
          sessionId: first,
          missionId: 'mission-1',
          acceptedHead: {
            branchId: 'root',
            revision: 1,
            effectiveGeneration: 1,
          },
          requestFingerprint: 'fingerprint',
        },
      });
      _resetCampaignHostRegistry();
      expect(await create(campaignId)).toMatchObject({
        status: 409,
        json: { code: 'CAMPAIGN_BATTLE_IN_PROGRESS' },
      });
      expect(await registry().hasEnded(first)).toBe(false);
    });

    it('attaches nobody to a host let go of as they connect', async () => {
      const old = await hostSession(await savedCampaign());
      const guest = connect(old);
      registry().releaseUnattended(old);
      const bound = await guest.bound;
      expect(bound?.entry.host.isClosed()).toBe(false);
      expect(registry().get(old)).toBe(bound?.entry);
    });

    it('closes the socket if the replacement host also leaves before attach', async () => {
      const old = await hostSession(await savedCampaign());
      const find = registry().getOrCreate;
      const lookups = jest
        .spyOn(registry(), 'getOrCreate')
        .mockImplementation(async (id) => {
          const entry = await find(id);
          if (entry) registry().releaseUnattended(entry.matchId);
          return entry;
        });
      const guest = connect(old);
      const bound = await guest.bound;
      expect(lookups).toHaveBeenCalledTimes(2);
      expect(guest.isOpen()).toBe(false);
      expect(bound).toBeNull();
      expect(registry().get(old)).toBeNull();
    });

    describe('ended only while it is unused', () => {
      const IN_USE = { status: 409, json: { error: COOP_ROOM_IN_USE } };
      const endUnused = (id: string) =>
        call(matchHandler, 'DELETE', {
          id,
          headers: { [END_ONLY_UNUSED_HEADER]: '1' },
        });
      const seatGuest = (campaignId: string, sessionId: string) =>
        bindCampaignSessionParticipant({
          campaignId,
          sessionId,
          participantId: 'pid_guest',
          seat: 'player',
          boundAt: AT,
        });
      /** The host's save that puts the session on the campaign. */
      function attach(campaignId: string, matchId: string) {
        const stored = readCampaign(campaignId);
        if (stored.kind !== 'ok') throw new Error(stored.kind);
        const { record } = stored;
        const coopSession = { mode: 'host', roomCode: 'ABC234', matchId };
        return callId(
          'PUT',
          campaignId,
          {
            envelope: { ...record, body: { ...record.body, coopSession } },
            baseVersion: record.version,
          } as never,
          'host',
        );
      }
      async function battle(
        campaignId: string,
        sessionId: string,
        status: 'active' | 'completed',
      ) {
        const store = getDefaultMatchStore();
        await store.createMatch({
          ...(await store.getMatchMeta(sessionId)),
          matchId: 'match-battle',
          status: 'active',
          roomCode: undefined,
          coopCampaign: undefined,
          coopMission: {
            campaignId,
            sessionId,
            missionId: 'mission-1',
            acceptedHead: {
              branchId: 'root',
              revision: 1,
              effectiveGeneration: 1,
            },
            requestFingerprint: 'fingerprint',
          },
        });
        await store.updateMatchMeta('match-battle', { status });
      }

      it.each(['live', 'stored'])('ends a %s one nobody took', async (kept) => {
        const campaignId = await savedCampaign();
        const id = await hostSession(campaignId);
        if (kept === 'stored') _resetCampaignHostRegistry();

        expect(await endUnused(id)).toEqual({
          status: 200,
          json: { ok: true },
        });
        expect(await registry().hasEnded(id)).toBe(true);
        expect(registry().get(id)).toBeNull();
        // A repeated request, and the next session, are as after any end.
        expect((await endUnused(id)).status).toBe(200);
        await hostSession(campaignId);
      });

      it.each<[string, (campaignId: string, id: string) => unknown]>([
        ['a guest has a seat in it', seatGuest],
        ['its campaign names it', attach],
        ['its battle is fought', (...ids) => battle(...ids, 'active')],
        ['its battle is over', (...ids) => battle(...ids, 'completed')],
        [
          'its campaign cannot be read',
          (campaignId) =>
            getSQLiteService()
              .getDatabase()
              .prepare("UPDATE campaigns SET payload='{' WHERE id=?")
              .run(campaignId),
        ],
      ])('keeps it, live or stored, when %s', async (_, use) => {
        const campaignId = await savedCampaign();
        const id = await hostSession(campaignId);
        await use(campaignId, id);
        const entry = registry().get(id)!;

        expect((await endUnused(id)).status).toBeGreaterThanOrEqual(409);
        expect(registry().get(id)).toBe(entry);
        expect(entry.host.isClosed()).toBe(false);
        _resetCampaignHostRegistry();
        expect((await endUnused(id)).status).toBeGreaterThanOrEqual(409);
        expect(await registry().hasEnded(id)).toBe(false);
      });

      it.each(['live', 'stored'])(
        'keeps a %s one that somebody enters during the check',
        async (kept) => {
          const id = await hostSession(await savedCampaign());
          if (kept === 'stored') _resetCampaignHostRegistry();
          const held = hold(getDefaultMatchStore(), 'listMatches');
          const ending = endUnused(id);
          await held.reached;
          const guest = connect(id);
          expect(await guest.bound).not.toBeNull();
          held.release();

          expect(await ending).toEqual(IN_USE);
          expect(guest.isOpen()).toBe(true);
          expect(await registry().hasEnded(id)).toBe(false);
        },
      );

      it('keeps one whose player is still coming back after a restart', async () => {
        const id = await hostSession(await savedCampaign());
        _resetCampaignHostRegistry();
        const held = hold(registry(), 'register');
        const player = connect(id);
        await held.reached;

        const ending = endUnused(id);
        setTimeout(held.release, 20);
        expect(await ending).toEqual(IN_USE);
        expect(await player.bound).not.toBeNull();
        expect(player.isOpen()).toBe(true);
      });

      it('leaves one whose host opened during the check', async () => {
        const id = await hostSession(await savedCampaign());
        _resetCampaignHostRegistry();
        const held = hold(getDefaultMatchStore(), 'listMatches');
        const ending = endUnused(id);
        await held.reached;
        const entry = await registry().getOrCreate(id);
        held.release();

        expect(await ending).toEqual(IN_USE);
        expect(registry().get(id)).toBe(entry);
      });

      it('waits for the save that puts it on the campaign', async () => {
        const campaignId = await savedCampaign();
        const id = await hostSession(campaignId);
        const held = hold(registry(), 'inTurn');
        const saving = attach(campaignId, id);
        await Promise.race([held.reached, saving]);
        const ending = endUnused(id);
        await new Promise((go) => setTimeout(go, 20));
        held.release();

        expect((await saving).status).toBe(200);
        expect(await ending).toEqual(IN_USE);
        expect(await registry().hasEnded(id)).toBe(false);
      });

      it('refuses that save when the session ended first', async () => {
        const campaignId = await savedCampaign();
        const id = await hostSession(campaignId);
        const { host } = registry().get(id)!;
        const held = hold(host, 'adoptSavedCheckpoint');
        const saving = attach(campaignId, id);
        await Promise.race([held.reached, saving]);
        expect((await endUnused(id)).status).toBe(200);
        held.release();

        expect((await saving).status).toBe(403);
        const stored = readCampaign(campaignId);
        expect(stored).toMatchObject({ kind: 'ok', record: { version: 1 } });
      });

      it('ends one in use when its host asks for the end itself', async () => {
        const campaignId = await savedCampaign();
        const id = await hostSession(campaignId);
        seatGuest(campaignId, id);
        expect((await attach(campaignId, id)).status).toBe(200);
        const guest = connect(id);
        await guest.bound;

        expect((await call(matchHandler, 'DELETE', { id })).status).toBe(200);
        expect(guest.isOpen()).toBe(false);
        expect(await registry().hasEnded(id)).toBe(true);
      });

      it('is not for another player to ask', async () => {
        const id = await hostSession(await savedCampaign());
        signInAs('pid_other');
        expect((await endUnused(id)).status).toBe(404);
        expect(await registry().hasEnded(id)).toBe(false);
      });
    });
  });
});
