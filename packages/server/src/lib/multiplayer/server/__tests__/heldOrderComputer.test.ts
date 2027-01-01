/**
 * The computer stops when the server cannot send an order it saved. Once that
 * order is out, or a rewind has removed it, the computer plays on by itself.
 * A stop for any other reason, and every other pause, stays as it was.
 */
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { GamePhase } from '@/types/gameplay';
import { logger } from '@/utils/logger';

import {
  CREW_MATCH,
  CrewBattle,
  fakeTimeouts,
} from './coopUnitControl.test-helpers';
import { retried } from './savedOrderRetry.test-helpers';

const COMPUTER = 'server:coop-opponent';

let battle: CrewBattle;

beforeEach(async () => {
  for (const level of ['warn', 'error'] as const)
    jest.spyOn(logger, level).mockImplementation(() => undefined);
  battle = await CrewBattle.open();
  fakeTimeouts();
});

afterEach(async () => {
  jest.useRealTimers();
  await battle.dispose();
  jest.restoreAllMocks();
});

const stored = () => battle.store.getEvents(CREW_MATCH);
const live = () => battle.host.getSessionForTests().events;
const ids = (events: readonly { id: string }[]) => events.map(({ id }) => id);
const outage = () =>
  jest.spyOn(battle.store, 'isCapabilityDbAvailable').mockReturnValue(false);
const held = (): string | undefined =>
  Reflect.get(battle.host, 'pendingJournalCommandId') as string | undefined;

/** What the host of the mission was told about pauses since `from`. */
const pauses = (from = 0) =>
  battle.sockets
    .get('host')!
    .frames.slice(from)
    .flatMap((frame: IServerMessage) =>
      frame.kind === 'MatchPaused'
        ? [frame.reason]
        : frame.kind === 'MatchResumed'
          ? ['resumed']
          : [],
    );

async function pass(milliseconds: number): Promise<void> {
  jest.advanceTimersByTime(milliseconds);
  await battle.host.whenIdle();
}

/** Plays on until the computer gives an order, which meets this fault. */
async function stopComputer(
  fault: () => void,
): Promise<{ readonly from: number }> {
  const append = battle.store.appendCommandBatch.bind(battle.store);
  let met = false;
  const saving = jest
    .spyOn(battle.store, 'appendCommandBatch')
    .mockImplementation(async (matchId, batch) => {
      if (batch.actorId === COMPUTER && !met) {
        met = true;
        fault();
      }
      return append(matchId, batch);
    });
  const from = battle.sockets.get('host')!.frames.length;
  for (let phases = 0; phases < 4 && !met; phases += 1)
    await battle.nextPhase('host').catch((error: unknown) => {
      // The answer to the order also names what became of the computer's.
      if (!met) throw error;
    });
  saving.mockRestore();
  expect(met).toBe(true);
  expect(battle.host.isPausedForReconnect()).toBe(true);
  expect(pauses(from)).toEqual(['opponent-fault']);
  return { from: battle.sockets.get('host')!.frames.length };
}

/** The computer's order is saved and held. */
async function holdComputerOrder() {
  let offline: ReturnType<typeof outage> | undefined;
  const { from } = await stopComputer(() => (offline = outage()));
  expect(held()).toMatch(/^coop-ai:/);
  const saved = await stored();
  expect(saved.length).toBeGreaterThan(live().length);
  return { from, saved, offline: offline! };
}

it('plays on by itself once the held order of the computer is out', async () => {
  const { from, saved, offline } = await holdComputerOrder();
  const heldEvents = saved.slice(live().length);
  offline.mockRestore();
  await retried(battle);
  expect(battle.host.isPausedForReconnect()).toBe(false);
  expect(pauses(from)).toEqual(['resumed']);
  const events = await stored();
  expect(events.slice(0, saved.length)).toEqual(saved);
  expect(ids(live())).toEqual(ids(events));
  for (const { frames } of battle.sockets.values())
    for (const { id } of heldEvents)
      expect(
        frames.filter(
          (frame) =>
            frame.kind === 'Event' &&
            (frame.event as { readonly id: string }).id === id,
        ).length,
      ).toBeLessThanOrEqual(1);
  await battle.nextPhase('host');
  expect(ids(live())).toEqual(ids(await stored()));
});

