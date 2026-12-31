/**
 * An order the server saved but could not send goes out by itself once the
 * journal is back: nobody has to give an order or connect again. That holds
 * whether or not the step that saved it failed.
 */
import type { InteractiveSession } from '@/engine/InteractiveSession';

import {
  _setApplyCommittedForTests,
  _setCombatJournalAuthorityModeForTests,
  foldCommittedEvents,
} from '@/lib/multiplayer/server/matchJournalAuthority';
import { GameEventType } from '@/types/gameplay';
import { HEARTBEAT_TIMEOUT_MS } from '@/types/multiplayer/Protocol';
import { logger } from '@/utils/logger';

import {
  CREW_MATCH,
  CrewBattle,
  crewSocket,
  fakeTimeouts,
  refusals,
} from './coopUnitControl.test-helpers';
import { retried } from './savedOrderRetry.test-helpers';

let battle: CrewBattle;

afterEach(async () => {
  _setApplyCommittedForTests(null);
  jest.useRealTimers();
  await battle.dispose();
  jest.restoreAllMocks();
});

const outage = () =>
  jest.spyOn(battle.store, 'isCapabilityDbAvailable').mockReturnValue(false);
const stored = () => battle.store.getEvents(CREW_MATCH);
const live = () => battle.host.getSessionForTests().events;
const ids = (events: readonly { id: string }[]) => events.map(({ id }) => id);

/** Whether the server still holds an order it saved. */
const held = (): boolean =>
  Reflect.get(battle.host, 'pendingJournalCommandId') !== undefined;

/** With a journal from the start, or begun without one and restarted. */
async function open(journal: boolean, teams: boolean): Promise<void> {
  battle = await CrewBattle.open({ teams, authority: journal });
  if (!journal) {
    _setCombatJournalAuthorityModeForTests('enabled');
    await battle.restart();
    for (const player of ['host', 'guest', 'ally', ...(teams ? ['rival'] : [])])
      await battle.join(player);
  }
  expect(battle.host.isJournalAuthorityEnabled()).toBe(journal);
  fakeTimeouts();
}

/** The handover of `ally`'s unit is saved and held; `ally` stays away. */
async function holdHandover(): Promise<{
  readonly heldId: string;
  readonly offline: ReturnType<typeof outage>;
}> {
  const before = await stored();
  const offline = outage();
  // Nothing but the clock moves the battle on from here.
  battle.host.detachSocket(battle.sockets.get('ally')!);
  await battle.host.whenIdle();
  await pass(60_000);
  const saved = await stored();
  expect(saved).toHaveLength(before.length + 1);
  expect(saved.at(-1)!.type).toBe(GameEventType.UnitControlChanged);
  expect(ids(live())).toEqual(ids(before));
  return { heldId: saved.at(-1)!.id, offline };
}

/** The device change of `guest` is saved and held, and its step fails. */
async function holdDeviceChange(): Promise<string> {
  const before = await stored();
  await expect(battle.host.recordDeviceChange('guest')).rejects.toThrow(
    'could not be recorded',
  );
  const saved = await stored();
  expect(saved).toHaveLength(before.length + 1);
  expect(held()).toBe(true);
  return saved.at(-1)!.id;
}

/** How often each player here was sent the event. */
const deliveries = (eventId: string) =>
  Object.fromEntries(
    Array.from(battle.sockets, ([player, { frames }]) => [
      player,
      frames.filter(
        (frame) =>
          frame.kind === 'Event' &&
          (frame.event as { readonly id: string }).id === eventId,
      ).length,
    ]),
  );

async function pass(milliseconds: number): Promise<void> {
  jest.advanceTimersByTime(milliseconds);
  await battle.host.whenIdle();
}

