/**
 * A battle on a rectangle is recorded and rebuilt hex for hex: from its record,
 * after a recovery, for a side that does not see everything, and for an order.
 */
import type { IImportedBoard } from '@/types/encounter';
import type {
  IGameCreatedPayload,
  IGameSession,
  IHexCoordinate,
  IHexGrid,
  IUnitRetreatedPayload,
} from '@/types/gameplay';

import { FogViewFold } from '@/lib/battle-session/fogView/fold';
import { FoldedGrid } from '@/lib/battle-session/fogView/foldedGrid';
import {
  gameConfigSchema,
  recordedGameConfigSchema,
} from '@/lib/events/replay/CombatLifecycleSharedSchemas';
import { SeededRandom } from '@/simulation/core';
import { runnerCombatLog } from '@/simulation/runner/phases/runnerUnitFall';
import { TerrainPreset } from '@/types/encounter';
import { Facing, GameEventType, GameSide } from '@/types/gameplay';
import {
  LIVE_TURN_RELEASE,
  readReplayFidelityVersion,
} from '@/types/gameplay/ReplayFidelityVersion';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import {
  sequencedConfig,
  turnUnit,
} from '@/utils/gameplay/__tests__/sequencedRoster';
import { asImportedBoard } from '@/utils/gameplay/battlefield/asBoard';
import {
  isPublishedBattleHistory,
  readBattleOpening,
} from '@/utils/gameplay/battleOpening';
import {
  boardOfBattle,
  hexagonOf,
  isOnBoard,
  stepsToEdge,
  type IBoardSize,
} from '@/utils/gameplay/boardShape';
import { deployPlacementsFor } from '@/utils/gameplay/deployPlacement';
import { startRowOf } from '@/utils/gameplay/deployRows';
import { recordedBattlefield } from '@/utils/gameplay/ejection';
import {
  createGameSession,
  hydrateGameSessionFromEvents,
} from '@/utils/gameplay/gameSessionCore';
import { deriveState } from '@/utils/gameplay/gameState';
import { applyTerrainChanged } from '@/utils/gameplay/gameState/terrainReducer';
import { coordToKey, hexDistance } from '@/utils/gameplay/hexMath';
import { hiddenDeployRow } from '@/utils/gameplay/hiddenDeployRow';
import { RECTANGLE_SIZES } from '@/utils/gameplay/mapRadii';
import { withdrawSide } from '@/utils/gameplay/morale/withdrawalProcessing';
import { missionVictoryToken } from '@/utils/gameplay/objectives/missionCondition';
import { boardOf } from '@/utils/gameplay/orderSight';
import { cloneRecoveredGameConfig } from '@/utils/gameplay/recoveredGameConfig';
import {
  createEncounterGrid,
  createRecoveredGridFromSession,
  hexTerrainFromGrid,
  recordedSessionGrid,
} from '@/utils/gameplay/sessionTerrain';
import { unitsWithoutStart } from '@/utils/gameplay/startHexes';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';
import { groundedDropShipFootprint } from '@/utils/gameplay/unitFootprint';

import { createLiveBattleEngine } from '../createLiveBattleEngine';
import { InteractiveSession } from '../InteractiveSession';
import { putBack } from '../sandboxResets';
import { runSpectatorTurn } from '../spectatorTurn';
import { adapted, pilot } from './catalogBattle';
import { battleOn, groundOn } from './rectangleBattle.test-helpers';

const BOARDS = [
  { name: 'Long', size: RECTANGLE_SIZES.long, hexes: 877, row: 17, wide: 22 },
  { name: 'Wide', size: RECTANGLE_SIZES.wide, hexes: 851, row: 8, wide: 41 },
  {
    name: 'Great Long',
    size: RECTANGLE_SIZES.greatLong,
    hexes: 1527,
    row: 21,
    wide: 32,
  },
  {
    name: 'Great Wide',
    size: RECTANGLE_SIZES.greatWide,
    hexes: 1513,
    row: 10,
    wide: 61,
  },
] as const;

const die = () => 3;
const openingOf = ({ events }: Pick<IGameSession, 'events'>) =>
  events[0]!.payload as IGameCreatedPayload;
const unitsOf = (battle: InteractiveSession) =>
  Object.values(battle.getState().units);
