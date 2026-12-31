/**
 * What a guest and the game master hear when an approved proposal fails to
 * save, over the real sockets, host and SQLite journal.
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { ICampaignEventStore } from '@/lib/campaign/sync/ICampaignEventStore';
import type { GmArbitrationMode } from '@/types/campaign/CoopCampaign';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import { nowIso } from '@/types/multiplayer/Protocol';

import { bindCampaignSyncConnection } from '../bindCampaignSyncConnection';
import { CampaignHostRegistry } from '../CampaignHostRegistry';
import {
  MockWireSocket,
  quietLogger,
} from './campaignGrantChannel.test-helpers';

const CAMPAIGN_ID = 'campaign-save-failure';
const MATCH_ID = 'match-save-failure';
const START = 1_000_000;
const COST = 50_000;
/** What the store says when it fails. No player may read it. */
const SECRET = 'disk /srv/private is full';

let dir: string;
let registry: CampaignHostRegistry;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'save-failure-'));
  resetSQLiteService();
  getSQLiteService({ path: path.join(dir, 'j.db') }).initialize();
  registry = new CampaignHostRegistry();
});
afterEach(async () => {
  registry.dispose(MATCH_ID);
  resetSQLiteService();
  jest.restoreAllMocks();
  await rm(dir, { recursive: true, force: true });
});

const flush = async (): Promise<void> => {
  for (let i = 0; i < 600; i += 1) await Promise.resolve();
};

async function openTable(arbitrationMode: GmArbitrationMode = 'host-review') {
  const entry = await registry.register(MATCH_ID, {
    campaignId: CAMPAIGN_ID,
    hostPlayerId: 'pid_gm',
    roomCode: 'ABC234',
    arbitrationMode,
    state: { ...createEmptyCampaignState(CAMPAIGN_ID), balance: START },
  });
  expect(entry.eventStoreDurability).toBe('journal');
  const seat = async (playerId: string): Promise<MockWireSocket> => {
    const socket = new MockWireSocket();
    await bindCampaignSyncConnection({
      socket,
      registry,
      matchId: MATCH_ID,
      verifiedPlayerId: playerId,
      logger: quietLogger,
      grantChannel: null,
    });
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
  const gm = await seat('pid_gm');
  const guest = await seat('pid_guest');
  const other = await seat('pid_other');
  const { eventStore } = entry.host as unknown as {
    eventStore: Required<
      Pick<
        ICampaignEventStore,
        | 'appendCommandBatch'
        | 'getCommandReceipt'
        | 'getEvents'
        | 'highestSequence'
      >
    >;
  };
  const propose = async (id: string): Promise<void> => {
    guest.inbound({
      kind: 'CampaignProposal',
      matchId: MATCH_ID,
      ts: nowIso(),
      playerId: 'pid_guest',
      proposal: {
        proposalId: id,
        campaignId: CAMPAIGN_ID,
        proposingPlayerId: 'pid_guest',
        ts: nowIso(),
        intent: {
          kind: 'SpendFunds',
          campaignId: CAMPAIGN_ID,
          intentId: `intent-${id}`,
          payload: { amount: COST, reason: 'Ammo' },
        },
      },
    });
    await flush();
  };
  const decide = async (
    id: string,
    decision: 'approve' | 'veto' = 'approve',
  ): Promise<void> => {
    gm.inbound({
      kind: 'CampaignDecision',
      matchId: MATCH_ID,
      ts: nowIso(),
      playerId: 'pid_gm',
      proposalId: id,
      decision,
    });
    await flush();
  };
  let restoreReads: () => void = () => undefined;
  const failReads = (): void => {
    const spies = (
      ['getCommandReceipt', 'getEvents', 'highestSequence'] as const
    ).map((read) =>
      jest.spyOn(eventStore, read).mockRejectedValue(new Error(SECRET)),
    );
    restoreReads = () => spies.forEach((spy) => spy.mockRestore());
  };
  /** The next append fails, before or after it wrote, with or without the log. */
  const failAppend = (saved: boolean, readable: boolean): void => {
    const append = eventStore.appendCommandBatch;
    const spy = jest
      .spyOn(eventStore, 'appendCommandBatch')
      .mockImplementationOnce(async (campaignId, input) => {
        spy.mockRestore();
        if (saved) await append(campaignId, input);
        if (!readable) failReads();
        throw new Error(SECRET);
      });
  };
  const spends = async () =>
    (await eventStore.getEvents(CAMPAIGN_ID, 1)).filter(
      (event) => event.type === 'FundsChanged',
    ).length;
  const clear = (): void =>
    [gm, guest, other].forEach((socket) => {
      socket.sent.length = 0;
    });
  return {
    entry,
    seat,
    gm,
    guest,
    other,
    propose,
    decide,
    failAppend,
    failReads,
    readable: () => restoreReads(),
    spends,
    clear,
  };
}

const kinds = (socket: MockWireSocket) => socket.sent.map(({ kind }) => kind);
const decisions = (socket: MockWireSocket): unknown[] =>
  socket.sent.flatMap((message: IServerMessage) =>
    message.kind === 'CampaignDecision' ? [message.result] : [],
  );
const NOT_SAVED = {
  status: 'mechanically-rejected',
  proposalId: 'p',
  code: 'INVALID_CAMPAIGN_INTENT',
  reason: 'not-saved',
};
const UNCONFIRMED = expect.objectContaining({
  kind: 'Error',
  code: 'STORE_FAILURE',
  reason: 'proposal-save-unconfirmed',
  intentId: 'p',
});

describe("a game master's order with no save answer", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  async function sendOrder(saved: boolean, readable: boolean) {
    const table = await openTable();
    jest.useFakeTimers();
    table.clear();
    table.failAppend(saved, readable);
    table.gm.inbound({
      kind: 'CampaignHostIntent',
      matchId: MATCH_ID,
      ts: nowIso(),
      playerId: 'pid_gm',
      intent: {
        kind: 'SpendFunds',
        campaignId: CAMPAIGN_ID,
        intentId: 'own-order',
        payload: { amount: COST, reason: 'Ammo' },
      },
    });
    await flush();
    // A disconnect can announce the GM's absence. No order or private
    // answer may reach the other seats until the log confirms it.
    for (const socket of [table.guest, table.other]) {
      for (const frame of socket.sent)
        expect(frame).toMatchObject({
          kind: 'MatchPaused',
          reason: 'gm-absent',
        });
    }
    table.clear();
    return table;
  }

  it.each([true, false])(
    'publishes the saved order once without another press or join (log readable: %s)',
    async (readable) => {
      const table = await sendOrder(true, readable);
      if (!readable) {
        await jest.advanceTimersByTimeAsync(1_000);
        expect(kinds(table.guest)).toEqual([]);
        expect(table.entry.host.getState().balance).toBe(START);
        table.readable();
      }
      await jest.advanceTimersByTimeAsync(10_000);
      expect(await table.spends()).toBe(1);
      expect(table.entry.host.getState().balance).toBe(START - COST);
      for (const socket of [table.guest, table.other])
        expect(kinds(socket)).toEqual(['CampaignEvent']);
    },
  );

  it('publishes nothing for an order that never reached the log', async () => {
    const table = await sendOrder(false, false);
    await jest.advanceTimersByTimeAsync(1_000);
    table.readable();
    const read = jest.spyOn(
      table.entry.host.getEventLog(),
      'getCampaignEvents',
    );
    await jest.advanceTimersByTimeAsync(10_000);
    expect(read).toHaveBeenCalledTimes(1);
    expect(await table.spends()).toBe(0);
    expect(table.entry.host.getState().balance).toBe(START);
    expect(kinds(table.guest)).toEqual([]);
    expect(kinds(table.other)).toEqual([]);
  });

  it('stops the pending read when the campaign closes', async () => {
    const table = await sendOrder(true, false);
    registry.dispose(MATCH_ID);
    table.readable();
    const read = jest.spyOn(
      table.entry.host.getEventLog(),
      'getCampaignEvents',
    );
    await jest.advanceTimersByTimeAsync(10_000);
    expect(read).not.toHaveBeenCalled();
    expect(kinds(table.guest)).not.toContain('CampaignEvent');
  });
});

