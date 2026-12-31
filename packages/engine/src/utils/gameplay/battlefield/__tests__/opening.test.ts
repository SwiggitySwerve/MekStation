/** The two figures of an opening, on boards written by hand. */
import {
  GameSide,
  type IGameCreatedPayload,
  type IGameUnit,
  type IHexCoordinate,
  type IHexTerrain,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { createGameSession } from '../../gameSessionCore';
import { SAMPLE_AERO_INIT } from '../../gameState/__tests__/initialization.combatState.fixtures';
import { coordToKey, hexesInRange } from '../../hexMath';
import { OPENING_HEIGHT_LIMIT, openingFigures } from '../opening';

const RADIUS = 8;

interface IStands {
  readonly side?: GameSide;
  readonly at: IHexCoordinate;
  /** The level of its hex. */
  readonly level?: number;
  readonly unit?: Partial<IGameUnit>;
}

const feature = (type: TerrainType, level: number) => ({ type, level });

/**
 * An opening on a flat board of level 0 with these units on these hexes.
 * `ground` raises hexes or puts terrain on them.
 */
function opening(
  units: readonly IStands[],
  ground: (at: IHexCoordinate) => Partial<IHexTerrain> = () => ({}),
): IGameCreatedPayload {
  const own = new Map(
    units.map(({ at, level = 0 }) => [coordToKey(at), level]),
  );
  const hexTerrain = hexesInRange({ q: 0, r: 0 }, RADIUS).map((coordinate) => ({
    coordinate,
    elevation: own.get(coordToKey(coordinate)) ?? 0,
    features: [],
    ...ground(coordinate),
  }));
  const gameUnits = units.map(
    ({ side = GameSide.Player, unit }, index): IGameUnit => ({
      id: `u${index}`,
      name: `u${index}`,
      side,
      unitRef: 'x',
      pilotRef: 'x',
      gunnery: 4,
      piloting: 5,
      unitType: UnitType.BATTLEMECH,
      ...unit,
    }),
  );
  const payload = createGameSession(
    {
      mapRadius: RADIUS,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    gameUnits,
    { hexTerrain },
  ).events[0]!.payload as IGameCreatedPayload;
  return {
    ...payload,
    hexTerrain,
    units: payload.units.map((unit, index) => ({
      ...unit,
      startHex: units[index]!.at,
    })),
  };
}

/** Player hexes are on row 5, enemy hexes on row -5. */
const mine = (q: number, level = 0, unit?: Partial<IGameUnit>): IStands => ({
  at: { q: q - 4, r: 5 },
  level,
  unit,
});
const theirs = (q: number, level = 0, unit?: Partial<IGameUnit>): IStands => ({
  side: GameSide.Opponent,
  at: { q: q + 1, r: -5 },
  level,
  unit,
});
const four = (make: typeof mine, level: number) =>
  [0, 1, 2, 3].map((q) => make(q, level));

const figuresOf = (...args: Parameters<typeof opening>) =>
  openingFigures(opening(...args));

it('gives the gap between the units, not between the halves of the board', () => {
  // Level ground but under the units: a strip average would find no gap.
  expect(figuresOf([...four(mine, 4), ...four(theirs, 1)])).toMatchObject({
    heightGap: 3,
    lower: 'north',
  });
});

it('names the south side where the player stands lower', () => {
  expect(figuresOf([...four(mine, 1), ...four(theirs, 4)])).toMatchObject({
    heightGap: 3,
    lower: 'south',
  });
});

it('names no side where both stand as high', () => {
  const found = figuresOf([...four(mine, 2), ...four(theirs, 2)])!;
  expect(found.heightGap).toBe(0);
  expect(found.lower).toBeUndefined();
});

it('takes the mean of each side, not of all', () => {
  // (3 + 3 + 4) / 3 - (1 + 2) / 2.
  expect(
    figuresOf([mine(0, 3), mine(1, 3), mine(2, 4), theirs(0, 1), theirs(1, 2)])!
      .heightGap,
  ).toBeCloseTo(10 / 3 - 1.5, 12);
});

it('reads a gap of exactly the limit as the limit', () => {
  // 10/3 - 4/3 is under 2 in floating point.
  expect(
    figuresOf([
      mine(0, 3),
      mine(1, 3),
      mine(2, 4),
      theirs(0, 1),
      theirs(1, 1),
      theirs(2, 2),
    ])!.heightGap,
  ).toBe(OPENING_HEIGHT_LIMIT);
});

it('counts each opposing pair that sees each other', () => {
  expect(figuresOf([...four(mine, 0), ...four(theirs, 0)])).toMatchObject({
    seen: 16,
    pairs: 16,
  });
});

/** A wall of woods and hill across the middle of the board. */
const wall = ({ r }: IHexCoordinate): Partial<IHexTerrain> =>
  r === 0 ? { elevation: 5 } : {};

it('sees no pair through a wall', () => {
  expect(figuresOf([...four(mine, 0), ...four(theirs, 0)], wall)).toMatchObject(
    { seen: 0, pairs: 16 },
  );
});

it('sees only the pairs of the one unit that stands on a tower', () => {
  expect(
    figuresOf(
      [mine(0, 30), mine(1), mine(2), mine(3), ...four(theirs, 0)],
      wall,
    ),
  ).toMatchObject({ seen: 4, pairs: 16 });
});

it('counts an infantry side as any other', () => {
  const squad = {
    unitType: UnitType.BATTLE_ARMOR,
    battleArmorInit: { squadSize: 4, armorPointsPerTrooper: 5 },
  };
  expect(
    figuresOf([
      mine(0, 3, squad),
      mine(1, 3, squad),
      theirs(0, 1),
      theirs(1, 1),
    ]),
  ).toEqual({ heightGap: 2, lower: 'north', seen: 4, pairs: 4 });
});

it('takes a unit in a building at the level of its hex', () => {
  const house = mine(0, 2, {
    unitType: UnitType.BATTLE_ARMOR,
    battleArmorInit: { squadSize: 4, armorPointsPerTrooper: 5 },
  });
  expect(
    figuresOf([house, theirs(0, 0)], (at) =>
      coordToKey(at) === coordToKey(house.at)
        ? { features: [feature(TerrainType.Building, 3)] }
        : {},
    )!.heightGap,
  ).toBe(2);
});

it('takes a unit in water at the bottom it stands on', () => {
  const wet = mine(0, 0);
  expect(
    figuresOf([wet, theirs(0, 0)], (at) =>
      coordToKey(at) === coordToKey(wet.at)
        ? { features: [feature(TerrainType.Water, 2)] }
        : {},
    ),
  ).toMatchObject({ heightGap: 2, lower: 'south' });
});

it('counts nothing for a unit carried or arriving later', () => {
  expect(
    figuresOf([
      mine(0, 0),
      mine(1, 8, { aboard: { carrierId: 'u0', room: 0, space: 1 } }),
      mine(2, 8, { arrivesOnTurn: 3 }),
      theirs(0, 0),
    ]),
  ).toEqual({ heightGap: 0, seen: 1, pairs: 1 });
});

it('counts an aircraft on the ground, but none in flight', () => {
  const pairsWith = (altitude: number) =>
    figuresOf([
      mine(0, 0),
      mine(1, 8, {
        unitType: UnitType.AEROSPACE,
        aerospaceInit: { ...SAMPLE_AERO_INIT, altitude },
      }),
      theirs(0, 0),
    ]);
  expect(pairsWith(1)).toEqual({ heightGap: 0, seen: 1, pairs: 1 });
  expect(pairsWith(0)).toMatchObject({ heightGap: 4, pairs: 2 });
});

it('gives nothing for a free-for-all or a side without units', () => {
  expect(figuresOf(four(mine, 0))).toBeUndefined();
  expect(
    figuresOf([
      mine(0),
      theirs(0),
      { side: GameSide.Third, at: { q: 0, r: 2 } },
    ]),
  ).toBeUndefined();
});
