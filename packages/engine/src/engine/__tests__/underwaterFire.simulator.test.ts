/** Guns under water in battles the computer plays. */
import type {
  IAttackDeclaredPayload,
  IDamageAppliedPayload,
  IGameEvent,
  IGameUnit,
  IHexGrid,
} from '@/types/gameplay';

import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { RangeEstimates } from '@/simulation/ai/MoveAI.range';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { runWeaponAttackForUnit } from '@/simulation/runner/__tests__/unitWeaponFire';
import { SimulationRunner } from '@/simulation/runner/SimulationRunner';
import * as runnerSupport from '@/simulation/runner/SimulationRunnerSupport';
import { GameEventType, GameSide } from '@/types/gameplay';

import { GameEngine } from '../GameEngine';
import { createMinimalGrid, toAIUnitState } from '../GameEngine.helpers';
import { catalogBattle, readCatalogUnit } from './catalogBattle';
import { flood } from './flood';

jest.mock('@/simulation/runner/SimulationRunnerSupport', () => {
  const actual = jest.requireActual(
    '@/simulation/runner/SimulationRunnerSupport',
  );
  return { ...actual, createRunnerBoard: jest.fn(actual.createRunnerBoard) };
});

const TANK = 'vehicles/Manticore Heavy Tank';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const WASP = 'battlemechs/3-succession-wars/standard/Wasp WSP-1Y';

function lakeBoard(): IHexGrid {
  const grid = createMinimalGrid(5);
  const terrain = JSON.stringify([{ type: 'water', level: 1 }]);
  for (const [key, hex] of grid.hexes) grid.hexes.set(key, { ...hex, terrain });
  return grid;
}

/** All weapons declared in a battle, by their id. */
const declared = (events: readonly IGameEvent[]) =>
  new Set(
    events
      .filter(({ type }) => type === GameEventType.AttackDeclared)
      .flatMap(({ payload }) => (payload as IAttackDeclaredPayload).weapons),
  );

function expectOnlyEnergy(events: readonly IGameEvent[]) {
  const guns = [...declared(events)];
  expect(guns.length).toBeGreaterThan(0);
  expect(guns.filter((id) => !/ppc|laser/.test(id))).toEqual([]);
}

describe('two Manticores on the bottom of a lake fire only what works there', () => {
  it('in a quick battle', () => {
    const { attacker, target } = catalogBattle(TANK, 3, TANK);
    const crew = (id: string, side: GameSide): IGameUnit => ({
      id,
      name: id,
      side,
      unitRef: TANK,
      pilotRef: id,
      gunnery: 4,
      piloting: 5,
    });
    const { events } = new GameEngine({
      seed: 3,
      grid: lakeBoard(),
      turnLimit: 6,
    }).runToCompletion(
      [{ ...attacker, position: { q: 0, r: 2 } }],
      [{ ...target, position: { q: 0, r: -2 } }],
      [crew('attacker', GameSide.Player), crew('target', GameSide.Opponent)],
    );
    expectOnlyEnergy(events);
  });

  it('in the simulator', () => {
    jest
      .mocked(runnerSupport.createRunnerBoard)
      .mockReturnValue({ grid: lakeBoard(), seededHexTerrain: undefined });
    const hydration = new Map(
      (
        [
          ['player-1', GameSide.Player, 2],
          ['opponent-1', GameSide.Opponent, -2],
        ] as const
      ).map(([runnerUnitId, side, r]) => [
        runnerUnitId as string,
        {
          runnerUnitId,
          side,
          position: { q: 0, r },
          fullUnit: readCatalogUnit(TANK),
          gunnery: 4,
          piloting: 5,
        },
      ]),
    );
    const { events } = new SimulationRunner(
      3,
      undefined,
      undefined,
      undefined,
      undefined,
      hydration,
    ).run({
      seed: 3,
      mapRadius: 5,
      turnLimit: 6,
      unitCount: { player: 1, opponent: 1 },
    });
    expectOnlyEnergy(events);
  });
});

/** Where the attacker's fire strikes in the simulator. */
function struck(attacker: string, depth: number, dice: readonly number[]) {
  const battle = flood(catalogBattle(attacker, 3, ATLAS), depth);
  const { session } = battle;
  const { id: gameId, currentState } = session.getSession();
  const events: IGameEvent[] = [];
  const guns = session.getUnitWeapons('attacker');
  const weaponsByUnit = new Map([
    ['attacker', guns.filter((w) => /leg/i.test(w.location ?? '')).slice(0, 1)],
    ['target', session.getUnitWeapons('target')],
  ]);
  let drawn = 0;
  runWeaponAttackForUnit({
    currentState,
    unitId: 'attacker',
    botPlayer: new BotPlayer(new SeededRandom(1)),
    allAIUnits: ['attacker', 'target'].map((id) =>
      toAIUnitState(currentState.units[id]!, weaponsByUnit.get(id)!, 4),
    ),
    events,
    gameId,
    d6Roller: () => dice[drawn++] ?? 3,
    grid: session.getGrid(),
    getOrSeedManifest: () => undefined as never,
    weaponsByUnit,
  });
  expect(declared(events).size).toBe(1);
  return events
    .filter(({ type }) => type === GameEventType.DamageApplied)
    .map(({ payload }) => (payload as IDamageAppliedPayload).location);
}

describe("the simulator's shot under water at a standing 'Mech", () => {
  it.each([
    ['strikes the leg', 1, [6, 6, 2, 3], ['right_leg']],
    ['misses the body above the water', 1, [6, 6, 3, 4], []],
    ['strikes the body under water', 2, [6, 6, 3, 4], ['center_torso']],
  ])('%s', (_what, depth, dice, locations) => {
    expect(struck(WASP, depth, dice)).toEqual(locations);
  });
});

describe('the computer weighs a move into the water', () => {
  /** What the hex is worth, wet or dry, three hexes from an enemy on land. */
  function worth(
    unit: string,
    depth: number,
    jumped = false,
    enemyWet = false,
  ) {
    const battle = flood(
      catalogBattle(unit, 3, ATLAS),
      depth,
      enemyWet ? [] : ['target'],
    );
    const { units } = battle.session.getSession().currentState;
    const [attacker, target] = (['attacker', 'target'] as const).map((id) =>
      toAIUnitState(units[id]!, battle[id].weapons, 4),
    );
    return new RangeEstimates(attacker!, battle.session.getGrid())
      .endingAt(attacker!.position, jumped)
      .score(attacker!.position, [target!]);
  }

  it('that silences every gun of a tank as worth nothing', () => {
    expect(worth(TANK, 0)).toBeGreaterThan(100);
    expect(worth(TANK, 1)).toBeLessThan(0);
  });

  it('by the guns that still fire at an enemy in the water', () => {
    const wet = worth(TANK, 1, false, true);
    expect(wet).toBeGreaterThan(0);
    expect(wet).toBeLessThan(worth(TANK, 0));
  });

  it("by the guns of a 'Mech above the surface, or all after a jump", () => {
    expect(worth(WASP, 1)).toBeGreaterThan(0);
    expect(worth(WASP, 1)).toBeLessThan(worth(WASP, 0));
    expect(worth(WASP, 1, true)).toBe(worth(WASP, 0));
  });
});