/** What each hex is, without who stands on it, in no order. */
const ground = ({ hexes }: IHexGrid) =>
  new Map(
    [...hexes].map(([key, { terrain, elevation }]) => [
      key,
      { terrain, elevation },
    ]),
  );
/** Every board that is rebuilt from this session, by who rebuilds it. */
const rebuilt = (session: IGameSession) => {
  const again = hydrateGameSessionFromEvents(session.id, session.events);
  const opening = openingOf(session);
  return {
    record: createRecoveredGridFromSession(session),
    recovery: InteractiveSession.fromSession(again, die).getGrid(),
    hiddenView: new FoldedGrid().at(opening, session.currentState),
    order: boardOf(session, opening),
    ejection: recordedBattlefield(session.events, session.currentState).grid!,
    forecast: recordedSessionGrid(session)!,
  };
};
const expectSameBoards = (battle: InteractiveSession) => {
  const live = battle.getGrid();
  for (const [by, grid] of Object.entries(rebuilt(battle.getSession()))) {
    expect({ by, ground: ground(grid) }).toEqual({ by, ground: ground(live) });
    expect({ by, config: grid.config }).toStrictEqual({
      by,
      config: live.config,
    });
  }
};

describe.each(BOARDS)('a battle on $name', ({ size, hexes, row, wide }) => {
  it('is rebuilt with exactly its hexes after three turns', () => {
    const battle = battleOn(groundOn(size), 4);
    for (let turn = 0; turn < 3; turn++) runSpectatorTurn(battle);

    const session = battle.getSession();
    expect(battle.getGrid().hexes.size).toBe(hexes);
    expectSameBoards(battle);
    expect(deriveState(session.id, session.events).units).toEqual(
      session.currentState.units,
    );
  });

  it('records its half width and the row its sides start on', () => {
    const { config } = battleOn(groundOn(size), 1).getSession();

    expect(config).toMatchObject({
      mapRadius: size.radius,
      mapHalfWidth: size.halfWidth,
      deployRow: row,
    });
    expect(boardOfBattle(config)).toEqual(size);
  });

  it.each([12, 30])('starts %s units a side on the board', (count) => {
    const units = unitsOf(battleOn(groundOn(size, 'plain'), count));

    expect(new Set(units.map((unit) => coordToKey(unit.position))).size).toBe(
      2 * count,
    );
    for (const { position, side } of units) {
      expect(isOnBoard(size, position)).toBe(true);
      const own = side === GameSide.Player ? position.r : -position.r;
      expect(own).toBeGreaterThanOrEqual(row);
    }
    // The start row is full before anyone stands behind it.
    expect(units.filter(({ position }) => position.r === row)).toHaveLength(
      Math.min(count, wide),
    );
  });

  it('starts hidden forces on the board, on the row they asked for', () => {
    const deployRow = hiddenDeployRow(size.radius);
    const battle = battleOn(groundOn(size), 4, {
      hidden: { fogOfWar: true, deployRow },
    });

    expect(battle.getSession().config.deployRow).toBe(deployRow);
    for (const { position } of unitsOf(battle)) {
      expect(isOnBoard(size, position)).toBe(true);
      expect(Math.abs(position.r)).toBe(deployRow);
    }
  });

  it('tells a side that does not see everything the shape of the board', () => {
    const { id, events } = battleOn(groundOn(size), 1, {
      hidden: { fogOfWar: true, deployRow: hiddenDeployRow(size.radius) },
    }).getSession();
    const fold = new FogViewFold({ gameId: id, audience: GameSide.Player });
    for (const event of events) fold.next(event);

    expect(fold.current()).toMatchObject({
      config: { mapRadius: size.radius, mapHalfWidth: size.halfWidth },
    });
  });

  it('rebuilds plain ground whole, and each moment of a changed flank', () => {
    const battle = battleOn(groundOn(size, 'plain'), 1);
    const before = battle.getSession();
    expect(openingOf(before).hexTerrain ?? []).toEqual([]);
    expectSameBoards(battle);

    // The last hex of a corner: on no hexagon of this radius, or of the other.
    const corner = [...battle.getGrid().hexes.values()]
      .map(({ coord }) => coord)
      .toSorted(
        (a, b) =>
          hexDistance(b, { q: 0, r: 0 }) - hexDistance(a, { q: 0, r: 0 }),
      )[0]!;
    const burned = (session: IGameSession): IGameSession => ({
      ...session,
      currentState: applyTerrainChanged(session.currentState, {
        hex: corner,
        terrain: 'rubble',
        elevation: 1,
        reason: 'weapons_fire',
      }),
    });
    const at = (session: IGameSession) => {
      const view = new FoldedGrid();
      const later = view.at(openingOf(session), burned(session).currentState);
      const earlier = view.at(openingOf(session), session.currentState);
      return [later, earlier].map(
        (grid) => grid.hexes.get(coordToKey(corner))?.elevation,
      );
    };
    expect(at(before)).toEqual([1, 0]);
    const recovered = createRecoveredGridFromSession(burned(before));
    expect(recovered.hexes.size).toBe(hexes);
    expect(recovered.hexes.get(coordToKey(corner))?.elevation).toBe(1);
  });
});

