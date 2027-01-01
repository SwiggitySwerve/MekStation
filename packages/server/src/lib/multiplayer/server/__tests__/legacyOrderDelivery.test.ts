/**
 * A battle begun before the journal: a player's order there is saved with its
 * outbox rows too. While one still has to be sent, no later order, the server's
 * or a player's, may reach the players before it.
 */
import type { IGameEvent } from '@/types/gameplay';

import { subscribeToCombatOutcome } from '@/engine/combatOutcomeBus';
import { AuthorizedViewerResolver } from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import { MembershipSourceUnavailableError } from '@/lib/multiplayer/server/authorization/MatchSeatMembershipSource';
import { GameEventType } from '@/types/gameplay';
import { logger } from '@/utils/logger';

import {
  CREW_MATCH,
  CrewBattle,
  fakeTimeouts,
  refusals,
} from './coopUnitControl.test-helpers';

let battle: CrewBattle;

async function open(teams = false): Promise<void> {
  battle = await CrewBattle.openWithoutJournal(teams);
  fakeTimeouts();
  await battle.untilActive('unit-guest');
}

beforeEach(() => {
  for (const level of ['warn', 'error'] as const)
    jest.spyOn(logger, level).mockImplementation(() => undefined);
});

afterEach(async () => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  await battle.dispose();
});

const stored = () => battle.store.getEvents(CREW_MATCH);
const ids = (events: readonly IGameEvent[]) => events.map(({ id }) => id);
const live = () => ids(battle.host.getSessionForTests().events);
const received = (player: string) =>
  battle.sockets
    .get(player)!
    .frames.flatMap((frame) =>
      frame.kind === 'Event' ? [(frame.event as IGameEvent).id] : [],
    );

/** The next order is saved; its first delivery, or marking it, then fails. */
function interrupt(step: 'send' | 'mark', attempts = 1): void {
  const append = battle.store.appendCommandBatch.bind(battle.store);
  jest
    .spyOn(battle.store, 'appendCommandBatch')
    .mockImplementationOnce(async (matchId, batch, ...rest) => {
      const saved = await append(matchId, batch, ...rest);
      expect(saved.kind).toBe('committed');
      if (step === 'send')
        jest
          .spyOn(AuthorizedViewerResolver.prototype, 'resolve')
          .mockRejectedValueOnce(new MembershipSourceUnavailableError('busy'));
      else {
        const mark = jest.spyOn(battle.store, 'markPublicationsPublished');
        for (let i = 0; i < attempts; i += 1)
          mark.mockRejectedValueOnce(new Error('disk busy'));
      }
      return saved;
    });
}

const guestPasses = () =>
  battle.order(
    'guest',
    { kind: 'Pass', unitId: 'unit-guest' },
    { intentId: 'owed' },
  );

/** The guest's order is in effect and saved, and still has to be sent. */
async function oweOrder(step: 'send' | 'mark', attempts = 1) {
  const from = (await stored()).length;
  interrupt(step, attempts);
  await expect(guestPasses()).rejects.toThrow();
  const owed = (await stored()).slice(from);
  expect(owed.length).toBeGreaterThan(0);
  expect(await battle.store.listPendingPublications(CREW_MATCH)).toHaveLength(
    owed.length,
  );
  return { from, owed };
}

/** Everybody here has every event since `from` once and in the stored order. */
async function expectSentInOrder(from: number, players: string[]) {
  const wanted = ids((await stored()).slice(from));
  expect(live().slice(from)).toEqual(wanted);
  for (const player of players)
    expect(received(player).filter((id) => wanted.includes(id))).toEqual(
      wanted,
    );
  expect(await battle.store.listPendingPublications(CREW_MATCH)).toEqual([]);
}

async function retriesPass(): Promise<void> {
  for (let i = 0; i < 4; i += 1) {
    jest.advanceTimersByTime(10_000);
    await battle.host.whenIdle();
  }
}

