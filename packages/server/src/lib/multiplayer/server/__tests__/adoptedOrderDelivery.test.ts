/** A command adopted on its first try can still be waiting for delivery. */
import type { IGameEvent } from '@/types/gameplay';

import { subscribeToCombatOutcome } from '@/engine/combatOutcomeBus';
import { AuthorizedViewerResolver } from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import { MembershipSourceUnavailableError } from '@/lib/multiplayer/server/authorization/MatchSeatMembershipSource';
import { logger } from '@/utils/logger';

import {
  CREW_MATCH,
  CrewBattle,
  refusals,
  fakeTimeouts,
} from './coopUnitControl.test-helpers';
import { retried } from './savedOrderRetry.test-helpers';

const COMPUTER = 'server:coop-opponent';
const HANDOVER = 'server:coop-control';
let battle: CrewBattle;

beforeEach(() => {
  for (const level of ['warn', 'error'] as const)
    jest.spyOn(logger, level).mockImplementation(() => undefined);
});

async function open(mode: 'mission' | 'teams' | 'legacy' = 'mission') {
  battle =
    mode === 'legacy'
      ? await CrewBattle.openWithoutJournal(false)
      : await CrewBattle.open({ teams: mode === 'teams' });
  fakeTimeouts();
}

afterEach(async () => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  await battle.dispose();
});

const pending = () => battle.store.listPendingPublications(CREW_MATCH);
const stored = () => battle.store.getEvents(CREW_MATCH);
const ids = (events: readonly IGameEvent[]) => events.map(({ id }) => id);
const received = (player: string) =>
  battle.sockets
    .get(player)!
    .frames.flatMap((frame) =>
      frame.kind === 'Event' ? [(frame.event as IGameEvent).id] : [],
    );

async function pass(ms: number): Promise<void> {
  jest.advanceTimersByTime(ms);
  await battle.host.whenIdle();
}

function interrupt(actor: string, step: 'send' | 'mark', attempts = 1) {
  const append = battle.store.appendCommandBatch.bind(battle.store);
  const events: IGameEvent[] = [];
  const saving = jest
    .spyOn(battle.store, 'appendCommandBatch')
    .mockImplementation(async (matchId, batch, ...rest) => {
      const saved = await append(matchId, batch, ...rest);
      if (batch.actorId === actor && events.length === 0) {
        expect(saved.kind).toBe('committed');
        events.push(...batch.events);
        if (step === 'mark') {
          const mark = jest.spyOn(battle.store, 'markPublicationsPublished');
          for (let i = 0; i < attempts; i += 1)
            mark.mockRejectedValueOnce(new Error('disk busy'));
        } else {
          const read = jest.spyOn(
            AuthorizedViewerResolver.prototype,
            'resolve',
          );
          for (let i = 0; i < attempts; i += 1)
            read.mockRejectedValueOnce(
              new MembershipSourceUnavailableError('busy'),
            );
        }
      }
      return saved;
    });
  return { events, saving };
}

async function computerOrder(step: 'send' | 'mark', attempts = 1) {
  const { events, saving } = interrupt(COMPUTER, step, attempts);
  for (let phase = 0; phase < 4 && events.length === 0; phase += 1)
    await battle.nextPhase('host').catch((error: unknown) => {
      // The answer to a player can include a fault in the computer's reply.
      if (events.length === 0) throw error;
    });
  expect(events.length).toBeGreaterThan(0);
  expect(ids(battle.host.getSessionForTests().events)).toEqual(
    ids(await stored()),
  );
  expect(battle.host.isPausedForReconnect()).toBe(true);
  return { events, saving };
}

function expectSent(
  events: readonly IGameEvent[],
  players: string[],
  delivered: boolean,
) {
  const wanted = ids(events);
  for (const player of players)
    expect(received(player).filter((id) => wanted.includes(id))).toEqual(
      delivered ? wanted : [],
    );
}