describe('the flank of Wide, which no hexagon of its radius has', () => {
  const size = RECTANGLE_SIZES.wide;
  const isFlank = (hex: IHexCoordinate) => !isOnBoard(hexagonOf(10), hex);

  it('starts a unit beside the deep water its hex lies in', () => {
    const plain = battleOn(groundOn(size, 'plain'), 4);
    const last = plain.getState().units['player-3']!.position;
    expect(isFlank(last)).toBe(true);
    const grid = groundOn(size, 'plain');
    grid.hexes.set(coordToKey(last), {
      ...grid.hexes.get(coordToKey(last))!,
      terrain: terrainStringFromFeatures([
        { type: TerrainType.Water, level: 3 },
      ]),
    });
    const battle = battleOn(grid, 4);

    const { position } = battle.getState().units['player-3']!;
    expect(hexDistance(position, last)).toBe(1);
    expect(unitsWithoutStart(openingOf(battle.getSession()))).toEqual([]);
  });

  it('lands DropShips side by side with every hex on the board', () => {
    const units = Array.from({ length: 14 }, () => ({ side: GameSide.Player }));
    const centers = deployPlacementsFor(
      units,
      size,
      units.map(() => 'footprint' as const),
      8,
    ).map(({ position }) => position);
    const cells = centers.flatMap(groundedDropShipFootprint);

    expect(new Set(cells.map(coordToKey)).size).toBe(14 * 7);
    expect(cells.every((cell) => isOnBoard(size, cell))).toBe(true);
    expect(centers.some(isFlank)).toBe(true);
  });

  it('is part of the board a simulated fall is judged on', () => {
    const state = battleOn(groundOn(size), 1).getState();
    const { config } = runnerCombatLog(state, {
      events: [],
      gameId: 'simulated',
      grid: groundOn(size),
    });

    expect(boardOfBattle(config)).toEqual(size);
  });
});

