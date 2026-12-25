/**
 * A unit whose start hex is impossible starts in the nearest hex it can start
 * in, in new battles only (Wes, 24 December 2026).
 */
import {
  Facing,
  GameSide,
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

/** The usual start hexes of the first two player units. */
const FIRST = { q: -2, r: 5 };
const SECOND = { q: -1, r: 5 };

const mek: Partial<IGameUnit> = { unitType: UnitType.BATTLEMECH };
const vehicle = (motionType: GroundMotionType): Partial<IGameUnit> => ({
  unitType: UnitType.VEHICLE,
  motionType,
  vehicleInit: { motionType, originalCruiseMP: 4, armor: {}, structure: {} },
});
const helicopter: Partial<IGameUnit> = {
  ...vehicle(GroundMotionType.VTOL),
  vehicleInit: {
    motionType: GroundMotionType.VTOL,
    originalCruiseMP: 4,
    armor: {},
    structure: {},
    altitude: 1,
  },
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
      id: `u${index}`,
      name: `u${index}`,
      side: index < players.length ? GameSide.Player : GameSide.Opponent,
      unitRef: 'x',
      pilotRef: 'x',
      gunnery: 4,
      piloting: 5,
      ...facts,
    }),
  );
  return createGameSession(
    {
      mapRadius: 7,
      turnLimit: 10,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    units,
    { hexTerrain: terrain, minefields },
  );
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

describe('a force too wide for its row', () => {
  const session = (
    radius: number,
    players: number,
    opponents: number,
    late: Partial<IGameUnit> = {},
  ) =>
    createGameSession(
      {
        mapRadius: radius,
        turnLimit: 10,
        victoryConditions: ['elimination'],
        optionalRules: [],
      },
      Array.from(
        { length: players + opponents },
        (_, index): IGameUnit => ({
          id: `u${index}`,
          name: `u${index}`,
          side: index < players ? GameSide.Player : GameSide.Opponent,
          unitRef: 'x',
          pilotRef: 'x',
          gunnery: 4,
          piloting: 5,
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
