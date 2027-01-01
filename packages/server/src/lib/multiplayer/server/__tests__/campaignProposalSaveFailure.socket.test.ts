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
import { createCampaignSessionMembershipPort } from '../campaignSessionMembershipPort';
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
      membership,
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
        | 'getRecordedStateDigest'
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
  /** Asks for a day, which reads the log before it waits for the host. */
  const proposeDay = async (): Promise<void> => {
    guest.inbound({
      kind: 'CampaignProposal',
      matchId: MATCH_ID,
      ts: nowIso(),
      playerId: 'pid_guest',
      proposal: {
        proposalId: 'p',
        campaignId: CAMPAIGN_ID,
        proposingPlayerId: 'pid_guest',
        ts: nowIso(),
        intent: {
          kind: 'AdvanceDay',
          campaignId: CAMPAIGN_ID,
          intentId: 'intent-p',
          payload: {},
        },
      },
    });
    await flush();
  };
  /** Every player says that they hold the whole log. */
  const catchUp = async (): Promise<void> => {
    for (const [playerId, socket] of [
      ['pid_guest', guest],
      ['pid_other', other],
    ] as const)
      socket.inbound({
        kind: 'CampaignAck',
        matchId: MATCH_ID,
        ts: nowIso(),
        playerId,
        campaignId: CAMPAIGN_ID,
        revision: 0,
      });
    await flush();
  };
  /** The log answers every read, but as if it held nothing at all. */
  const loseLog = (): void => {
    const spies = [
      jest.spyOn(eventStore, 'getCommandReceipt').mockResolvedValue(null),
      jest.spyOn(eventStore, 'getEvents').mockResolvedValue([]),
      jest.spyOn(eventStore, 'highestSequence').mockResolvedValue(-1),
    ];
    restoreReads = () => spies.forEach((spy) => spy.mockRestore());
  };
  /**
   * The next append fails, before or after it wrote, with or without the log.
   * `meanwhile` runs before the failure is known.
   */
  const failAppend = (
    saved: boolean,
    readable: boolean,
    meanwhile: () => void = () => undefined,
  ): void => {
    const append = eventStore.appendCommandBatch;
    const spy = jest
      .spyOn(eventStore, 'appendCommandBatch')
      .mockImplementationOnce(async (campaignId, input) => {
        spy.mockRestore();
        if (saved) await append(campaignId, input);
        if (!readable) failReads();
        meanwhile();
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
    eventStore,
    seat,
    gm,
    guest,
    other,
    propose,
    proposeDay,
    catchUp,
    decide,
    failAppend,
    failReads,
    loseLog,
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
  type Table = Awaited<ReturnType<typeof openTable>>;

  afterEach(() => {
    jest.useRealTimers();
  });

  const ACK = { kind: 'IntentAck', intentId: 'own-order' };
  const LOST = {
    kind: 'Error',
    code: 'INVALID_INTENT',
    reason: 'not-saved',
    intentId: 'own-order',
  };
  const UNPROVED = {
    kind: 'Error',
    code: 'STORE_FAILURE',
    reason: 'order-save-unconfirmed',
    intentId: 'own-order',
  };
  /** What answers an order. The host's own frames say nothing about one. */
  const answers = (socket: MockWireSocket) =>
    socket.sent.filter(({ kind }) => kind === 'IntentAck' || kind === 'Error');
  /** Whoever waits for the host to read its log again. */
  const waiting = (table: Table): number =>
    (table.entry.host as unknown as { catchUps: ReadonlySet<unknown> }).catchUps
      .size;
  const spend = (intentId: string) => ({
    kind: 'SpendFunds' as const,
    campaignId: CAMPAIGN_ID,
    intentId,
    payload: { amount: COST, reason: 'Ammo' },
  });
  const order = async (
    socket: MockWireSocket,
    intent: object = spend('own-order'),
  ): Promise<void> => {
    socket.inbound({
      kind: 'CampaignHostIntent',
      matchId: MATCH_ID,
      ts: nowIso(),
      playerId: 'pid_gm',
      intent,
    });
    await flush();
  };
  const REMOVAL = {
    kind: 'RemoveParticipant',
    campaignId: CAMPAIGN_ID,
    intentId: 'own-order',
    payload: { participantId: 'pid_guest' },
  };
  const pickForce = async ({ guest }: Table): Promise<void> => {
    guest.inbound({
      kind: 'CampaignParticipation',
      matchId: MATCH_ID,
      ts: nowIso(),
      playerId: 'pid_guest',
      participation: { missionId: 'mission-1', choice: 'command-hq' },
    });
    await flush();
  };
  /** The log ends with the removal, and the player heard no more of it. */
  const expectRemoved = async (
    table: Table,
    membership: ReturnType<typeof createCampaignSessionMembershipPort>,
  ): Promise<void> => {
    expect(
      (await table.eventStore.getEvents(CAMPAIGN_ID, 1)).map(
        ({ type }) => type,
      ),
    ).toEqual(['ParticipantRemoved']);
    expect(table.entry.host.getState().balance).toBe(START);
    expect(membership.isActive(CAMPAIGN_ID, MATCH_ID, 'pid_guest')).toBe(false);
    expect(table.guest.closes).toEqual([
      { code: 1008, reason: 'membership-revoked' },
    ]);
    expect(kinds(table.guest)).not.toContain('CampaignEvent');
    expect(
      kinds(table.other).filter((kind) => kind === 'CampaignEvent'),
    ).toEqual(['CampaignEvent']);
  };
  /** Nobody was thrown out, so nobody heard that the game master is away. */
  const expectAllSeated = (table: Table): void => {
    for (const socket of [table.gm, table.guest, table.other]) {
      expect(socket.closes).toEqual([]);
      expect(kinds(socket)).not.toContain('MatchPaused');
    }
    expect(table.entry.syncSession.isPaused()).toBe(false);
  };
  /** Guests hear the event and nothing about the order or the failure. */
  const expectPrivate = (table: Table): void => {
    const heard = JSON.stringify([table.guest.sent, table.other.sent]);
    expect(heard).not.toContain('own-order');
    expect(heard).not.toContain('Error');
    expect(JSON.stringify(table.gm.sent)).not.toContain('private');
  };
  const expectBooked = async (table: Table, spends: 0 | 1): Promise<void> => {
    expect(await table.spends()).toBe(spends);
    expect(table.entry.host.getState().balance).toBe(START - spends * COST);
    for (const socket of [table.gm, table.guest, table.other])
      expect(kinds(socket).filter((kind) => kind === 'CampaignEvent')).toEqual(
        spends === 1 ? ['CampaignEvent'] : [],
      );
  };

  async function sendOrder(
    saved: boolean,
    readable: boolean,
    membership?: ReturnType<typeof createCampaignSessionMembershipPort>,
  ) {
    const table = await openTable('host-review', membership);
    jest.useFakeTimers();
    table.clear();
    table.failAppend(saved, readable);
    await order(table.gm);
    return table;
  }

  it.each([
    [true, ACK, ['CampaignEvent', 'IntentAck']],
    [false, LOST, ['Error']],
  ] as const)(
    'answers at once from a readable log (saved: %s)',
    async (saved, answer, heard) => {
      const table = await sendOrder(saved, true);
      // No clock has run: the order itself read the log.
      expect(kinds(table.gm)).toEqual(heard);
      expect(answers(table.gm)).toEqual([expect.objectContaining(answer)]);
      await expectBooked(table, saved ? 1 : 0);
      // The read that was planned meanwhile is called off.
      const read = jest.spyOn(
        table.entry.host.getEventLog(),
        'getCampaignEvents',
      );
      await jest.advanceTimersByTimeAsync(10_000);
      expect(read).not.toHaveBeenCalled();
      expect(answers(table.gm)).toHaveLength(1);
      await expectBooked(table, saved ? 1 : 0);
      expectAllSeated(table);
      expectPrivate(table);
    },
  );

  it.each([
    [true, 'unreadable'],
    [true, 'missing'],
    [false, 'unreadable'],
    [false, 'missing'],
  ] as const)(
    'says nothing until the log is back, then the truth once (saved: %s, log %s)',
    async (saved, log) => {
      const table = await openTable();
      jest.useFakeTimers();
      table.clear();
      // A missing log is still read, so the failing reads are not set up for it.
      table.failAppend(saved, log === 'missing', () => {
        if (log === 'missing') table.loseLog();
      });
      await order(table.gm);
      await jest.advanceTimersByTimeAsync(1_000);
      for (const socket of [table.gm, table.guest, table.other])
        expect(kinds(socket)).toEqual([]);
      expect(table.entry.host.getState().balance).toBe(START);
      expectAllSeated(table);

      table.readable();
      const read = jest.spyOn(
        table.entry.host.getEventLog(),
        'getCampaignEvents',
      );
      await jest.advanceTimersByTimeAsync(10_000);
      // The clock alone brought it back, with one read for everybody.
      expect(read).toHaveBeenCalledTimes(1);
      expect(kinds(table.gm)).toEqual(
        saved ? ['CampaignEvent', 'IntentAck'] : ['Error'],
      );
      expect(answers(table.gm)).toEqual([
        expect.objectContaining(saved ? ACK : LOST),
      ]);
      await expectBooked(table, saved ? 1 : 0);
      expect(waiting(table)).toBe(0);
      expectAllSeated(table);
      expectPrivate(table);
    },
  );

  it('publishes by the clock an order whose sender asks nothing', async () => {
    const table = await openTable();
    jest.useFakeTimers();
    table.clear();
    table.failAppend(true, true);
    // The door the server's own commands use: no socket waits behind it.
    await expect(
      table.entry.host.applyHostIntent(spend('own-order')),
    ).rejects.toThrow(SECRET);
    await flush();
    expect(kinds(table.guest)).toEqual([]);
    await jest.advanceTimersByTimeAsync(10_000);
    await expectBooked(table, 1);
    expect(answers(table.gm)).toEqual([]);
  });

  it.each([true, false])(
    'takes the exact order again and books it once (saved: %s)',
    async (saved) => {
      const table = await sendOrder(
        saved,
        false,
        createCampaignSessionMembershipPort(),
      );
      // Again while the log cannot be read, and another order behind it.
      await order(table.gm);
      await order(table.gm, {
        kind: 'AdvanceDay',
        campaignId: CAMPAIGN_ID,
        intentId: 'a-day',
        payload: {},
      });
      expect(answers(table.gm)).toEqual([]);
      expectAllSeated(table);

      table.readable();
      await jest.advanceTimersByTimeAsync(10_000);
      const answer = expect.objectContaining(saved ? ACK : LOST);
      expect(answers(table.gm)).toEqual([
        answer,
        answer,
        // It was never tried, so the log rightly holds nothing of it.
        expect.objectContaining({ ...LOST, intentId: 'a-day' }),
      ]);
      await expectBooked(table, saved ? 1 : 0);

      // And again now: a replay of the saved one, or the first that is saved.
      await order(table.gm);
      expect(answers(table.gm).at(-1)).toMatchObject(ACK);
      await expectBooked(table, 1);
      expectAllSeated(table);
      expectPrivate(table);
    },
  );

  it('takes the seat of a removed player once the removal is proved', async () => {
    const membership = createCampaignSessionMembershipPort();
    const table = await openTable('host-review', membership);
    const seated = () =>
      membership.isActive(CAMPAIGN_ID, MATCH_ID, 'pid_guest');
    expect(seated()).toBe(true);
    jest.useFakeTimers();
    table.clear();
    table.failAppend(true, false);
    await order(table.gm, REMOVAL);
    expect(seated()).toBe(true);
    table.readable();
    await jest.advanceTimersByTimeAsync(10_000);
    expect(seated()).toBe(false);
    expect(answers(table.gm)).toEqual([expect.objectContaining(ACK)]);
    expect(table.gm.closes).toEqual([]);
  });

  it.each<[string, GmArbitrationMode, (table: Table) => Promise<void>]>([
    ['a purchase approved at once', 'auto-approve', (t) => t.propose('p')],
    [
      'a purchase the game master approves',
      'host-review',
      (t) => t.decide('p'),
    ],
    ['a force pick', 'host-review', pickForce],
  ])(
    'takes no order of a removed player that has the host read the removal (%s)',
    async (_name, mode, ask) => {
      const membership = createCampaignSessionMembershipPort();
      const table = await openTable(mode, membership);
      if (mode === 'host-review') await table.propose('p');
      jest.useFakeTimers();
      table.clear();
      table.failAppend(true, false);
      await order(table.gm, REMOVAL);
      table.readable();
      // No clock runs, so this order is the first to find the log back.
      await ask(table);
      await expectRemoved(table, membership);
      expect(answers(table.gm)).toEqual([expect.objectContaining(ACK)]);
      expect(table.gm.closes).toEqual([]);
    },
  );

  it('removes a player for good when the window that asked is gone', async () => {
    const membership = createCampaignSessionMembershipPort();
    const table = await openTable('auto-approve', membership);
    // Keeps the campaign going, but sends no frame that heals the seats.
    const second = await table.seat('pid_gm');
    jest.useFakeTimers();
    table.clear();
    table.failAppend(true, false);
    await order(table.gm, REMOVAL);
    table.gm.close();
    await flush();
    table.readable();
    await jest.advanceTimersByTimeAsync(10_000);
    await table.propose('p');
    await expectRemoved(table, membership);
    expect(second.closes).toEqual([]);
    expect(table.entry.syncSession.isPaused()).toBe(false);
  });

  it('says it cannot confirm an order once the log keeps contradicting itself', async () => {
    const table = await openTable();
    jest.useFakeTimers();
    table.clear();
    const digest = jest
      .spyOn(table.eventStore, 'getRecordedStateDigest')
      .mockResolvedValue('another state');
    table.failAppend(true, true);
    await order(table.gm);
    expect(answers(table.gm)).toEqual([]);
    await jest.advanceTimersByTimeAsync(60_000);
    expect(answers(table.gm)).toEqual([expect.objectContaining(UNPROVED)]);
    // The host reads no more by itself, so the next one hears it at once.
    await order(table.gm);
    expect(answers(table.gm)).toHaveLength(2);
    expect(answers(table.gm)[1]).toMatchObject(UNPROVED);
    expect(kinds(table.guest)).toEqual([]);
    expect(waiting(table)).toBe(0);

    digest.mockRestore();
    await order(table.gm);
    expect(answers(table.gm)[2]).toMatchObject(ACK);
    await expectBooked(table, 1);
    expectAllSeated(table);
    expectPrivate(table);
  });

  it('does not claim an order whose receipt alone cannot be read', async () => {
    const table = await openTable();
    jest.useFakeTimers();
    table.clear();
    table.failAppend(true, true, () => {
      jest
        .spyOn(table.eventStore, 'getCommandReceipt')
        .mockRejectedValue(new Error(SECRET));
    });
    await order(table.gm);
    expect(kinds(table.gm)).toEqual(['CampaignEvent', 'Error']);
    expect(answers(table.gm)).toEqual([expect.objectContaining(UNPROVED)]);
    await expectBooked(table, 1);
    expectAllSeated(table);
    expectPrivate(table);
  });

  it('answers only the window that asked, and not after it is gone', async () => {
    const table = await openTable();
    const second = await table.seat('pid_gm');
    jest.useFakeTimers();
    table.clear();
    second.sent.length = 0;
    table.failAppend(true, false);
    await order(table.gm);
    expect(waiting(table)).toBe(1);
    table.gm.close();
    await flush();
    expect(waiting(table)).toBe(0);
    const heard = table.gm.sent.length;

    table.readable();
    await jest.advanceTimersByTimeAsync(10_000);
    expect(table.gm.sent).toHaveLength(heard);
    expect(answers(second)).toEqual([]);
    expect(kinds(second).filter((kind) => kind === 'CampaignEvent')).toEqual([
      'CampaignEvent',
    ]);
    expect(await table.spends()).toBe(1);

    // The window that took over may ask for the same order.
    await order(second);
    expect(answers(second)).toEqual([expect.objectContaining(ACK)]);
    expect(await table.spends()).toBe(1);
  });

  it('leaves nothing waiting for a sender who left while it was saved', async () => {
    const table = await openTable();
    jest.useFakeTimers();
    table.clear();
    table.failAppend(true, false, () => table.gm.close());
    await order(table.gm);
    expect(waiting(table)).toBe(0);
    // A game master who really left is still reported away.
    expect(kinds(table.guest)).toEqual(['MatchPaused']);
    table.readable();
    await jest.advanceTimersByTimeAsync(10_000);
    expect(answers(table.gm)).toEqual([]);
    expect(kinds(table.guest)).toEqual(['MatchPaused', 'CampaignEvent']);
  });

  it('stops the pending read and the answer when the campaign closes', async () => {
    const table = await sendOrder(true, false);
    registry.dispose(MATCH_ID);
    expect(waiting(table)).toBe(0);
    table.readable();
    const read = jest.spyOn(
      table.entry.host.getEventLog(),
      'getCampaignEvents',
    );
    await jest.advanceTimersByTimeAsync(10_000);
    expect(read).not.toHaveBeenCalled();
    expect(answers(table.gm)).toEqual([]);
    expect(kinds(table.guest)).not.toContain('CampaignEvent');
  });

  it.each(['the log before the save', 'a listener after it'])(
    'still ends the connection over a failure of %s',
    async (what) => {
      const table = await openTable();
      table.clear();
      if (what === 'a listener after it')
        table.entry.host.subscribe(() => {
          throw new Error(SECRET);
        });
      else
        jest
          .spyOn(table.eventStore, 'highestSequence')
          .mockRejectedValueOnce(new Error(SECRET));
      await order(table.gm);
      expect(table.gm.closes).toEqual([
        { code: 1008, reason: 'dispatch-failed' },
      ]);
      expect(kinds(table.guest)).toContain('MatchPaused');
      expect(JSON.stringify(table.gm.sent)).not.toContain('private');
    },
  );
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

  it('keeps the game master when the log cannot be read before a day', async () => {
    const table = await openTable();
    await table.proposeDay();
    await table.catchUp();
    table.clear();
    table.failReads();
    await table.decide('p');
    expect(table.gm.readyState).toBe(1);
    expect(table.entry.syncSession.isPaused()).toBe(false);
    expect(table.gm.sent).toEqual([UNCONFIRMED]);
    expect([...table.guest.sent, ...table.other.sent]).toEqual([]);
    expect(table.entry.arbiter.getPendingProposals()).toHaveLength(1);

    table.readable();
    await table.decide('p');
    expect(decisions(table.guest)).toEqual([
      expect.objectContaining({ status: 'committed', proposalId: 'p' }),
    ]);
    expect(table.entry.host.getState().day).toBe(1);
  });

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

describe('an unconfirmed save that nobody decides again', () => {
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask'] });
  });
  afterEach(() => {
    registry.dispose(MATCH_ID);
    jest.useRealTimers();
  });
  const later = async (ms: number): Promise<void> => {
    await jest.advanceTimersByTimeAsync(ms);
    await flush();
  };

  it.each([
    ['was saved', true, { status: 'committed' }, 1],
    ['was not saved', false, { reason: 'not-saved' }, 0],
  ] as const)(
    'is answered by itself once the log can be read (it %s)',
    async (_name, saved, answer, charged) => {
      const table = await openTable();
      const { gm, guest, other } = table;
      await table.propose('p');
      table.failAppend(saved, false);
      await table.decide('p');
      table.clear();

      // Still unknown: nobody hears of a success or a failure.
      await later(5_000);
      expect([...gm.sent, ...guest.sent, ...other.sent]).toEqual([]);
      expect(table.entry.arbiter.getPendingProposals()).toHaveLength(1);

      table.readable();
      await later(5_000);
      for (const socket of [gm, guest, other]) {
        expect(kinds(socket)).toEqual([
          ...Array.from({ length: charged }, () => 'CampaignEvent'),
          'CampaignDecision',
        ]);
        expect(decisions(socket)).toEqual([
          expect.objectContaining({ proposalId: 'p', ...answer }),
        ]);
      }
      expect(table.entry.arbiter.getPendingProposals()).toEqual([]);

      // It is settled for good.
      await table.decide('p');
      await later(40_000);
      expect(decisions(guest)).toHaveLength(1);
      expect(await table.spends()).toBe(charged);
      expect(table.entry.host.getState().balance).toBe(START - charged * COST);
    },
  );

  it('is answered when the order arrived but its receipt could not be read', async () => {
    const table = await openTable();
    await table.propose('p');
    table.clear();
    const append = table.eventStore.appendCommandBatch;
    let receipt!: jest.SpyInstance;
    jest
      .spyOn(table.eventStore, 'appendCommandBatch')
      .mockImplementationOnce(async (campaignId, input) => {
        await append(campaignId, input);
        receipt = jest
          .spyOn(table.eventStore, 'getCommandReceipt')
          .mockRejectedValue(new Error(SECRET));
        throw new Error(SECRET);
      });
    await table.decide('p');
    expect(kinds(table.guest)).toEqual(['CampaignEvent']);
    receipt.mockRestore();
    await later(5_000);
    expect(decisions(table.guest)).toEqual([
      expect.objectContaining({ status: 'committed', proposalId: 'p' }),
    ]);
    expect(await table.spends()).toBe(1);
  });

  it('is answered once when the game master decides first', async () => {
    const table = await openTable();
    await table.propose('p');
    table.failAppend(true, false);
    await table.decide('p');
    table.clear();
    table.readable();
    await table.decide('p', 'veto');
    await later(40_000);
    expect(decisions(table.guest)).toEqual([
      expect.objectContaining({ status: 'committed' }),
    ]);
  });

  it('is left alone once the session has ended', async () => {
    const table = await openTable();
    await table.propose('p');
    table.failAppend(true, false);
    await table.decide('p');
    table.entry.arbiter.close();
    table.clear();
    table.readable();
    await later(40_000);
    expect(decisions(table.guest)).toEqual([]);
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

  it.each([true, false])(
    'never says that an order was not saved when the session closed over it (saved: %s)',
    async (saved) => {
      const table = await openTable('auto-approve');
      table.clear();
      const { eventStore, guest } = table;
      const append = eventStore.appendCommandBatch;
      jest
        .spyOn(eventStore, 'appendCommandBatch')
        .mockImplementationOnce(async (campaignId, input) => {
          if (saved) await append(campaignId, input);
          table.failReads();
          registry.dispose(MATCH_ID);
          throw new Error(SECRET);
        });
      await table.propose('p');
      expect(decisions(guest)).toEqual([]);
      // The page connects again and asks, as after any lost connection.
      expect(guest.closes).toEqual([{ code: 1008, reason: 'dispatch-failed' }]);
      expect(JSON.stringify(guest.sent)).not.toContain('private');
      table.readable();
      expect(await table.spends()).toBe(saved ? 1 : 0);

      const next = await openTable('auto-approve');
      await next.propose('p');
      expect(decisions(next.guest).at(-1)).toMatchObject({
        status: 'committed',
        proposalId: 'p',
      });
      expect(await next.spends()).toBe(1);
      expect(next.entry.host.getState().balance).toBe(START - COST);
    },
  );

  it('turns away a day while the log cannot be read, and takes it later', async () => {
    const table = await openTable('auto-approve');
    await table.catchUp();
    table.clear();
    table.failReads();
    await table.proposeDay();
    expect(decisions(table.guest)).toContainEqual(NOT_SAVED);
    expect(table.guest.readyState).toBe(1);
    table.readable();
    await table.proposeDay();
    expect(decisions(table.guest).at(-1)).toMatchObject({
      status: 'committed',
    });
    expect(table.entry.host.getState().day).toBe(1);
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