describe('the record of the shape', () => {
  const { config } = battleOn(groundOn(RECTANGLE_SIZES.long), 1).getSession();

  const { houseRules: _rules, ...old } = config;

  it('passes the schema and comes back through recovery', () => {
    expect(recordedGameConfigSchema.parse(config)).toMatchObject({
      mapHalfWidth: 11,
    });
    expect(cloneRecoveredGameConfig(config)).toMatchObject({
      mapRadius: 19,
      mapHalfWidth: 11,
      deployRow: 17,
    });
  });

  it.each([0, -3, 2.5, 51, Number.NaN, '11', null])(
    'refuses a half width of %s',
    (mapHalfWidth) => {
      expect(gameConfigSchema.safeParse({ ...old, mapHalfWidth }).success).toBe(
        false,
      );
    },
  );

  it('is refused in a record older than version 3', () => {
    const { payload } = battleOn(groundOn(RECTANGLE_SIZES.long), 1).getSession()
      .events[0]!;
    expect(gameConfigSchema.safeParse(old).success).toBe(true);
    const {
      turnSequence: _sequence,
      replayFidelityVersion: _version,
      ...opening
    } = payload as IGameCreatedPayload;
    const units = opening.units.map(({ startHex: _, ...unit }) => unit);
    const { mapHalfWidth: _half, ...hexagon } = old;

    expect(() =>
      readBattleOpening({ ...opening, units, config: hexagon }),
    ).not.toThrow();
    expect(() => readBattleOpening({ ...opening, units, config: old })).toThrow(
      'mapHalfWidth',
    );
  });

  it.each([
    ['alternating', true, 4],
    ['six-phase', false, 3],
  ] as const)(
    'is version 5 in an %s battle, and a hexagon stays at the usual one',
    (turnSequence, sequencedTurns, usual) => {
      const opening = (size: IBoardSize) =>
        openingOf(
          createGameSession(
            {
              ...sequencedConfig(5),
              mapRadius: size.radius,
              ...(size.halfWidth && { mapHalfWidth: size.halfWidth }),
            },
            [turnUnit('p1'), turnUnit('o1')],
            { id: 'shape', sequencedTurns },
          ),
        );
      const long = opening(RECTANGLE_SIZES.long);

      expect(long).toMatchObject({ replayFidelityVersion: 5, turnSequence });
      expect(readBattleOpening(long)).toEqual(long);
      expect(() =>
        readReplayFidelityVersion(long, LIVE_TURN_RELEASE.writer),
      ).toThrow('reload-required');
      expect(opening(hexagonOf(17)).replayFidelityVersion).toBe(usual);
    },
  );

  // Sandbox battles on a long map were recorded so before the rule had a name.
  it.each([3, 4] as const)(
    'still opens on its board from a record of version %i',
    (version) => {
      const session = battleOn(groundOn(RECTANGLE_SIZES.long), 1).getSession();
      const { turnSequence: _order, ...opening } = openingOf(session);
      const old = {
        ...opening,
        replayFidelityVersion: version,
        ...(version === 4 && { turnSequence: 'alternating' as const }),
      };
      const events = [
        { ...session.events[0]!, payload: old },
        ...session.events.slice(1),
      ];

      expect(readBattleOpening(old)).toEqual(old);
      const again = hydrateGameSessionFromEvents(session.id, events);
      const board = InteractiveSession.fromSession(again, die).getGrid();
      expect(ground(board)).toEqual(ground(groundOn(RECTANGLE_SIZES.long)));
      expect(openingOf(again).replayFidelityVersion).toBe(version);
    },
  );

  it('adds nothing to a battle on a hexagon', () => {
    const { config: hexagon } = battleOn(
      groundOn({ radius: 8 }),
      1,
    ).getSession();

    expect(Object.keys(hexagon)).not.toContain('mapHalfWidth');
    expect(Object.keys(hexagon)).not.toContain('deployRow');
    expect(boardOfBattle(hexagon)).toEqual({ radius: 8, halfWidth: undefined });
  });
});

// The trench makes the record producer 5; the shape is read from it all the same.
describe('a trench on a board of any shape', () => {
  const TRENCH = terrainStringFromFeatures([
    { type: TerrainType.Trench, level: 1 },
  ]);
  const dug = (size: Parameters<typeof groundOn>[0]) => {
    const grid = groundOn(size, 'plain');
    const hexes = new Map(grid.hexes);
    for (const q of [-1, 0, 1]) {
      const at = coordToKey({ q, r: 0 });
      hexes.set(at, { ...hexes.get(at)!, terrain: TRENCH });
    }
    return battleOn({ ...grid, hexes }, 2);
  };

  it.each(BOARDS)('is recorded and rebuilt on $name', ({ size }) => {
    const battle = dug(size);
    for (let turn = 0; turn < 2; turn++) runSpectatorTurn(battle);

    const opening = openingOf(battle.getSession());
    expect(opening).toMatchObject({
      replayFidelityVersion: 5,
      turnSequence: 'alternating',
      config: { mapRadius: size.radius, mapHalfWidth: size.halfWidth },
    });
    expect(boardOfBattle(readBattleOpening(opening).config)).toEqual(size);
    expect(battle.getGrid().hexes.get('0,0')!.terrain).toBe(TRENCH);
    expectSameBoards(battle);
  });

  it('is published from a hexagon only', () => {
    const published = (size: Parameters<typeof groundOn>[0]) => {
      const { id, events } = dug(size).getSession();
      return isPublishedBattleHistory(id, events);
    };
    expect(published({ radius: 8 })).toBe(true);
    for (const { size } of BOARDS) expect(published(size)).toBe(false);
  });
});

