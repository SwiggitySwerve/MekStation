/** The automatic simulator shocks by the rules of a player's battle
 * (`tasers.ts`). */
import { readCatalogUnit } from '@/engine/__tests__/catalogBattle';
import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import {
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
import { DEFAULT_BEHAVIOR } from '../../ai/types';
import { SeededRandom } from '../../core/SeededRandom';
import { InvariantRunner } from '../../invariants/InvariantRunner';
import { runAttackPhase, runPhysicalAttackPhase } from '../phases';
import { runnerConstruction } from '../SimulationRunner.nativeUnits';

/** Every die is a 5. */
class Fives extends SeededRandom {
  override next(): number {
    return 4.5 / 6;
  }
}

const PHALANX = 'battlearmor/Phalanx Battle Armor (B)(Sqd4)';

it.each([
  [
    'battlemechs/2-star-league/standard/Atlas AS7-D',
    { effect: 'interference', turns: 3, penalty: 1 },
  ],
  [PHALANX, { effect: 'trooper-lost' }],
])('a squad fires its tasers at %s', (file, shock) => {
  const build = (id: string, side: GameSide, source: string, r: number) =>
    runnerConstruction({
      runnerUnitId: id,
      side,
      position: { q: 0, r },
      fullUnit: readCatalogUnit(source),
    });
  const squad = build('squad', GameSide.Player, PHALANX, 1);
  const other = build('target', GameSide.Opponent, file, 0);
  const events: IGameEvent[] = [];
  const random = new Fives(1);
  const state: IGameState = {
    gameId: 'tasers',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.WeaponAttack,
    activationIndex: 0,
    units: { squad: squad.state, target: other.state },
    turnEvents: [],
  };
  const [taser] = squad.weapons.filter(({ name }) => /taser/i.test(name));
  const after = runAttackPhase({
    botPlayer: new BotPlayer(random, DEFAULT_BEHAVIOR),
    invariantRunner: new InvariantRunner(),
    violations: [],
    events,
    gameId: 'tasers',
    random,
    grid: createMinimalGrid(8),
    weaponsByUnit: new Map([
      ['squad', [taser]],
      ['target', []],
    ]),
    movementCapabilitiesByUnit: new Map([
      ['squad', squad.movement],
      ['target', other.movement],
    ]),
    state,
  });
  expect(
    events
      .filter(({ type }) => type === GameEventType.UnitShocked)
      .map(({ payload }) => payload),
  ).toEqual([
    expect.objectContaining({ unitId: 'target', roll: 10, ...shock }),
    expect.objectContaining({ unitId: 'squad', effect: 'feedback' }),
  ]);
  expect(after.units.squad.shock).toEqual({ feedbackTurns: 3 });
  const standing = ({ structure }: typeof other.state) =>
    Object.entries(structure).filter(
      ([location, points]) => location.startsWith('trooper_') && points > 0,
    ).length;
  expect(standing(after.units.target)).toBe(
    standing(other.state) - (shock.effect === 'trooper-lost' ? 1 : 0),
  );
});

it.each([
  [undefined, 1],
  [90, 0],
])('a frenzy at a tank, building factor %s', (cf, shocked) => {
  const build = (id: string, side: GameSide, source: string) =>
    runnerConstruction({
      runnerUnitId: id,
      side,
      position: { q: 0, r: 0 },
      fullUnit: readCatalogUnit(source),
    });
  const proto = build(
    'proto',
    GameSide.Player,
    'protomechs/Basilisk ProtoMech (Quad)',
  );
  const tank = build(
    'tank',
    GameSide.Opponent,
    'vehicles/Manticore Heavy Tank',
  );
  const open = createMinimalGrid(5);
  const hexes = new Map(open.hexes);
  if (cf)
    hexes.set('0,0', {
      ...hexes.get('0,0')!,
      terrain: terrainStringFromFeatures([
        { type: TerrainType.Building, level: 1, constructionFactor: cf },
      ]),
    });
  const events: IGameEvent[] = [];
  const random = new Fives(1);
  runPhysicalAttackPhase({
    botPlayer: new BotPlayer(random, DEFAULT_BEHAVIOR),
    invariantRunner: new InvariantRunner(),
    violations: [],
    events,
    gameId: 'frenzy',
    random,
    grid: { ...open, hexes },
    weaponsByUnit: new Map([['proto', proto.weapons]]),
    state: {
      gameId: 'frenzy',
      status: GameStatus.Active,
      turn: 1,
      phase: GamePhase.PhysicalAttack,
      activationIndex: 0,
      units: { proto: proto.state, tank: tank.state },
      turnEvents: [],
    },
  });
  expect(
    events
      .filter(({ type }) => type === GameEventType.PhysicalAttackResolved)
      .map(({ payload }) => payload),
  ).toEqual([expect.objectContaining({ attackType: 'frenzy', hit: true })]);
  expect(
    events.filter(({ type }) => type === GameEventType.UnitShocked),
  ).toHaveLength(shocked);
});
