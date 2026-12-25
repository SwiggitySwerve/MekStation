/**
 * Whole battles the computer plays with aircraft on both sides: every event it
 * makes is stored, rebuilt and recovered as in a player's battle.
 */
import { loadReplayLibraryNdjson } from '@/lib/events/replay/ReplayLibraryLoadPipeline';
import { recoverLocalBattleRandom } from '@/simulation/core/recoverLocalBattleRandom';
import { GameEventType, GameSide } from '@/types/gameplay';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';

import { GameEngine } from '../GameEngine';
import { runSpectatorTurn } from '../spectatorTurn';
import { adapted, pilot } from './catalogBattle';

const STUKA = 'aerospace/Stuka STU-K5';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

function played(player: readonly string[], opponent: readonly string[]) {
  const force = (files: readonly string[], side: GameSide) =>
    files.map((file, index) => adapted(file, side, `${side}-${index}`));
  const [ours, theirs] = [
    force(player, GameSide.Player),
    force(opponent, GameSide.Opponent),
  ];
  const session = new GameEngine({
    seed: 3,
    mapRadius: 12,
    turnLimit: 10,
    sequencedTurns: true,
  }).createInteractiveSession(ours, theirs, [
    ...ours.map(({ id }) => pilot(id, GameSide.Player)),
    ...theirs.map(({ id }) => pilot(id, GameSide.Opponent)),
  ]);
  for (let step = 0; !session.isGameOver(); step++) {
    if (step > 900) throw new Error('The battle never ended');
    runSpectatorTurn(session);
  }
  return session.getSession();
}

it.each([
  ['a dogfight', [STUKA], [STUKA], GameEventType.DamageApplied],
  [
    'bombers over a ground battle',
    [STUKA, ATLAS],
    ['aerospace/Torrent Heavy Bomber', ATLAS],
    GameEventType.HexAttackResolved,
  ],
] as const)('plays %s to its end', (_name, player, opponent, expected) => {
  const session = played(player, opponent);
  const { events } = session;
  expect(events.map(({ type }) => type)).toContain(expected);
  const saved: typeof session = JSON.parse(JSON.stringify(session));
  expect(() => recoverLocalBattleRandom(saved)).not.toThrow();
  const lines = events.map((event) => JSON.stringify(event)).join('\n');
  expect(loadReplayLibraryNdjson(lines, 'aircraft').kind).toBe('loaded');
  expect(hydrateGameSessionFromEvents(session.id, events).currentState).toEqual(
    session.currentState,
  );
});
