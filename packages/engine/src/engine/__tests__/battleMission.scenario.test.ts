/**
 * Battle missions between two computer sides, played like a live battle: the
 * computer goes for the mission, the log records it and replays to the same
 * state (`objectives/battleMission.ts`).
 */
import type { BattleMissionKind } from '@/types/scenario/BattleMission';

import {
  type DuelSide,
  GameEventType,
  GameSide,
  TerrainType,
} from '@/types/gameplay';
import { deriveState } from '@/utils/gameplay/gameState';
import { createMinimalGrid } from '@/utils/gameplay/sessionTerrain';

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

  // Wheels cannot enter woods, and the one gap is on the far side of the map.
  it('drives a convoy around woods it cannot cross', () => {
    const TRUCK = 'vehicles/Flatbed Truck';
    const trucks = ['t1', 't2', 't3', 't4'];
    const open = createMinimalGrid(8);
    const hexes = new Map(open.hexes);
    hexes.forEach((hex, key) => {
      const { q, r } = hex.coord;
      if (r === 0 && q < 7)
        hexes.set(key, { ...hex, terrain: TerrainType.HeavyWoods });
    });
    const { events, currentState } = createLiveBattleEngine({
      mapRadius: 8,
      turnLimit: 12,
      seed: 7,
      grid: { ...open, hexes },
      mission: { kind: 'convoy', attacker: 'opponent', convoy: trucks },
    }).runToCompletion(
      [adapted(TRUCK, GameSide.Player, 'p1')],
      trucks.map((id) => adapted(TRUCK, GameSide.Opponent, id)),
      [
        pilot('p1', GameSide.Player),
        ...trucks.map((id) => pilot(id, GameSide.Opponent)),
      ],
    );
    expect(currentState.result?.winner).toBe(GameSide.Opponent);
    expect(
      events.filter(({ type }) => type === GameEventType.UnitRetreated).length,
    ).toBeGreaterThanOrEqual(3);
  });
});
