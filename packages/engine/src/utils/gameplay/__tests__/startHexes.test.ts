/**
 * A unit whose start hex is impossible starts in the nearest hex it can start
 * in, in new battles only (Wes, 24 December 2026).
 */
import {
  Facing,
  GameSide,
  type IGameConfig,
  type IGameCreatedPayload,
  type IGameUnit,
  type IHexCoordinate,
  type IHexTerrain,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { readBattleDeployment } from '../deployPlacement';
import { createGameSession } from '../gameSessionCore';
import { deriveState } from '../gameState';
import { coordToKey, hexDistance, hexesInRange } from '../hexMath';
import { missionVictoryToken } from '../objectives/missionCondition';
import { DEFAULT_SENSOR_RANGE } from '../visibility';

/** The usual start hexes of the first two player units. */
const FIRST = { q: -2, r: 5 };
const SECOND = { q: -1, r: 5 };

const mek: Partial<IGameUnit> = { unitType: UnitType.BATTLEMECH };
const vehicle = (motionType: GroundMotionType) =>
  ({
    unitType: UnitType.VEHICLE,
    motionType,
    vehicleInit: { motionType, originalCruiseMP: 4, armor: {}, structure: {} },
  }) satisfies Partial<IGameUnit>;
const vtol = vehicle(GroundMotionType.VTOL);
const helicopter: Partial<IGameUnit> = {
  ...vtol,
  vehicleInit: { ...vtol.vehicleInit, altitude: 1 },
};
const squad: Partial<IGameUnit> = {
  unitType: UnitType.BATTLE_ARMOR,
  movementMode: 'walk',
  battleArmorInit: { squadSize: 4, armorPointsPerTrooper: 5 },
};

const ground = (
  coordinate: IHexCoordinate,
  type: TerrainType,
  level = 1,
  elevation = 0,
): IHexTerrain => ({ coordinate, elevation, features: [{ type, level }] });

const unit = (index: number, side: GameSide): IGameUnit => ({
  id: `u${index}`,
  name: `u${index}`,
  side,
  unitRef: 'x',
  pilotRef: 'x',
  gunnery: 4,
  piloting: 5,
});
const elimination = (mapRadius: number): IGameConfig => ({
  mapRadius,
  turnLimit: 10,
  victoryConditions: ['elimination'],
  optionalRules: [],
});

function battle(
  terrain: readonly IHexTerrain[],
  ...players: readonly Partial<IGameUnit>[]
) {
  return minedBattle(undefined, terrain, ...players);
}

function minedBattle(
  minefields: IGameCreatedPayload['minefields'],
  terrain: readonly IHexTerrain[],
  ...players: readonly Partial<IGameUnit>[]
) {
  const units = [...players, mek].map(
    (facts, index): IGameUnit => ({
      ...unit(
        index,
        index < players.length ? GameSide.Player : GameSide.Opponent,
      ),
      ...facts,
    }),
  );
  return createGameSession(elimination(7), units, {
    hexTerrain: terrain,
    minefields,
  });
}

const startOf = (session: ReturnType<typeof battle>, id = 'u0') =>
  session.currentState.units[id].position;

describe('an impossible start hex', () => {
  it.each<[string, Partial<IGameUnit>, IHexTerrain, IHexTerrain?]>([
    ["a 'Mech in deep water", mek, ground(FIRST, TerrainType.Water, 2)],
    ["a 'Mech in a building", mek, ground(FIRST, TerrainType.Building, 2)],
    ["a 'Mech on a high rock", mek, ground(FIRST, TerrainType.Clear, 0, 3)],
    [
      'a tank in heavy woods',
      vehicle(GroundMotionType.TRACKED),
      ground(FIRST, TerrainType.HeavyWoods),
    ],
    [
      'a tank two levels up',
      vehicle(GroundMotionType.TRACKED),
      ground(FIRST, TerrainType.Clear, 0, 2),
    ],
    [
      'a VTOL below the roof of a building',
      helicopter,
      ground(FIRST, TerrainType.Building, 2),
    ],
    ['a squad in water', squad, ground(FIRST, TerrainType.Water)],
    [
      'a boat on dry land',
      vehicle(GroundMotionType.NAVAL),
      ground({ q: -3, r: 6 }, TerrainType.Water),
      ground({ q: -4, r: 6 }, TerrainType.Water),
    ],
    [
      'a tank in water',
      vehicle(GroundMotionType.TRACKED),
      ground(FIRST, TerrainType.Water),
    ],
  ])('moves %s to the nearest allowed hex', (_name, unit, ...terrain) => {
    const session = battle(
      terrain.filter((hex) => hex !== undefined),
      unit,
    );
    const start = startOf(session);
    expect(hexDistance(start, FIRST)).toBe(1);
    expect(start.r).toBeGreaterThan(0);
    expect(session.currentState.units.u0.facing).toBe(Facing.North);
    // The opening records it, so a replay puts the unit in the same hex.
    const opening = session.events[0].payload as IGameCreatedPayload;
    expect(opening.units[0].startHex).toEqual(start);
    expect(readBattleDeployment(opening).placements[0].position).toEqual(start);
    expect(startOf(battleFrom(session))).toEqual(start);
  });

  it.each<[string, Partial<IGameUnit>, IHexTerrain]>([
    ["a 'Mech in shallow water", mek, ground(FIRST, TerrainType.Water)],
    ["a 'Mech in heavy woods", mek, ground(FIRST, TerrainType.HeavyWoods)],
    ["a 'Mech two levels up", mek, ground(FIRST, TerrainType.Clear, 0, 2)],
    [
      'a VTOL level with the roof',
      helicopter,
      ground(FIRST, TerrainType.Building),
    ],
    ['a squad in a building', squad, ground(FIRST, TerrainType.Building, 2)],
    [
      'a hovercraft over deep water',
      vehicle(GroundMotionType.HOVER),
      ground(FIRST, TerrainType.Water, 3),
    ],
    [
      'an amphibious tank on deep water',
      { ...vehicle(GroundMotionType.TRACKED), terrainGear: ['amphibious'] },
      ground(FIRST, TerrainType.Water, 3),
    ],
  ])('leaves %s where it is', (_name, unit, hex) => {
    const session = battle([hex], unit);
    expect(startOf(session)).toEqual(FIRST);
    const [event] = session.events;
    expect((event.payload as IGameCreatedPayload).units[0]).not.toHaveProperty(
      'startHex',
    );
  });

  it('gives each moved unit a hex of its own and leaves the others alone', () => {
    const lake = [FIRST, SECOND].map((hex) =>
      ground(hex, TerrainType.Water, 3),
    );
    const session = battle(lake, mek, mek, mek);
    const starts = ['u0', 'u1', 'u2', 'u3'].map((id) => startOf(session, id));
    expect(new Set(starts.map(coordToKey)).size).toBe(4);
    expect(starts[2]).toEqual({ q: 0, r: 5 });
    expect(starts[3]).toEqual({ q: -2, r: -5 });
    for (const start of starts.slice(0, 2))
      expect(lake.map(({ coordinate }) => coordinate)).not.toContainEqual(
        start,
      );
  });

  it('gives no hint of a hidden mine by the hex it chooses', () => {
    const lake = [ground(FIRST, TerrainType.Water, 3)];
    const start = startOf(battle(lake, mek));
    const mined = minedBattle(
      { [coordToKey(start)]: { damagePerLeg: 6, hidden: true } },
      lake,
      mek,
    );
    expect(startOf(mined)).toEqual(start);
    // Starting there sets nothing off.
    expect(mined.events).toHaveLength(1);
  });

  it('leaves a unit where it was when its half has no allowed hex', () => {
    const sea = hexesInRange({ q: 0, r: 0 }, 7)
      .filter(({ r }) => r > 0)
      .map((hex) => ground(hex, TerrainType.Water, 3));
    expect(startOf(battle(sea, mek))).toEqual(FIRST);
  });

  it('does not touch a battle recorded before this', () => {
    const { id, events } = battle([ground(FIRST, TerrainType.Water, 3)], mek);
    const payload = events[0].payload as IGameCreatedPayload;
    const units = payload.units.map(({ startHex: _, ...unit }) => unit);
    const old = deriveState(id, [
      { ...events[0], payload: { ...payload, units } },
    ]);
    expect(old.units.u0.position).toEqual(FIRST);
  });
});

describe('a tank shut in at its start', () => {
  const tank = vehicle(GroundMotionType.TRACKED);
  /** A clearing of seven hexes in a ring of heavy woods. */
  const shutIn = (center: IHexCoordinate) =>
    hexesInRange(center, 2)
      .filter((hex) => hexDistance(hex, center) === 2)
      .map((hex) => ground(hex, TerrainType.HeavyWoods));
  const inside = (center: IHexCoordinate, hex: IHexCoordinate) =>
    hexDistance(center, hex) <= 1;
  const open = (
    radius: number,
    terrain: readonly IHexTerrain[],
    sides: readonly GameSide[],
    facts: Partial<IGameUnit>,
    config: Partial<IGameConfig> = {},
  ) =>
    createGameSession(
      { ...elimination(radius), ...config },
      sides.map(
        (side, index): IGameUnit => ({
          ...unit(index, side),
          ...(index === 0 ? facts : mek),
        }),
      ),
      { hexTerrain: terrain },
    );
  const duel = [GameSide.Player, GameSide.Opponent];
  const three = [...duel, GameSide.Third];

  it.each<[string, number, readonly GameSide[], Partial<IGameConfig>]>([
    ['the usual', 8, duel, {}],
    ['a hidden', 12, duel, { fogOfWar: true, deployRow: 11 }],
    [
      'a convoy',
      12,
      duel,
      {
        victoryConditions: [
          missionVictoryToken({ kind: 'convoy', attacker: 'player' }),
        ],
      },
    ],
    ['a free-for-all', 12, three, {}],
    ['a hidden free-for-all', 12, three, { fogOfWar: true, deployRow: 11 }],
  ])(
    'starts %s battle in the nearest hex it can drive away from',
    (_name, radius, sides, config) => {
      const usual = startOf(open(radius, [], sides, tank, config));
      const woods = shutIn(usual);
      const session = open(radius, woods, sides, tank, config);
      const start = startOf(session);
      expect(inside(usual, start)).toBe(false);
      expect(hexDistance(start, usual)).toBe(3);
      expect(start.r).toBeGreaterThan(0);
      expect(startOf(battleFrom(session))).toEqual(start);
      // Nobody else moves, and what can leave on foot stays.
      expect(startOf(session, 'u1')).toEqual(
        startOf(open(radius, [], sides, tank, config), 'u1'),
      );
      expect(startOf(open(radius, woods, sides, mek, config))).toEqual(usual);
    },
  );

  it('comes no nearer to a hidden enemy than their sensors reach', () => {
    const config = { fogOfWar: true, deployRow: 6 };
    const usual = startOf(open(7, [], duel, tank, config));
    const session = open(7, shutIn(usual), duel, tank, config);
    expect(startOf(session)).not.toEqual(usual);
    expect(
      hexDistance(startOf(session), startOf(session, 'u1')),
    ).toBeGreaterThan(DEFAULT_SENSOR_RANGE);
  });

  it('stays when its own half has no way out', () => {
    // A wall of woods across the middle: each half is a place of its own.
    const wall = hexesInRange({ q: 0, r: 0 }, 7)
      .filter(({ r }) => r === 0)
      .map((hex) => ground(hex, TerrainType.HeavyWoods));
    expect(startOf(battle(wall, tank))).toEqual(FIRST);
    // The other half larger still, by a second wall behind the tank.
    const forest = hexesInRange({ q: 0, r: 0 }, 7)
      .filter(({ r }) => r >= 0 && r !== FIRST.r)
      .map((hex) => ground(hex, TerrainType.HeavyWoods));
    expect(startOf(battle(forest, tank))).toEqual(FIRST);
  });

  it('shares its hex with nobody who has to move as well', () => {
    const forest = hexesInRange({ q: 0, r: 0 }, 7)
      .filter(({ q, r }) => r >= 0 && !(r === FIRST.r && q === FIRST.q))
      .filter(({ q, r }) => !(r === FIRST.r && q === FIRST.q - 1))
      .map((hex) => ground(hex, TerrainType.HeavyWoods));
    const session = battle(forest, tank, tank);
    expect(startOf(session)).toEqual(FIRST);
    expect(startOf(session, 'u1')).toEqual({ q: FIRST.q - 1, r: FIRST.r });
  });
});

describe('a unit on foot shut in at its start', () => {
  /** The first start hex and its neighbour: too high to climb down from. */
  const ledge = [FIRST, SECOND].map((hex) =>
    ground(hex, TerrainType.Clear, 0, 4),
  );

  it.each<[string, Partial<IGameUnit>]>([
    ["a 'Mech", mek],
    ['a squad', squad],
  ])('moves %s off a ledge of two hexes', (_name, player) => {
    const session = battle(ledge, player);
    const start = startOf(session);
    expect(hexDistance(start, FIRST)).toBe(1);
    expect(start).not.toEqual(SECOND);
    expect(startOf(battleFrom(session))).toEqual(start);
  });

  it('leaves a platoon with glider wings on the ledge, for it drops off', () => {
    const glider = { ...squad, abilities: ['pl_glider'] };
    expect(startOf(battle(ledge, glider))).toEqual(FIRST);
  });
});

describe('a force too wide for its row', () => {
  const session = (
    radius: number,
    players: number,
    opponents: number,
    late: Partial<IGameUnit> = {},
  ) =>
    createGameSession(
      elimination(radius),
      Array.from(
        { length: players + opponents },
        (_, index): IGameUnit => ({
          ...unit(index, index < players ? GameSide.Player : GameSide.Opponent),
          ...mek,
          // Everybody after the first lance of the player's.
          ...(index >= 4 && index < players ? late : {}),
        }),
      ),
    );
  const hexesOf = (battled: ReturnType<typeof session>, side: GameSide) =>
    Object.values(battled.currentState.units)
      .filter((unit) => unit.side === side)
      .map((unit) => unit.position);

  it.each([
    [8, 8, 12],
    [9, 12, 18],
    [16, 36, 54],
  ])(
    'on a map of radius %i keeps %i units and %i enemies ten hexes apart',
    (radius, players, opponents) => {
      const battled = session(radius, players, opponents);
      const ours = hexesOf(battled, GameSide.Player);
      const theirs = hexesOf(battled, GameSide.Opponent);
      expect(new Set([...ours, ...theirs].map(coordToKey)).size).toBe(
        players + opponents,
      );
      const gaps = ours.flatMap((hex) =>
        theirs.map((other) => hexDistance(hex, other)),
      );
      expect(Math.min(...gaps)).toBeGreaterThanOrEqual(10);
      for (const hex of [...ours, ...theirs])
        expect(hexDistance(hex, { q: 0, r: 0 })).toBeLessThanOrEqual(radius);
    },
  );

  it('counts nobody who arrives later', () => {
    const lance = (late?: Partial<IGameUnit>, players = 12) =>
      hexesOf(session(8, players, 4, late), GameSide.Player).slice(0, 4);
    expect(lance({ arrivesOnTurn: 5 })).toEqual(lance(undefined, 4));
    expect(lance()).not.toEqual(lance(undefined, 4));
  });

  it.each([
    [5, 2],
    [5, 4],
    [6, 2],
    [6, 4],
  ])(
    'on a small map of radius %i both sides of %i start on their rows',
    (radius, units) => {
      const battled = session(radius, units, units);
      const rows = (side: GameSide) =>
        new Set(hexesOf(battled, side).map(({ r }) => r));
      expect(rows(GameSide.Player)).toEqual(new Set([5]));
      expect(rows(GameSide.Opponent)).toEqual(new Set([-5]));
    },
  );

  it('leaves a force that fits its row where it always stood', () => {
    const battled = session(8, 6, 11);
    expect(
      battled.events.some((event) =>
        JSON.stringify(event).includes('startHex'),
      ),
    ).toBe(false);
    expect(hexesOf(battled, GameSide.Player)[0]).toEqual(FIRST);
  });
});

/** The same battle folded again from its saved events. */
function battleFrom(session: ReturnType<typeof battle>) {
  const events = JSON.parse(
    JSON.stringify(session.events),
  ) as typeof session.events;
  return { ...session, currentState: deriveState(session.id, events) };
}

/** A battle on generated ground, which asks for open starts. */
const openBattle = (
  terrain: readonly IHexTerrain[],
  player: Partial<IGameUnit>,
) =>
  createGameSession(
    elimination(7),
    [
      { ...unit(0, GameSide.Player), ...player },
      { ...unit(1, GameSide.Opponent), ...mek },
    ],
    { hexTerrain: terrain, preferOpenStarts: true },
  );
/** Every hex within `radius` of the first start hex holds this. */
const around = (radius: number, type: TerrainType, level = 1) =>
  hexesInRange(FIRST, radius).map((hex) => ground(hex, type, level));
const umuSquad: Partial<IGameUnit> = {
  ...squad,
  unitType: UnitType.BATTLE_ARMOR,
  movementMode: 'umu',
};

describe('a start on dry, open ground', () => {
  it.each<[string, Partial<IGameUnit>, TerrainType, number?]>([
    ["a 'Mech in shallow water", mek, TerrainType.Water],
    ["a 'Mech in a ford", mek, TerrainType.Water, 0],
    ["a 'Mech in light woods", mek, TerrainType.LightWoods],
    ["a 'Mech in heavy woods", mek, TerrainType.HeavyWoods],
    ["a 'Mech in jungle", mek, TerrainType.Jungle],
    [
      'a hovercraft over water',
      vehicle(GroundMotionType.HOVER),
      TerrainType.Water,
    ],
    [
      'a tank in light woods',
      vehicle(GroundMotionType.TRACKED),
      TerrainType.LightWoods,
    ],
    ['a squad in water', squad, TerrainType.Water],
  ])('moves %s to open ground', (_name, player, type, level = 1) => {
    const session = openBattle([ground(FIRST, type, level)], player);
    expect(hexDistance(startOf(session), FIRST)).toBe(1);
    expect((session.events[0].payload as IGameCreatedPayload).units[0]).toEqual(
      expect.objectContaining({ startHex: startOf(session) }),
    );
  });

  it('looks as far as 3 hexes', () => {
    const session = openBattle(around(2, TerrainType.LightWoods), mek);
    expect(hexDistance(startOf(session), FIRST)).toBe(3);
  });

  it.each<[string, TerrainType]>([
    ['in woods', TerrainType.LightWoods],
    ['in water', TerrainType.Water],
  ])('leaves a unit %s with no open hex within 3', (_name, type) => {
    const session = openBattle(around(3, type), mek);
    expect(startOf(session)).toEqual(FIRST);
    expect(
      (session.events[0].payload as IGameCreatedPayload).units[0],
    ).not.toHaveProperty('startHex');
  });

  it('prefers open ground to a nearer wet hex for a unit that must move', () => {
    const lake = [
      ...around(1, TerrainType.Water),
      ground(FIRST, TerrainType.Water, 3),
    ];
    expect(hexDistance(startOf(openBattle(lake, mek)), FIRST)).toBe(2);
  });

  it('moves a unit that must move as before with no open hex within 3', () => {
    const lake = [
      ...around(3, TerrainType.Water),
      ground(FIRST, TerrainType.Water, 3),
    ];
    expect(hexDistance(startOf(openBattle(lake, mek)), FIRST)).toBe(1);
  });

  it.each<[string, Partial<IGameUnit>]>([
    ['a boat', vehicle(GroundMotionType.NAVAL)],
    ['a submarine', vehicle(GroundMotionType.SUBMARINE)],
    ['a squad with underwater motors', umuSquad],
  ])('leaves %s in the water', (_name, player) => {
    const pool = around(1, TerrainType.Water, 2);
    expect(startOf(openBattle(pool, player))).toEqual(FIRST);
  });
});