describe('an approved proposal that fails to save', () => {
  it('tells the guest nothing was saved, and a second proposal is charged once', async () => {
    const table = await openTable();
    const { gm, guest, other, propose, decide } = table;
    await propose('p');
    table.clear();
    table.failAppend(false, true);
    await decide('p');

    expect(decisions(guest)).toEqual([NOT_SAVED]);
    expect(decisions(gm)).toEqual([NOT_SAVED]);
    // Nobody is thrown out and the campaign is not paused.
    expect([gm, guest, other].map((socket) => socket.readyState)).toEqual([
      1, 1, 1,
    ]);
    expect(kinds(other)).toEqual(['CampaignDecision']);
    expect(await table.spends()).toBe(0);
    expect(table.entry.host.getState().balance).toBe(START);

    // The old id stays spent, a new proposal is an order of its own.
    await decide('p');
    await propose('p');
    expect(await table.spends()).toBe(0);
    await propose('p2');
    await decide('p2');
    expect(decisions(guest).at(-1)).toMatchObject({
      status: 'committed',
      proposalId: 'p2',
    });
    expect(await table.spends()).toBe(1);
    expect(table.entry.host.getState().balance).toBe(START - COST);
  });

  it('answers committed when the order was saved and only its answer was lost', async () => {
    const table = await openTable();
    await table.propose('p');
    table.clear();
    table.failAppend(true, true);
    await table.decide('p');

    expect(decisions(table.guest)).toEqual([
      expect.objectContaining({ status: 'committed', proposalId: 'p' }),
    ]);
    for (const socket of [table.gm, table.guest, table.other])
      expect(kinds(socket)).toEqual(['CampaignEvent', 'CampaignDecision']);
    await table.decide('p');
    expect(await table.spends()).toBe(1);
    expect(table.entry.host.getState().balance).toBe(START - COST);
    // The next order is judged on the money that is left.
    await table.propose('p2');
    await table.decide('p2');
    expect(table.entry.host.getState().balance).toBe(START - 2 * COST);
    expect(await table.spends()).toBe(2);
  });

  it.each([
    ['approve', true, 'committed', 1],
    ['approve', false, 'committed', 1],
    ['veto', true, 'committed', 1],
    ['veto', false, 'vetoed', 0],
  ] as const)(
    'keeps it waiting while the log cannot be read, then %s (saved: %s) says %s',
    async (decision, saved, status, spends) => {
      const table = await openTable();
      const { gm, guest, other } = table;
      await table.propose('p');
      table.clear();
      table.failAppend(saved, false);
      await table.decide('p');

      // Only the game master hears of it, and can try again.
      expect(gm.sent).toContainEqual(UNCONFIRMED);
      expect(decisions(gm)).toEqual([]);
      expect(guest.sent).toEqual([]);
      expect(other.sent).toEqual([]);
      await table.decide('p');
      expect(gm.sent.filter(({ kind }) => kind === 'Error')).toEqual([
        UNCONFIRMED,
        UNCONFIRMED,
      ]);
      expect(gm.readyState).toBe(1);
      expect(guest.sent).toEqual([]);

      table.readable();
      await table.decide('p', decision);
      expect(decisions(guest)).toEqual([
        expect.objectContaining({ status, proposalId: 'p' }),
      ]);
      expect(await table.spends()).toBe(spends);
      // The order itself comes first, once.
      expect(kinds(guest)).toEqual([
        ...Array.from({ length: spends }, () => 'CampaignEvent'),
        'CampaignDecision',
      ]);
      expect(table.entry.host.getState().balance).toBe(START - spends * COST);
      await table.decide('p');
      expect(await table.spends()).toBe(spends);
    },
  );

  it('never sends the text of the failure to anybody', async () => {
    const table = await openTable();
    for (const [id, saved, readable] of [
      ['a', false, true],
      ['b', true, true],
      ['c', true, false],
    ] as const) {
      await table.propose(id);
      table.failAppend(saved, readable);
      await table.decide(id);
    }
    const sent = JSON.stringify(
      [table.gm, table.guest, table.other].map((socket) => socket.sent),
    );
    expect(sent).not.toContain('private');
  });

  it('has the timeout answer from the log too, never as a veto', async () => {
    const table = await openTable();
    await table.propose('p');
    table.failAppend(true, false);
    await table.decide('p');
    expect(table.entry.arbiter.getPendingProposals()).toHaveLength(1);
    table.readable();
    table.clear();
    table.entry.arbiter.autoVetoForTimeout('p');
    await flush();
    expect(kinds(table.guest)).toEqual(['CampaignEvent', 'CampaignDecision']);
    expect(decisions(table.guest)).toEqual([
      expect.objectContaining({ status: 'committed', proposalId: 'p' }),
    ]);
    expect(await table.spends()).toBe(1);
  });

  it('shows a returning game master the order that is still unconfirmed', async () => {
    const table = await openTable();
    await table.propose('p');
    table.failAppend(true, false);
    await table.decide('p');
    table.readable();
    table.gm.close();
    await flush();
    const back = await table.seat('pid_gm');
    expect(kinds(back)).toContain('CampaignProposal');
    expect(table.entry.arbiter.getPendingProposals()).toHaveLength(1);
  });
});

