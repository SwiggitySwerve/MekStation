/**
 * Ground a vehicle's motive type keeps it out of, in the player's battle, for
 * the computer player and in the simulator. MegaMek 48fcb2f64: Tank.java:
 * 838-933, SupportTank.java:235-266, Terrain.java:411-433, MoveStep.java:
 * 3742, 4170-4192.
 */
import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import { SimulationRunner } from '@/simulation/runner/SimulationRunner';
import * as runnerSupport from '@/simulation/runner/SimulationRunnerSupport';

jest.mock('@/simulation/runner/SimulationRunnerSupport', () => {
  const actual = jest.requireActual<object>(
    '@/simulation/runner/SimulationRunnerSupport',
  );
  return { ...actual, createRunnerBoard: jest.fn() };
});
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  type IGameEvent,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementDeclaredPayload,
} from '@/types/gameplay';
import {
  TerrainType,
  type ITerrainFeature,
} from '@/types/gameplay/TerrainTypes';
import { coordToKey, hexNeighbor } from '@/utils/gameplay/hexMath';
import { deriveReachableHexes } from '@/utils/gameplay/movement/reachableEnvelope';
import { planSlide } from '@/utils/gameplay/movement/skidSlide';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

import { SeededRandom } from '../../simulation/core';
import { createMinimalGrid } from '../GameEngine.helpers';
import { InteractiveSession } from '../InteractiveSession';
import {
  adapted,
  pilot,
  readCatalogUnit,
  type CatalogUnitFile,
} from './catalogBattle';

const TRACKED = 'vehicles/Manticore Heavy Tank';
const WHEELED = 'vehicles/Hetzer Wheeled Assault Gun';
const HOVER = 'vehicles/Saracen Medium Hover Tank';
/** 140 tons on tracks. */
const SUPERHEAVY = 'vehicles/Burke II Superheavy Tank';
const WIGE = 'vehicles/Fensalir Combat WiGE';
const BICYCLE = 'vehicles/Assuan Armored Bike';
const FOE = 'battlemechs/2-star-league/standard/Atlas AS7-D';

const HEAVY = [{ type: TerrainType.HeavyWoods, level: 1 }];
const LIGHT = [{ type: TerrainType.LightWoods, level: 1 }];
const ROUGH = [{ type: TerrainType.Rough, level: 1 }];
const ULTRA_ROUGH = [{ type: TerrainType.Rough, level: 2 }];
/** A dirt road, so the road bonus of a paved one plays no part. */
const DIRT_ROAD = { type: TerrainType.Road, level: 3 };

function gridWith(
  hexes: readonly (readonly [IHexCoordinate, readonly ITerrainFeature[]])[],
): IHexGrid {
  const grid = createMinimalGrid(20);
  const changed = new Map(grid.hexes);
  for (const [at, features] of hexes) {
    const hex = changed.get(coordToKey(at))!;
    changed.set(coordToKey(at), {
      ...hex,
      terrain: terrainStringFromFeatures([...features]),
    });
  }
  return { ...grid, hexes: changed };
}

function session(
  file: CatalogUnitFile,
  grid: IHexGrid,
  abilities?: readonly string[],
) {
  const mover = adapted(file, GameSide.Player, 'mover');
  const foe = adapted(FOE, GameSide.Opponent, 'foe');
  const battle = new InteractiveSession(
    20,
    0,
    new SeededRandom(7),
    grid,
    [mover],
    [foe],
    [
      { ...pilot('mover', GameSide.Player), ...(abilities && { abilities }) },
      pilot('foe', GameSide.Opponent),
    ],
    {},
    () => 3,
    [],
    ['elimination'],
    7,
  );
  while (battle.getSession().currentState.phase !== GamePhase.Movement) {
    battle.advancePhase();
  }
  return battle;
}