describe.each(['send', 'mark'] as const)('when the first %s fails', (step) => {
  it('delivers the computer order once per player and plays on without a reconnect', async () => {
    await open();
    const { events, saving } = await computerOrder(step);
    expect((await pending()).map(({ event }) => event.id)).toEqual(ids(events));
    expectSent(events, ['host', 'guest', 'ally'], step === 'mark');
    await retried(battle);
    expectSent(events, ['host', 'guest', 'ally'], true);
    expect(await pending()).toEqual([]);
    expect(
      saving.mock.calls.filter(
        ([, batch]) => batch.events[0].id === events[0].id,
      ),
    ).toHaveLength(1);
    expect(battle.host.isPausedForReconnect()).toBe(false);
    for (const socket of battle.sockets.values())
      expect(
        socket.kinds().filter((kind) => kind === 'MatchResumed'),
      ).toHaveLength(1);
    await battle.nextPhase('host');
    expect(ids(battle.host.getSessionForTests().events)).toEqual(
      ids(await stored()),
    );
  });

  it('resumes once after the host takes over a missing commander', async () => {
    await open();
    await battle.untilActive('unit-guest');
    await battle.drop('guest');
    const host = battle.sockets.get('host')!;
    const from = host.frames.length;
    const { events } = interrupt(HANDOVER, step);
    expect(
      refusals(
        await battle.order('host', { kind: 'TakeOver', slotId: 'coop:guest' }),
      ),
    ).toEqual([]);
    expect(events.length).toBeGreaterThan(0);
    expect(battle.commander('unit-guest')).toBe('host');
    expect(battle.host.isPausedForReconnect()).toBe(true);
    expect(host.kinds(from)).not.toContain('MatchResumed');
    await pass(250);
    expect(await pending()).toEqual([]);
    expect(
      host.kinds(from).filter((kind) => kind === 'MatchResumed'),
    ).toHaveLength(1);
    expect(refusals(await battle.pass('host', 'unit-guest'))).toEqual([]);
    expectSent(events, ['host', 'ally'], true);
  });

  it('lets the first player back give orders after everyone disconnected', async () => {
    await open();
    await battle.untilActive('unit-guest');
    for (const player of ['ally', 'guest', 'host']) await battle.lose(player);
    const { events } = interrupt(HANDOVER, step);
    await battle.join('ally');
    expect(events.length).toBeGreaterThan(0);
    await pass(250);
    expect(await pending()).toEqual([]);
    expect(battle.commander('unit-guest')).toBe('ally');
    expect(battle.host.getAwaitedSlotsForTests()).toEqual([]);
    expect(refusals(await battle.pass('ally', battle.activeUnitId!))).toEqual(
      [],
    );
  });

  it('lets the teams play after the computer takes the missing seat', async () => {
    await open('teams');
    await battle.away('rival');
    const { events } = interrupt(HANDOVER, step);
    expect(
      refusals(
        await battle.order('guest', { kind: 'MarkSeatAi', slotId: 'bravo-2' }),
      ),
    ).toEqual([]);
    expect(events.length).toBeGreaterThan(0);
    await pass(250);
    expect(await pending()).toEqual([]);
    expect(battle.commander('unit-rival')).toBe('computer');
    expect(
      (await battle.store.getMatchMeta(CREW_MATCH)).away?.votes ?? [],
    ).toEqual([]);
    await battle.nextPhase('host');
  });

  it.each([1, 2])(
    'publishes a saved concession once after %i failed handover deliveries in a pre-journal battle',
    async (attempts) => {
      await open('legacy');
      const outcomes: string[] = [];
      const stop = subscribeToCombatOutcome(({ matchId }) => {
        outcomes.push(matchId);
      });
      try {
        const transfer = interrupt(HANDOVER, step, attempts);
        await battle.lose('ally');
        expect(transfer.events.length).toBeGreaterThan(0);
        transfer.saving.mockRestore();
        const concession = interrupt('host', step);
        await expect(
          battle.order('host', { kind: 'Concede', side: 'player' }),
        ).rejects.toThrow(step === 'mark' ? 'disk busy' : 'busy');
        expect(concession.events.length).toBeGreaterThan(0);
        expect(outcomes).toEqual([]);
        await pass(250);
        await pass(10_000);
        expect(await battle.ended()).toBe(true);
        expect(await pending()).toEqual([]);
        expect(outcomes).toEqual([CREW_MATCH]);
        const row = await battle.store.getCombatOutcomeOutbox(CREW_MATCH);
        // A saved ending owns one receipt on either path. The second failed
        // mark keeps the handover pending through the first attempt to drain.
        const batch = concession.saving.mock.calls.find(
          ([, saved]) => saved.actorId === 'host',
        )?.[1];
        expect(batch).toBeDefined();
        if (step === 'mark' && attempts === 2)
          expect(batch?.journalAuthorityCommand).toBe(true);
        if (attempts === 1)
          expect(batch?.journalAuthorityCommand).toBeUndefined();
        expect(row?.publishedAt).toEqual(expect.any(String));
        await battle.host.closeMatch();
        expect(outcomes).toEqual([CREW_MATCH]);
      } finally {
        stop();
      }
    },
  );

  it('delivers a handover even though the change of command already took effect', async () => {
    await open();
    const { events, saving } = interrupt(HANDOVER, step);
    await battle.lose('ally');
    expect(events.length).toBeGreaterThan(0);
    expect(battle.commander('unit-ally')).toBe('host');
    expect((await pending()).map(({ event }) => event.id)).toEqual(ids(events));
    expectSent(events, ['host', 'guest'], step === 'mark');
    await retried(battle);
    expectSent(events, ['host', 'guest'], true);
    expectSent(events, ['ally'], false);
    expect(await pending()).toEqual([]);
    expect(
      saving.mock.calls.filter(([, batch]) => batch.actorId === HANDOVER),
    ).toHaveLength(1);
    expect(battle.host.isPausedForReconnect()).toBe(false);
    await battle.nextPhase('host');
  });
});