it('places a force too wide for its row on hexes of Wide', () => {
  const units = Array.from({ length: 90 }, (_, i) => ({
    side: i % 2 ? GameSide.Player : GameSide.Opponent,
  }));
  const size = RECTANGLE_SIZES.wide;
  const placed = deployPlacementsFor(units, size, undefined, 8);
  expect(placed.filter(({ position }) => !isOnBoard(size, position))).toEqual(
    [],
  );
  expect(
    new Set(placed.map(({ position: { q, r } }) => `${q},${r}`)).size,
  ).toBe(90);
  // Who found no room in the row stands beside its end, where a hexagon of
  // radius 10 has no hex.
  const moved = placed.filter(({ position: { r } }) => Math.abs(r) !== 8);
  expect(moved).toHaveLength(2 * (45 - 41));
  for (const { position } of moved)
    expect(isOnBoard(hexagonOf(size.radius), position)).toBe(false);
});

it.each([
  ['Wide', RECTANGLE_SIZES.wide, 4, [-9, -3, 3, 9]],
  ['Long', RECTANGLE_SIZES.long, 4, [-4.5, -1.5, 1.5, 4.5]],
  ['Wide', RECTANGLE_SIZES.wide, 2, [-3, 3]],
  ['Wide', RECTANGLE_SIZES.wide, 1, [0]],
  ['Long', RECTANGLE_SIZES.long, 12, null],
  ['Great Long', RECTANGLE_SIZES.greatLong, 4, [-7.5, -2.5, 2.5, 7.5]],
  ['Great Wide', RECTANGLE_SIZES.greatWide, 4, [-15, -5, 5, 15]],
] as const)(
  'spreads the force over the middle of the row of %s: %#',
  (_name, size, count, wanted) => {
    const units = Array.from({ length: 2 * count }, (_, i) => ({
      side: i < count ? GameSide.Player : GameSide.Opponent,
    }));
    const row = startRowOf('player', size);
    const placed = deployPlacementsFor(units, size, undefined, row);
    /** Hexes east of the middle of its row. */
    const east = ({ position: { q, r } }: (typeof placed)[number]) => q + r / 2;
    const even = wanted ?? Array.from({ length: 12 }, (_, i) => i - 5.5);
    for (const side of [placed.slice(0, count), placed.slice(count)]) {
      // A row may have its hexes half a hex beside the place asked for.
      side.forEach((unit, i) =>
        expect(Math.abs(east(unit) - even[i]!)).toBeLessThanOrEqual(0.5),
      );
      expect(new Set(side.map(({ position }) => position.q)).size).toBe(count);
    }
  },
);

it('never takes two boards of one radius for each other', () => {
  const hexagon = battleOn(groundOn({ radius: 12 }), 1);
  const rectangle = battleOn(groundOn({ radius: 12, halfWidth: 30 }), 1);
  // Each is rebuilt after the other, so a board kept by its radius would show.
  for (const battle of [hexagon, rectangle, hexagon]) expectSameBoards(battle);
  expect(
    createRecoveredGridFromSession(hexagon.getSession()).config,
  ).toStrictEqual({ radius: 12 });
  expect(hexagon.getGrid().hexes.size).toBe(469);
  expect(rectangle.getGrid().hexes.size).toBe(25 * 61 - 12);
});

describe('on Long', () => {
  const long = () => battleOn(groundOn(RECTANGLE_SIZES.long), 2);

  it('keeps its board when an order is refused, or the log goes back', () => {
    const battle = long();
    const start = ground(battle.getGrid());
    const { events } = battle.getSession();
    expect(() =>
      battle.withValidatedCommand(
        () => battle.advancePhase(),
        () => {
          throw new Error('refused');
        },
      ),
    ).toThrow('refused');
    expect(ground(battle.getGrid())).toEqual(start);

    runSpectatorTurn(battle);
    const { id, events: all } = battle.getSession();
    const back = hydrateGameSessionFromEvents(id, all.slice(0, events.length));
    const again = InteractiveSession.fromHydratedSession(back, {
      random: new SeededRandom(1),
      d6Roller: die,
    });
    expect(ground(again.getGrid())).toEqual(start);
    expect(unitsOf(again)).toEqual(unitsOf(long()));
  });

  it('keeps its board when the sandbox puts damage back or starts again', () => {
    const battle = long();
    battle.applyGmCorrection({
      family: 'heat',
      unitId: 'player-0',
      heat: 9,
    });
    putBack(battle, { damage: true, heat: true, ammo: true });
    expect(battle.getState().units['player-0']!.heat).toBe(0);
    expectSameBoards(battle);
    expect(ground(long().getGrid())).toEqual(ground(battle.getGrid()));
    expect(long().getSession().config).toEqual(battle.getSession().config);
  });
});

