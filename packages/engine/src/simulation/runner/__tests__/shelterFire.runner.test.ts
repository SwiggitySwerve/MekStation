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
  type IHexAttackDeclaredPayload,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { INFANTRY_PROTECTED } from '@/utils/gameplay/attackRefusal';
import { isStrikeId } from '@/utils/gameplay/buildingStrikeOrder';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

import { BotPlayer } from '../../ai/BotPlayer';
import { SideKeyedAIPlayer } from '../../ai/SideKeyedAIPlayer';
import { DEFAULT_BEHAVIOR } from '../../ai/types';
import { InvariantRunner } from '../../invariants/InvariantRunner';
import { runAttackPhase, runPhysicalAttackPhase } from '../phases';
import { runnerConstruction } from '../SimulationRunner.nativeUnits';
import { Loaded } from './loadedDice.test-helpers';

/** An Atlas, facing as told, near the building where a platoon stands. */
function fire(
  player: (bot: BotPlayer) => IAIPlayer,
  facing: Facing,
  prone = false,
  { range = 3, cf = 40, inTheOpen = false } = {},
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
    -range,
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
      ...(inTheOpen && {
        'opponent-2': {
          ...platoon.state,
          id: 'opponent-2',
          // Behind the 'Mech, where its guns do not reach.
          position: { q: 0, r: 1 },
        },
      }),
    },
    turnEvents: [],
  };
  const open = createMinimalGrid(5);
  const hexes = new Map(open.hexes);
  const depot = `0,${-range}`;
  hexes.set(depot, {
    ...hexes.get(depot)!,
    terrain: terrainStringFromFeatures([
      { type: TerrainType.Building, level: 1, constructionFactor: cf },
    ]),
  });
  const events: IGameEvent[] = [];
  const random = new Loaded(5);
  const context = {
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
      ['opponent-2', platoon.weapons],
    ]),
  };
  const after = runAttackPhase({ ...context, state });
  const shots = events.filter(
    ({ type, actorId }) =>
      type === GameEventType.HexAttackDeclared && actorId === 'player-1',
  );
  return { after, context, events, shots };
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

it('kicks a building next door, once', () => {
  const { after, context, events } = fire((bot) => bot, Facing.North, false, {
    range: 1,
    cf: 90,
  });
  runPhysicalAttackPhase({ ...context, state: after });
  const blows = events.filter(
    ({ type, payload }) =>
      type === GameEventType.HexAttackResolved &&
      isStrikeId((payload as { weaponId: string }).weaponId),
  );
  expect(blows.map(({ payload }) => payload)).toEqual([
    expect.objectContaining({ attackerId: 'player-1', targetKind: 'building' }),
  ]);
  expect(
    events.filter(
      ({ type, actorId }) =>
        type === GameEventType.PhysicalAttackDeclared && actorId === 'player-1',
    ),
  ).toEqual([]);
});

it('strikes no building with an enemy next door in the open', () => {
  const { shots } = fire((bot) => bot, Facing.North, false, {
    range: 1,
    cf: 90,
    inTheOpen: true,
  });
  const ids = shots.flatMap(
    ({ payload }) => (payload as IHexAttackDeclaredPayload).weaponAttacks,
  );
  expect(ids.length).toBeGreaterThan(0);
  expect(ids.filter(({ weaponId }) => isStrikeId(weaponId))).toEqual([]);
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

it('refuses a shot at the platoon itself, from outside', () => {
  const { events } = fire(
    () => ({
      evaluateRetreat: () => null,
      playMovementPhase: () => null,
      playAttackPhase: ({ unitId, weapons }) =>
        unitId === 'player-1'
          ? {
              type: GameEventType.AttackDeclared,
              payload: {
                attackerId: unitId,
                targetId: 'opponent-1',
                weapons: weapons
                  .filter(({ id }) => id.includes('ac-20'))
                  .map(({ id }) => id),
              },
            }
          : null,
      playPhysicalAttackPhase: () => null,
    }),
    Facing.North,
  );
  expect(events.map(({ type }) => type)).not.toContain(
    GameEventType.AttackResolved,
  );
  expect(
    events
      .filter(({ type }) => type === GameEventType.AttackInvalid)
      .map(({ payload }) => payload),
  ).toEqual([
    expect.objectContaining({
      reason: 'NoLineOfSight',
      details: INFANTRY_PROTECTED,
    }),
  ]);
});
