/** The streams of a fogged match when the served history changes. */
import type { IGameEvent } from '@/types/gameplay';

import { fogBattle } from '@/lib/battle-session/fogView/__tests__/fogBattle.test-helpers';
import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import { GameEventType, GameSide } from '@/types/gameplay';
import { createInitiativeRolledEvent } from '@/utils/gameplay/gameEvents';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import {
  appendEvent,
  GameStateRevisionError,
} from '@/utils/gameplay/gameSessionEvents';

import { FogFrames } from '../fogFrames';

const streams = (read: () => readonly IGameEvent[]) =>
  new FogFrames({
    matchId: 'battle',
    read: async (from) => read().filter(({ sequence }) => sequence >= from),
  });

it('tells nothing of a history that was taken back', async () => {
  let served = fogBattle().slice(0, 40);
  const frames = streams(() => served);
  const before = await frames.since(GameSide.Player, 0);

  served = served.slice(0, 20);
  frames.reset();
  const after = await frames.since(GameSide.Player, 0);

  expect(after).toEqual(before.filter(({ sequence }) => sequence < 20));
  expect(after.length).toBeLessThan(before.length);
});

it('adds nothing from a read that began before the history was taken back', async () => {
  const battle = fogBattle();
  let served = battle.slice(0, 40);
  let release = (): void => undefined;
  const held = new Promise<void>((resolve) => (release = resolve));
  let begin = (): void => undefined;
  const begun = new Promise<void>((resolve) => (begin = resolve));
  let reads = 0;
  const frames = new FogFrames({
    matchId: 'battle',
    read: async (from) => {
      const events = served.filter(({ sequence }) => sequence >= from);
      if (++reads === 1) {
        begin();
        await held;
      }
      return events;
    },
  });
  // Both ask while the first read is still under way.
  const all = frames.since(GameSide.Player, 0);
  const one = frames.at(GameSide.Player, 39);
  await begun;

  served = battle.slice(0, 20);
  frames.reset();
  release();

  const expected = await streams(() => served).since(GameSide.Player, 0);
  expect(await all).toEqual(expected);
  expect(await one).toBeNull();
  expect(await frames.since(GameSide.Player, 0)).toEqual(expected);
});

it('logs each event once when two viewers ask at the same time', async () => {
  const served = fogBattle().slice(0, 40);
  const frames = streams(() => served);
  const [one, two] = await Promise.all([
    frames.since(GameSide.Player, 0),
    frames.since(GameSide.Player, 0),
  ]);
  expect(two).toEqual(one);
  expect(new Set(one!.map(({ id }) => id)).size).toBe(one!.length);
});

it('gives a player a battle that takes no events of its own', async () => {
  const served = fogBattle().slice(0, 40);
  const frames = streams(() => served);
  const view = buildMirrorSession(await frames.since(GameSide.Player, 0))!;

  expect(Object.keys(view.currentState.units).sort()).toEqual(
    view.units.map(({ id }) => id).sort(),
  );
  // Folding the shown events again would lose what the server composed.
  expect(() => appendEvent(view, { ...served[39]!, sequence: 999 })).toThrow(
    GameStateRevisionError,
  );
});

it.each([
  [GameSide.Player, GameSide.Opponent],
  [GameSide.Opponent, GameSide.Player],
] as const)(
  'keeps the %s initiative view independent of the %s bonus in live and replay history',
  async (viewer, other) => {
    const battle = fogBattle();
    const index = battle.findIndex(
      (e) => e.type === GameEventType.InitiativeRolled,
    );
    const original = battle[index]!;
    const read = async (bonus: number) => {
      const roll = createInitiativeRolledEvent(
        original.gameId,
        original.sequence,
        original.turn,
        other === GameSide.Player ? 10 : 5,
        other === GameSide.Opponent ? 10 : 5,
        other,
        viewer,
        {
          playerModifier: other === GameSide.Player ? bonus : 0,
          opponentModifier: other === GameSide.Opponent ? bonus : 0,
        },
      );
      const events = [
        ...battle.slice(0, index),
        { ...original, payload: roll.payload },
      ];
      const recorded = JSON.stringify(events);
      const state = hydrateGameSessionFromEvents(
        original.gameId,
        events,
      ).currentState;
      const project = async (side: GameSide | 'watcher') => {
        const live = await streams(() => events).at(side, original.sequence);
        const replay = (await streams(() => events).since(side, 0)).at(-1);
        expect(live).not.toBeNull();
        expect(live).toEqual(replay);
        return live!.payload;
      };
      const seated = await project(viewer);
      const watcher = await project('watcher');
      const owner = await project(other);
      if (bonus)
        expect(owner).toMatchObject({
          events: [
            {
              payload: {
                [`${other}Modifier`]: bonus,
                [`${other}Total`]: 10 + bonus,
              },
            },
          ],
        });
      expect(JSON.stringify(events)).toBe(recorded);
      expect(
        hydrateGameSessionFromEvents(original.gameId, events).currentState,
      ).toStrictEqual(state);
      return { seated, watcher };
    };
    const without = await read(0);
    const withBonus = await read(2);
    expect(withBonus.watcher).toStrictEqual(without.watcher);
    expect(withBonus.seated).toStrictEqual(without.seated);
  },
);