it('lets crippled units of the computer leave Wide by the edge alone', () => {
  const size = RECTANGLE_SIZES.wide;
  const battle = battleOn(groundOn(size, 'plain'), 2);
  // A hexagon of this radius ends before both hexes, nearest to its side.
  const leavers = {
    // An Atlas needs two turns for the six hexes to the west side.
    'opponent-0': { start: { q: -14, r: 0 }, edge: 'west' },
    'opponent-1': { start: { q: 13, r: -7 }, edge: 'north' },
  } as const;
  for (const [unitId, { start }] of Object.entries(leavers)) {
    battle.applyGmCorrection({
      family: 'position-facing',
      unitId,
      position: start,
      facing: Facing.North,
      secondaryFacing: Facing.North,
    });
    // Three hurt limbs cripple a 'Mech.
    for (const location of ['left_arm', 'right_arm', 'left_leg'])
      battle.applyGmCorrection({
        family: 'damage',
        unitId,
        location,
        armor: 0,
        structure: 1,
      });
  }
  for (let turn = 0; turn < 5 && !battle.isGameOver(); turn++)
    runSpectatorTurn(battle);

  const { events } = battle.getSession();
  const left = events.filter(
    ({ type }) => type === GameEventType.UnitRetreated,
  );
  expect(
    Object.fromEntries(
      left.map(({ payload }) => {
        const { unitId, retreatEdge } = payload as IUnitRetreatedPayload;
        return [unitId, retreatEdge];
      }),
    ),
  ).toEqual({ 'opponent-0': 'west', 'opponent-1': 'north' });
  for (const { sequence, payload } of left) {
    const { unitId, retreatEdge } = payload as IUnitRetreatedPayload;
    const { units } = deriveState('rectangle', events.slice(0, sequence));
    expect(stepsToEdge(size, units[unitId]!.position, retreatEdge)).toBe(0);
  }
  expectSameBoards(battle);
});

it('sends a conceding side off Wide by the nearest edge', () => {
  const battle = battleOn(groundOn(RECTANGLE_SIZES.wide, 'plain'), 1);
  // Nearest to the north; a hexagon of this radius ends west of it.
  const position: IHexCoordinate = { q: 13, r: -7 };
  battle.applyGmCorrection({
    family: 'position-facing',
    unitId: 'opponent-0',
    position,
    facing: Facing.South,
    secondaryFacing: Facing.South,
  });
  const session = withdrawSide(battle.getSession(), GameSide.Opponent);

  expect(session.events.at(-1)?.payload).toMatchObject({
    unitId: 'opponent-0',
    retreatEdge: 'north',
  });
});

it('lays no mines on or before the start rows of Long', () => {
  const battle = battleOn(groundOn(RECTANGLE_SIZES.long, 'plain'), 1, {
    minefieldSetting: { density: 20, count: 400 },
  });
  const rows = Object.keys(openingOf(battle.getSession()).minefields ?? {}).map(
    (key) => Math.abs(Number(key.split(',')[1])),
  );

  // Rows 16 and on are the start row, the one before it and those behind.
  expect(Math.max(...rows)).toBe(15);
});

describe.each(BOARDS)('a mission on $name', ({ size }) => {
  it.each(['breakthrough', 'control_points', 'base', 'convoy'] as const)(
    'plays %s with the computer on both sides and is rebuilt the same',
    (kind) => {
      const battle = battleOn(groundOn(size), 2, {
        mission: { kind, attacker: 'opponent', convoy: ['opponent-1'] },
      });
      const { mission, objectives = {} } = openingOf(battle.getSession());
      expect(mission?.kind).toBe(kind);
      const grid = battle.getGrid();
      const points = Object.keys(objectives);
      expect(points).toHaveLength(
        kind === 'control_points' ? 4 : kind === 'base' ? 1 : 0,
      );
      expect(points.every((key) => grid.hexes.has(key))).toBe(true);
      for (let turn = 0; turn < 3; turn++) runSpectatorTurn(battle);
      expectSameBoards(battle);
    },
  );
});