describe.each([
  ['with a journal', true],
  ['begun without a journal', false],
])('a held handover in a battle %s', (_name, journal) => {
  it('goes out by itself and the battle plays on', async () => {
    await open(journal, false);
    const { heldId, offline } = await holdHandover();
    offline.mockRestore();
    const from = battle.sockets.get('host')!.frames.length;

    await retried(battle);

    expect(ids(live())).toEqual(ids(await stored()));
    expect(battle.commander('unit-ally')).not.toBe('ally');
    expect(deliveries(heldId)).toEqual({ host: 1, guest: 1, ally: 0 });
    // The seat nobody played was the only reason to wait.
    expect(battle.sockets.get('host')!.kinds(from)).toContain('MatchResumed');
    expect(
      refusals(await battle.order('host', { kind: 'AdvancePhase' })),
    ).toEqual([]);
  });

  it('releases the wait if marking the adopted handover as sent fails once', async () => {
    await open(journal, false);
    const { heldId, offline } = await holdHandover();
    offline.mockRestore();
    const from = battle.sockets.get('host')!.frames.length;
    const mark = jest
      .spyOn(battle.store, 'markPublicationsPublished')
      .mockRejectedValueOnce(new Error('interrupted after delivery'));

    // No heartbeat, new command or join helps the host to recover.
    for (let i = 0; i < 6; i += 1) await pass(10_000);

    expect(mark.mock.calls.length).toBeGreaterThan(1);
    expect(held()).toBe(false);
    expect(jest.getTimerCount()).toBe(0);
    expect(battle.host.isPausedForReconnect()).toBe(false);
    expect(
      battle.sockets
        .get('host')!
        .kinds(from)
        .filter((kind) => kind === 'MatchResumed'),
    ).toHaveLength(1);
    expect(deliveries(heldId)).toEqual({ host: 1, guest: 1, ally: 0 });
    expect(ids(live())).toEqual(ids(await stored()));
    expect(
      refusals(await battle.order('host', { kind: 'AdvancePhase' })),
    ).toEqual([]);
  });

  it('waits longer after each failure, with one timer and nothing sent', async () => {
    await open(journal, false);
    const { heldId, offline } = await holdHandover();
    // The clock ran on for the absent player, so count from a known try.
    expect(jest.getTimerCount()).toBe(1);
    await pass(10_000);
    for (let tries = 0; tries < 6; tries += 1) {
      expect(jest.getTimerCount()).toBe(1);
      await pass(10_000);
    }
    expect(held()).toBe(true);
    for (const { frames } of battle.sockets.values())
      expect(JSON.stringify(frames)).not.toContain(heldId);
    // By now the pause is ten seconds, neither less nor more.
    offline.mockRestore();
    await pass(9_999);
    expect(held()).toBe(true);
    await pass(1);
    expect(held()).toBe(false);
    expect(deliveries(heldId)).toEqual({ host: 1, guest: 1, ally: 0 });
    expect(jest.getTimerCount()).toBe(0);
  });

  it('is not sent again when an order sends it before the timer', async () => {
    await open(journal, false);
    const { heldId, offline } = await holdHandover();
    offline.mockRestore();
    const from = battle.sockets.get('guest')!.frames.length;
    await battle.order('host', { kind: 'AdvancePhase' });
    expect(deliveries(heldId)).toEqual({ host: 1, guest: 1, ally: 0 });
    expect(battle.sockets.get('guest')!.kinds(from)).toContain('MatchResumed');
    const sent = (await stored()).length;
    await pass(10_000);
    expect(deliveries(heldId)).toEqual({ host: 1, guest: 1, ally: 0 });
    expect(await stored()).toHaveLength(sent);
    expect(jest.getTimerCount()).toBe(0);
  });

  it.each(['closeMatch', 'stopServing'] as const)(
    'is not sent after %s',
    async (stop) => {
      await open(journal, false);
      const { heldId, offline } = await holdHandover();
      offline.mockRestore();
      expect(jest.getTimerCount()).toBe(1);
      const saved = await stored();
      await battle.host[stop]();
      expect(jest.getTimerCount()).toBe(0);
      await pass(60_000);
      expect(deliveries(heldId)).toEqual({ host: 0, guest: 0, ally: 0 });
      expect(await stored()).toEqual(saved);
    },
  );

  it.each(['closeMatch', 'stopServing'] as const)(
    'does nothing more when %s comes in the middle of a try',
    async (stop) => {
      await open(journal, false);
      const { heldId, offline } = await holdHandover();
      offline.mockRestore();
      const saved = await stored();
      const read = battle.store.getCommandReceipt.bind(battle.store);
      let stopped: Promise<unknown> | undefined;
      jest
        .spyOn(battle.store, 'getCommandReceipt')
        .mockImplementation(async (...args) => {
          stopped ??= Promise.resolve(battle.host[stop]());
          return read(...args);
        });
      await pass(10_000);
      expect(stopped).toBeDefined();
      await stopped;
      await pass(60_000);
      expect(deliveries(heldId)).toEqual({ host: 0, guest: 0, ally: 0 });
      expect(await stored()).toEqual(saved);
      expect(jest.getTimerCount()).toBe(0);
    },
  );

  it('names neither the order nor its event in a log', async () => {
    await open(journal, false);
    const logs = (['debug', 'info', 'warn', 'error'] as const).map((level) =>
      jest.spyOn(logger, level).mockImplementation(() => undefined),
    );
    const { heldId, offline } = await holdHandover();
    const heldOrder = Reflect.get(
      battle.host,
      'pendingJournalCommandId',
    ) as string;
    expect(heldOrder).toEqual(expect.any(String));
    await pass(10_000);
    await pass(10_000);
    offline.mockRestore();
    await pass(10_000);
    expect(held()).toBe(false);
    const lines = logs.flatMap(({ mock }) =>
      mock.calls.map((call: readonly unknown[]) =>
        call
          .map((part) =>
            part instanceof Error ? String(part.stack) : JSON.stringify(part),
          )
          .join(' '),
      ),
    );
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(line).not.toContain(heldOrder);
      expect(line).not.toContain(heldId);
    }
  });
});

