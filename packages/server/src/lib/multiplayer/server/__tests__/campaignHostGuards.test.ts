/**
 * What the host asks before it commits, while another server process writes
 * to the same campaign. Catching up with the log takes time and brings in
 * that process's orders, so a session that closed, a seat that went or a
 * balance that changed meanwhile has to count for the order that waited.
 */

import Database from 'better-sqlite3';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { ICampaignEventStore } from '@/lib/campaign/sync/ICampaignEventStore';
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type {
  CampaignHostCommand,
  ICampaignEvent,
} from '@/types/campaign/CampaignSync';
import type { ICoopBattleConsequences } from '@/types/campaign/CoopBattleConsequences';
import type { GmArbitrationMode } from '@/types/campaign/CoopCampaign';

import { JournalCampaignEventStore } from '@/lib/campaign/sync/JournalCampaignEventStore';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { CampaignMatchHost } from '@/lib/multiplayer/server/CampaignMatchHost';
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

const CAMPAIGN_ID = 'campaign-guards';
const MATCH_ID = 'match-guards';
const GM = 'pid_gm';
const GUEST = 'pid_guest';
const START = 100_000;
const COST = 50_000;

let dir: string;
let registry: CampaignHostRegistry;
let otherProcess: Database.Database;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'host-guards-'));
  resetSQLiteService();
  getSQLiteService({ path: path.join(dir, 'j.db') }).initialize();
  otherProcess = new Database(path.join(dir, 'j.db'));
  registry = new CampaignHostRegistry();
});
afterEach(async () => {
  jest.restoreAllMocks();
  registry.dispose(MATCH_ID);
  otherProcess.close();
  resetSQLiteService();
  await rm(dir, { recursive: true, force: true });
});

const spend = (amount: number, intentId: string): CampaignHostCommand => ({
  campaignId: CAMPAIGN_ID,
  intentId,
  kind: 'SpendFunds',
  payload: { amount, reason: 'repairs' },
});

/** This process's host, and one of another process on the same database. */
async function openHosts(arbitrationMode: GmArbitrationMode = 'host-review') {
  const state = { ...createEmptyCampaignState(CAMPAIGN_ID), balance: START };
  const entry = await registry.register(MATCH_ID, {
    campaignId: CAMPAIGN_ID,
    hostPlayerId: GM,
    roomCode: 'ABC234',
    arbitrationMode,
    state,
  });
  const otherStore = new JournalCampaignEventStore(
    new SQLiteEventJournal(otherProcess, nowIso),
  );
  const elsewhere = new CampaignMatchHost({
    campaignId: CAMPAIGN_ID,
    hostPlayerId: GM,
    eventStore: otherStore,
    initialState: state,
  });
  await elsewhere.open();
  const { eventStore: store } = entry.host as unknown as {
    eventStore: Required<ICampaignEventStore>;
  };
  /** Every saved order, without the opening one. */
  const orders = async (): Promise<readonly ICampaignEvent[]> =>
    (await otherStore.getEvents(CAMPAIGN_ID, 0)).slice(1);
  return { entry, host: entry.host, elsewhere, store, orders };
}

type Hosts = Awaited<ReturnType<typeof openHosts>>;

const BATTLE: ICoopBattleConsequences = {
  campaignId: CAMPAIGN_ID,
  matchId: 'battle',
  fundsDelta: -100,
  fundsReason: 'battle',
  salvageValue: 0,
  rosterChanges: [],
};

const LAUNCH = {
  matchId: 'match-battle',
  coopMission: {
    campaignId: CAMPAIGN_ID,
    sessionId: MATCH_ID,
    missionId: 'mission',
    acceptedHead: { branchId: 'root', revision: 1, effectiveGeneration: 1 },
    requestFingerprint: 'fingerprint',
    deployingPlayerIds: [GM],
  },
} as unknown as IMatchMeta;

const pickForce = (host: CampaignMatchHost) =>
  host.chooseMissionForce({
    actorId: GM,
    pick: { missionId: 'mission', playerId: GM, choice: 'command-hq' },
    isParticipant: () => true,
  });

/** Every way to commit, and what it answers once the session is closed. */
const DOORS: readonly [
  name: string,
  commit: (host: CampaignMatchHost) => Promise<unknown>,
  closed: Record<string, unknown>,
][] = [
  [
    'an order',
    (host) => host.applyHostIntent(spend(1, 'here')),
    { ok: false, reason: 'session-closed' },
  ],
  [
    'an order inside a batch',
    (host) =>
      host.runBatchExclusive(({ applyHostIntent }) =>
        applyHostIntent(spend(1, 'here')),
      ),
    { ok: false, reason: 'session-closed' },
  ],
  [
    'a salvage credit',
    (host) => host.creditSalvagePool(70),
    { ok: false, reason: 'session-closed' },
  ],
  [
    'a roster change',
    (host) =>
      host.applyRosterUnitChange(CAMPAIGN_ID, 'added', {
        unitId: 'unit',
        designation: 'Atlas AS7-D',
        status: 'operational',
      }),
    { ok: false, reason: 'session-closed' },
  ],
  ['a force pick', pickForce, { ok: false, reason: 'session-closed' }],
  [
    'a mission launch',
    (host) =>
      host
        .announceMissionLaunched(LAUNCH)
        .catch((error: { code?: string }) => ({ code: error.code })),
    { code: 'COOP_MISSION_INVALID_SESSION' },
  ],
  [
    'a battle result',
    (host) => host.commitCombatOutcomeConsequences(BATTLE),
    { kind: 'rejected', reason: 'session-closed' },
  ],
];