describe.each(['send', 'mark'] as const)('when the first %s fails', (step) => {
  it('sends the order before a handover that comes ahead of the retry', async () => {
    await open();
    // The host has the ally's unit, and leaves when its owner is back.
    await battle.lose('ally');
    await battle.join('ally');
    expect(battle.commander('unit-ally')).toBe('host');
    const { from, owed } = await oweOrder(step);

    battle.host.detachSocket(battle.sockets.get('host')!);
    await battle.host.whenIdle();

    expect(battle.commander('unit-ally')).toBe('ally');
    const events = await stored();
    expect(events.slice(from, from + owed.length)).toEqual(owed);
    expect(events[from + owed.length].type).toBe(
      GameEventType.UnitControlChanged,
    );
    await expectSentInOrder(from, ['guest', 'ally']);
    await retriesPass();
    await expectSentInOrder(from, ['guest', 'ally']);
  });

  it('sends the order before a device change that comes ahead of the retry', async () => {
    await open(true);
    const { from } = await oweOrder(step);
    await battle.host.recordDeviceChange('ally');
    expect((await stored()).at(-1)?.type).toBe(
      GameEventType.PlayerDeviceChanged,
    );
    await expectSentInOrder(from, ['host', 'guest', 'ally', 'rival']);
  });

  it('sends the order before the next one, which takes the older path', async () => {
    await open();
    const { from } = await oweOrder(step);
    const saving = jest.spyOn(battle.store, 'appendCommandBatch');
    saving.mockClear();
    const next = battle.activeUnitId!;
    expect(refusals(await battle.pass(battle.commander(next), next))).toEqual(
      [],
    );
    expect(saving).toHaveBeenCalled();
    expect(saving.mock.calls[0][1]).not.toHaveProperty(
      'journalAuthorityCommand',
    );
    await expectSentInOrder(from, ['host', 'guest', 'ally']);
  });

  it('answers a repeat of the order as before and does not save it again', async () => {
    await open();
    const { from, owed } = await oweOrder(step);
    expect(refusals(await guestPasses())).toEqual([
      expect.stringContaining('DUPLICATE_INTENT'),
    ]);
    expect(await stored()).toHaveLength(from + owed.length);
    await expectSentInOrder(from, ['host', 'guest', 'ally']);
  });
});

it('refuses later orders during an outage, loses nothing and goes on', async () => {
  await open();
  const { from, owed } = await oweOrder('mark', 6);
  const next = battle.activeUnitId!;
  const pass = async () =>
    refusals(await battle.pass(battle.commander(next), next));
  expect(await pass()).toEqual([expect.stringContaining('STORE_FAILURE')]);
  expect(live()).toEqual(ids(await stored()));
  expect(await stored()).toHaveLength(from + owed.length);

  await retriesPass();
  expect(await pass()).toEqual([]);
  await expectSentInOrder(from, ['host', 'guest', 'ally']);
  expect((await battle.store.getMatchMeta(CREW_MATCH)).status).toBe('active');

  const before = await stored();
  await battle.restart();
  expect(battle.host.isJournalAuthorityEnabled()).toBe(false);
  expect(await stored()).toEqual(before);
  expect(live()).toEqual(ids(before));
});

it('publishes one outcome when the last order of the battle is sent late', async () => {
  await open();
  const outcomes: string[] = [];
  const stop = subscribeToCombatOutcome(({ matchId }) => {
    outcomes.push(matchId);
  });
  const from = (await stored()).length;
  interrupt('send');
  await expect(
    battle.order('host', { kind: 'Concede', side: 'player' }),
  ).rejects.toThrow();
  await retriesPass();
  await expectSentInOrder(from, ['host', 'guest', 'ally']);
  await battle.host.closeMatch();
  stop();
  expect(await battle.ended()).toBe(true);
  expect(outcomes).toEqual([CREW_MATCH]);
});
