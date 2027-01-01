/**
 * A guest whose connection drops while a proposal is open still hears what
 * became of it, and is charged once. The page's transport and waiter, the
 * socket binder, the host and its SQLite journal are real.
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { ICampaignSyncWebSocket } from '@/lib/campaign/coop/campaignSyncTransport';
import type {
  GmArbitrationMode,
  GuestProposalResult,
  IGuestProposal,
} from '@/types/campaign/CoopCampaign';

import { submitGuestProposalOverTransport } from '@/components/campaign/coop/campaignCoopSurfaceHelpers';
import {
  _resetCampaignSyncTransportsForTest,
  connectCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import {
  MockWireSocket,
  quietLogger,
} from '@/lib/multiplayer/server/__tests__/campaignGrantChannel.test-helpers';
import { bindCampaignSyncConnection } from '@/lib/multiplayer/server/bindCampaignSyncConnection';
import { CampaignHostRegistry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import { createCampaignSessionMembershipPort } from '@/lib/multiplayer/server/campaignSessionMembershipPort';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import { nowIso, RECONNECT_MAX_MS } from '@/types/multiplayer/Protocol';

const CAMPAIGN_ID = 'campaign-lost-answer';
const MATCH_ID = 'match-lost-answer';
const START = 1_000_000;
const COST = 50_000;

let dir: string;
let registry: CampaignHostRegistry;

const settle = () => jest.advanceTimersByTimeAsync(0);
const flush = async (): Promise<void> => {
  for (let i = 0; i < 20; i += 1) await settle();
};

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'lost-answer-'));
  resetSQLiteService();
  getSQLiteService({ path: path.join(dir, 'j.db') }).initialize();
  registry = new CampaignHostRegistry();
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask'] });
});
afterEach(async () => {
  _resetCampaignSyncTransportsForTest();
  registry.dispose(MATCH_ID);
  jest.useRealTimers();
  jest.restoreAllMocks();
  resetSQLiteService();
  await rm(dir, { recursive: true, force: true });
});

const proposal: IGuestProposal = {
  proposalId: 'p',
  campaignId: CAMPAIGN_ID,
  proposingPlayerId: 'pid_guest',
  ts: '2026-12-31T00:00:00.000Z',
  intent: {
    kind: 'SpendFunds',
    campaignId: CAMPAIGN_ID,
    intentId: 'intent-p',
    payload: { amount: COST, reason: 'Ammo' },
  },
};

async function openTable(
  arbitrationMode: GmArbitrationMode = 'host-review',
  membership?: ReturnType<typeof createCampaignSessionMembershipPort>,
) {
  const entry = await registry.register(MATCH_ID, {
    campaignId: CAMPAIGN_ID,
    hostPlayerId: 'pid_gm',
    roomCode: 'ABC234',
    arbitrationMode,
    state: { ...createEmptyCampaignState(CAMPAIGN_ID), balance: START },
  });
  const serve = (socket: MockWireSocket, verifiedPlayerId: string) =>
    bindCampaignSyncConnection({
      socket,
      registry,
      matchId: MATCH_ID,
      verifiedPlayerId,
      logger: quietLogger,
      grantChannel: null,
      membership,
    });
  const seat = async (playerId: string): Promise<MockWireSocket> => {
    const socket = new MockWireSocket();
    await serve(socket, playerId);
    socket.inbound({
      kind: 'CampaignJoin',
      matchId: MATCH_ID,
      ts: nowIso(),
      playerId,
      role: playerId === 'pid_gm' ? 'host' : 'guest',
      roomCode: 'ABC234',
    });
    await flush();
    return socket;
  };
  const decide = async (
    gm: MockWireSocket,
    decision: 'approve' | 'veto',
  ): Promise<void> => {
    gm.inbound({
      kind: 'CampaignDecision',
      matchId: MATCH_ID,
      ts: nowIso(),
      playerId: 'pid_gm',
      proposalId: 'p',
      decision,
    });
    await flush();
  };
  const gm = await seat('pid_gm');
  const other = await seat('pid_other');

  /** The guest's network. While it is cut no new socket opens. */
  let cut = false;
  let line!: { client: ICampaignSyncWebSocket; server: MockWireSocket };
  const proposalsSent = jest.fn();
  const transport = connectCampaignSyncTransport({
    expectedCampaignId: CAMPAIGN_ID,
    matchId: MATCH_ID,
    role: 'guest',
    playerId: 'pid_guest',
    wireToken: 'token',
    roomCode: 'ABC234',
    socketFactory: () => {
      const server = new MockWireSocket();
      const client = {
        readyState: 0,
        onopen: null,
        onmessage: null,
        onerror: null,
        onclose: null,
        send: (data: string) => {
          if (data.includes('"CampaignProposal"')) proposalsSent();
          server.inbound(data);
        },
        close: () => server.close(),
      } as ICampaignSyncWebSocket;
      const end = () => {
        client.readyState = 3;
        // A browser reports a broken connection before it closes it.
        client.onerror?.({});
        client.onclose?.({});
      };
      line = { client, server };
      if (cut) {
        setTimeout(end, 1);
        return client;
      }
      const record = server.send.bind(server);
      server.send = (data) => {
        record(data);
        client.onmessage?.({ data });
      };
      server.on('close', end);
      void serve(server, 'pid_guest').then(() => {
        client.readyState = 1;
        client.onopen?.({});
      });
      return client;
    },
  });
  await flush();
  const drop = async (): Promise<void> => {
    cut = true;
    line.server.close();
    await flush();
  };
  const restore = async (): Promise<void> => {
    cut = false;
    await jest.advanceTimersByTimeAsync(2 * RECONNECT_MAX_MS);
    await flush();
  };
  let answer: GuestProposalResult | Error | undefined;
  const propose = async (order = proposal): Promise<void> => {
    void submitGuestProposalOverTransport(transport, order).then(
      (result) => {
        answer = result;
      },
      (refusal: Error) => {
        answer = refusal;
      },
    );
    await flush();
  };
  const spends = async () =>
    (await entry.host.getEventLog().getCampaignEvents(1)).filter(
      (event) => event.type === 'FundsChanged',
    ).length;
  return {
    entry,
    gm,
    other,
    seat,
    decide,
    drop,
    restore,
    propose,
    spends,
    proposalsSent,
    line: () => line,
    answer: () => answer,
  };
}

