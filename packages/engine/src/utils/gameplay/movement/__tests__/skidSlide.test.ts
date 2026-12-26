/** The slide of a skid or sideslip (MegaMek 48fcb2f64 processSkid). */
import { describe, expect, it } from '@jest/globals';

import type { IHexCoordinate, IHexGrid } from '@/types/gameplay';

import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey, hexNeighbor } from '@/utils/gameplay/hexMath';

import { planSlide, type ISlideInput, type ISlideObstacle } from '../skidSlide';

const START = { q: 0, r: 0 };
const ONE = hexNeighbor(START, 0);
const TWO = hexNeighbor(ONE, 0);
const THREE = hexNeighbor(TWO, 0);

interface IPatch {
  readonly at: IHexCoordinate;
  readonly type?: TerrainType;
  readonly level?: number;
  readonly elevation?: number;
  readonly constructionFactor?: number;
}

function grid(patches: readonly IPatch[] = []): IHexGrid {
  const base = createHexGrid({ radius: 3 });
  for (const { at, type, level = 1, elevation, ...rest } of patches) {
    const hex = base.hexes.get(coordToKey(at))!;
    base.hexes.set(coordToKey(at), {
      ...hex,
      ...(type ? { terrain: JSON.stringify([{ type, level, ...rest }]) } : {}),
      ...(elevation === undefined ? {} : { elevation }),
    });
  }
  return base;
}

/** Dice that always show `face`. */
const dice = (face: number) => () => face;

function slide(overrides: Partial<ISlideInput> = {}) {
  return planSlide({
    grid: grid(),
    mode: 'tracked',
    isMek: false,
    tonnage: 50,
    wallDamage: 15,
    altitude: 0,
    start: START,
    direction: 0,
    distance: 3,
    obstacles: [],
    mustLeave: () => [],
    avoidTarget: () => null,
    chargeTarget: () => 8,
    d6Roller: dice(4),
    ...overrides,
  });
}

const other = (
  position: IHexCoordinate,
  extra: Partial<ISlideObstacle> = {},
): ISlideObstacle => ({
  unitId: 'x1',
  position,
  kind: 'vehicle',
  canAvoid: false,
  ...extra,
});