/** Where the mover deploys, the hex ahead of it and the one past that. */
const START = session(
  readCatalogUnit(TRACKED),
  createMinimalGrid(20),
).getState().units.mover.position;
const AHEAD = hexNeighbor(START, Facing.North);
const BEYOND = hexNeighbor(AHEAD, Facing.North);

type Setting = {
  readonly ahead?: readonly ITerrainFeature[];
  readonly start?: readonly ITerrainFeature[];
  readonly abilities?: readonly string[];
  readonly quirks?: readonly string[];
  readonly jumpMP?: number;
};

function setUp(source: string, setting: Setting) {
  const file = readCatalogUnit(source) as CatalogUnitFile & {
    movement: Record<string, number>;
  };
  return session(
    {
      ...file,
      ...(setting.quirks && { quirks: setting.quirks }),
      ...(setting.jumpMP && {
        movement: { ...file.movement, jumpMP: setting.jumpMP },
      }),
    } as CatalogUnitFile,
    gridWith([
      [AHEAD, setting.ahead ?? []],
      [START, setting.start ?? []],
    ]),
    setting.abilities,
  );
}

/** What the movement overlay says about a hex. */
function reachAt(
  battle: InteractiveSession,
  at: IHexCoordinate,
  type = MovementType.Walk,
) {
  return deriveReachableHexes(
    battle.getState().units.mover,
    type,
    battle.getGrid(),
    battle.getMovementCapability('mover')!,
  ).find(({ hex }) => coordToKey(hex) === coordToKey(at));
}

/** Order the mover one hex ahead and say where it ended and why not. */
function drive(
  battle: InteractiveSession,
  to = AHEAD,
  type = MovementType.Walk,
) {
  battle.applyMovement('mover', to, Facing.North, type);
  return {
    moved:
      coordToKey(battle.getState().units.mover.position) === coordToKey(to),
    events: JSON.stringify(battle.getSession().events.slice(-3)),
  };
}

describe('a vehicle and the ground its motive type forbids', () => {
  it.each([
    [TRACKED, 'heavy woods', HEAVY, 'Heavy woods keep tracked vehicles out'],
    [
      TRACKED,
      'ultra rough',
      ULTRA_ROUGH,
      'Rough ground keeps tracked vehicles out',
    ],
    [WHEELED, 'light woods', LIGHT, 'Light woods keep wheeled vehicles out'],
    [WHEELED, 'rough', ROUGH, 'Rough ground keeps wheeled vehicles out'],
    [HOVER, 'light woods', LIGHT, 'Light woods keep hover vehicles out'],
    [SUPERHEAVY, 'heavy woods', HEAVY, 'Heavy woods keep tracked vehicles out'],
  ])('%s is refused %s', (file, _name, ahead, reason) => {
    const battle = setUp(file, { ahead });
    expect(reachAt(battle, AHEAD)).toMatchObject({
      reachable: false,
      blockedReason: reason,
    });
    const order = drive(battle);
    expect(order.moved).toBe(false);
    expect(order.events).toContain(reason);
  });

  it.each([
    [TRACKED, 'light woods', LIGHT],
    [TRACKED, 'rough', ROUGH],
    [HOVER, 'rough', ROUGH],
    [SUPERHEAVY, 'ultra rough', ULTRA_ROUGH],
    [WHEELED, 'light woods with a road', [...LIGHT, DIRT_ROAD]],
  ])('%s enters %s', (file, _name, ahead) => {
    const battle = setUp(file, { ahead });
    expect(reachAt(battle, AHEAD, MovementType.Run)?.reachable).toBe(true);
    expect(drive(battle, AHEAD, MovementType.Run).moved).toBe(true);
  });

  it('drives out of a barred hex it stands in', () => {
    const battle = setUp(TRACKED, { start: HEAVY });
    expect(reachAt(battle, AHEAD)?.reachable).toBe(true);
    expect(drive(battle).moved).toBe(true);
  });

  it('keeps a jumping vehicle from landing there', () => {
    const battle = setUp(TRACKED, { ahead: HEAVY, jumpMP: 4 });
    expect(reachAt(battle, AHEAD, MovementType.Jump)).toMatchObject({
      reachable: false,
      blockedReason: 'Heavy woods keep tracked vehicles out',
    });
    expect(reachAt(battle, BEYOND, MovementType.Jump)?.reachable).toBe(true);
    expect(drive(battle, AHEAD, MovementType.Jump).moved).toBe(false);
  });
});

