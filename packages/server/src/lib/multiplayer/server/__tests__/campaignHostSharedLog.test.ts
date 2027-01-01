/**
 * Two writers on one campaign log. A second server process on the same
 * database is not kept out, and its orders move the log under a host that
 * holds its state in memory. That host must never have an order accepted that
 * it judged by the state from before. Each writer here has its own SQLite
 * connection to one file, as two processes do.
 */

import Database from 'better-sqlite3';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { UnsequencedCampaignEvent } from '@/lib/multiplayer/server/CampaignMatchHostIntent';
import type {
  CampaignEventScope,
  ICampaignEvent,
  ICampaignIntent,
} from '@/types/campaign/CampaignSync';

import { replayCampaignEvents } from '@/lib/campaign/sync/applyCampaignEvent';
import { JournalCampaignEventStore } from '@/lib/campaign/sync/JournalCampaignEventStore';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { CampaignMatchHost } from '@/lib/multiplayer/server/CampaignMatchHost';
import { CampaignSyncSession } from '@/lib/multiplayer/server/CampaignSyncSession';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import { nowIso } from '@/types/multiplayer/Protocol';

const ID = 'campaign-two-writers';
const GM = 'pid-gm';
const TOO_MUCH = 'insufficient-funds';

let dir: string;
let connections: Database.Database[];

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'two-writers-'));
  connections = [];
  resetSQLiteService();
  getSQLiteService({ path: path.join(dir, 'j.db') }).initialize();
});
afterEach(async () => {
  jest.restoreAllMocks();
  for (const db of connections) db.close();
  resetSQLiteService();
  await rm(dir, { recursive: true, force: true });
});

function newStore(): JournalCampaignEventStore {
  const db = new Database(path.join(dir, 'j.db'));
  connections.push(db);
  return new JournalCampaignEventStore(new SQLiteEventJournal(db, nowIso));
}

async function writer(balance = 1_000_000) {
  const store = newStore();
  const host = new CampaignMatchHost({
    campaignId: ID,
    hostPlayerId: GM,
    eventStore: store,
    initialState: { ...createEmptyCampaignState(ID), balance },
  });
  await host.open();
  const heard: ICampaignEvent[] = [];
  host.subscribe((event) => heard.push(event));
  return { host, store, heard };
}

const spend = (amount: number, intentId: string): ICampaignIntent => ({
  campaignId: ID,
  intentId,
  kind: 'SpendFunds',
  payload: { amount, reason: 'repairs' },
});

const saved = () => newStore().getEvents(ID, 0);

/** Every event after the opening one, and that the log is one unbroken run. */
async function orders(): Promise<readonly ICampaignEvent[]> {
  const events = await saved();
  expect(events.map(({ sequence }) => sequence)).toEqual(
    events.map((_event, index) => index),
  );
  return events.slice(1);
}

/** The host holds what the log says, and has told everybody all of it once. */
async function expectInStep({
  host,
  heard,
}: Awaited<ReturnType<typeof writer>>): Promise<void> {
  expect(host.getState()).toEqual(replayCampaignEvents(ID, await saved()));
  expect(heard).toEqual(await orders());
}

/** Lets `other` commit after this host's judgement and before its append. */
function raceOnce(
  store: JournalCampaignEventStore,
  other: () => Promise<unknown>,
): void {
  const append = store.appendCommandBatch;
  jest
    .spyOn(store, 'appendCommandBatch')
    .mockImplementationOnce(async (id, input) => {
      await other();
      return append(id, input);
    });
}

/** Lets `other` commit once the append has looked for a receipt in vain. */
function raceAfterLookup(
  store: JournalCampaignEventStore,
  other: () => Promise<unknown>,
): void {
  raceOnce(store, async () => {
    const lookup = store.getCommandReceipt;
    jest
      .spyOn(store, 'getCommandReceipt')
      .mockImplementationOnce(async (...asked) => {
        const found = await lookup(...asked);
        await other();
        return found;
      });
  });
}

