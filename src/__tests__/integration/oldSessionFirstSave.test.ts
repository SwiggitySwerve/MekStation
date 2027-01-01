/**
 * A co-op session of a version that hosted a campaign before its first save,
 * opened by today's page while the server cannot read it yet. The log is then
 * there before the saved row, and no marker says that it counts. The host's
 * first save joins the two, so that a guest's order and the host's own trades
 * end up in both. The stores, the save route, SQLite, the registry and the
 * server's session are real.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { configure, waitFor } from '@testing-library/react';
import { createMocks, type RequestMethod } from 'node-mocks-http';
import { setImmediate as afterHandlers } from 'node:timers/promises';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { useTempCampaignDatabase } from '@/__tests__/api/campaigns/campaignJournalEffectsFixture';
import { mintHolder } from '@/__tests__/api/campaigns/campaignRouteFixture';
import { bindHostCampaignMirror } from '@/components/campaign/coop/hostCampaignMirror';
import { readCampaignJournalState } from '@/lib/campaign/authority/campaignRecordJournalState';
import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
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
  CAMPAIGN_CHANGES_HEADER,
  CAMPAIGN_LOG_HEAD_HEADER,
  CAMPAIGN_WRITE_ID_HEADER,
} from '@/lib/campaign/persistence/campaignDelivery';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { CAMPAIGN_STORE_PERSIST_NAME } from '@/lib/campaign/persistence/lifecycleStorage';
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
import {
  readCampaign,
  saveCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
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
import {
  APART_FROM_LOG_HEADER,
  NO_SHARED_LOG_HEADER,
} from '@/types/campaign/CampaignBackup';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import {
  UnitMarketRarity,
  UnitMarketType,
} from '@/types/campaign/markets/marketTypes';
import { Money } from '@/types/campaign/Money';

import { skipPauses } from './storeApi.test-helpers';

// Real stores, routes and SQLite: a busy machine needs longer.
configure({ asyncUtilTimeout: 10_000 });

const MATCH = 'match-july';
const CODE = 'ABC234';
const START = 5_000_000;
const SPENT = 1_000;
const PRICE = 1_663_640;
const BILL = 300;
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
function openPage(bind = bindHostCampaignMirror) {
  const listeners = new Set<CampaignSyncFrameHandler>();
  const mirror = bind({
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
  const hear = (message: IServerMessage) => {
    for (const listener of listeners) listener(message);
  };
  return { hear, release: mirror.release };
}

async function connectPage() {
  return connect(gm, 'host', openPage().hear);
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

  /** A guest asks to spend money, and the host approves. */
  const guestSpends =
    (page: MockWireSocket, player: MockWireSocket) =>
    async (intentId = 's1') => {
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

  /** Today's page opens its own copy, because the server fails to answer. */
  async function open() {
    answer = busy;
    await persistence().loadCampaign(id);
    answer = (_method, send) => send();
    const page = await connectPage();
    const player = await connect(guest, 'guest');
    expect(readCampaign(id).kind).toBe('not_found');
    return guestSpends(page, player);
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

  it.each(['its next order', 'another connection'])(
    'keeps holding back a restored room after %s',
    async (then) => {
      const spend = await open();
      const backup = `${getSQLiteService().getConfig().path}.backup`;
      getSQLiteService().getDatabase().prepare('VACUUM INTO ?').run(backup);
      answer = busy;
      await spend();
      leavePage();
      _resetCampaignHostRegistry();
      resetSQLiteService();
      getSQLiteService({ path: backup }).initialize();
      await spendAway(3 * SPENT);
      const again = guestSpends(
        await connectPage(),
        await connect(guest, 'guest'),
      );
      if (then === 'its next order') await again('later');
      else {
        leavePage();
        await connectPage();
      }
      expect(live().finances.balance.amount).toBe(START - SPENT);
      answer = (_method, send) => send();
      const orders = then === 'its next order' ? 4 : 3;
      await expectSeparate(START - SPENT, START - orders * SPENT);
    },
  );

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

  describe('on a page that was reloaded', () => {
    beforeEach(() => uninstallCampaignPersistenceWiring());

    /** One document: its own modules, over the browser storage of now. */
    function openDocument() {
      const load = () => ({
        store: jest.requireActual<
          typeof import('@/stores/campaign/useCampaignStore')
        >('@/stores/campaign/useCampaignStore'),
        saves: jest.requireActual<
          typeof import('@/stores/campaign/useCampaignPersistenceStore')
        >('@/stores/campaign/useCampaignPersistenceStore'),
        roster: jest.requireActual<
          typeof import('@/stores/campaign/useCampaignRosterStore')
        >('@/stores/campaign/useCampaignRosterStore'),
        wiring: jest.requireActual<
          typeof import('@/stores/campaign/campaignPersistenceWiring')
        >('@/stores/campaign/campaignPersistenceWiring'),
        market: jest.requireActual<
          typeof import('@/stores/campaign/unitMarketActions')
        >('@/stores/campaign/unitMarketActions'),
        mirror: jest.requireActual<
          typeof import('@/components/campaign/coop/hostCampaignMirror')
        >('@/components/campaign/coop/hostCampaignMirror'),
        days: jest.requireActual<typeof import('@/lib/campaign/dayPipeline')>(
          '@/lib/campaign/dayPipeline',
        ),
      });
      let own!: ReturnType<typeof load>;
      jest.isolateModules(() => {
        own = load();
      });
      const store = own.store.useCampaignStore();
      own.wiring.installCampaignPersistenceWiring();
      const saves = () => own.saves.useCampaignPersistenceStore.getState();
      const campaign = () => store.getState().campaign as ICampaignWithCommand;
      let release = () => {};
      let isMuted = false;
      const close = () => {
        release();
        release = () => {};
        own.wiring.uninstallCampaignPersistenceWiring();
      };
      stops.push(close);
      return {
        store,
        saves,
        campaign,
        roster: own.roster.useCampaignRosterStore,
        buy: () => own.market.buyUnit('umo-1'),
        /** Every day costs `BILL` from now on. */
        bill: () =>
          own.days.getDayPipeline().register({
            id: 'bill',
            phase: own.days.DayPhase.FINANCES,
            displayName: 'Bill',
            process: (campaign) => {
              const { finances } = campaign;
              const balance = new Money(finances.balance.amount - BILL);
              return {
                campaign: { ...campaign, finances: { ...finances, balance } },
                events: [],
              };
            },
          }),
        balance: () => campaign().finances.balance.amount,
        units: () =>
          own.roster.useCampaignRosterStore.getState().units.length +
          (campaign().unitDeliveries?.length ?? 0),
        connect: (
          through = (hear: (message: IServerMessage) => void) => hear,
        ) => {
          const page = openPage(own.mirror.bindHostCampaignMirror);
          release = page.release;
          const hear = through(page.hear);
          return connect(gm, 'host', (message) => {
            if (!isMuted) hear(message);
          });
        },
        /** The connection says nothing more, while requests still work. */
        mute: () => {
          isMuted = true;
        },
        unmute: () => {
          isMuted = false;
        },
        disconnect: () => {
          release();
          release = () => {};
        },
        close,
        reload: () => {
          window.dispatchEvent(new Event('pagehide'));
          close();
          return openDocument();
        },
      };
    }
    type Page = ReturnType<typeof openDocument>;

    /** The page before the reload, connected, while no save gets through. */
    async function openFirst(isSaved: boolean) {
      answer = busy;
      const page = openDocument();
      await page.saves().loadCampaign(id);
      answer = (_method, send) => send();
      const wire = await page.connect();
      const order = guestSpends(wire, await connect(guest, 'guest'));
      const spend = async () => {
        await order();
        // The order rewrote a saved row. A page the server answers reads it.
        if (isSaved && answer !== busy)
          await waitFor(() =>
            expect(page.saves().baseVersion).toBe(row().version),
          );
      };
      if (isSaved) {
        expect((await page.saves().saveCampaign()).status).toBe('saved');
        await settled();
      }
      return { page, spend };
    }

    /** A failed day keeps the unit bought before it as an unsaved change. */
    async function buyThenFailDay(page: Page, balance = START) {
      answer = busy;
      expect((await page.buy()).applied).toBe(false);
      return async () => {
        expect(await page.store.getState().advanceDay()).toBeNull();
        expect([page.balance(), page.units()]).toEqual([balance - PRICE, 1]);
      };
    }

    /** The unit stays or goes. Page, row and log agree on what that costs. */
    async function expectPaid(page: Page, spent: number, bought?: number) {
      for (let count = 0; count < 2; count += 1) {
        expect((await page.saves().saveCampaign()).status).toBe('saved');
        await settled();
      }
      const { finances, rosterProjection, unitDeliveries } = row().body;
      const units =
        (rosterProjection?.units.length ?? 0) + (unitDeliveries?.length ?? 0);
      if (bought !== undefined) expect(units).toBe(bought);
      expect({
        units: page.units(),
        page: page.balance(),
        row: finances.balance,
        host: session().getState().balance,
      }).toEqual({ units, ...all(START - units * PRICE - spent) });
      expect(page.saves().dirty).toBe(false);
    }

    it.each([
      ['a reload', false],
      ['a reload', true],
      ['a second tab', false],
      ['a second tab', true],
    ])(
      'keeps a bought unit paid after %s that connects first (guest order: %s)',
      async (how, isOrdered) => {
        const { page: first, spend } = await openFirst(false);
        const failDay = await buyThenFailDay(first);
        if (isOrdered) await spend();
        await failDay();
        const next = how === 'a reload' ? first.reload() : openDocument();
        await next.saves().loadCampaign(id);
        await next.connect();
        expect(next.balance()).toBe(START - PRICE);
        answer = (_method, send) => send();
        await expectPaid(next, isOrdered ? SPENT : 0, 1);
      },
    );

    it('adds an order that was given while no page was open', async () => {
      const { page: first, spend } = await openFirst(false);
      const failDay = await buyThenFailDay(first);
      await spend();
      await failDay();
      const next = first.reload();
      await spendAway(SPENT);
      await next.connect();
      answer = (_method, send) => send();
      await expectPaid(next, 2 * SPENT, 1);
    });

    it.each([
      ['no order', 'none'],
      ['an order before the purchase', 'before'],
      ['an order after the purchase', 'after'],
    ])(
      'keeps the unit of a saved campaign paid when it connects before the read, with %s',
      async (_name, order) => {
        const { page: first, spend } = await openFirst(true);
        // The order also rewrites the row, which the page then reads.
        if (order === 'before') await spend();
        const failDay = await buyThenFailDay(
          first,
          order === 'before' ? START - SPENT : START,
        );
        if (order === 'after') await spend();
        await failDay();
        const next = first.reload();
        let letThrough = () => {};
        const gate = new Promise<void>((done) => (letThrough = done));
        answer = async (_method, send) => {
          await gate;
          return send();
        };
        const loading = next.saves().loadCampaign(id);
        await next.connect();
        expect(next.balance()).toBeLessThan(START - SPENT);
        letThrough();
        await loading;
        await settled();
        // The row of a later order replaces the page, unit and payment alike.
        const isReplaced = order === 'after';
        expect(next.saves().dirty).toBe(!isReplaced);
        await expectPaid(
          next,
          order === 'none' ? 0 : SPENT,
          isReplaced ? 0 : 1,
        );
      },
    );

    it.each([false, true])(
      'shows later orders at once where the host changed nothing (saved: %s)',
      async (isSaved) => {
        const { page: first, spend } = await openFirst(isSaved);
        await spend();
        answer = busy;
        const next = first.reload();
        await next.saves().loadCampaign(id);
        await spendAway(SPENT);
        const again = guestSpends(
          await next.connect(),
          await connect(guest, 'guest'),
        );
        expect(next.balance()).toBe(START - 2 * SPENT);
        await again('s2');
        expect(next.balance()).toBe(START - 3 * SPENT);
        answer = (_method, send) => send();
        await expectPaid(next, 3 * SPENT, 0);
      },
    );

    it('names no order once the server was restored and gave its number to another', async () => {
      const { page: first, spend } = await openFirst(false);
      const backup = `${getSQLiteService().getConfig().path}.backup`;
      getSQLiteService().getDatabase().prepare('VACUUM INTO ?').run(backup);
      const failDay = await buyThenFailDay(first);
      await spend();
      await failDay();
      const next = first.reload();
      _resetCampaignHostRegistry();
      resetSQLiteService();
      getSQLiteService({ path: backup }).initialize();
      await spendAway(3 * SPENT);
      await next.connect();
      expect(next.balance()).toBe(START - PRICE);
      answer = (_method, send) => send();
      sent.length = 0;
      expect((await next.saves().saveCampaign()).status).toBe('saved');
      expect(sent[0]).toEqual([undefined, START - PRICE]);
      expect(readCampaignMigrationMarker(id).kind).toBe('not_found');
    });

    it.each([true, false])(
      'keeps a bought unit paid over a reload after a restored room reconnected (edit between: %s)',
      async (isEdited) => {
        const { page: first, spend } = await openFirst(false);
        const backup = `${getSQLiteService().getConfig().path}.backup`;
        getSQLiteService().getDatabase().prepare('VACUUM INTO ?').run(backup);
        const failDay = await buyThenFailDay(first);
        await spend();
        await failDay();
        first.disconnect();
        _resetCampaignHostRegistry();
        resetSQLiteService();
        getSQLiteService({ path: backup }).initialize();
        await spendAway(3 * SPENT);
        await first.connect();
        expect(first.balance()).toBe(START - PRICE);
        if (isEdited)
          first.store.setState({
            campaign: { ...first.campaign(), name: 'Again' },
          });
        const last = first.reload();
        await last.saves().loadCampaign(id);
        await last.connect();
        expect([last.balance(), last.units()]).toEqual([START - PRICE, 1]);
        answer = (_method, send) => send();
        sent.length = 0;
        expect((await last.saves().saveCampaign()).status).toBe('saved');
        await settled();
        expect(sent[0]).toEqual([undefined, START - PRICE]);
        const { finances, rosterProjection, unitDeliveries } = row().body;
        expect(finances.balance).toBe(START - PRICE);
        expect(
          (rosterProjection?.units.length ?? 0) + (unitDeliveries?.length ?? 0),
        ).toBe(1);
      },
    );

    describe('of a campaign whose row stands beside the log', () => {
      /** A row from before the log counted, and a room opened from it. */
      async function openBeside() {
        const page = openDocument();
        const created = saveCampaign(
          buildSerializedCampaign(page.campaign(), 'device-gm', 1),
          0,
        );
        if (created.kind !== 'ok') throw new Error(created.kind);
        await getCampaignHostRegistry().register(MATCH, {
          campaignId: id,
          hostPlayerId: gm.playerId,
          roomCode: CODE,
          state: authoritativeStateFromSerializedCampaign(created.record),
        });
        expect(await page.saves().loadCampaign(id)).toBe(true);
        const order = guestSpends(
          await page.connect(),
          await connect(guest, 'guest'),
        );
        return { page, order };
      }
      const rename = ({ store, campaign }: Page, name: string) =>
        store.setState({ campaign: { ...campaign(), name } });
      /** The last order of the log that the server takes the row to include. */
      const savedThrough = () => session().savedThroughAt(1);

      it.each(['fails', 'is refused for a newer row', 'gives way to a read'])(
        'charges an order once when the save that carried it %s after the page left the room',
        async (how) => {
          const { page, order } = await openBeside();
          // The read that follows the order fails as well as the save.
          if (how === 'fails') answer = busy;
          await order();
          expect(page.balance()).toBe(START - SPENT);
          expect([row().body.finances.balance, savedThrough()]).toEqual([
            START,
            0,
          ]);
          page.disconnect();

          if (how !== 'fails') {
            const { version, ...other } = row();
            const body = { ...other.body, name: 'Other Window' };
            const next = { ...other, body, version: version + 1 };
            expect(saveCampaign(next, version).kind).toBe('ok');
          }
          if (how === 'gives way to a read')
            await page.saves().refreshAfterCommittedCommand({
              kind: 'committed',
              state: { campaignId: id },
            });
          else
            expect((await page.saves().saveCampaign()).status).not.toBe(
              'saved',
            );
          answer = (_method, send) => send();
          expect(page.balance()).toBe(START);

          rename(page, 'Next');
          sent.length = 0;
          expect((await page.saves().saveCampaign()).status).toBe('saved');
          expect(sent).toEqual([[undefined, START]]);
          // The server still knows that its row lacks the order.
          expect(savedThrough()).toBe(0);

          const last = page.reload();
          expect(await last.saves().loadCampaign(id)).toBe(true);
          await last.connect();
          expect([last.balance(), last.saves().dirty]).toEqual([
            START - SPENT,
            true,
          ]);
          // The host pays as much as the order cost, which is one more charge.
          last.store.setState({
            campaign: {
              ...last.campaign(),
              finances: {
                ...last.campaign().finances,
                balance: new Money(START - 2 * SPENT),
              },
            },
          });
          expect((await last.saves().saveCampaign()).status).toBe('saved');
          expect(sent.at(-1)).toEqual([1, START - 2 * SPENT]);
          expect([
            row().body.name,
            row().body.finances.balance,
            savedThrough(),
          ]).toEqual(['Next', START - 2 * SPENT, 1]);
        },
      );
    });

    it('names no order for another copy that took the place of the one it knew', async () => {
      const { page: first } = await openFirst(false);
      const { coopSession, finances, ...older } = first.campaign();
      first.store.setState({
        campaign: {
          ...older,
          coopSession: { ...coopSession! },
          finances: { ...finances, balance: new Money(START - 7) },
        },
      });
      const next = first.reload();
      await spendAway(SPENT);
      await next.connect();
      expect(next.balance()).toBe(START - 7);
      sent.length = 0;
      expect((await next.saves().saveCampaign()).status).toBe('saved');
      expect(sent[0]).toEqual([undefined, START - 7]);
    });

    const copy = () =>
      JSON.parse(localStorage.getItem(CAMPAIGN_STORE_PERSIST_NAME)!);

    it('stores what the copy was built on, and nothing else of the log', async () => {
      const { page, spend } = await openFirst(false);
      await spend();
      expect(copy().state.hostBase).toEqual({
        matchId: MATCH,
        revision: 1,
        heard: { lastSequence: 1, digest: expect.any(String) },
        builtOn: { balance: START - SPENT, factionStanding: {} },
      });
      // A change of no saved field still writes nothing.
      const write = jest.spyOn(Storage.prototype, 'setItem');
      page.store.setState({ outcomeApplyErrors: {} });
      expect(
        write.mock.calls.filter(([key]) => key === CAMPAIGN_STORE_PERSIST_NAME),
      ).toEqual([]);
      write.mockRestore();
    });

    /** What the browser held before a page of today's version wrote it. */
    function withoutBase() {
      const stored = copy();
      delete stored.state.hostBase;
      localStorage.setItem(CAMPAIGN_STORE_PERSIST_NAME, JSON.stringify(stored));
    }

    /** A saved campaign on a page that read its row and never connected. */
    async function openUnconnected() {
      const { page: first } = await openFirst(true);
      first.reload();
      withoutBase();
      const next = openDocument();
      expect(await next.saves().loadCampaign(id)).toBe(true);
      return next;
    }

    it.each(['a reload', 'a new connection'])(
      'shows orders at once under an unsaved name after %s, each charged once',
      async (how) => {
        const { page: first } = await openFirst(true);
        answer = busy;
        first.store.setState({
          campaign: { ...first.campaign(), name: 'New Name' },
        });
        let page = first;
        if (how === 'a reload') {
          page = first.reload();
          answer = (_method, send) => send();
          expect(await page.saves().loadCampaign(id)).toBe(true);
        } else first.disconnect();
        expect(page.saves().dirty).toBe(true);
        // The room alone brings the orders: no read or save is answered.
        answer = busy;
        await spendAway(SPENT);
        const order = guestSpends(
          await page.connect(),
          await connect(guest, 'guest'),
        );
        expect([page.campaign().name, page.balance()]).toEqual([
          'New Name',
          START - SPENT,
        ]);
        await order('s2');
        expect(page.balance()).toBe(START - 2 * SPENT);

        // Each order rewrote the row, which the page reads before it saves.
        answer = (_method, send) => send();
        expect(await page.saves().loadCampaign(id)).toBe(true);
        await expectPaid(page, 2 * SPENT, 0);
        const db = getSQLiteService().getDatabase();
        expect(readCampaignJournalState(db, id).balance).toBe(
          START - 2 * SPENT,
        );
      },
    );

    it('shows the order again when the save of an unsaved name fails on a new connection', async () => {
      const { page } = await openFirst(true);
      answer = busy;
      page.store.setState({
        campaign: { ...page.campaign(), name: 'New Name' },
      });
      page.disconnect();
      await spendAway(SPENT);
      await page.connect();
      expect((await page.saves().saveCampaign()).status).toBe('error');
      await settled();
      expect(page.campaign().name).toBe('Never Saved');
      expect(page.balance()).toBe(START - SPENT);
      expect(page.saves().dirty).toBe(false);
      answer = (_method, send) => send();
      expect(await page.saves().loadCampaign(id)).toBe(true);
      await expectPaid(page, SPENT, 0);
    });

    describe.each([
      ['this version', false],
      ['an older one', true],
    ])('that never connected, with a copy of %s', (_version, isOlder) => {
      const reload = (page: Page) => {
        page.reload();
        if (isOlder) withoutBase();
        return openDocument();
      };

      it.each(['still open', 'failed', 'not found'])(
        'keeps a bought unit paid when the room answers with the read %s',
        async (read) => {
          const first = await openUnconnected();
          await (
            await buyThenFailDay(first)
          )();
          const next = reload(first);
          let letThrough = () => {};
          const gate = new Promise<void>((done) => (letThrough = done));
          if (read === 'still open')
            answer = async (_method, send) => {
              await gate;
              return send();
            };
          if (read === 'not found') answer = () => reply(404, {});
          const loading = next.saves().loadCampaign(id);
          if (read !== 'still open') expect(await loading).toBe(false);
          await next.connect();
          expect([next.balance(), next.units()]).toEqual([START - PRICE, 1]);
          letThrough();
          await loading;
          answer = (_method, send) => send();
          await next.saves().loadCampaign(id);
          await settled();
          // Only the row the copy was built on lets the page keep its change.
          // One it was told is gone replaces it, unit and payment alike.
          const isReplaced = read === 'not found';
          expect(next.saves().dirty).toBe(!isReplaced);
          await expectPaid(next, 0, isReplaced ? 0 : 1);
        },
      );

      it('takes a newer row and the order in it where the host changed nothing', async () => {
        const next = reload(await openUnconnected());
        await spendAway(SPENT);
        answer = busy;
        await next.connect();
        // Only the copy that says what it was built on needs no row for this.
        expect(next.balance()).toBe(isOlder ? START : START - SPENT);
        answer = (_method, send) => send();
        expect(await next.saves().loadCampaign(id)).toBe(true);
        await settled();
        expect(next.balance()).toBe(START - SPENT);
        expect(next.saves().dirty).toBe(false);
        await expectPaid(next, SPENT, 0);
      });
    });

    it('keeps a unit paid that was bought before the first save and connection', async () => {
      answer = busy;
      const first = openDocument();
      await first.saves().loadCampaign(id);
      await (
        await buyThenFailDay(first)
      )();
      const next = first.reload();
      await next.connect();
      expect([next.balance(), next.units()]).toEqual([START - PRICE, 1]);
      answer = (_method, send) => send();
      await expectPaid(next, 0, 1);
    });

    it.each([
      ['no base', undefined],
      ['an unreadable base', { matchId: MATCH, builtOn: null }],
    ])('opens a copy with %s as before', async (_name, hostBase) => {
      await openFirst(false);
      const stored = copy();
      stored.state.hostBase = hostBase;
      localStorage.setItem(CAMPAIGN_STORE_PERSIST_NAME, JSON.stringify(stored));
      const next = openDocument();
      await spendAway(SPENT);
      await next.connect();
      expect(next.balance()).toBe(START - SPENT);
    });

    describe('with an order the room answered after the page heard it last', () => {
      /** Reads the row and connects, in the given order. */
      async function openAgain(page: Page, isRoomFirst: boolean) {
        const next = page.reload();
        if (isRoomFirst) await next.connect();
        await next.saves().loadCampaign(id);
        await settled();
        if (!isRoomFirst) await next.connect();
        return next;
      }

      const EDIT = 7;
      /** The host pays for something else, which no save has carried yet. */
      const editMoney = ({ store, campaign }: Page) =>
        store.setState({
          campaign: {
            ...campaign(),
            name: 'Renamed',
            finances: {
              ...campaign().finances,
              balance: new Money(campaign().finances.balance.amount - EDIT),
            },
          },
        });

      it.each([true, false])(
        'keeps the order the first save brought back over a reload (room first: %s)',
        async (isRoomFirst) => {
          const { page: first } = await openFirst(false);
          await (
            await buyThenFailDay(first)
          )();
          first.mute();
          await spendAway(SPENT);
          answer = (_method, send) => send();
          sent.length = 0;
          expect((await first.saves().saveCampaign()).status).toBe('saved');
          // It named only the log it had heard, and the server added the rest.
          expect(sent).toEqual([[0, START - PRICE]]);
          expect(first.balance()).toBe(START - PRICE - SPENT);
          const next = await openAgain(first, isRoomFirst);
          expect(next.saves().dirty).toBe(false);
          await expectPaid(next, SPENT, 1);
        },
      );

      it.each([true, false])(
        'keeps that order and an edit made during the save (room first: %s)',
        async (isRoomFirst) => {
          const { page: first } = await openFirst(false);
          await (
            await buyThenFailDay(first)
          )();
          first.mute();
          await spendAway(SPENT);
          let letThrough = () => {};
          const gate = new Promise<void>((done) => (letThrough = done));
          answer = async (_method, send) => {
            const response = await send();
            await gate;
            return response;
          };
          const saving = first.saves().saveCampaign();
          await waitFor(() => expect(readCampaign(id).kind).toBe('ok'));
          editMoney(first);
          letThrough();
          expect((await saving).status).toBe('saved');
          expect(first.saves().dirty).toBe(true);
          expect(first.balance()).toBe(START - PRICE - SPENT - EDIT);
          answer = (_method, send) => send();
          const next = await openAgain(first, isRoomFirst);
          expect(next.campaign().name).toBe('Renamed');
          expect(next.saves().dirty).toBe(true);
          await expectPaid(next, SPENT + EDIT, 1);
        },
      );

      describe('and a day a host page of an older version ordered', () => {
        /** A day waits for every player, and one who just joined has it all. */
        const guestCatchesUp = () => connect(guest, 'guest');

        /**
         * Until 2.2.0 the host's page sent the day as an order of its own, and
         * the server still takes it: the date moves, and its work is owed.
         */
        async function advanceOnOlderPage(from = '3025-01-02') {
          await guestCatchesUp();
          const older = await connect(gm, 'host');
          const intentId = `host-advance-day-${id}-${from}T00:00:00.000Z`;
          older.inbound({
            kind: 'CampaignHostIntent',
            matchId: MATCH,
            ts: new Date().toISOString(),
            playerId: gm.playerId,
            intent: {
              kind: 'AdvanceDay',
              campaignId: id,
              intentId,
              payload: { days: 1 },
            },
          });
          await settled();
          expect(older.sent).toContainEqual(
            expect.objectContaining({ kind: 'IntentAck', intentId }),
          );
          older.close();
        }

        const shown = (page: Page) => ({
          page: {
            date: page.campaign().currentDate.toISOString(),
            owed: page.campaign().owedDayWork,
            balance: page.balance(),
          },
          row: {
            date: row().body.currentDate,
            owed: row().body.owedDayWork,
            balance: row().body.finances.balance,
          },
          room: {
            day: session().getState().day,
            balance: session().getState().balance,
          },
        });
        /** Page, row and room on `date` of January, owing the work of `owed`. */
        const onDay = (date: number, owed: number[], balance: number) => {
          const iso = (day: number) => `3025-01-0${day}T00:00:00.000Z`;
          const day = {
            date: iso(date),
            owed: owed.length ? owed.map(iso) : undefined,
            balance,
          };
          return { page: day, row: day, room: { day: date - 1, balance } };
        };

        /** The first save, answered after `during` ran on the page. */
        async function saveFirst(
          page: Page,
          during?: (page: Page) => void | Promise<void>,
        ) {
          let letThrough = () => {};
          const gate = new Promise<void>((done) => (letThrough = done));
          answer = async (method, send) => {
            const response = await send();
            if (method === 'PUT') await gate;
            return response;
          };
          const saving = page.saves().saveCampaign();
          await waitFor(() => expect(readCampaign(id).kind).toBe('ok'));
          await during?.(page);
          letThrough();
          expect((await saving).status).toBe('saved');
          answer = (_method, send) => send();
        }

        /** A silent page. The room has a day, or more, and maybe an order. */
        async function openSilent(isSpent: boolean, days = 1) {
          const { page } = await openFirst(false);
          page.mute();
          for (let day = 0; day < days; day += 1)
            await advanceOnOlderPage(`3025-01-0${2 + day}`);
          if (isSpent) await spendAway(SPENT);
          return page;
        }

        async function saveNext(page: Page) {
          expect((await page.saves().saveCampaign()).status).toBe('saved');
          await settled();
          return shown(page);
        }

        const rename = ({ store, campaign }: Page) =>
          store.setState({ campaign: { ...campaign(), name: 'Renamed' } });

        it.each([true, false])(
          'takes the day where the host changed nothing during the save (guest order: %s)',
          async (isSpent) => {
            const page = await openSilent(isSpent);
            await saveFirst(page);
            const all = onDay(3, [2], isSpent ? START - SPENT : START);
            expect(shown(page)).toEqual(all);
            expect(await saveNext(page)).toEqual(all);
            expect(shown(await openAgain(page, false))).toEqual(all);
          },
        );

        describe.each([
          ['money, with a guest order', editMoney, SPENT, EDIT],
          ['money', editMoney, 0, EDIT],
          ['the name', rename, 0, 0],
        ])(
          'under an edit of %s made during the save',
          (_edit, edit, ...sums) => {
            it.each([
              ['goes on', undefined],
              ['is reloaded and hears the room first', true],
              ['is reloaded and reads the row first', false],
            ])('takes the day, and the page %s', async (_name, isRoomFirst) => {
              const [spent, paid] = sums;
              const first = await openSilent(spent > 0);
              await saveFirst(first, edit);
              const saved = shown(first);
              const { dirty, baseVersion } = first.saves();
              const next =
                isRoomFirst === undefined
                  ? first
                  : await openAgain(first, isRoomFirst);
              const nextSave = await saveNext(next);
              const reopened = shown(await openAgain(next, false));
              const all = onDay(3, [2], START - spent - paid);
              // The first save stored the day. No later one may take it back.
              expect({ saved, nextSave, reopened }).toEqual({
                saved: { ...onDay(3, [2], START - spent), page: all.page },
                nextSave: all,
                reopened: all,
              });
              expect(next.campaign().name).toBe('Renamed');
              // The edit still waits for its own save, on the version that came.
              expect({ dirty, baseVersion }).toEqual({
                dirty: true,
                baseVersion: 1,
              });
            });
          },
        );

        it('takes the day under a change of the roster alone', async () => {
          const page = await openSilent(false);
          await saveFirst(page, ({ roster }) => {
            roster.setState({ missionCount: 1 });
          });
          expect(page.saves().dirty).toBe(true);
          expect(shown(page)).toEqual(onDay(3, [2], START));
          expect(await saveNext(page)).toEqual(onDay(3, [2], START));
          expect(row().body.rosterProjection?.missionCount).toBe(1);
        });

        it('takes the day under a unit bought during the save, paid once', async () => {
          const page = await openSilent(true);
          let buying: ReturnType<Page['buy']> | undefined;
          await saveFirst(page, () => {
            buying = page.buy();
          });
          expect((await buying)?.applied).toBe(true);
          await settled();
          const all = onDay(3, [2], START - PRICE - SPENT);
          expect(shown(page)).toEqual(all);
          expect(shown(await openAgain(page, true))).toEqual(all);
          expect(page.units()).toBe(1);
        });

        it.each([
          ['one the room has not', 0, onDay(3, [], START - SPENT)],
          ['the same day, whose work it did', 1, onDay(3, [], START - SPENT)],
          ['the first of two', 2, onDay(4, [3], START - SPENT)],
        ])(
          'does not repeat a day the host ran during the save: %s',
          async (_name, days, all) => {
            const page = await openSilent(true, days);
            let running: Promise<unknown> | undefined;
            await saveFirst(page, async () => {
              await guestCatchesUp();
              running = Promise.resolve(page.store.getState().advanceDay());
              await waitFor(() =>
                expect(page.campaign().currentDate.toISOString()).toBe(
                  '3025-01-03T00:00:00.000Z',
                ),
              );
            });
            expect(await running).not.toBeNull();
            await settled();
            expect(shown(page)).toEqual(all);
            expect(shown(await openAgain(page, true))).toEqual(all);
          },
        );

        it.each([true, false])(
          'takes a day once that the page also heard during the save (edited before it: %s)',
          async (isEditFirst) => {
            const { page } = await openFirst(false);
            let letThrough = () => {};
            const gate = new Promise<void>((done) => (letThrough = done));
            answer = async (_method, send) => {
              await gate;
              return send();
            };
            const saving = page.saves().saveCampaign();
            await settled();
            if (isEditFirst) editMoney(page);
            await advanceOnOlderPage();
            if (!isEditFirst) editMoney(page);
            letThrough();
            expect((await saving).status).toBe('saved');
            answer = (_method, send) => send();
            const all = onDay(3, [2], START - EDIT);
            expect(shown(page).page).toEqual(all.page);
            await saveNext(page);
            expect(await saveNext(page)).toEqual(all);
            expect(shown(await openAgain(page, true))).toEqual(all);
          },
        );

        /** Every page and copy agrees, now and after the next save. */
        async function expectSettled(page: Page, all: object, name: string) {
          await guestCatchesUp();
          expect(await saveNext(page)).toEqual(all);
          const next = await openAgain(page, false);
          expect(shown(next)).toEqual(all);
          expect(next.campaign().name).toBe(name);
        }

        /** The host's day, which waits for the guest and is refused. */
        async function refuseDay(
          page: Page,
          during?: (page: Page) => void | Promise<void>,
        ) {
          let letThrough = () => {};
          const gate = new Promise<void>((done) => (letThrough = done));
          const refused: number[] = [];
          answer = async (method, send) => {
            const response = await send();
            if (method === 'PUT' && !response.ok) {
              refused.push(response.status);
              await gate;
            }
            return response;
          };
          const running = Promise.resolve(page.store.getState().advanceDay());
          await waitFor(() => expect(refused).toEqual([403]));
          await during?.(page);
          letThrough();
          expect(await running).toBeNull();
          await settled();
          expect(refused).toEqual([403]);
          answer = (_method, send) => send();
        }

        const edits = [
          ['nothing', undefined, 0, 'Never Saved'],
          ['the name', rename, 0, 'Renamed'],
          ['money', editMoney, EDIT, 'Renamed'],
        ] as const;

        it.each(
          edits.flatMap((edit) =>
            [true, false].map((isSpent) => [...edit, isSpent] as const),
          ),
        )(
          'takes a refused day back that was run during the save, and not an edit of %s',
          async (_name, edit, paid, name, isSpent) => {
            const page = await openSilent(isSpent, 0);
            const spent = isSpent ? SPENT : 0;
            let running: Promise<unknown> | undefined;
            await saveFirst(page, async () => {
              running = Promise.resolve(page.store.getState().advanceDay());
              await waitFor(() =>
                expect(page.campaign().currentDate.getUTCDate()).toBe(3),
              );
              edit?.(page);
            });
            expect(await running).toBeNull();
            await settled();
            const all = onDay(2, [], START - spent - paid);
            const stored = onDay(2, [], START - spent);
            expect(shown(page)).toEqual({ ...stored, page: all.page });
            expect(page.saves().dirty).toBe(edit !== undefined);
            await expectSettled(page, all, name);
          },
        );

        it.each(edits)(
          'takes a refused day back on a saved campaign, and not an edit of %s',
          async (_name, edit, paid, name) => {
            const { page } = await openFirst(true);
            await refuseDay(page, edit);
            const all = onDay(2, [], START - paid);
            expect(shown(page).page).toEqual(all.page);
            expect(page.saves().dirty).toBe(edit !== undefined);
            await expectSettled(page, all, name);
          },
        );

        it('saves an edit made on a refused day without that day', async () => {
          const { page } = await openFirst(true);
          let saving: ReturnType<typeof saveNext> | undefined;
          await refuseDay(page, () => {
            rename(page);
            saving = saveNext(page);
          });
          const all = onDay(2, [], START);
          expect(await saving).toEqual(all);
          await expectSettled(page, all, 'Renamed');
        });

        it('refunds a unit bought on a refused day', async () => {
          const page = await openSilent(true, 0);
          let running: Promise<unknown> | undefined;
          let buying: ReturnType<Page['buy']> | undefined;
          await saveFirst(page, async () => {
            running = Promise.resolve(page.store.getState().advanceDay());
            await waitFor(() =>
              expect(page.campaign().currentDate.getUTCDate()).toBe(3),
            );
            buying = page.buy();
          });
          expect(await running).toBeNull();
          expect((await buying)?.applied).toBe(false);
          await settled();
          expect(page.units()).toBe(0);
          await expectSettled(page, onDay(2, [], START - SPENT), 'Never Saved');
        });

        it.each(
          [true, false].flatMap((costs) =>
            [true, false].flatMap((isReopened) =>
              [undefined, rename].map(
                (edit) => [costs, isReopened, edit] as const,
              ),
            ),
          ),
        )(
          'leaves a copy with an order alone that was read before the refusal (day costs: %s, opened again: %s, edit: %p)',
          async (costs, isReopened, edit) => {
            const { page } = await openFirst(true);
            if (costs) page.bill();
            await refuseDay(page, async () => {
              page.mute();
              await spendAway(SPENT);
              await settled();
              if (isReopened) page.store.setState({ campaign: null } as never);
              await page.saves().loadCampaign(id);
              expect(page.balance()).toBe(START - SPENT);
              edit?.(page);
            });
            const all = onDay(2, [], START - SPENT);
            expect(shown(page)).toEqual(all);
            expect(page.saves().dirty).toBe(edit !== undefined);
            await expectSettled(page, all, edit ? 'Renamed' : 'Never Saved');
          },
        );

        it('keeps an order heard before the refusal of the day', async () => {
          const { page } = await openFirst(true);
          await refuseDay(page, async () => {
            await spendAway(SPENT);
            await settled();
            expect(page.balance()).toBe(START - SPENT);
          });
          const all = onDay(2, [], START - SPENT);
          expect(shown(page)).toEqual(all);
          await expectSettled(page, all, 'Never Saved');
        });

        describe('that costs money', () => {
          /** An edit of the money can hold a part of the day, so it goes too. */
          it.each([
            ['nothing', undefined, 'Never Saved'],
            ['the name', rename, 'Renamed'],
            ['money', editMoney, 'Never Saved'],
          ] as const)(
            'gives it back with an order the save added, under an edit of %s',
            async (_name, edit, name) => {
              const page = await openSilent(true, 0);
              page.bill();
              let running: Promise<unknown> | undefined;
              await saveFirst(page, async () => {
                running = Promise.resolve(page.store.getState().advanceDay());
                await waitFor(() => expect(page.balance()).toBe(START - BILL));
                edit?.(page);
              });
              expect(await running).toBeNull();
              await settled();
              const all = onDay(2, [], START - SPENT);
              expect(shown(page)).toEqual(all);
              expect(page.campaign().name).toBe(name);
              await expectSettled(page, all, name);
            },
          );

          it('does not call an edit saved that went with it', async () => {
            const { page } = await openFirst(true);
            page.bill();
            let saving: ReturnType<ReturnType<Page['saves']>['saveCampaign']>;
            await refuseDay(page, () => {
              editMoney(page);
              saving = page.saves().saveCampaign();
            });
            expect((await saving!).status).toBe('error');
            const all = onDay(2, [], START);
            expect(shown(page)).toEqual(all);
            await expectSettled(page, all, 'Never Saved');
          });

          it('refunds a unit bought on it, once', async () => {
            const { page } = await openFirst(true);
            page.bill();
            let buying: ReturnType<Page['buy']> | undefined;
            await refuseDay(page, () => {
              buying = page.buy();
            });
            expect((await buying)?.applied).toBe(false);
            await settled();
            const all = onDay(2, [], START);
            expect(shown(page)).toEqual(all);
            expect(page.units()).toBe(0);
            await expectSettled(page, all, 'Never Saved');
          });
        });

        const order = (amount: number, intentId: string) => async () => {
          const again = await getCampaignHostRegistry().getOrCreate(MATCH);
          expect(
            await again!.host.applyHostIntent({
              kind: 'SpendFunds',
              campaignId: id,
              intentId,
              payload: { amount, reason: 'Ammo' },
            }),
          ).toMatchObject({ ok: true });
        };
        const later = order(2 * SPENT, 'later');
        const day = (date: number) => () =>
          advanceOnOlderPage(`3025-01-0${date}`);
        it.each(
          (
            [
              ['an order, then an order', later, onDay(2, [], START)],
              ['an order, then a day', day(2), onDay(3, [2], START)],
              ['a day, then an order', later, onDay(3, [2], START)],
              ['a day, then a day', day(3), onDay(4, [2, 3], START)],
            ] as const
          ).flatMap((room) =>
            (['no edit', 'before', 'after'] as const).map(
              (when) => [...room, when] as const,
            ),
          ),
        )(
          'takes what the page missed of %s, of which it heard the first',
          async (name, missed, { page: { date, owed } }, when) => {
            const { page } = await openFirst(false);
            let letThrough = () => {};
            const gate = new Promise<void>((done) => (letThrough = done));
            answer = async (_method, send) => {
              await gate;
              return send();
            };
            const saving = page.saves().saveCampaign();
            await settled();
            if (when === 'before') editMoney(page);
            const isOrder = name.startsWith('an order');
            await (isOrder ? order(SPENT, 'heard') : day(2))();
            await settled();
            page.mute();
            await missed();
            if (when === 'after') editMoney(page);
            letThrough();
            expect((await saving).status).toBe('saved');
            answer = (_method, send) => send();
            await settled();
            const balance =
              START -
              (isOrder ? SPENT : 0) -
              (missed === later ? 2 * SPENT : 0) -
              (when === 'no edit' ? 0 : EDIT);
            expect(shown(page).page).toEqual({ date, owed, balance });
            const all = {
              page: { date, owed, balance },
              row: { date, owed, balance },
              room: { day: Number(date.slice(8, 10)) - 1, balance },
            };
            await expectSettled(
              page,
              all,
              when === 'no edit' ? 'Never Saved' : 'Renamed',
            );
          },
        );

        it('keeps an order it heard when the first save lands beside the log', async () => {
          const { page } = await openFirst(false);
          let letThrough = () => {};
          const gate = new Promise<void>((done) => (letThrough = done));
          answer = async (_method, send) => {
            await gate;
            return send();
          };
          const saving = page.saves().saveCampaign();
          await settled();
          await spendAway(SPENT);
          await settled();
          page.mute();
          const db = getSQLiteService().getDatabase();
          db.exec('DROP TRIGGER event_journal_events_no_update');
          db.prepare(
            "UPDATE event_journal_events SET payload_json = replace(payload_json, '5000000', '5000001') WHERE stream_id = ?",
          ).run(id);
          letThrough();
          expect((await saving).status).toBe('saved');
          await settled();
          expect(row().body.finances.balance).toBe(START);
          expect(page.balance()).toBe(START - SPENT);
        });

        it('charges an order once that came after the save and before its answer', async () => {
          const { page } = await openFirst(false);
          await saveFirst(page, async () => {
            await settled();
            await spendAway(SPENT);
            await settled();
            expect(page.balance()).toBe(START - SPENT);
          });
          await settled();
          const all = onDay(2, [], START - SPENT);
          expect(shown(page)).toEqual(all);
          await expectSettled(page, all, 'Never Saved');
        });

        it('does the work of that day once, and the next day is the next', async () => {
          const page = await openSilent(false);
          await saveFirst(page, rename);
          expect(await page.store.getState().advanceDay()).not.toBeNull();
          await settled();
          expect(shown(page)).toEqual(onDay(3, [], START));
          await guestCatchesUp();
          expect(await page.store.getState().advanceDay()).not.toBeNull();
          await settled();
          expect(shown(page)).toEqual(onDay(4, [], START));
        });
      });

      it('charges an order once that the page heard while its first save was on its way', async () => {
        const { page: first, spend } = await openFirst(false);
        let letThrough = () => {};
        const gate = new Promise<void>((done) => (letThrough = done));
        answer = async (_method, send) => {
          await gate;
          return send();
        };
        const saving = first.saves().saveCampaign();
        await settled();
        await spend();
        expect(first.balance()).toBe(START - SPENT);
        letThrough();
        expect((await saving).status).toBe('saved');
        await settled();
        expect(first.balance()).toBe(START - SPENT);
        answer = (_method, send) => send();
        const next = await openAgain(first, true);
        await expectPaid(next, SPENT, 0);
      });

      it.each([true, false])(
        'does not take a save without an answer for saved (room first: %s)',
        async (isRoomFirst) => {
          const { page: first } = await openFirst(false);
          await (
            await buyThenFailDay(first)
          )();
          first.mute();
          // The server stores it, and the answer is lost.
          answer = async (_method, send) => {
            await send();
            return busy();
          };
          expect((await first.saves().saveCampaign()).status).toBe('error');
          expect(row().body.finances.balance).toBe(START - PRICE);
          expect(copy().state.hostBase.builtOn.balance).toBe(START);
          await spendAway(SPENT);
          answer = (_method, send) => send();
          await expectPaid(await openAgain(first, isRoomFirst), SPENT, 1);
        },
      );

      it.each([true, false])(
        'shows later orders at once after a purchase saved while the room was silent (read fails: %s)',
        async (isFailing) => {
          const { page: first } = await openFirst(true);
          first.mute();
          expect((await first.buy()).applied).toBe(true);
          await settled();
          expect(copy().state.hostBase.builtOn.balance).toBe(START - PRICE);
          const next = first.reload();
          if (isFailing) {
            answer = busy;
            expect(await next.saves().loadCampaign(id)).toBe(false);
          }
          await spendAway(SPENT);
          const order = guestSpends(
            await next.connect(),
            await connect(guest, 'guest'),
          );
          expect(next.balance()).toBe(START - PRICE - SPENT);
          await order('s2');
          expect(next.balance()).toBe(START - PRICE - 2 * SPENT);
          answer = (_method, send) => send();
          await order('s3');
          await next.saves().loadCampaign(id);
          await expectPaid(next, 3 * SPENT, 1);
        },
      );

      it('reads the row again by itself where a copy without a base waits for it', async () => {
        const { page: first } = await openFirst(true);
        first.reload();
        withoutBase();
        const next = openDocument();
        answer = busy;
        expect(await next.saves().loadCampaign(id)).toBe(false);
        await spendAway(SPENT);
        const order = guestSpends(
          await next.connect(),
          await connect(guest, 'guest'),
        );
        expect(next.balance()).toBe(START);
        answer = (_method, send) => send();
        await order('s2');
        await waitFor(() => expect(next.balance()).toBe(START - 2 * SPENT));
        await expectPaid(next, 2 * SPENT, 0);
      });
    });

    /** A row saved before campaigns had a log, on a page that read it. */
    async function openOldRow() {
      answer = busy;
      const first = openDocument();
      await first.saves().loadCampaign(id);
      await first.saves().saveCampaign();
      const [, init] = jest
        .mocked(fetch)
        .mock.calls.find(([, options]) => options?.method === 'PUT')!;
      const { envelope } = JSON.parse(String(init!.body));
      expect(saveCampaign(envelope, 0).kind).toBe('ok');
      answer = (_method, send) => send();
      const page = first.reload();
      expect(await page.saves().loadCampaign(id)).toBe(true);
      await settled();
      return page;
    }

    /** The page has the row that the order rewrote, and nothing on its way. */
    const caughtUpPage = (page: Page) =>
      waitFor(() => {
        expect(page.saves().baseVersion).toBe(row().version);
        expect(page.saves().saveState).not.toBe('saving');
      });

    describe('whose saved row gets its log when the room reopens', () => {
      it.each([
        ['read', 'before'],
        ['read', 'after'],
        ['save', 'before'],
        ['save', 'after'],
      ])(
        'goes on with the room when a %s from before arrives %s the page connects',
        async (what, arrives) => {
          const opened = await openOldRow();
          const page = what === 'read' ? opened.reload() : opened;
          let letThrough = () => {};
          const gate = new Promise<void>((done) => (letThrough = done));
          const answers: Response[] = [];
          answer = async (_method, send) => {
            const answered = await send();
            answers.push(answered);
            await gate;
            return answered;
          };
          if (arrives === 'before') letThrough();
          const asked =
            what === 'read'
              ? page.saves().loadCampaign(id)
              : page.saves().saveCampaign();
          await settled();
          expect(readCampaignMigrationMarker(id).kind).toBe('not_found');
          const wire = await page.connect();
          const player = await connect(guest, 'guest');
          expect(readCampaignMigrationMarker(id).kind).toBe('ok');
          letThrough();
          await asked;
          await settled();
          expect(answers).toHaveLength(1);
          const { headers } = answers[0];
          expect(headers.get(APART_FROM_LOG_HEADER)).toBeNull();
          expect(headers.get(NO_SHARED_LOG_HEADER)).toBe(
            what === 'read' ? '1' : null,
          );

          // The room alone brings the order: no request is answered meanwhile.
          let answerAgain = () => {};
          const quiet = new Promise<void>((done) => (answerAgain = done));
          answer = async (_method, send) => {
            await quiet;
            return send();
          };
          await guestSpends(wire, player)();
          expect(page.balance()).toBe(START - SPENT);
          answerAgain();
          await caughtUpPage(page);
          await expectPaid(page, SPENT, 0);
          sent.length = 0;
          expect(await page.buy()).toEqual({ applied: true });
          expect(sent[0][0]).toBeGreaterThan(0);
          await expectPaid(page, SPENT, 1);
          expect([wire.closes, player.closes]).toEqual([[], []]);
        },
      );
    });

    // Only a room without a log can still hold the money from before a save
    // of the host. Both ways to open an old session give the campaign one.
    it.each(['was never saved', 'has a row from before campaigns had a log'])(
      'keeps what the host paid after an order when the campaign %s',
      async (how) => {
        const page =
          how === 'was never saved'
            ? (await openFirst(true)).page
            : await openOldRow();
        const spends = async (on: Page) => {
          on.disconnect();
          const wire = await on.connect();
          const player = await connect(guest, 'guest');
          await guestSpends(wire, player)(`s${sent.length}`);
          await caughtUpPage(on);
        };
        const pays = async (on: Page) => {
          const { finances } = on.campaign();
          const balance = new Money(finances.balance.amount - SPENT);
          on.store.setState({
            campaign: { ...on.campaign(), finances: { ...finances, balance } },
          });
          expect((await on.saves().saveCampaign()).status).toBe('saved');
          await settled();
        };
        await spends(page);
        await pays(page);
        expect([row().body.finances.balance, page.balance()]).toEqual([
          START - 2 * SPENT,
          START - 2 * SPENT,
        ]);

        const next = page.reload();
        await next.saves().loadCampaign(id);
        // The server forgets the room too, and opens it from what is stored.
        _resetCampaignHostRegistry();
        await spends(next);
        await pays(next);
        await expectPaid(next, 4 * SPENT, 0);
      },
    );

    describe('whose first save cannot join the log', () => {
      const PAUSED = {
        code: 'MATCH_QUARANTINED',
        reason: expect.stringContaining('missing earlier orders'),
      };
      const inLog = () =>
        readCampaignJournalState(getSQLiteService().getDatabase(), id).balance;
      const events = () =>
        getSQLiteService()
          .getDatabase()
          .prepare(
            'SELECT * FROM event_journal_events WHERE stream_id = ? ORDER BY stream_revision',
          )
          .all(id);

      /** An older page took an order; this one buys before it connects. */
      async function fromOlderCopy() {
        const { page: first, spend } = await openFirst(false);
        await spend();
        first.reload().close();
        withoutBase();
        answer = busy;
        const page = openDocument();
        await page.saves().loadCampaign(id);
        await (
          await buyThenFailDay(page, START - SPENT)
        )();
        return { page: page.reload(), paid: START - SPENT - PRICE };
      }

      /** The server went back to a copy from before an order this page has. */
      async function afterRestore() {
        const { page: first, spend } = await openFirst(false);
        const backup = `${getSQLiteService().getConfig().path}.backup`;
        getSQLiteService().getDatabase().prepare('VACUUM INTO ?').run(backup);
        const failDay = await buyThenFailDay(first);
        await spend();
        await failDay();
        const page = first.reload();
        _resetCampaignHostRegistry();
        resetSQLiteService();
        getSQLiteService({ path: backup }).initialize();
        await spendAway(3 * SPENT);
        return { page, paid: START - PRICE };
      }

      /** A change of money the host makes on the page. */
      const spendHere = (page: Page, amount: number) => {
        const { finances, ...rest } = page.campaign();
        page.store.setState({
          campaign: {
            ...rest,
            finances: {
              ...finances,
              balance: new Money(finances.balance.amount - amount),
            },
          },
        });
      };

      /** Frames that wait on the way to the page. */
      function slowLine() {
        const waiting: (() => void)[] = [];
        let isSlow = false;
        return {
          slow: () => (isSlow = true),
          arrive: () => waiting.splice(0).forEach((frame) => frame()),
          through:
            (hear: (message: IServerMessage) => void) =>
            (message: IServerMessage) => {
              if (isSlow) waiting.push(() => hear(message));
              else hear(message);
            },
        };
      }

      const starts = [
        ['an older copy', fromOlderCopy],
        ['a restored server', afterRestore],
      ] as const;
      const ways = [
        'the answer first',
        'the end of the room first',
        'an older order after the answer',
        'its answer lost',
        'its answer lost and the row read instead',
      ] as const;

      describe.each(starts)('from %s', (_start, begin) => {
        it.each(ways)(
          'stays paid through the second save, with %s',
          async (way) => {
            const { page, paid } = await begin();
            const line = slowLine();
            const wire = await page.connect(line.through);
            const player = await connect(guest, 'guest');
            expect([page.balance(), page.units()]).toEqual([paid, 1]);
            if (way !== 'the end of the room first') line.slow();
            if (way === 'an older order after the answer')
              await guestSpends(wire, player)('late');
            const before = events();
            const shared = inLog();

            let lost = 0;
            answer = async (method, send) => {
              const answered = await send();
              if (!way.startsWith('its answer lost') || method !== 'PUT')
                return answered;
              lost += 1;
              if (lost > 1) return answered;
              if (way.endsWith('instead')) throw new TypeError('lost');
              return busy();
            };
            sent.length = 0;
            const { status } = await page.saves().saveCampaign();
            await settled();
            if (status !== 'saved')
              expect((await page.saves().saveCampaign()).status).toBe('saved');
            expect(sent[0]).toEqual([undefined, paid]);
            line.arrive();
            await settled();
            expect([page.balance(), page.units()]).toEqual([paid, 1]);
            expect(row().body.finances.balance).toBe(paid);

            for (let count = 0; count < 2; count += 1) {
              expect((await page.saves().saveCampaign()).status).toBe('saved');
              await settled();
              expect([page.balance(), page.units()]).toEqual([paid, 1]);
              expect(row().body.finances.balance).toBe(paid);
              expect(row().body.rosterProjection?.units).toHaveLength(1);
            }
            expect(page.saves().dirty).toBe(false);
            // Both histories stay as they were, and nothing says they are one.
            expect(events()).toEqual(before);
            expect(inLog()).toBe(shared);
            expect(readCampaignMigrationMarker(id).kind).toBe('not_found');
            // Everybody in the room is told, and no one can go on in it.
            for (const socket of [wire, player]) {
              expect(socket.closes).toHaveLength(1);
              expect(socket.sent).toContainEqual(
                expect.objectContaining({ kind: 'Error', ...PAUSED }),
              );
            }
            expect(getCampaignHostRegistry().liveEntryFor(id)).toBeNull();
          },
        );

        it('opens the room no more, also after a restart, and does not end it', async () => {
          const { page, paid } = await begin();
          await page.connect();
          answer = (_method, send) => send();
          expect((await page.saves().saveCampaign()).status).toBe('saved');
          for (let count = 0; count < 2; count += 1) {
            const next = page.reload();
            expect(await next.saves().loadCampaign(id)).toBe(true);
            const again = await next.connect();
            expect(again.sent).toContainEqual(
              expect.objectContaining({ kind: 'Error', ...PAUSED }),
            );
            expect((await next.saves().saveCampaign()).status).toBe('saved');
            expect([next.balance(), row().body.finances.balance]).toEqual([
              paid,
              paid,
            ]);
            _resetCampaignHostRegistry();
          }
          expect(await getCampaignHostRegistry().hasEnded(MATCH)).toBe(false);
        });

        it('keeps what the host changes during and after the first save', async () => {
          const { page, paid } = await begin();
          await page.connect();
          let isFirst = true;
          answer = async (method, send) => {
            const answered = await send();
            if (method === 'PUT' && isFirst) {
              isFirst = false;
              spendHere(page, 7);
            }
            return answered;
          };
          expect((await page.saves().saveCampaign()).status).toBe('saved');
          await settled();
          expect(page.balance()).toBe(paid - 7);
          expect(page.saves().dirty).toBe(true);
          expect((await page.saves().saveCampaign()).status).toBe('saved');
          spendHere(page, 5);
          expect((await page.saves().saveCampaign()).status).toBe('saved');
          expect([page.balance(), row().body.finances.balance]).toEqual([
            paid - 12,
            paid - 12,
          ]);
          expect(page.saves().dirty).toBe(false);
        });
      });

      it.each([false, true])(
        'charges once when the first save is stored but fails for the page (changed since: %s)',
        async (isChanged) => {
          const { page, paid } = await fromOlderCopy();
          await page.connect();
          let isDown = true;
          answer = async (_method, send) => {
            const answered = await send();
            return isDown ? busy() : answered;
          };
          expect((await page.saves().saveCampaign()).status).toBe('error');
          expect(row().body.finances.balance).toBe(paid);
          expect(page.balance()).toBe(paid);
          if (isChanged) spendHere(page, 7);
          isDown = false;
          for (let count = 0; count < 3; count += 1) {
            // As on every shared campaign, a change made since is refused whole
            // by the row it did not know, and the player is told.
            expect((await page.saves().saveCampaign()).status).toBe(
              isChanged && count === 0 ? 'conflict' : 'saved',
            );
            await settled();
            expect([page.balance(), page.units()]).toEqual([paid, 1]);
            expect(row().body.finances.balance).toBe(paid);
          }
        },
      );

      it('tells the page of the log when the same first save is sent again', async () => {
        const { page, paid } = await fromOlderCopy();
        await page.connect();
        answer = (_method, send) => send();
        expect((await page.saves().saveCampaign()).status).toBe('saved');
        const [url, init] = jest
          .mocked(fetch)
          .mock.calls.findLast(
            ([, options]) =>
              options?.method === 'PUT' &&
              JSON.parse(String(options.body)).baseVersion === 0,
          )!;
        const other = new Headers(init!.headers);
        other.set(CAMPAIGN_WRITE_ID_HEADER, crypto.randomUUID());
        for (const [headers, status] of [
          [init!.headers, 200],
          [other, 409],
        ] as const) {
          const again = await route(url, { ...init, headers });
          expect(again.status).toBe(status);
          expect(again.headers.get(APART_FROM_LOG_HEADER)).toBe('1');
        }
        expect(row()).toMatchObject({
          version: 1,
          body: { finances: { balance: paid } },
        });
      });

      it('leaves a room open whose first save joined, also after a stale one', async () => {
        const { page: first } = await openFirst(false);
        await (
          await buyThenFailDay(first)
        )();
        const page = first.reload();
        const wire = await page.connect();
        const player = await connect(guest, 'guest');
        answer = (_method, send) => send();
        expect((await page.saves().saveCampaign()).status).toBe('saved');
        await settled();
        expect(readCampaignMigrationMarker(id)).toMatchObject({
          marker: { state: 'journal' },
        });
        // The same first save under another id: an ordinary stale save.
        const [url, init] = jest
          .mocked(fetch)
          .mock.calls.find(
            ([, options]) =>
              options?.method === 'PUT' &&
              String(options.body).includes(String(START - PRICE)),
          )!;
        const headers = new Headers(init!.headers);
        headers.set(CAMPAIGN_WRITE_ID_HEADER, crypto.randomUUID());
        const stale = await route(url, { ...init, headers });
        expect(stale.status).toBe(409);
        expect(await stale.json()).toMatchObject({
          kind: 'conflict',
          current: { body: { finances: { balance: START - PRICE } } },
        });
        expect(stale.headers.get(APART_FROM_LOG_HEADER)).toBeNull();
        await guestSpends(wire, player)();
        // The order also rewrote the row, which the page then reads.
        await waitFor(() => {
          expect(page.balance()).toBe(START - PRICE - SPENT);
          expect(page.saves().baseVersion).toBe(row().version);
          expect(page.saves().saveState).not.toBe('saving');
        });
        await expectPaid(page, SPENT, 1);
        expect([wire.closes, player.closes]).toEqual([[], []]);
      });
    });

    describe('with an order and a purchase that the first save carries', () => {
      const MOMENTS = [
        'before the save',
        'before the commit',
        'before the answer',
        'after the answer',
      ] as const;
      const SILENCES = [
        'never',
        'before the order',
        'after the order',
      ] as const;
      const OPENINGS = ['no reload', 'room first', 'row first'] as const;
      interface IOrdering {
        readonly moment: (typeof MOMENTS)[number];
        /** When the connection stops telling the page anything. */
        readonly silent: (typeof SILENCES)[number];
        readonly isLost: boolean;
        readonly opening: (typeof OPENINGS)[number];
      }
      const every: IOrdering[] = MOMENTS.flatMap((moment) =>
        SILENCES.flatMap((silent) =>
          [false, true].flatMap((isLost) =>
            OPENINGS.map((opening) => ({ moment, silent, isLost, opening })),
          ),
        ),
      );

      /** Both happen once, in this order, and the page is saved again after. */
      async function expectBothOnce(
        { moment, silent, isLost, opening }: IOrdering,
        cost: number,
        hasDay = false,
      ) {
        const { page: first } = await openFirst(false);
        await (
          await buyThenFailDay(first)
        )();
        const day = String(first.campaign().currentDate.toISOString());
        const order = async () => {
          if (silent === 'before the order') first.mute();
          await spendAway(cost);
          if (hasDay)
            expect(
              await session().applyHostIntent({
                kind: 'AdvanceDay',
                campaignId: id,
                intentId: 'day',
                payload: {},
              }),
            ).toMatchObject({ ok: true });
          await settled();
          if (silent === 'after the order') first.mute();
        };
        if (moment === 'before the save') await order();
        let isFirst = true;
        answer = async (method, send) => {
          if (method !== 'PUT' || !isFirst) return send();
          isFirst = false;
          if (moment === 'before the commit') await order();
          const response = await send();
          if (moment === 'before the answer') await order();
          return isLost ? busy() : response;
        };
        expect((await first.saves().saveCampaign()).status).toBe(
          isLost ? 'error' : 'saved',
        );
        await settled();
        if (moment === 'after the answer') await order();

        let page = first;
        if (opening !== 'no reload') page = first.reload();
        else if (silent !== 'never') first.unmute();
        if (opening === 'row first') await page.saves().loadCampaign(id);
        if (opening !== 'no reload' || silent !== 'never') await page.connect();
        // Where the page heard of a newer row, it reads that by itself.
        if (opening !== 'row first') await page.saves().loadCampaign(id);
        await settled();
        await expectPaid(page, cost, 1);
        const after = new Date(day);
        if (hasDay) after.setUTCDate(after.getUTCDate() + 1);
        expect(page.campaign().currentDate).toEqual(after);
        expect(new Date(row().body.currentDate)).toEqual(after);
      }

      // The order costs what the host paid, so no amount tells them apart.
      it.each(every)(
        'charges both once: order $moment, silent $silent, answer lost $isLost, $opening',
        (ordering) => expectBothOnce(ordering, PRICE),
      );

      // Another price, where the page heard the order and not what followed.
      it.each(
        every.filter(
          ({ moment, silent }) =>
            silent === 'after the order' &&
            (moment === 'before the save' || moment === 'before the commit'),
        ),
      )(
        'puts no older room state over the saved row: order $moment, answer lost $isLost, $opening',
        (ordering) => expectBothOnce(ordering, SPENT),
      );

      it.each(every.filter(({ silent }) => silent !== 'never'))(
        'adds a shared day once: order $moment, silent $silent, answer lost $isLost, $opening',
        (ordering) => expectBothOnce(ordering, PRICE, true),
      );

      it('names no order of the same price before the page has it', async () => {
        const { page: first } = await openFirst(false);
        await (
          await buyThenFailDay(first)
        )();
        await spendAway(PRICE);
        expect(session().getState().balance).toBe(first.balance());
        answer = (_method, send) => send();
        sent.length = 0;
        expect((await first.saves().saveCampaign()).status).toBe('saved');
        expect(sent).toEqual([[0, START - PRICE]]);
      });

      it.each(['no reload', 'room first', 'row first'])(
        'keeps unit and payment together on a saved campaign: %s',
        async (opening) => {
          const { page: first } = await openFirst(true);
          await (
            await buyThenFailDay(first)
          )();
          await spendAway(PRICE);
          await settled();
          answer = (_method, send) => send();
          let page = first;
          if (opening !== 'no reload') page = first.reload();
          if (opening === 'room first') await page.connect();
          await page.saves().loadCampaign(id);
          if (opening === 'row first') await page.connect();
          await settled();
          await expectPaid(page, PRICE);
        },
      );

      it('keeps a stored save saved when the log cannot be read after it', async () => {
        const { page } = await openFirst(true);
        const read = jest
          .spyOn(session(), 'headRevision')
          .mockRejectedValue(new Error('disk'));
        expect((await page.saves().saveCampaign()).status).toBe('saved');
        expect(read).toHaveBeenCalled();
      });

      it.each(['read', 'save', 'retry'])(
        'withdraws the room position when the room closes during a %s',
        async (operation) => {
          const { page } = await openFirst(true);
          const before = row().version;
          const host = session();
          const read = host.headRevision.bind(host);
          const closing = jest
            .spyOn(host, 'headRevision')
            .mockImplementationOnce(async () => {
              const head = await read();
              getCampaignHostRegistry().dispose(MATCH);
              return head;
            });
          const replies: Response[] = [];
          answer = async (method, send) => {
            const res = await send();
            if (method === (operation === 'read' ? 'GET' : 'PUT'))
              replies.push(res);
            return res;
          };
          if (operation === 'read') {
            await route(`/api/campaigns/${id}`, {
              headers: { authorization: `Bearer ${gm.wire}` },
            });
          } else if (operation === 'save') {
            await page.saves().saveCampaign();
          } else {
            const previous = jest
              .mocked(global.fetch)
              .mock.calls.filter(([, init]) => init?.method === 'PUT')
              .at(-1);
            expect(previous).toBeDefined();
            await route(...previous!);
          }
          expect(closing).toHaveBeenCalled();
          expect(replies).toHaveLength(1);
          const [response] = replies;
          expect(response.headers.has(CAMPAIGN_LOG_HEAD_HEADER)).toBe(false);
          expect(response.headers.has(CAMPAIGN_CHANGES_HEADER)).toBe(false);
          expect(response.status).toBe(operation === 'retry' ? 403 : 200);
          expect(row().version).toBe(
            operation === 'save' ? before + 1 : before,
          );
        },
      );

      it('tells only the game master how far the log is', async () => {
        const { page } = await openFirst(true);
        await spendAway(SPENT);
        const head = async (token?: string) => {
          const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
            method: 'GET',
            query: { id },
            headers: token ? { authorization: `Bearer ${token}` } : {},
          });
          await campaignHandler(req, res);
          expect(res._getStatusCode()).toBe(200);
          return res.getHeader(CAMPAIGN_LOG_HEAD_HEADER);
        };
        expect(page.campaign().id).toBe(id);
        expect(await head(gm.wire)).toBe('2');
        expect(await head(guest.wire)).toBeUndefined();
        expect(await head()).toBeUndefined();
      });
    });
  });
});