describe.each([
  ['with a journal', true],
  ['begun without a journal', false],
])('in a battle %s', (_name, journal) => {
  it('sends a held device change by itself, to each player once', async () => {
    await open(journal, true);
    const offline = outage();
    const heldId = await holdDeviceChange();
    // An order given meanwhile is refused and shows nobody the saved one.
    expect(
      refusals(await battle.order('host', { kind: 'AdvancePhase' })),
    ).not.toEqual([]);
    for (const { frames } of battle.sockets.values())
      expect(JSON.stringify(frames)).not.toContain(heldId);
    offline.mockRestore();
    await retried(battle);
    expect(ids(live())).toEqual(ids(await stored()));
    expect(deliveries(heldId)).toEqual({
      host: 1,
      guest: 1,
      ally: 1,
      rival: 1,
    });
  });

  it('sends an order whose state came out different by itself', async () => {
    await open(journal, true);
    _setApplyCommittedForTests((session, events, deps) => {
      const right = foldCommittedEvents(session, events, deps);
      const state = right.getSession();
      const wrong = {
        ...state,
        currentState: { ...state.currentState, turn: 99 },
      };
      return { getSession: () => wrong } as unknown as InteractiveSession;
    });
    const heldId = await holdDeviceChange();
    _setApplyCommittedForTests(null);
    expect(battle.host.hasDetectedDivergence()).toBe(true);
    await retried(battle);
    expect(ids(live())).toEqual(ids(await stored()));
    expect(battle.state.turn).not.toBe(99);
    expect(deliveries(heldId)).toEqual({
      host: 1,
      guest: 1,
      ally: 1,
      rival: 1,
    });
  });

  it('goes on after a restart while an order is held', async () => {
    await open(journal, true);
    const offline = outage();
    await holdDeviceChange();
    offline.mockRestore();
    await battle.restart();
    for (const player of ['host', 'guest', 'ally', 'rival'])
      await battle.join(player);
    await battle.nextPhase('host');
    expect(ids(live())).toEqual(ids(await stored()));
    expect(held()).toBe(false);
  });

  it('starts no timer for an order that was sent', async () => {
    await open(journal, true);
    await battle.nextPhase('host');
    expect(jest.getTimerCount()).toBe(0);
  });
});

it('sends the order of a player who left before it could go out', async () => {
  await open(true, true);
  const before = await stored();
  const offline = outage();
  expect(
    refusals(await battle.order('host', { kind: 'AdvancePhase' })),
  ).toHaveLength(1);
  const saved = await stored();
  expect(saved.length).toBeGreaterThan(before.length);
  expect(held()).toBe(true);
  // While the sender is here, there is time for their client to repeat it.
  expect(jest.getTimerCount()).toBe(1);
  battle.host.detachSocket(battle.sockets.get('host')!);
  await battle.host.whenIdle();
  await pass(20_000);
  expect(held()).toBe(true);
  offline.mockRestore();
  await pass(10_000);
  expect(held()).toBe(false);
  expect(ids(live())).toEqual(ids(saved));
  for (const { id } of saved.slice(before.length))
    expect(deliveries(id)).toEqual({ host: 0, guest: 1, ally: 1, rival: 1 });
});