describe('a session that closes while an order is being decided', () => {
  it.each(DOORS)(
    'does not save %s once the catch-up is over',
    async (_name, commit, closed) => {
      const { host, elsewhere, orders } = await openHosts();
      await elsewhere.applyHostIntent(spend(1, 'elsewhere'));
      host.subscribe(() => host.close());

      expect(await commit(host)).toMatchObject(closed);

      expect(await orders()).toHaveLength(1);
    },
  );

  it.each(DOORS)('saves %s while it stays open', async (_name, commit) => {
    const { host, elsewhere, orders } = await openHosts();
    await elsewhere.applyHostIntent(spend(1, 'elsewhere'));

    await commit(host);

    expect(await orders()).toHaveLength(2);
  });

  it.each([
    [
      'an order, during the look for its receipt',
      'getCommandReceipt',
      (host: CampaignMatchHost) => host.applyHostIntent(spend(1, 'here')),
    ],
    ['a force pick, during the read of the others', 'getEvents', pickForce],
  ] as const)('does not save %s', async (_name, read, commit) => {
    const { host, store, orders } = await openHosts();
    const real = store[read] as (...input: unknown[]) => Promise<never>;
    jest.spyOn(store, read).mockImplementationOnce(async (...input) => {
      host.close();
      return real(...input);
    });

    expect(await commit(host)).toMatchObject({
      ok: false,
      reason: 'session-closed',
    });

    expect(await orders()).toEqual([]);
  });

  it('still answers for a battle that was already saved', async () => {
    const { host, elsewhere, orders } = await openHosts();
    await elsewhere.commitCombatOutcomeConsequences(BATTLE);
    host.close();

    expect(await host.commitCombatOutcomeConsequences(BATTLE)).toMatchObject({
      kind: 'duplicate',
    });
    expect(await orders()).toHaveLength(1);
  });
});

it('takes over an order another process saved for the same command meanwhile', async () => {
  const { host, elsewhere, orders } = await openHosts();

  const answer = await host.runBatchExclusive(async ({ applyHostIntent }) => {
    await elsewhere.applyHostIntent(spend(COST, 'same'));
    return applyHostIntent(spend(COST, 'same'));
  });

  expect(answer.ok).toBe(true);
  expect(await orders()).toHaveLength(1);
  expect(host.getState().balance).toBe(START - COST);
});

/** A session with the game master and one player on real sockets and seats. */
async function openTable(mode: GmArbitrationMode) {
  const hosts = await openHosts(mode);
  const seats = createCampaignSessionMembershipPort();
  let onAsked: () => void = () => undefined;
  /** Answers first: what `onAsked` starts is too late for this answer. */
  const watched =
    (ask: typeof seats.isActive): typeof seats.isActive =>
    (campaignId, sessionId, playerId) => {
      const answer = ask(campaignId, sessionId, playerId);
      if (playerId === GUEST) onAsked();
      return answer;
    };
  const membership = {
    ...seats,
    isActive: watched(seats.isActive),
    isRevoked: watched(seats.isRevoked),
  };
  const sit = async (playerId: string): Promise<MockWireSocket> => {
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
      role: playerId === GM ? 'host' : 'guest',
      roomCode: 'ABC234',
    });
    await flush();
    return socket;
  };
  const gm = await sit(GM);
  const guest = await sit(GUEST);
  expect(seats.isActive(CAMPAIGN_ID, MATCH_ID, GUEST)).toBe(true);

  const propose = async (): Promise<void> => {
    guest.inbound({
      kind: 'CampaignProposal',
      matchId: MATCH_ID,
      ts: nowIso(),
      playerId: GUEST,
      proposal: {
        proposalId: 'p',
        campaignId: CAMPAIGN_ID,
        proposingPlayerId: GUEST,
        ts: nowIso(),
        intent: spend(COST, 'proposed'),
      },
    });
    await flush();
  };
  const approve = async (): Promise<void> => {
    gm.inbound({
      kind: 'CampaignDecision',
      matchId: MATCH_ID,
      ts: nowIso(),
      playerId: GM,
      proposalId: 'p',
      decision: 'approve',
    });
    await flush();
  };
  return {
    ...hosts,
    seats,
    guest,
    propose,
    approve,
    watchSeat: (then: () => void) => {
      onAsked = then;
    },
  };
}

type Table = Awaited<ReturnType<typeof openTable>>;

const flush = async (): Promise<void> => {
  for (let i = 0; i < 600; i += 1) await Promise.resolve();
};

/**
 * The different answers the player heard about the proposal, refusals
 * included. Who proposed hears a decision twice: by itself and with the others.
 */