describe('skid slide', () => {
  it('slides the distance over open ground', () => {
    expect(slide()).toEqual({
      entered: [ONE, TWO, THREE],
      end: THREE,
      consequences: [],
    });
  });

  it('spends the distance on terrain', () => {
    const rough = grid([{ at: ONE, type: TerrainType.Rough }]);
    expect(slide({ grid: rough, distance: 2 }).end).toEqual(ONE);
  });

  it('stops in front of higher ground with crash damage', () => {
    const plan = slide({ grid: grid([{ at: TWO, elevation: 1 }]) });
    expect(plan.end).toEqual(ONE);
    expect(plan.consequences).toEqual([
      { type: 'higher_ground', hex: TWO, groups: [3] },
    ]);
  });

  it('falls off a drop of two levels and stops there', () => {
    const plan = slide({ grid: grid([{ at: START, elevation: 2 }]) });
    expect(plan.end).toEqual(ONE);
    expect(plan.consequences).toEqual([{ type: 'fall', hex: ONE, levels: 2 }]);
  });

  it('wrecks itself on ground it cannot be on, and sinks in water', () => {
    const woods = grid([{ at: ONE, type: TerrainType.LightWoods }]);
    expect(slide({ grid: woods, mode: 'wheeled' }).consequences).toEqual([
      {
        type: 'prohibited_terrain',
        hex: ONE,
        groups: [5, 5],
        sinks: false,
      },
    ]);
    const water = grid([{ at: ONE, type: TerrainType.Water }]);
    expect(slide({ grid: water }).consequences).toMatchObject([
      { type: 'prohibited_terrain', sinks: true },
    ]);
    expect(slide({ grid: water, mode: 'hover' }).end).toEqual(THREE);
  });

  it('charges a unit in the way: a hit ends the slide there', () => {
    const plan = slide({
      obstacles: [other(TWO)],
      mustLeave: (end) => (coordToKey(end) === coordToKey(TWO) ? ['x1'] : []),
    });
    expect(plan.end).toEqual(TWO);
    expect(plan.consequences).toEqual([
      {
        type: 'charge',
        unitId: 'x1',
        hex: TWO,
        targetNumber: 8,
        roll: 8,
        hit: true,
      },
      { type: 'displace', unitId: 'x1', hex: TWO, direction: 0 },
    ]);
  });

  it('slides through on a miss and past a unit that gets away', () => {
    const missed = slide({ obstacles: [other(TWO)], d6Roller: dice(1) });
    expect(missed.end).toEqual(THREE);
    expect(missed.consequences).toMatchObject([{ type: 'charge', hit: false }]);
    const dodged = slide({
      obstacles: [other(TWO, { canAvoid: true })],
      avoidTarget: () => 5,
    });
    expect(dodged.consequences).toMatchObject([{ type: 'avoided', roll: 8 }]);
    expect(dodged.end).toEqual(THREE);
  });

  // TWGameManager.java:4752-4783: the unit is gone, so nothing else happens.
  it('ends at the board edge, without the damage of the hexes slid', () => {
    const plan = slide({ distance: 6, isMek: true, mode: 'walk' });
    expect(plan.end).toEqual(THREE);
    expect(plan.consequences).toMatchObject([{ type: 'board_edge' }]);
  });

  it('crosses water on a bridge', () => {
    const bridged = grid();
    bridged.hexes.set(coordToKey(ONE), {
      ...bridged.hexes.get(coordToKey(ONE))!,
      terrain: JSON.stringify([
        { type: TerrainType.Water, level: 2 },
        { type: TerrainType.Bridge, level: 1 },
      ]),
    });
    expect(slide({ grid: bridged })).toMatchObject({
      end: THREE,
      consequences: [],
    });
  });

  it('falls off a roof it slid onto', () => {
    const roof = grid([
      { at: START, elevation: 2 },
      { at: ONE, type: TerrainType.Building, level: 2, constructionFactor: 90 },
    ]);
    const plan = slide({ grid: roof, distance: 9 });
    expect(plan.end).toEqual(TWO);
    expect(plan.consequences).toEqual([{ type: 'fall', hex: TWO, levels: 2 }]);
  });

  it('wrecks wheels on the rubble of a building it brings down', () => {
    const weak = grid([
      { at: ONE, type: TerrainType.Building, constructionFactor: 15 },
    ]);
    expect(
      slide({ grid: weak, mode: 'wheeled', distance: 9 }).consequences,
    ).toMatchObject([
      { type: 'wall', hex: ONE, damage: 15, spent: false },
      { type: 'prohibited_terrain', hex: ONE },
    ]);
  });

  it('runs over infantry in a building that has moved, and nowhere else', () => {
    const built = grid([
      { at: ONE, type: TerrainType.Building, constructionFactor: 40 },
    ]);
    const platoon = other(ONE, { kind: 'infantry' });
    expect(
      slide({ grid: built, obstacles: [platoon] }).consequences,
    ).toMatchObject([
      { type: 'run_over', unitId: 'x1', damage: 10 },
      { type: 'wall' },
    ]);
    expect(
      slide({ grid: built, obstacles: [{ ...platoon, canAvoid: true }] })
        .consequences,
    ).toMatchObject([{ type: 'avoided' }, { type: 'wall' }]);
    expect(slide({ obstacles: [platoon] }).consequences).toEqual([]);
  });

  it('runs into the hill a building stands on, not into its wall', () => {
    const hill = grid([
      {
        at: ONE,
        type: TerrainType.Building,
        constructionFactor: 40,
        elevation: 1,
      },
    ]);
    const plan = slide({ grid: hill });
    expect(plan.end).toEqual(START);
    expect(plan.consequences).toMatchObject([{ type: 'higher_ground' }]);
  });

  it("hurts a 'Mech for every hex it slides", () => {
    expect(slide({ isMek: true, mode: 'walk' }).consequences).toEqual([
      { type: 'skid_damage', groups: [5, 4] },
    ]);
  });

  it('crashes a flyer that sideslips into a rise', () => {
    const plan = slide({
      grid: grid([{ at: TWO, elevation: 3 }]),
      mode: 'vtol',
      altitude: 2,
    });
    expect(plan.end).toEqual(ONE);
    expect(plan.consequences).toEqual([{ type: 'air_crash', hex: TWO }]);
  });

  describe('over a roof too weak for the unit', () => {
    const roof = (at: IHexCoordinate, level: number, factor: number) => ({
      at,
      type: TerrainType.Building,
      level,
      constructionFactor: factor,
    });
    const from = (elevation: number) => ({ at: START, elevation });

    it('stops on it', () => {
      expect(slide({ grid: grid([from(2), roof(ONE, 2, 49)]) })).toEqual({
        entered: [ONE],
        end: ONE,
        consequences: [{ type: 'roof', hex: ONE }],
      });
    });

    it('spares a roof that bears it, and one a floating vehicle is on', () => {
      const strong = grid([from(2), roof(ONE, 2, 50)]);
      expect(slide({ grid: strong, distance: 1 }).consequences).toEqual([]);
      const weak = grid([from(2), roof(ONE, 2, 49)]);
      expect(
        slide({ grid: weak, distance: 1, fullyAmphibious: true }).consequences,
      ).toEqual([]);
    });

    it('takes the weight of a fall from another roof as high above ground', () => {
      const roofs = grid([from(4), roof(ONE, 4, 90), roof(TWO, 2, 49)]);
      expect(slide({ grid: roofs }).consequences).toEqual([
        { type: 'fall', hex: TWO, levels: 2 },
        { type: 'roof', hex: TWO },
      ]);
    });

    it('holds under a fall from open ground', () => {
      const ledge = grid([from(4), roof(ONE, 2, 49)]);
      expect(slide({ grid: ledge }).consequences).toEqual([
        { type: 'fall', hex: ONE, levels: 2 },
      ]);
    });
  });
});