describe('Cross-Country', () => {
  const abilities = ['cross_country'];

  it.each([
    // 1 MP, and twice the woods.
    [TRACKED, 'heavy woods', HEAVY, 5],
    [WHEELED, 'light woods', LIGHT, 3],
    [HOVER, 'light woods', LIGHT, 3],
    [WHEELED, 'rough', ROUGH, 3],
    // Not barred without it, so not doubled.
    [TRACKED, 'light woods', LIGHT, 2],
  ])('lets %s into %s', (file, _name, ahead, mpCost) => {
    const battle = setUp(file, { ahead, abilities });
    expect(reachAt(battle, AHEAD, MovementType.Run)).toMatchObject({
      reachable: true,
      mpCost,
    });
    expect(drive(battle, AHEAD, MovementType.Run).moved).toBe(true);
  });

  it('does nothing for a superheavy vehicle', () => {
    const battle = setUp(SUPERHEAVY, { ahead: HEAVY, abilities });
    expect(reachAt(battle, AHEAD)?.reachable).toBe(false);
  });
});

describe('Scout Bike', () => {
  const quirks = ['scout_bike'];

  it.each([WHEELED, HOVER])('lets %s into light woods only', (file) => {
    const light = setUp(file, { ahead: LIGHT, quirks });
    expect(reachAt(light, AHEAD)).toMatchObject({ reachable: true, mpCost: 2 });
    expect(drive(light).moved).toBe(true);
    const heavy = setUp(file, { ahead: HEAVY, quirks });
    expect(reachAt(heavy, AHEAD)?.reachable).toBe(false);
  });
});

describe('special chassis', () => {
  const RUBBLE = [{ type: TerrainType.Rubble, level: 1 }];
  const enters = (file: string, ahead: readonly ITerrainFeature[]) =>
    drive(setUp(file, { ahead }), AHEAD, MovementType.Run).moved;

  it('a bulldozer opens rubble to wheels, and nothing else', () => {
    expect(enters(WHEELED, RUBBLE)).toBe(false);
    expect(enters('vehicles/Bombduster', RUBBLE)).toBe(true);
    expect(enters('vehicles/Bombduster', ROUGH)).toBe(false);
  });

  it('a bicycle goes into light woods only', () => {
    expect(enters(BICYCLE, LIGHT)).toBe(true);
    expect(enters(BICYCLE, HEAVY)).toBe(false);
  });

  it('a WiGE flies over rough ground and stays out of woods without a road', () => {
    const battle = setUp(WIGE, { ahead: LIGHT });
    expect(reachAt(battle, AHEAD)).toMatchObject({
      reachable: false,
      blockedReason: 'Light woods keep WiGE vehicles out',
    });
    expect(drive(battle).moved).toBe(false);
    expect(enters(WIGE, HEAVY)).toBe(false);
    expect(enters(WIGE, [...LIGHT, DIRT_ROAD])).toBe(true);
    expect(enters(WIGE, ULTRA_ROUGH)).toBe(true);
  });
});