describe('a log that grew while the host was idle', () => {
  it('judges the next spend by the balance the other writer left', async () => {
    const first = await writer();
    const second = await writer();
    expect((await second.host.applyHostIntent(spend(900_000, 'b'))).ok).toBe(
      true,
    );

    expect(await first.host.applyHostIntent(spend(900_000, 'a'))).toMatchObject(
      { ok: false, reason: TOO_MUCH },
    );

    expect(await orders()).toHaveLength(1);
    expect(first.host.getState().balance).toBe(100_000);
    await expectInStep(first);
  });

  it('commits an affordable spend on top of the other one', async () => {
    const first = await writer();
    const second = await writer();
    await second.host.applyHostIntent(spend(300_000, 'b'));

    expect((await first.host.applyHostIntent(spend(200_000, 'a'))).ok).toBe(
      true,
    );

    expect(first.host.getState().balance).toBe(500_000);
    await expectInStep(first);
  });

  it('adds a salvage credit to the pool the other writer left', async () => {
    const first = await writer();
    const second = await writer();
    expect((await second.host.creditSalvagePool(500)).ok).toBe(true);

    expect((await first.host.creditSalvagePool(70)).ok).toBe(true);

    expect(first.host.getState().salvagePool).toBe(570);
    await expectInStep(first);
  });

  it('judges a battle debit by the balance the other writer left', async () => {
    const first = await writer();
    const second = await writer();
    await second.host.applyHostIntent(spend(900_000, 'b'));

    await expect(
      first.host.commitCombatOutcomeConsequences({
        campaignId: ID,
        matchId: 'battle',
        fundsDelta: -900_000,
        fundsReason: 'battle',
        salvageValue: 0,
        rosterChanges: [],
      }),
    ).resolves.toMatchObject({ kind: 'rejected', reason: TOO_MUCH });

    expect(await orders()).toHaveLength(1);
    await expectInStep(first);
  });

  it('adopts a save on top of the other order, and tells of both', async () => {
    const first = await writer();
    const second = await writer();
    const third = await writer();
    await second.host.applyHostIntent(spend(300_000, 'b'));

    await first.host.adoptSavedCheckpoint(() =>
      third.host.applyHostIntent(spend(200_000, 'c')),
    );

    expect(first.host.getState().balance).toBe(500_000);
    await expectInStep(first);
    expect((await first.host.applyHostIntent(spend(1, 'a'))).ok).toBe(true);
    await expectInStep(first);
  });
});

