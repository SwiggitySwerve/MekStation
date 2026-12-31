/**
 * A co-op session of a version that hosted a campaign before its first save,
 * opened by today's page while the server cannot read it yet. The log is then
 * there before the saved row, and no marker says that it counts. The host's
 * first save joins the two, so that a guest's order and the host's own trades
 * end up in both. The stores, the save route, SQLite, the registry and the
 * server's session are real.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { waitFor } from '@testing-library/react';
import { createMocks, type RequestMethod } from 'node-mocks-http';
import { setImmediate as afterHandlers } from 'node:timers/promises';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { useTempCampaignDatabase } from '@/__tests__/api/campaigns/campaignJournalEffectsFixture';
import { mintHolder } from '@/__tests__/api/campaigns/campaignRouteFixture';
import { bindHostCampaignMirror } from '@/components/campaign/coop/hostCampaignMirror';
import { readCampaignJournalState } from '@/lib/campaign/authority/campaignRecordJournalState';
import { buildCampaignAuthoritativeState } from '@/lib/campaign/coop/campaignAuthoritativeState';
import { heldCampaignHostFoldRevision } from '@/lib/campaign/coop/campaignHostFoldStore';
import {
  _resetCampaignSyncTransportsForTest,
  type CampaignSyncFrameHandler,
} from '@/lib/campaign/coop/campaignSyncTransport';
import {
  rememberHostedCoopMatch,
  storeCoopCampaignToken,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { UNIT_MARKET_DESIGNS } from '@/lib/campaign/markets/unitMarketDesigns';
import {
  MockWireSocket,
  quietLogger,
} from '@/lib/multiplayer/server/__tests__/campaignGrantChannel.test-helpers';
import { bindCampaignSyncConnection } from '@/lib/multiplayer/server/bindCampaignSyncConnection';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import { createCampaignSessionMembershipPort } from '@/lib/multiplayer/server/campaignSessionMembershipPort';
import { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';
import {
  _resetDefaultMatchStore,
  _setDefaultMatchStoreForTests,
} from '@/lib/multiplayer/server/getDefaultMatchStore';
import campaignHandler from '@/pages/api/campaigns/[id]';
import { readCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { reply } from '@/stores/campaign/__tests__/campaignWindows.test-helpers';
import {
  installCampaignPersistenceWiring,
  uninstallCampaignPersistenceWiring,
} from '@/stores/campaign/campaignPersistenceWiring';
import { buyUnit } from '@/stores/campaign/unitMarketActions';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import {
  UnitMarketRarity,
  UnitMarketType,
} from '@/types/campaign/markets/marketTypes';
import { Money } from '@/types/campaign/Money';

import { skipPauses } from './storeApi.test-helpers';

const MATCH = 'match-july';
const CODE = 'ABC234';
const START = 5_000_000;
const SPENT = 1_000;
const PRICE = 1_663_640;
const locust = UNIT_MARKET_DESIGNS.find(({ id }) => id === 'locust-lct-1v')!;
const persistence = () => useCampaignPersistenceStore.getState();
const live = () => campaignStore().getState().campaign!;
const busy = () => reply(503, {});
const session = () => getCampaignHostRegistry().liveEntryFor(id)!.host;

let id = '';
let gm: Awaited<ReturnType<typeof mintHolder>>;
let guest: typeof gm;
/** What answers a request; the route itself unless a test says otherwise. */
let answer: (
  method: string,
  send: () => Promise<Response>,
) => Response | Promise<Response>;
/** What each save claimed to include of the log, and the money it sent. */
const sent: [revision: number | undefined, balance: number][] = [];
const stops: (() => void)[] = [];

async function route(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const [, name] = /^\/api\/campaigns\/([^/?]+)$/.exec(String(input)) ?? [];
  if (!name) return reply(404, {});
  const method = init?.method ?? 'GET';
  if (method === 'PUT') {
    const { envelope, foldSequence } = JSON.parse(String(init?.body));
    sent.push([foldSequence, envelope.body.finances.balance]);
  }
  return answer(method, async () => {
    const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
      method: method as RequestMethod,
      query: { id: decodeURIComponent(name) },
      headers: Object.fromEntries(new Headers(init?.headers)),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    await campaignHandler(req, res);
    const status = res._getStatusCode();
    const body: unknown = res._getJSONData();
    return {
      ok: status < 300,
      status,
      json: async () => body,
      headers: new Headers(res._getHeaders() as Record<string, string>),
    } as Response;
  });
}