it.each(['long', 'wide'] as const)(
  'drives a convoy on %s from its road off the far edge',
  (shape) => {
    const size = RECTANGLE_SIZES[shape];
    const mission = { kind: 'convoy', attacker: 'opponent' } as const;
    const truck = 'opponent-0';
    const battle = createLiveBattleEngine({
      seed: 987,
      turnLimit: 20,
      victoryConditions: [missionVictoryToken(mission)],
      mission: { ...mission, convoy: [truck] },
      grid: createEncounterGrid({
        ...size,
        mission,
        board: asImportedBoard(
          hexTerrainFromGrid(groundOn(size)),
          size,
          'Hills',
        ),
      }),
    }).createInteractiveSession(
      [adapted('vehicles/Flatbed Truck', GameSide.Player, 'player-0')],
      [adapted('vehicles/Flatbed Truck', GameSide.Opponent, truck)],
      [pilot('player-0', GameSide.Player), pilot(truck, GameSide.Opponent)],
      undefined,
      { id: 'rectangle' },
    );
    const unit = () => battle.getState().units[truck]!;
    expect(unit().position.r).toBe(1 - size.radius);
    expect(
      battle.getGrid().hexes.get(coordToKey(unit().position)),
    ).toMatchObject({ terrain: TerrainType.Road });
    while (!battle.isGameOver()) runSpectatorTurn(battle);

    expect(unit()).toMatchObject({
      hasRetreated: true,
      retreatTargetEdge: 'south',
    });
    expect(battle.getState().result).toMatchObject({
      winner: GameSide.Opponent,
      reason: 'objective',
    });
    expectSameBoards(battle);
  },
);

it('ends a breakthrough on Long over the far edge', () => {
  const battle = battleOn(groundOn(RECTANGLE_SIZES.long, 'plain'), 1, {
    mission: { kind: 'breakthrough', attacker: 'opponent' },
    turnLimit: 20,
  });
  battle.applyGmCorrection({
    family: 'position-facing',
    unitId: 'opponent-0',
    position: { q: -9, r: 17 },
    facing: Facing.South,
    secondaryFacing: Facing.South,
  });
  for (let turn = 0; turn < 3 && !battle.isGameOver(); turn++)
    runSpectatorTurn(battle);

  expect(battle.getState().units['opponent-0']).toMatchObject({
    hasRetreated: true,
    retreatTargetEdge: 'south',
  });
  expect(battle.getState().result).toMatchObject({
    winner: GameSide.Opponent,
    reason: 'objective',
  });
});

describe('what a rectangle cannot have yet', () => {
  const long = groundOn(RECTANGLE_SIZES.long);

  it('refuses a radius that differs from its grid', () => {
    expect(() => battleOn(long, 1, { mapRadius: 12 })).toThrow('radius');
  });

  it('refuses more than two sides', () => {
    const units = [GameSide.Player, GameSide.Opponent, GameSide.Third].map(
      (side) => ({ side }),
    );
    expect(() => deployPlacementsFor(units, RECTANGLE_SIZES.long)).toThrow(
      'More than two sides need a hexagonal map',
    );
  });

  it('refuses a ready-made terrain, not a board', () => {
    const { radius, halfWidth } = RECTANGLE_SIZES.long;
    const made = (source: object) => () =>
      createEncounterGrid({ radius, halfWidth, ...source });

    expect(made({ terrain: TerrainPreset.Urban })).toThrow('hexagonal map');
    expect(made({ terrain: TerrainPreset.Clear })().hexes.size).toBe(877);
    const hexes = [
      { coordinate: { q: -1, r: 19 }, elevation: 2, features: [] },
    ];
    const board = made({ board: { radius, halfWidth, hexes } })();
    expect(board.hexes.get('-1,19')?.elevation).toBe(2);
  });

  it('refuses a board of another shape than the battle', () => {
    const { radius, halfWidth } = RECTANGLE_SIZES.long;
    const long = { radius, halfWidth, hexes: [] } as unknown as IImportedBoard;
    expect(() => createEncounterGrid({ radius, board: long })).toThrow('shape');
  });
});
