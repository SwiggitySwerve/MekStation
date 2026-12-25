/**
 * Battle missions between two computer sides, played like a live battle: the
 * computer goes for the mission, the log records it and replays to the same
 * state (`objectives/battleMission.ts`).
 */
import type { BattleMissionKind } from '@/types/scenario/BattleMission';

import { type DuelSide, GameEventType, GameSide } from '@/types/gameplay';
import { deriveState } from '@/utils/gameplay/gameState';

import { createLiveBattleEngine } from '../createLiveBattleEngine';
import { adapted, pilot } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

function play(
  kind: BattleMissionKind,
  attacker: 'player' | 'opponent',
  seed: number,
) {
  const ids = {
    player: ['p1', 'p2', 'p3'],
    opponent: ['o1', 'o2', 'o3'],
  };
  const force = (side: DuelSide) =>
    ids[side].map((id) => adapted(ATLAS, side, id));
  const engine = createLiveBattleEngine({
    mapRadius: 8,
    turnLimit: 12,
    seed,
    mission: { kind, attacker, convoy: [`${attacker[0]}1`] },
  });
  return engine.runToCompletion(
    force(GameSide.Player),
    force(GameSide.Opponent),
    [
      ...ids.player.map((id) => pilot(id, GameSide.Player)),
      ...ids.opponent.map((id) => pilot(id, GameSide.Opponent)),
    ],
  );
}

describe('a mission played by the computer', () => {
  it.each<[BattleMissionKind, 'player' | 'opponent', number]>([
    ['base', 'player', 8],
    ['breakthrough', 'opponent', 7],
    ['convoy', 'player', 7],
    ['control_points', 'player', 8],
  ])('%s is fought over and replays the same', (kind, attacker, seed) => {
    const { id, events, currentState } = play(kind, attacker, seed);
    expect(currentState.mission?.kind).toBe(kind);
    expect(currentState.result).toBeDefined();

    const count = (type: GameEventType) =>
      events.filter((event) => event.type === type).length;
    if (kind === 'breakthrough' || kind === 'convoy')
      expect(count(GameEventType.UnitRetreated)).toBeGreaterThan(0);
    else expect(count(GameEventType.ObjectiveCaptured)).toBeGreaterThan(0);
    if (kind === 'control_points')
      expect(count(GameEventType.VictoryPointsScored)).toBeGreaterThan(0);

    const folded = deriveState(id, JSON.parse(JSON.stringify(events)));
    expect(folded.result).toEqual(currentState.result);
    expect(folded.objectives).toEqual(currentState.objectives);
    expect(folded.victoryPoints).toEqual(currentState.victoryPoints);
  });
});