const settled = async () => {
  for (let turn = 0; turn < 20; turn += 1) await afterHandlers();
};
const row = () => {
  const read = readCampaign(id);
  if (read.kind !== 'ok') throw new Error(read.kind);
  return read.record;
};
const money = () => ({
  page: live().finances.balance.amount,
  row: row().body.finances.balance,
  host: session().getState().balance,
});

async function connect(
  who: typeof gm,
  role: 'host' | 'guest',
  hear?: (message: IServerMessage) => void,
) {
  const socket = new MockWireSocket();
  const send = socket.send.bind(socket);
  socket.send = (data) => {
    send(data);
    hear?.(JSON.parse(data));
  };
  await bindCampaignSyncConnection({
    socket,
    matchId: MATCH,
    verifiedPlayerId: who.playerId,
    logger: quietLogger,
    grantChannel: null,
    membership: createCampaignSessionMembershipPort(),
  });
  socket.inbound({
    kind: 'CampaignJoin',
    matchId: MATCH,
    ts: new Date().toISOString(),
    playerId: who.playerId,
    role,
    roomCode: CODE,
  });
  await settled();
  return socket;
}

/** A page whose connection the server has not answered yet. */
function openPage() {
  const listeners = new Set<CampaignSyncFrameHandler>();
  const mirror = bindHostCampaignMirror({
    campaignId: id,
    matchId: MATCH,
    transport: {
      matchId: MATCH,
      campaignId: id,
      playerId: gm.playerId,
      role: 'host',
      onFrame: (handler: CampaignSyncFrameHandler) => {
        listeners.add(handler);
        return () => listeners.delete(handler);
      },
    } as never,
    reused: false,
  });
  stops.push(mirror.release);
  return listeners;
}

async function connectPage() {
  const listeners = openPage();
  return connect(gm, 'host', (message) => {
    for (const listener of listeners) listener(message);
  });
}