it('plays on although marking the delivery of the held order failed', async () => {
  const { from, saved, offline } = await holdComputerOrder();
  offline.mockRestore();
  jest
    .spyOn(battle.store, 'markPublicationsPublished')
    .mockRejectedValueOnce(new Error('the disk is busy'));
  await pass(10_000);
  await pass(10_000);
  expect(held()).toBeUndefined();
  expect(battle.host.isPausedForReconnect()).toBe(false);
  expect(pauses(from)).toEqual(['resumed']);
  expect((await stored()).slice(0, saved.length)).toEqual(saved);
  expect(ids(live())).toEqual(ids(await stored()));
  expect(await battle.store.listPendingPublications(CREW_MATCH)).toEqual([]);
});

it('stays stopped while the receipt of the held order does not match', async () => {
  const { from, saved, offline } = await holdComputerOrder();
  offline.mockRestore();
  const receipts = jest
    .spyOn(battle.store, 'getCommandReceipt')
    .mockResolvedValue(null);
  await pass(10_000);
  expect(held()).toBeDefined();
  expect(battle.host.isPausedForReconnect()).toBe(true);
  expect(pauses(from)).toEqual([]);
  expect(await stored()).toEqual(saved);
  receipts.mockRestore();
  await pass(10_000);
  expect(pauses(from)).toEqual(['resumed']);
});

it('stays stopped for as long as the order cannot be sent', async () => {
  const { from, saved, offline } = await holdComputerOrder();
  const heldEvents = saved.slice(live().length);
  for (let tries = 0; tries < 4; tries += 1) await pass(10_000);
  expect(battle.host.isPausedForReconnect()).toBe(true);
  expect(pauses(from)).toEqual([]);
  expect(await stored()).toEqual(saved);
  for (const { frames } of battle.sockets.values())
    for (const { id } of heldEvents)
      expect(JSON.stringify(frames)).not.toContain(id);
  offline.mockRestore();
  await pass(10_000);
  expect(pauses(from)).toEqual(['resumed']);
});

it('goes on waiting for a player who is away', async () => {
  const { from, offline } = await holdComputerOrder();
  await battle.away('ally');
  offline.mockRestore();
  await pass(10_000);
  expect(held()).toBeUndefined();
  expect(battle.host.isPausedForReconnect()).toBe(true);
  expect(pauses(from)).not.toContain('resumed');
  expect(pauses(from).at(-1)).toBe('peer-pending');
  await battle.join('ally');
  expect(battle.host.isPausedForReconnect()).toBe(false);
});

it('stays stopped after another fault, also when a held order goes out', async () => {
  const { from } = await stopComputer(() => {
    throw new Error('the disk is full');
  });
  expect(held()).toBeUndefined();
  const offline = outage();
  await battle.lose('ally');
  expect(held()).toBeDefined();
  offline.mockRestore();
  await pass(10_000);
  expect(held()).toBeUndefined();
  expect(battle.host.isPausedForReconnect()).toBe(true);
  expect(pauses(from)).not.toContain('resumed');
  expect(pauses(from).at(-1)).toBe('opponent-fault');
  // A player who comes back has the computer try again, as before.
  await battle.join('ally');
  expect(battle.host.isPausedForReconnect()).toBe(false);
});

it('stops again when the computer still cannot play after the order is out', async () => {
  const { from, offline } = await holdComputerOrder();
  offline.mockRestore();
  jest
    .spyOn(battle.store, 'appendCommandBatch')
    .mockRejectedValue(new Error('the disk is full'));
  await pass(10_000);
  expect(held()).toBeUndefined();
  jest.mocked(battle.store.appendCommandBatch).mockRestore();
  // Whether the computer is due again at once depends on the phase.
  const told = pauses(from);
  expect(told[0]).toBe('resumed');
  expect(battle.host.isPausedForReconnect()).toBe(told.length > 1);
});

it('plays on after a rewind has removed the held order', async () => {
  await battle.untilPhase(GamePhase.Movement);
  const target = (await stored()).at(-1)!.sequence;
  const { from, offline, saved } = await holdComputerOrder();
  offline.mockRestore();
  await battle.rewindTo(target);
  await battle.host.whenIdle();
  expect(held()).toBeUndefined();
  expect(battle.host.isPausedForReconnect()).toBe(false);
  expect(pauses(from)).toContain('resumed');
  expect(ids(live())).not.toContain(saved.at(-1)!.id);
  expect(ids(live())).toEqual(ids(await stored()));
});