describe('the order of a player who stays connected', () => {
  const ORDER = { intentId: 'mine' } as const;
  const advance = () => battle.order('host', { kind: 'AdvancePhase' }, ORDER);

  async function holdOrder() {
    await open(true, true);
    const before = await stored();
    const offline = outage();
    expect(refusals(await advance())).toHaveLength(1);
    expect(held()).toBe(true);
    const saved = await stored();
    return { saved, added: saved.slice(before.length), offline };
  }
  const once = { host: 1, guest: 1, ally: 1, rival: 1 };

  it('goes out without them once they were silent for a minute', async () => {
    const { saved, added, offline } = await holdOrder();
    offline.mockRestore();
    await pass(HEARTBEAT_TIMEOUT_MS - 1);
    expect(held()).toBe(true);
    const from = battle.sockets.get('host')!.frames.length;
    await pass(1);
    expect(held()).toBe(false);
    expect(jest.getTimerCount()).toBe(0);
    expect(ids(live())).toEqual(ids(saved));
    for (const { id } of added) expect(deliveries(id)).toEqual(once);
    // Nobody asked, so nobody is answered. Later the sender is, once more.
    expect(battle.sockets.get('host')!.kinds(from)).not.toContain('IntentAck');
    expect(refusals(await advance())).toEqual([]);
    expect(await stored()).toEqual(saved);
    for (const { id } of added) expect(deliveries(id)).toEqual(once);
  });

  it('is tried again at the usual pauses after that', async () => {
    const { added, offline } = await holdOrder();
    await pass(HEARTBEAT_TIMEOUT_MS);
    expect(held()).toBe(true);
    expect(jest.getTimerCount()).toBe(1);
    offline.mockRestore();
    await pass(250);
    expect(held()).toBe(false);
    for (const { id } of added) expect(deliveries(id)).toEqual(once);
  });

  it('is not sent twice when their client repeats it in time', async () => {
    const { saved, added, offline } = await holdOrder();
    offline.mockRestore();
    await pass(20_000);
    expect(refusals(await advance())).toEqual([]);
    expect(held()).toBe(false);
    await pass(HEARTBEAT_TIMEOUT_MS);
    expect(await stored()).toEqual(saved);
    for (const { id } of added) expect(deliveries(id)).toEqual(once);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('does not wait for a client that was not told to repeat it', async () => {
    await open(true, true);
    const before = await stored();
    _setApplyCommittedForTests((session, events, deps) => {
      const state = foldCommittedEvents(session, events, deps).getSession();
      const wrong = {
        ...state,
        currentState: { ...state.currentState, turn: 99 },
      };
      return { getSession: () => wrong } as unknown as InteractiveSession;
    });
    const [answer] = await advance();
    _setApplyCommittedForTests(null);
    expect(answer).toMatchObject({ kind: 'Error', intentId: 'mine' });
    expect(answer).not.toHaveProperty('recoveryAction');
    expect(held()).toBe(true);
    await retried(battle);
    const events = await stored();
    expect(ids(live())).toEqual(ids(events));
    for (const { id } of events.slice(before.length))
      expect(deliveries(id)).toEqual(once);
  });

  it('does not make a later step wait for them', async () => {
    const { added, offline } = await holdOrder();
    offline.mockRestore();
    await battle.idle();
    expect(jest.getTimerCount()).toBe(1);
    await pass(250);
    expect(held()).toBe(false);
    for (const { id } of added) expect(deliveries(id)).toEqual(once);
  });

  it.each(['closeMatch', 'stopServing'] as const)(
    'is not sent after %s',
    async (stop) => {
      const { saved, added, offline } = await holdOrder();
      offline.mockRestore();
      await battle.host[stop]();
      expect(jest.getTimerCount()).toBe(0);
      await pass(2 * HEARTBEAT_TIMEOUT_MS);
      for (const { id } of added)
        expect(deliveries(id)).toEqual({
          host: 0,
          guest: 0,
          ally: 0,
          rival: 0,
        });
      expect(await stored()).toEqual(saved);
    },
  );
});

it("sends a handover that was held within another player's order", async () => {
  await open(true, false);
  await battle.lose('ally');
  await battle.join('ally');
  const append = battle.store.appendCommandBatch.bind(battle.store);
  let offline: ReturnType<typeof outage> | undefined;
  jest
    .spyOn(battle.store, 'appendCommandBatch')
    .mockImplementation(async (matchId, batch) => {
      if (batch.actorId === 'server:coop-control') offline ??= outage();
      return append(matchId, batch);
    });
  for (let phases = 0; phases < 3 && !offline; phases += 1)
    await battle.nextPhase('host').catch((error: unknown) => {
      // The answer to the order also names the handover that was held.
      if (!offline) throw error;
    });
  expect(offline).toBeDefined();
  expect(held()).toBe(true);
  const heldId = (await stored()).at(-1)!.id;
  offline!.mockRestore();
  await retried(battle);
  expect(ids(live())).toEqual(ids(await stored()));
  expect(battle.commander('unit-ally')).toBe('ally');
  expect(deliveries(heldId)).toEqual({ host: 1, guest: 1, ally: 1 });
});

it('drops a held handover that a rewind removes', async () => {
  await open(true, false);
  const target = (await stored()).at(-1)!.sequence;
  await battle.nextPhase('host');
  const { heldId, offline } = await holdHandover();
  offline.mockRestore();
  await battle.rewindTo(target);
  const from = battle.sockets.get('host')!.frames.length;
  await pass(10_000);
  expect(
    JSON.stringify(battle.sockets.get('host')!.frames.slice(from)),
  ).not.toContain(heldId);
  expect(deliveries(heldId)).toEqual({ host: 0, guest: 0, ally: 0 });
  expect(ids(live())).not.toContain(heldId);
  expect(ids(live())).toEqual(ids(await stored()));
  expect(held()).toBe(false);
  await pass(10_000);
  expect(jest.getTimerCount()).toBe(0);
});

it('names only who is still awaited once the held handover is out', async () => {
  await open(true, false);
  const { offline } = await holdHandover();
  // `guest` is away as well, with reconnect time left.
  await battle.away('guest');
  const pauses = () =>
    battle.sockets
      .get('host')!
      .frames.flatMap((frame) =>
        frame.kind === 'MatchPaused' ? [frame.pendingSlots] : [],
      );
  const both = pauses().at(-1)!;
  offline.mockRestore();
  await pass(10_000);
  expect(held()).toBe(false);
  const left = pauses().at(-1)!;
  expect(left.length).toBeGreaterThan(0);
  expect(left.length).toBeLessThan(both.length);
  expect(
    refusals(await battle.order('host', { kind: 'AdvancePhase' })),
  ).toEqual([expect.stringContaining('MATCH_PAUSED')]);
});

it('leaves the same battle and replay behind as one without an outage', async () => {
  /** What the dice and the orders decide, without random ids and clock times. */
  const decided = (value: unknown): unknown =>
    JSON.parse(
      JSON.stringify(value, (key, part: unknown) =>
        ['timestamp', 'ts'].includes(key) ? undefined : part,
      ).replace(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, 'random-id'),
    );
  const play = async (interrupted: boolean) => {
    await open(true, false);
    if (interrupted) {
      const { offline } = await holdHandover();
      await pass(10_000);
      offline.mockRestore();
      await pass(10_000);
    } else await battle.lose('ally');
    for (let phases = 0; phases < 6; phases += 1)
      await battle.nextPhase('host');
    const events = await stored();
    expect(ids(live())).toEqual(ids(events));
    const replay = crewSocket();
    await battle.host.sendReplay(replay, 0);
    return {
      events: decided(events),
      state: decided(battle.host.getSessionForTests().currentState),
      replay: decided(replay.frames),
    };
  };
  const smooth = await play(false);
  jest.useRealTimers();
  await battle.dispose();
  jest.restoreAllMocks();
  expect(await play(true)).toEqual(smooth);
});