describe('the first save of an old co-op session', () => {
  useTempCampaignDatabase('first-save-');
  beforeEach(async () => {
    localStorage.clear();
    resetCampaignStore();
    useCampaignRosterStore.getState().reset();
    persistence().reset();
    sent.length = 0;
    skipPauses();
    answer = (_method, send) => send();
    jest.spyOn(global, 'fetch').mockImplementation(route);
    gm = await mintHolder('july-gm');
    guest = await mintHolder('july-guest');
    id = campaignStore()
      .getState()
      .createCampaign(
        'Never Saved',
        'mercenary',
        { startingFunds: START },
        { coopSession: createHostCoopSession(CODE, MATCH) },
      );
    useCampaignRosterStore.getState().initRoster(id);
    campaignStore().setState({
      campaign: {
        ...live(),
        options: { ...live().options, payForUnits: true },
        campaignStartDate: new Date('3025-01-01T00:00:00Z'),
        currentDate: new Date('3025-01-02T00:00:00Z'),
        unitMarket: [
          {
            id: 'umo-1',
            unitId: locust.id,
            unitName: locust.name,
            rarity: UnitMarketRarity.UNCOMMON,
            marketType: UnitMarketType.OPEN,
            quality: 'C',
            pricePercent: 110,
            baseCost: locust.baseCost,
            expirationDate: '3025-01-31',
          },
        ],
      } as ICampaignWithCommand,
    });
    storeCoopCampaignToken({
      matchId: MATCH,
      playerId: gm.playerId,
      wireToken: gm.wire,
      displayName: 'Host',
    });
    rememberHostedCoopMatch(MATCH, gm.playerId);
    const matches = new DurableMatchStore({ path: ':memory:' });
    const at = '2026-07-20T00:00:00.000Z';
    await matches.createMatch({
      matchId: MATCH,
      hostPlayerId: gm.playerId,
      playerIds: [gm.playerId, guest.playerId],
      sideAssignments: [],
      status: 'lobby',
      createdAt: at,
      updatedAt: at,
      config: { mapRadius: 8, turnLimit: 20, fogOfWar: false },
      layout: '1v1',
      roomCode: CODE,
      coopCampaign: {
        campaignId: id,
        state: buildCampaignAuthoritativeState(live()),
        arbitrationMode: 'host-review',
      },
    } as unknown as IMatchMeta);
    _setDefaultMatchStoreForTests(matches);
    // Today's page, opened from the browser's copy.
    resetCampaignStore();
    persistence().reset();
    installCampaignPersistenceWiring();
  });
  afterEach(() => {
    stops.splice(0).forEach((stop) => stop());
    _resetCampaignSyncTransportsForTest();
    uninstallCampaignPersistenceWiring();
    _resetCampaignHostRegistry();
    _resetDefaultMatchStore();
    persistence().reset();
    resetCampaignStore();
  });

  /** Units bought, on the page and in the saved row. */
  const units = () => [
    useCampaignRosterStore.getState().units.length +
      ((live() as ICampaignWithCommand).unitDeliveries?.length ?? 0),
    (row().body.rosterProjection?.units.length ?? 0) +
      (row().body.unitDeliveries?.length ?? 0),
  ];

  /** Today's page opens its own copy, because the server fails to answer. */
  async function open() {
    answer = busy;
    await persistence().loadCampaign(id);
    answer = (_method, send) => send();
    const page = await connectPage();
    const player = await connect(guest, 'guest');
    expect(readCampaign(id).kind).toBe('not_found');
    /** A guest asks to spend money, and the host approves. */
    return async (intentId = 's1') => {
      const ts = new Date().toISOString();
      const before = session().getState().balance;
      const proposalId = `p-${intentId}`;
      player.inbound({
        kind: 'CampaignProposal',
        matchId: MATCH,
        ts,
        playerId: guest.playerId,
        proposal: {
          proposalId,
          campaignId: id,
          proposingPlayerId: guest.playerId,
          ts,
          intent: {
            kind: 'SpendFunds',
            campaignId: id,
            intentId,
            payload: { amount: SPENT, reason: 'Ammo' },
          },
        },
      });
      await settled();
      page.inbound({
        kind: 'CampaignDecision',
        matchId: MATCH,
        ts,
        playerId: gm.playerId,
        proposalId,
        decision: 'approve',
      });
      await settled();
      expect(session().getState().balance).toBe(before - SPENT);
    };
  }

  async function save(): Promise<void> {
    expect((await persistence().saveCampaign()).status).toBe('saved');
    await settled();
  }

  /**
   * The page has the newest row. An order that waited for a save is an edit of
   * the page, as on every shared campaign, and goes out with one more.
   */
  async function caughtUp(): Promise<void> {
    await waitFor(() => {
      expect(persistence().baseVersion).toBe(row().version);
      expect(persistence().saveState).not.toBe('saving');
    });
    if (persistence().dirty) await save();
  }

  const all = (balance: number) => ({
    page: balance,
    row: balance,
    host: balance,
  });

  /** What the campaign shows, stores and shares: nothing is free or lost. */
  const expectAll = (bought: number, spent: number) => {
    const balance = START - bought * PRICE - spent;
    expect({ ...money(), units: units() }).toEqual({
      ...all(balance),
      units: [bought, bought],
    });
    const log = readCampaignJournalState(getSQLiteService().getDatabase(), id);
    expect(log.balance).toBe(balance);
  };

  it('makes the row and the log one, so that a guest needs no save of the host', async () => {
    const spend = await open();
    await save();
    expect(readCampaignMigrationMarker(id)).toMatchObject({
      marker: { state: 'journal' },
    });
    expectAll(0, 0);

    const saves = sent.length;
    await spend();
    await waitFor(() => expect(persistence().dirty).toBe(false));
    expectAll(0, SPENT);
    expect(sent).toHaveLength(saves);
  });

  it('does not give back the price of a unit the host keeps when a guest spends', async () => {
    const spend = await open();
    await save();
    answer = (method, send) => (method === 'GET' ? send() : busy());
    expect((await buyUnit('umo-1')).applied).toBe(false);
    expect(live().finances.balance.amount).toBe(START - PRICE);
    await spend();
    expect(row().body.finances.balance).toBe(START - SPENT);

    answer = (_method, send) => send();
    // As on every shared campaign: the older save is refused as a whole.
    await persistence().saveCampaign();
    await caughtUp();
    expectAll(0, SPENT);
    expect(await buyUnit('umo-1')).toEqual({ applied: true });
    await caughtUp();
    expectAll(1, SPENT);
  });

  it('adds to the first save what was ordered while it was on its way', async () => {
    const spend = await open();
    answer = async (method, send) => {
      if (method === 'PUT' && sent.length === 1) {
        await spend();
        expect(
          await session().applyHostIntent({
            kind: 'AdvanceDay',
            campaignId: id,
            intentId: 'journey',
            payload: { days: 2 },
          }),
        ).toMatchObject({ ok: true });
      }
      return send();
    };
    expect(await buyUnit('umo-1')).toEqual({ applied: true });
    await caughtUp();
    expect(sent[0]).toEqual([0, START - PRICE]);
    expectAll(1, SPENT);
    expect(row().body.currentDate).toBe('3025-01-04T00:00:00.000Z');
    expect(row().body.owedDayWork).toHaveLength(2);
    expect(live().currentDate.toISOString()).toBe(row().body.currentDate);
  });

  it('opens again after a restart with what both players did', async () => {
    const spend = await open();
    await save();
    await spend();
    await caughtUp();
    expect(await buyUnit('umo-1')).toEqual({ applied: true });
    await caughtUp();
    stops.splice(0).forEach((stop) => stop());
    _resetCampaignHostRegistry();
    const again = await getCampaignHostRegistry().getOrCreate(MATCH);
    expect(again?.host.getState().balance).toBe(START - PRICE - SPENT);
    expect(await persistence().loadCampaign(id)).toBe(true);
    expectAll(1, SPENT);
  });

  const leavePage = () => {
    stops.splice(0).forEach((stop) => stop());
    _resetCampaignSyncTransportsForTest();
  };

  /**
   * The server restarts. A page opened meanwhile gets no answer, and the next
   * one connects before the server takes a save again.
   */
  async function connectAnew(meanwhile?: () => void | Promise<void>) {
    leavePage();
    _resetCampaignHostRegistry();
    openPage();
    leavePage();
    await meanwhile?.();
    await connectPage();
    answer = (_method, send) => send();
  }

  /** A unit bought, but not saved, and then an order of the guest. */
  async function buyThenSpend() {
    const spend = await open();
    answer = busy;
    expect((await buyUnit('umo-1')).applied).toBe(false);
    await spend();
    expect(live().finances.balance.amount).toBe(START - PRICE);
  }

  it('does not give back the price of a unit when the page connects anew before the first save', async () => {
    await buyThenSpend();
    await connectAnew();
    await save();
    await caughtUp();
    expectAll(1, SPENT);
    expect(readCampaignMigrationMarker(id)).toMatchObject({
      marker: { state: 'journal' },
    });
  });

  /** An order the server takes while the page has no connection. */
  async function spendAway(amount: number) {
    const again = await getCampaignHostRegistry().getOrCreate(MATCH);
    expect(
      await again!.host.applyHostIntent({
        kind: 'SpendFunds',
        campaignId: id,
        intentId: 'away',
        payload: { amount, reason: 'Ammo' },
      }),
    ).toMatchObject({ ok: true });
  }

  it('adds an order that was given while the page was away', async () => {
    await buyThenSpend();
    await connectAnew(() => spendAway(SPENT));
    await save();
    await caughtUp();
    expectAll(1, 2 * SPENT);
  });

  /** The first save names no order, and the log keeps every one it has. */
  async function expectSeparate(saved: number, log: number) {
    sent.length = 0;
    expect((await persistence().saveCampaign()).status).toBe('saved');
    expect(sent[0]).toEqual([undefined, saved]);
    expect(readCampaignMigrationMarker(id).kind).toBe('not_found');
    const db = getSQLiteService().getDatabase();
    expect(readCampaignJournalState(db, id).balance).toBe(log);
  }

  it('names no order for another copy that took the place of the one it knew', async () => {
    await buyThenSpend();
    await connectAnew(() => {
      // A copy read from the browser's storage brings objects of its own.
      const { coopSession, finances, ...older } = live();
      campaignStore().setState({
        campaign: {
          ...older,
          coopSession: { ...coopSession! },
          finances: { ...finances, balance: new Money(START - 7) },
        },
      });
    });
    await expectSeparate(START - 7, START - SPENT);
  });

  it('names no order once the server was restored and gave its number to another', async () => {
    const spend = await open();
    const backup = `${getSQLiteService().getConfig().path}.backup`;
    getSQLiteService().getDatabase().prepare('VACUUM INTO ?').run(backup);
    answer = busy;
    await spend();
    expect(live().finances.balance.amount).toBe(START - SPENT);
    await connectAnew(async () => {
      resetSQLiteService();
      getSQLiteService({ path: backup }).initialize();
      await spendAway(3 * SPENT);
    });
    await expectSeparate(START - SPENT, START - 3 * SPENT);
  });

  it('still keeps the save when the log no longer reads back', async () => {
    await open();
    const db = getSQLiteService().getDatabase();
    db.exec('DROP TRIGGER event_journal_events_no_update');
    db.prepare(
      "UPDATE event_journal_events SET payload_json = replace(payload_json, '5000000', '5000001') WHERE stream_id = ?",
    ).run(id);
    await save();
    expect(row().body.finances.balance).toBe(START);
    expect(readCampaignMigrationMarker(id).kind).toBe('not_found');
  });
});