describe('a host that loses a race', () => {
  it('refuses, takes over the other order, and judges the retry by it', async () => {
    const first = await writer();
    const second = await writer();
    raceOnce(first.store, () =>
      second.host.applyHostIntent(spend(900_000, 'b')),
    );

    expect(await first.host.applyHostIntent(spend(900_000, 'a'))).toMatchObject(
      { ok: false, reason: 'lost-race', head: { revision: 2 } },
    );
    expect(first.host.getState().balance).toBe(100_000);
    await expectInStep(first);

    expect(await first.host.applyHostIntent(spend(900_000, 'a'))).toMatchObject(
      { ok: false, reason: TOO_MUCH },
    );
    expect(await orders()).toHaveLength(1);
  });

  it.each([
    [
      'an order',
      ({ host }: Awaited<ReturnType<typeof writer>>) =>
        host.applyHostIntent(spend(900_000, 'a')),
    ],
    [
      'a battle debit',
      ({ host }: Awaited<ReturnType<typeof writer>>) =>
        host.commitCombatOutcomeConsequences({
          campaignId: ID,
          matchId: 'battle',
          fundsDelta: -900_000,
          fundsReason: 'battle',
          salvageValue: 0,
          rosterChanges: [],
        }),
    ],
  ])(
    'does not save %s judged just before the other order landed',
    async (_name, act) => {
      const first = await writer();
      const second = await writer();
      const head = first.store.highestSequence;
      jest
        .spyOn(first.store, 'highestSequence')
        .mockImplementationOnce(async (id) => {
          const before = await head(id);
          await second.host.applyHostIntent(spend(900_000, 'b'));
          return before;
        });

      await act(first).catch(() => undefined);

      expect(await orders()).toHaveLength(1);
      await expectInStep(first);
    },
  );

  it('never takes the order of the other writer for its own', async () => {
    const first = await writer();
    const second = await writer();
    // Neither credit has an id of its own, so both name the same position.
    raceOnce(first.store, () => second.host.creditSalvagePool(500));

    expect(await first.host.creditSalvagePool(70)).toMatchObject({
      ok: false,
      reason: 'lost-race',
    });
    expect(await orders()).toHaveLength(1);
    expect((await first.host.creditSalvagePool(70)).ok).toBe(true);

    expect(first.host.getState().salvagePool).toBe(570);
    await expectInStep(first);
  });

  it.each([
    ['before', raceOnce],
    ['after', raceAfterLookup],
  ])(
    'distinguishes two identical credits without IDs in the same millisecond, raced %s the last receipt lookup',
    async (_when, race) => {
      const first = await writer();
      const second = await writer();
      jest
        .spyOn(Date.prototype, 'toISOString')
        .mockReturnValue('2026-12-31T12:00:01.000Z');
      race(first.store, () => second.host.creditSalvagePool(70));

      expect(await first.host.creditSalvagePool(70)).toMatchObject({
        ok: false,
        reason: 'lost-race',
      });
      expect(first.host.getState().salvagePool).toBe(70);
      expect((await first.host.creditSalvagePool(70)).ok).toBe(true);
      expect(first.host.getState().salvagePool).toBe(140);
      await expectInStep(first);
    },
  );

  it('adopts a retried order the other writer committed at another time after the last receipt lookup', async () => {
    const first = await writer();
    const second = await writer();
    const order = spend(900_000, 'shared-order');
    raceAfterLookup(first.store, async () => {
      const clock = jest
        .spyOn(Date.prototype, 'toISOString')
        .mockReturnValue('2026-12-31T12:00:01.000Z');
      await second.host.applyHostIntent(order);
      clock.mockRestore();
    });

    const answer = await first.host.applyHostIntent(order);
    expect(answer).toEqual({ ok: true, events: await orders() });
    expect(first.host.getState().balance).toBe(100_000);
    expect(await orders()).toHaveLength(1);
    await expectInStep(first);
  });

  it.each(['receipt lookup', 'append'])(
    'adopts a retried order the other writer committed during %s',
    async (during) => {
      const first = await writer();
      const second = await writer();
      const order = spend(900_000, 'shared-order');
      const commit = () => second.host.applyHostIntent(order);
      if (during === 'append') {
        raceOnce(first.store, commit);
      } else {
        const receipt = first.store.getCommandReceipt;
        jest
          .spyOn(first.store, 'getCommandReceipt')
          .mockImplementationOnce(async (...args) => {
            await commit();
            return receipt(...args);
          });
      }

      expect((await first.host.applyHostIntent(order)).ok).toBe(true);
      expect(first.host.getState().balance).toBe(100_000);
      expect(await orders()).toHaveLength(1);
      await expectInStep(first);
      expect((await first.host.applyHostIntent(order)).ok).toBe(true);
      await expectInStep(first);
    },
  );

  it.each(['before delivery', 'during append'])(
    'adopts a duplicate battle result committed %s without a second debit',
    async (when) => {
      const first = await writer();
      const second = await writer();
      const battle = {
        campaignId: ID,
        matchId: 'shared-battle',
        fundsDelta: -900_000,
        fundsReason: 'battle',
        salvageValue: 0,
        rosterChanges: [],
      };
      const commit = () => second.host.commitCombatOutcomeConsequences(battle);
      if (when === 'before delivery') await commit();
      else {
        const append = first.store.appendCombatOutcomeBatch;
        jest
          .spyOn(first.store, 'appendCombatOutcomeBatch')
          .mockImplementationOnce(async (...args) => {
            await commit();
            return append(...args);
          });
      }

      await expect(
        first.host.commitCombatOutcomeConsequences(battle),
      ).resolves.toMatchObject({ kind: 'duplicate' });
      expect(first.host.getState().balance).toBe(100_000);
      expect(await orders()).toHaveLength(1);
      await expectInStep(first);
      await expect(
        first.host.commitCombatOutcomeConsequences(battle),
      ).resolves.toMatchObject({ kind: 'duplicate' });
      await expectInStep(first);
    },
  );

  it('keeps the answer and retries a log that stops before the receipt', async () => {
    const first = await writer();
    const second = await writer();
    const opening = await saved();
    const battle = {
      campaignId: ID,
      matchId: 'unheard-battle',
      fundsDelta: -900_000,
      fundsReason: 'battle',
      salvageValue: 0,
      rosterChanges: [],
    };
    expect(
      (await second.host.commitCombatOutcomeConsequences(battle)).kind,
    ).toBe('committed');
    jest.spyOn(first.store, 'highestSequence').mockResolvedValueOnce(0);
    jest.spyOn(first.store, 'getEvents').mockResolvedValueOnce(opening);
    jest.useFakeTimers();
    try {
      expect(
        (await first.host.commitCombatOutcomeConsequences(battle)).kind,
      ).toBe('duplicate');
      expect(first.heard).toEqual([]);
      expect(first.host.getState().balance).toBe(1_000_000);
      await jest.advanceTimersByTimeAsync(1000);
      await first.host.whenIdle();
      expect(first.host.getState().balance).toBe(100_000);
      await expectInStep(first);
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      jest.useRealTimers();
      first.host.close();
    }
  });

  it('refuses a battle debit it lost the race with, and judges it again', async () => {
    const first = await writer();
    const second = await writer();
    const append = first.store.appendCombatOutcomeBatch;
    jest
      .spyOn(first.store, 'appendCombatOutcomeBatch')
      .mockImplementationOnce(async (id, input) => {
        await second.host.applyHostIntent(spend(900_000, 'b'));
        return append(id, input);
      });
    const battle = {
      campaignId: ID,
      matchId: 'battle',
      fundsDelta: -900_000,
      fundsReason: 'battle',
      salvageValue: 0,
      rosterChanges: [],
    };

    await expect(
      first.host.commitCombatOutcomeConsequences(battle),
    ).rejects.toMatchObject({ name: 'CampaignEventSequenceCollisionError' });
    await expectInStep(first);
    await expect(
      first.host.commitCombatOutcomeConsequences(battle),
    ).resolves.toMatchObject({ kind: 'rejected', reason: TOO_MUCH });
    expect(await orders()).toHaveLength(1);
  });

  it('takes no order while the log cannot be read, and then recovers', async () => {
    const first = await writer();
    const second = await writer();
    const unreadable = jest
      .spyOn(first.store, 'getEvents')
      .mockRejectedValue(new Error('io'));
    raceOnce(first.store, () =>
      second.host.applyHostIntent(spend(900_000, 'b')),
    );

    expect(await first.host.applyHostIntent(spend(900_000, 'a'))).toMatchObject(
      { ok: false, reason: 'lost-race' },
    );
    await expect(
      first.host.applyHostIntent(spend(900_000, 'a')),
    ).rejects.toThrow('io');
    expect(first.heard).toEqual([]);
    expect(await orders()).toHaveLength(1);

    unreadable.mockRestore();
    expect(await first.host.applyHostIntent(spend(900_000, 'a'))).toMatchObject(
      { ok: false, reason: TOO_MUCH },
    );
    await expectInStep(first);
  });

  it('publishes nothing the log cannot prove', async () => {
    const first = await writer();
    const second = await writer();
    await second.host.applyHostIntent(spend(900_000, 'b'));
    jest
      .spyOn(first.store, 'getRecordedStateDigest')
      .mockResolvedValue('0'.repeat(64));

    await expect(
      first.host.applyHostIntent(spend(1, 'a')),
    ).rejects.toMatchObject({ name: 'CampaignProjectionDivergenceError' });

    expect(first.heard).toEqual([]);
    expect(await orders()).toHaveLength(1);
    first.host.close();
  });

  it('takes the opening of the other writer when both open an empty log', async () => {
    const store = newStore();
    const host = new CampaignMatchHost({
      campaignId: ID,
      hostPlayerId: GM,
      eventStore: store,
      initialState: { ...createEmptyCampaignState(ID), balance: 7 },
    });
    raceOnce(store, () => writer(1_000_000));

    await host.open();

    expect(host.getState().balance).toBe(1_000_000);
    expect(await orders()).toEqual([]);
  });
});