const answers = (socket: MockWireSocket): unknown[] => {
  const heard = socket.sent.flatMap((message) =>
    message.kind === 'CampaignDecision'
      ? [message.result]
      : message.kind === 'Error'
        ? [{ code: message.code, reason: message.reason }]
        : [],
  );
  return Array.from(
    new Map(heard.map((answer) => [JSON.stringify(answer), answer])).values(),
  );
};

const spent = async ({ orders }: Hosts): Promise<number> =>
  (await orders()).filter(({ type }) => type === 'FundsChanged').length;

/** The other process removes the player: the log first, then the seat. */
async function removeGuest({ elsewhere, seats }: Table): Promise<void> {
  const removed = await elsewhere.applyHostIntent({
    campaignId: CAMPAIGN_ID,
    intentId: 'remove',
    kind: 'RemoveParticipant',
    payload: { participantId: GUEST },
  });
  expect(removed.ok).toBe(true);
  seats.revoke({
    campaignId: CAMPAIGN_ID,
    sessionId: MATCH_ID,
    participantId: GUEST,
    revokedAt: nowIso(),
  });
}

/**
 * Lets `send` wait for the lock. Once it is its turn, the player is removed
 * elsewhere: when the host first looks for the end of its log, or as soon as it has asked
 * about the player's seat. Reads of the log here end after the removal does.
 */
async function removedInTurn(
  table: Table,
  when: 'before the seat is asked about' | 'after the seat was asked about',
  send: () => Promise<void>,
): Promise<void> {
  const { host, store, watchSeat } = table;
  const turn = Promise.withResolvers<void>();
  const held = host.runBatchExclusive(() => turn.promise);
  await send();

  let removal: Promise<void> | undefined;
  const remove = (): void => {
    removal ??= removeGuest(table);
  };
  if (when === 'after the seat was asked about') watchSeat(remove);
  for (const read of [
    'highestSequence',
    'getEvents',
    'getCommandReceipt',
  ] as const) {
    const real = store[read] as (...input: unknown[]) => Promise<never>;
    jest.spyOn(store, read).mockImplementation(async (...input) => {
      if (
        when === 'before the seat is asked about' &&
        read === 'highestSequence'
      )
        remove();
      await removal;
      return real(...input);
    });
  }
  turn.resolve();
  await held;
  await host.whenIdle();
  await flush();
  await removal;
  expect(removal).toBeDefined();
}

const removalTimes = [
  'before the seat is asked about',
  'after the seat was asked about',
] as const;

describe('a player another process removes while their order waits', () => {
  const revoked = { code: 'AUTH_REJECTED', reason: 'membership-revoked' };

  it.each(removalTimes)(
    'has no proposal approved by itself, removed %s',
    async (when) => {
      const table = await openTable('auto-approve');

      await removedInTurn(table, when, table.propose);

      expect(await spent(table)).toBe(0);
      expect(answers(table.guest)).toEqual([revoked]);
    },
  );

  it.each(removalTimes)(
    'has no proposal approved by the game master, removed %s',
    async (when) => {
      const table = await openTable('host-review');
      await table.propose();
      table.guest.sent.length = 0;

      await removedInTurn(table, when, table.approve);

      expect(await spent(table)).toBe(0);
      expect(answers(table.guest)).toEqual([revoked]);
    },
  );

  it('has no battle result saved', async () => {
    const table = await openTable('host-review');
    const { host, seats, orders } = table;
    let result: Promise<unknown> | undefined;

    await removedInTurn(table, 'before the seat is asked about', async () => {
      result = host.commitCombatOutcomeConsequences(BATTLE, () =>
        seats.isRevoked(CAMPAIGN_ID, MATCH_ID, GUEST),
      );
    });

    expect(await result).toEqual({
      kind: 'rejected',
      reason: 'refused-in-turn',
    });
    expect((await orders()).map(({ type }) => type)).toEqual([
      'ParticipantRemoved',
    ]);
  });
});

describe('a proposal approved by itself after another process moved the money', () => {
  const grant = (amount: number): CampaignHostCommand => ({
    campaignId: CAMPAIGN_ID,
    intentId: 'grant',
    kind: 'ApplyGmIntervention',
    payload: {
      interventionId: 'grant',
      summary: 'Correction',
      deltaCBills: amount,
    },
  });

  it('is paid from money that came in', async () => {
    const table = await openTable('auto-approve');
    await table.host.applyHostIntent(spend(START, 'everything'));
    await table.elsewhere.applyHostIntent(grant(COST));

    await table.propose();

    expect(answers(table.guest)).toEqual([
      expect.objectContaining({ status: 'committed', proposalId: 'p' }),
    ]);
    expect(table.host.getState().balance).toBe(0);
  });

  it('is refused for money that is gone', async () => {
    const table = await openTable('auto-approve');
    await table.elsewhere.applyHostIntent(spend(START, 'everything'));

    await table.propose();

    expect(answers(table.guest)).toEqual([
      expect.objectContaining({
        status: 'mechanically-rejected',
        reason: 'insufficient-funds',
      }),
    ]);
    expect(await spent(table)).toBe(1);
  });
});
