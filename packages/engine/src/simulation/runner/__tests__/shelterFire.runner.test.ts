/** The automatic simulator shoots at a building to reach the infantry inside, as
 * the computer in a player's battle does (`aiShelterFire.ts`). */
import type { IAIPlayer } from '@/simulation/ai/IAIPlayer';

import { readCatalogUnit } from '@/engine/__tests__/catalogBattle';
import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  type IGameEvent,
  type IGameState,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

import { BotPlayer } from '../../ai/BotPlayer';
import { SideKeyedAIPlayer } from '../../ai/SideKeyedAIPlayer';
import { DEFAULT_BEHAVIOR } from '../../ai/types';
import { SeededRandom } from '../../core/SeededRandom';
import { InvariantRunner } from '../../invariants/InvariantRunner';
import { runAttackPhase } from '../phases';
import { runnerConstruction } from '../SimulationRunner.nativeUnits';

/** Every die is a 5. */
class Fives extends SeededRandom {
  override next(): number {
    return 0.7;
  }
}

/** An Atlas, facing as told, near the building where a platoon stands. */
function fire(
  player: (bot: BotPlayer) => IAIPlayer,
  facing: Facing,
  prone = false,
) {
  const build = (id: string, side: GameSide, file: string, r: number) =>
    runnerConstruction({
      runnerUnitId: id,
      side,
      position: { q: 0, r },
      fullUnit: readCatalogUnit(file),
    });
  const atlas = build(
    'player-1',
    GameSide.Player,
    'battlemechs/2-star-league/standard/Atlas AS7-D',
    0,
  );
  const platoon = build(
    'opponent-1',
    GameSide.Opponent,
    'infantry/foot-platoon-rifle',
    -3,
  );
  const state: IGameState = {
    gameId: 'shelter',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.WeaponAttack,
    activationIndex: 0,
    units: {
      'player-1': { ...atlas.state, facing, secondaryFacing: facing, prone },
      'opponent-1': platoon.state,
    },
    turnEvents: [],
  };
  const open = createMinimalGrid(5);
  const hexes = new Map(open.hexes);
  hexes.set('0,-3', {
    ...hexes.get('0,-3')!,
    terrain: terrainStringFromFeatures([
      { type: TerrainType.Building, level: 1, constructionFactor: 40 },
    ]),
  });
  const events: IGameEvent[] = [];
  const random = new Fives(1);
  const after = runAttackPhase({
    botPlayer: player(new BotPlayer(random, DEFAULT_BEHAVIOR)),
    invariantRunner: new InvariantRunner(),
    violations: [],
    events,
    gameId: 'shelter',
    random,
    grid: { ...open, hexes },
    weaponsByUnit: new Map([
      ['player-1', atlas.weapons],
      ['opponent-1', platoon.weapons],
    ]),
    state,
  });
  const shots = events.filter(
    ({ type, actorId }) =>
      type === GameEventType.HexAttackDeclared && actorId === 'player-1',
  );
  return { after, events, shots };
}

it.each([
  ['one player', (bot: BotPlayer) => bot],
  ['a player to a side', (bot: BotPlayer) => new SideKeyedAIPlayer(bot, bot)],
])('turns to the building and hurts the platoon, for %s', (_name, player) => {
  const { after, events, shots } = fire(player, Facing.Southeast);
  expect(shots.map(({ payload }) => payload)).toEqual([
    expect.objectContaining({ targetKind: 'building', hex: { q: 0, r: -3 } }),
  ]);
  expect(
    events.filter(
      ({ type, actorId }) =>
        type === GameEventType.FacingChanged && actorId === 'player-1',
    ),
  ).toHaveLength(1);
  expect(after.units['player-1'].weaponsFiredThisTurn?.length).toBeGreaterThan(
    0,
  );
  const { combatState } = after.units['opponent-1'];
  if (combatState?.kind !== 'platoon') throw new Error('No platoon');
  expect(combatState.state.survivingTroopers).toBeLessThan(28);
});

it('fires the guns of one arm while the BattleMech lies prone', () => {
  const { shots } = fire((bot) => bot, Facing.North, true);
  expect(shots).toHaveLength(1);
});

it('takes no such shot for a player that cannot weigh one', () => {
  const { shots } = fire(
    (bot) => ({
      evaluateRetreat: () => null,
      playMovementPhase: () => null,
      playAttackPhase: bot.playAttackPhase.bind(bot),
      playPhysicalAttackPhase: () => null,
    }),
    Facing.North,
  );
  expect(shots).toEqual([]);
});