it('does not pass over an order that lands while the host opens', async () => {
  const second = await writer();
  const store = newStore();
  const read = store.getEvents;
  jest.spyOn(store, 'getEvents').mockImplementationOnce(async (...asked) => {
    const events = await read(...asked);
    await second.host.applyHostIntent(spend(900_000, 'b'));
    return events;
  });
  const host = new CampaignMatchHost({
    campaignId: ID,
    hostPlayerId: GM,
    eventStore: store,
    initialState: createEmptyCampaignState(ID),
  });
  await host.open();

  expect(await host.applyHostIntent(spend(900_000, 'a'))).toMatchObject({
    ok: false,
    reason: TOO_MUCH,
  });
  expect(await orders()).toHaveLength(1);
});

it('tells a closed host nothing of the other writer', async () => {
  const first = await writer();
  const second = await writer();
  await second.host.applyHostIntent(spend(900_000, 'b'));
  first.host.close();

  expect(await first.host.applyHostIntent(spend(1, 'a'))).toMatchObject({
    reason: 'session-closed',
  });
  // Nor does its last save fail over a log it no longer follows.
  jest.spyOn(first.store, 'getEvents').mockRejectedValue(new Error('io'));
  await first.host.adoptSavedCheckpoint(async () => undefined);

  expect(first.host.getState().balance).toBe(1_000_000);
  expect(first.heard).toEqual([]);
});

