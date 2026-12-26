/**
 * Whole battles the computer plays with aircraft on both sides: every event it
 * makes is stored, rebuilt and recovered as in a player's battle.
 */
import { loadReplayLibraryNdjson } from '@/lib/events/replay/ReplayLibraryLoadPipeline';
import { recoverLocalBattleRandom } from '@/simulation/core/recoverLocalBattleRandom';
import {
  GameEventType,
  GameSide,
  type IAttackDeclaredPayload,
  type IGameConfig,
  type IGameSession,
  type IHeatPayload,
  type IMovementDeclaredPayload,
} from '@/types/gameplay';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';

import type { IAdaptedUnit } from '../types';

import { GameEngine } from '../GameEngine';
import { runSpectatorTurn } from '../spectatorTurn';
import { adapted, pilot } from './catalogBattle';

const STUKA = 'aerospace/Stuka STU-K5';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

const force = (files: readonly string[], side: GameSide) =>
  files.map((file, index) => adapted(file, side, `${side}-${index}`));

function played(
  ours: readonly IAdaptedUnit[],
  theirs: readonly IAdaptedUnit[],
  seed = 3,
  piloting = 5,
  hidden?: Pick<IGameConfig, 'fogOfWar' | 'fogDetail'>,
): IGameSession {
  const session = new GameEngine({
    seed,
    mapRadius: 12,
    turnLimit: 10,
    sequencedTurns: true,
    hidden,
  }).createInteractiveSession(
    [...ours],
    [...theirs],
    [
      ...ours.map(({ id }) => ({ ...pilot(id, GameSide.Player), piloting })),
      ...theirs.map(({ id }) => pilot(id, GameSide.Opponent)),
    ],
  );
  for (let step = 0; !session.isGameOver(); step++) {
    if (step > 900) throw new Error('The battle never ended');
    runSpectatorTurn(session);
  }
  return session.getSession();
}

function expectStoredAndRebuilt(session: IGameSession) {
  const { events } = session;
  const saved: IGameSession = JSON.parse(JSON.stringify(session));
  expect(() => recoverLocalBattleRandom(saved)).not.toThrow();
  const lines = events.map((event) => JSON.stringify(event)).join('\n');
  expect(loadReplayLibraryNdjson(lines, 'aircraft').kind).toBe('loaded');
  expect(hydrateGameSessionFromEvents(session.id, events).currentState).toEqual(
    session.currentState,
  );
}

it.each([
  ['a dogfight', [STUKA], [STUKA], GameEventType.DamageApplied],
  [
    'two spheroids and a fighter',
    ['aerospace/NL-45 Gunboat'],
    ['aerospace/DropShuttle K-1C', STUKA],
    GameEventType.DamageApplied,
  ],
  [
    'bombers over a ground battle',
    [STUKA, ATLAS],
    ['aerospace/Torrent Heavy Bomber', ATLAS],
    GameEventType.HexAttackResolved,
  ],
] as const)('plays %s to its end', (_name, player, opponent, expected) => {
  const session = played(
    force(player, GameSide.Player),
    force(opponent, GameSide.Opponent),
  );
  expect(session.events.map(({ type }) => type)).toContain(expected);
  expectStoredAndRebuilt(session);
});

it('fires at aircraft in a battle with hidden information', () => {
  const session = played(
    force([STUKA, ATLAS], GameSide.Player),
    force(['aerospace/Torrent Heavy Bomber', ATLAS], GameSide.Opponent),
    1,
    5,
    { fogOfWar: true, fogDetail: 'exact' },
  );
  const shotsAt = session.events.flatMap(({ type, payload }) =>
    type === GameEventType.AttackDeclared
      ? [(payload as IAttackDeclaredPayload).targetId]
      : [],
  );
  expect(shotsAt).toContain('opponent-0');
  expectStoredAndRebuilt(session);
});

it('plays a landed fighter that taxis at half its thrust while hot', () => {
  const [fighter] = force(['aerospace/Batu D'], GameSide.Player);
  const landed = {
    ...fighter,
    aerospaceInit: { ...fighter.aerospaceInit!, altitude: 0 },
  };
  // Too poor a pilot to dare a take-off.
  const session = played([landed], force([ATLAS], GameSide.Opponent), 8, 6);
  let heat = 0;
  const movedWhileHot: number[] = [];
  for (const { type, payload } of session.events) {
    if (
      type === GameEventType.HeatGenerated ||
      type === GameEventType.HeatDissipated
    ) {
      const { unitId, newTotal } = payload as IHeatPayload;
      if (unitId === fighter.id) heat = newTotal;
    }
    if (type === GameEventType.MovementDeclared && heat >= 5) {
      const { unitId, mpUsed } = payload as IMovementDeclaredPayload;
      if (unitId === fighter.id) movedWhileHot.push(mpUsed);
    }
  }
  expect(Math.max(...movedWhileHot)).toBe(Math.floor(fighter.walkMP / 2));
  expectStoredAndRebuilt(session);
});