describe('a sliding vehicle', () => {
  const slide = (abilities: readonly string[]) =>
    planSlide({
      grid: gridWith([[AHEAD, LIGHT]]),
      mode: 'wheeled',
      isMek: false,
      driver: {
        pilotAbilities: abilities,
        vehicleTerrain: { motive: 'wheeled' },
      },
      tonnage: 40,
      wallDamage: 0,
      altitude: 0,
      start: START,
      direction: Facing.North,
      distance: 2,
      obstacles: [],
      mustLeave: () => [],
      avoidTarget: () => null,
      chargeTarget: () => 2,
      d6Roller: () => 3,
    });

  it('wrecks in woods it may not enter, unless its driver goes cross-country', () => {
    expect(slide([]).consequences).toMatchObject([
      { type: 'prohibited_terrain' },
    ]);
    // Twice the woods uses up more than the two hexes of the skid.
    expect(slide(['cross_country']).consequences).toEqual([]);
    expect(slide(['cross_country']).entered).toHaveLength(1);
  });
});

/** Woods over every hex but the columns the two sides deploy in. */
function woodedBoard(features: readonly ITerrainFeature[]) {
  const open = createMinimalGrid(8);
  const hexes = new Map(open.hexes);
  for (const [key, hex] of open.hexes) {
    if ((hex.coord.q + hex.coord.r * 2 + 99) % 3 === 0) {
      hexes.set(key, {
        ...hex,
        terrain: terrainStringFromFeatures([...features]),
      });
    }
  }
  return { ...open, hexes };
}

const wooded = (grid: IHexGrid, at: IHexCoordinate) =>
  grid.hexes.get(coordToKey(at))!.terrain !==
  createMinimalGrid(0).hexes.get('0,0')!.terrain;

/** The hexes the vehicle drove into, after the hex each move started in. */
const entered = (events: readonly IGameEvent[], id: string) =>
  events
    .filter(({ type }) => type === GameEventType.MovementDeclared)
    .map(({ payload }) => payload as IMovementDeclaredPayload)
    .filter(({ unitId }) => unitId === id)
    .flatMap(({ from, to, path }) =>
      (path ?? [to]).filter((hex) => coordToKey(hex) !== coordToKey(from)),
    );

describe('the computer player', () => {
  it('never drives a wheeled vehicle into woods', () => {
    const grid = woodedBoard(LIGHT);
    const battle = session(readCatalogUnit(WHEELED), grid);
    for (let step = 0; step < 40; step++) {
      const { phase } = battle.getState();
      if (phase === GamePhase.Movement) {
        battle.runAITurn(GameSide.Player);
        battle.runAITurn(GameSide.Opponent);
      }
      battle.advancePhase();
    }
    const hexes = entered(battle.getSession().events, 'mover');
    expect(hexes.length).toBeGreaterThan(3);
    expect(hexes.filter((at) => wooded(grid, at))).toEqual([]);
  });
});

describe('the simulator', () => {
  it('never drives a wheeled vehicle into woods', () => {
    const grid = woodedBoard(LIGHT);
    jest
      .mocked(runnerSupport.createRunnerBoard)
      .mockReturnValue({ grid, seededHexTerrain: undefined });
    const runner = new SimulationRunner(
      17,
      undefined,
      undefined,
      undefined,
      undefined,
      new Map(
        [
          ['player-1', GameSide.Player, { q: 0, r: 6 }, WHEELED],
          ['opponent-1', GameSide.Opponent, { q: 0, r: -6 }, FOE],
        ].map(([runnerUnitId, side, position, file]) => [
          runnerUnitId as string,
          {
            runnerUnitId: runnerUnitId as string,
            side: side as GameSide,
            position: position as IHexCoordinate,
            fullUnit: readCatalogUnit(file as string) as IFullUnit,
            gunnery: 4,
            piloting: 5,
          },
        ]),
      ),
    );
    const { events } = runner.run({
      seed: 17,
      mapRadius: 8,
      turnLimit: 10,
      unitCount: { player: 1, opponent: 1 },
    });
    const hexes = entered(events, 'player-1');
    expect(hexes.length).toBeGreaterThan(3);
    expect(hexes.filter((at) => wooded(grid, at))).toEqual([]);
  });
});
