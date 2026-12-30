/**
 * An order is saved, then a read the server needs to send it fails. The
 * players learn of the order all the same, before anybody gives another one.
 */
import type { IGameEvent } from '@/types/gameplay';

import { MembershipSourceUnavailableError } from '@/lib/multiplayer/server/authorization/MatchSeatMembershipSource';
import { GameEventType, GamePhase } from '@/types/gameplay';

import { CrewBattle, fakeTimeouts } from './coopUnitControl.test-helpers';
import { retried } from './savedOrderRetry.test-helpers';

let battle: CrewBattle;

afterEach(async () => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  await battle.dispose();
});

/** Everything the player was sent since `from`, by event type. */
function told(playerId: string, from = 0): readonly string[] {
  return battle.sockets
    .get(playerId)!
    .frames.slice(from)
    .flatMap((frame) => {
      const events =
        frame.kind === 'Event'
          ? [frame.event as IGameEvent]
          : frame.kind === 'ReplayChunk'
            ? (frame.events as readonly IGameEvent[])
            : [];
      return events.map(({ type }) => type as string);
    });
}

/** The next read of this kind fails once, as soon as the order is saved. */
function failOnceAfterSaving(read: 'rows' | 'record' | 'membership'): void {
  fakeTimeouts();
  const { store, host } = battle;
  const save = store.appendCommandBatch.bind(store);
  jest
    .spyOn(store, 'appendCommandBatch')
    .mockImplementationOnce(async (...batch) => {
      const saved = await save(...batch);
      if (read === 'rows')
        jest
          .spyOn(store, 'listPendingPublications')
          .mockRejectedValueOnce(new Error('disk busy'));
      if (read === 'record')
        jest
          .spyOn(store, 'getEvents')
          .mockRejectedValueOnce(new Error('disk busy'));
      if (read === 'membership')
        jest
          .spyOn(Reflect.get(host, 'viewerResolver'), 'resolve')
          .mockRejectedValueOnce(new MembershipSourceUnavailableError('busy'));
      return saved;
    });
}

const PLAYERS = ['host', 'guest'];

describe.each([
  ['with', true],
  ['without', false],
])('%s the journal', (_, authority) => {
  it.each([
    ['rows', false],
    ['record', true],
    ['membership', false],
  ] as const)(
    'delivers an order although reading the %s failed',
    async (read, fogOfWar) => {
      battle = await CrewBattle.open({
        authority,
        teams: true,
        meta: (meta) => ({ ...meta, config: { ...meta.config, fogOfWar } }),
      });
      await battle.untilPhase(GamePhase.Movement);
      const unitId = battle.activeUnitId!;
      const by = battle.commander(unitId);
      const from = new Map(
        PLAYERS.map((id) => [id, battle.sockets.get(id)!.frames.length]),
      );
      failOnceAfterSaving(read);
      await battle.pass(by, unitId).catch(() => undefined);
      expect(battle.activeUnitId).not.toBe(unitId);
      if (read === 'rows' && authority) {
        // The journal has the order's events: nothing is read, so none fails.
        await battle.host.whenIdle();
        expect(battle.store.listPendingPublications).not.toHaveBeenCalled();
        expect(jest.getTimerCount()).toBe(0);
      } else await retried(battle);
      expect(told(by, from.get(by)).length).toBeGreaterThan(0);
      if (fogOfWar) return;
      for (const playerId of PLAYERS)
        expect([playerId, told(playerId, from.get(playerId))]).toEqual([
          playerId,
          expect.arrayContaining([GameEventType.MovementLocked]),
        ]);
    },
  );

  it('sends a sealed move with its reveal although reading it failed', async () => {
    battle = await CrewBattle.open({ authority, teams: true });
    await battle.untilPhase(GamePhase.Movement);
    const unitId = battle.activeUnitId!;
    const by = battle.commander(unitId);
    const { position, facing } = battle.state.units[unitId];
    failOnceAfterSaving('record');
    await battle
      .order(by, {
        kind: 'Move',
        unitId,
        to: position,
        facing,
        movementType: 'stationary',
      })
      .catch(() => undefined);
    expect(battle.activeUnitId).not.toBe(unitId);
    await retried(battle);
    for (const playerId of PLAYERS)
      expect([playerId, told(playerId)]).toEqual([
        playerId,
        expect.arrayContaining([
          GameEventType.MovementDeclared,
          GameEventType.MovementLocked,
        ]),
      ]);
  });
});