describe('what the players hear of the other writer', () => {
  const funds = (
    balance: number,
    scope: CampaignEventScope,
  ): UnsequencedCampaignEvent => ({
    type: 'FundsChanged',
    campaignId: ID,
    authorPlayerId: GM,
    ts: nowIso(),
    scope,
    payload: { delta: -1, reason: `to ${balance}`, balance },
  });

  it('sends each player only what they may see, once, in order', async () => {
    const first = await writer();
    const session = new CampaignSyncSession(first.host, { matchId: 'match' });
    const room = await session.open('ABC234');
    const guest: ICampaignEvent[] = [];
    const joined = await session.joinGuest(
      room,
      (event) => guest.push(event),
      'pid-guest',
    );
    expect(joined.ok).toBe(true);
    guest.length = 0;

    const second = await writer();
    await second.host._commitEventsForTests([funds(600_000, 'campaign')]);
    await second.host._commitEventsForTests([funds(500_000, 'gm')]);
    await second.host._commitEventsForTests([funds(400_000, 'campaign')]);
    // Not before this host has read and proved them.
    expect(guest).toEqual([]);

    expect((await first.host.applyHostIntent(spend(1, 'a'))).ok).toBe(true);

    expect(guest.map(({ sequence }) => sequence)).toEqual([1, 3, 4]);
    expect(JSON.stringify(guest)).not.toContain('500000');
    await expectInStep(first);
  });
});

it('reads the head once per order while nobody else writes', async () => {
  const { host, store } = await writer();
  const head = jest.spyOn(store, 'highestSequence');
  const read = jest.spyOn(store, 'getEvents');

  expect((await host.applyHostIntent(spend(1, 'a'))).ok).toBe(true);

  expect(head).toHaveBeenCalledTimes(1);
  expect(read).not.toHaveBeenCalled();
});