describe('a guest who lost the connection with a proposal open', () => {
  it.each([
    ['approve', 'committed', 1],
    ['veto', 'vetoed', 0],
  ] as const)(
    'hears after rejoining what was decided meanwhile (%s)',
    async (decision, status, spends) => {
      const table = await openTable();
      await table.propose();
      await table.drop();
      // Not an answer: the order still waits for the game master.
      expect(table.answer()).toBeUndefined();
      await table.decide(table.gm, decision);
      table.other.sent.length = 0;
      table.gm.sent.length = 0;
      await table.restore();

      expect(table.answer()).toMatchObject({ status, proposalId: 'p' });
      expect(await table.spends()).toBe(spends);
      expect(table.entry.host.getState().balance).toBe(START - spends * COST);
      // It concerns nobody else a second time.
      const again = [...table.other.sent, ...table.gm.sent].filter(
        ({ kind }) => kind === 'CampaignDecision' || kind === 'CampaignEvent',
      );
      expect(again).toEqual([]);
    },
  );

  it('goes on waiting when nothing was decided yet, and hears the decision', async () => {
    const table = await openTable();
    await table.propose();
    await table.drop();
    await table.restore();
    expect(table.answer()).toBeUndefined();
    expect(table.entry.arbiter.getPendingProposals()).toHaveLength(1);
    await table.decide(table.gm, 'approve');
    expect(table.answer()).toMatchObject({ status: 'committed' });
    expect(await table.spends()).toBe(1);
  });

  it('hears it once the game master is back when both connections were lost', async () => {
    const table = await openTable();
    await table.propose();
    await table.drop();
    await table.decide(table.gm, 'approve');
    table.gm.close();
    await flush();
    await table.restore();
    await table.seat('pid_gm');
    await table.restore();
    expect(table.answer()).toMatchObject({ status: 'committed' });
    expect(await table.spends()).toBe(1);
  });

  it('hears it after several drops', async () => {
    const table = await openTable();
    await table.propose();
    await table.drop();
    await table.restore();
    await table.drop();
    await table.decide(table.gm, 'approve');
    await table.restore();
    expect(table.answer()).toMatchObject({ status: 'committed' });
    expect(await table.spends()).toBe(1);
  });

  it('has a proposal that never arrived judged once', async () => {
    const table = await openTable();
    // The frame leaves the page and is lost on the way.
    table.line().server.inbound = () => undefined;
    await table.propose();
    await table.drop();
    await table.restore();
    expect(table.entry.arbiter.getPendingProposals()).toHaveLength(1);
    await table.decide(table.gm, 'approve');
    expect(table.answer()).toMatchObject({ status: 'committed' });
    expect(await table.spends()).toBe(1);
    expect(table.proposalsSent).toHaveBeenCalledTimes(2);
  });

  it('is told that the session is over when it is gone meanwhile', async () => {
    const table = await openTable();
    await table.propose();
    await table.drop();
    registry.dispose(MATCH_ID);
    await table.restore();
    expect(table.answer()).toMatchObject({ reason: 'session-closed' });
  });
});

describe('a guest whose proposal the server does not take', () => {
  it('hears that a day waits for the other players', async () => {
    const table = await openTable('auto-approve');
    const day: IGuestProposal = {
      ...proposal,
      intent: {
        kind: 'AdvanceDay',
        campaignId: CAMPAIGN_ID,
        intentId: 'intent-p',
        payload: {},
      },
    };
    // The other players have not confirmed this one.
    await table.entry.host.applyHostIntent({
      ...proposal.intent,
      intentId: 'before-the-day',
    });
    await table.propose(day);
    await jest.advanceTimersByTimeAsync(60_000);
    expect(table.answer()).toMatchObject({
      message: expect.stringContaining('not every player has caught up'),
    });
    expect(table.entry.host.getState().day).toBe(0);
  });

  it('hears that they have no seat any more', async () => {
    const membership = createCampaignSessionMembershipPort();
    const table = await openTable('host-review', membership);
    jest.spyOn(membership, 'isActive').mockReturnValue(false);
    await table.propose();
    expect(table.answer()).toMatchObject({
      message: expect.stringContaining('takes no proposals from you'),
    });
    expect(table.entry.arbiter.getPendingProposals()).toEqual([]);
  });
});