it('keeps the computer halted through repeated failures and backs off before the next try', async () => {
  await open();
  const { events, saving } = await computerOrder('mark', 3);
  const writes = saving.mock.calls.length;
  for (const delay of [250, 500, 1000]) {
    await pass(delay - 1);
    expect(await pending()).not.toHaveLength(0);
    expect(saving).toHaveBeenCalledTimes(writes);
    expect(battle.host.isPausedForReconnect()).toBe(true);
    await pass(1);
  }
  expect(await pending()).toEqual([]);
  expect(battle.host.isPausedForReconnect()).toBe(false);
  expectSent(events, ['host', 'guest', 'ally'], true);
  expect(jest.getTimerCount()).toBe(0);
});

it('sends the handover before any later order, even before the retry timer', async () => {
  await open();
  const { events } = interrupt(HANDOVER, 'send');
  await battle.lose('ally');
  expect(events.length).toBeGreaterThan(0);
  const from = received('guest').length;
  expectSent(events, ['host', 'guest'], false);
  await battle.nextPhase('host');
  const after = received('guest').slice(from);
  expect(after.slice(0, events.length)).toEqual(ids(events));
  expect(after.length).toBeGreaterThan(events.length);
  await pass(250);
  expectSent(events, ['host', 'guest'], true);
  expect(await pending()).toEqual([]);
});

it('stops the pending retry when the host closes', async () => {
  await open();
  const { events } = await computerOrder('send');
  expect(jest.getTimerCount()).toBe(1);
  await battle.host.closeMatch();
  expect(jest.getTimerCount()).toBe(0);
  await pass(10_000);
  expectSent(events, ['host', 'guest', 'ally'], false);
});