describe('a session that approves at once', () => {
  it('tells the guest nothing was saved', async () => {
    const table = await openTable('auto-approve');
    table.clear();
    table.failAppend(false, true);
    await table.propose('p');
    expect(table.guest.readyState).toBe(1);
    expect(decisions(table.guest)).toContainEqual(NOT_SAVED);
    await table.propose('p2');
    expect(await table.spends()).toBe(1);
  });

  it('hands an order it cannot confirm to the game master', async () => {
    const table = await openTable('auto-approve');
    table.clear();
    table.failAppend(true, false);
    await table.propose('p');
    expect(decisions(table.guest)).toEqual([
      { status: 'pending', proposalId: 'p' },
    ]);
    expect(kinds(table.gm)).toEqual(['CampaignProposal']);
    expect(table.other.sent).toEqual([]);

    // Meanwhile the host takes no other order, and says so.
    await table.propose('p2');
    expect(decisions(table.guest)).toContainEqual({
      ...NOT_SAVED,
      proposalId: 'p2',
    });
    expect(table.guest.readyState).toBe(1);

    table.readable();
    await table.decide('p');
    expect(decisions(table.guest).at(-1)).toMatchObject({
      status: 'committed',
      proposalId: 'p',
    });
    expect(await table.spends()).toBe(1);
  });
});
