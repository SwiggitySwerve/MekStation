/** No vehicle is shut in between the houses, gardens and woods of a town. */
import type {
  BattlefieldRadius,
  MapSide,
} from '@/types/battlefield/Battlefield';
import type {
  Landform,
  Settlement,
  SiteWater,
} from '@/types/battlefield/SiteProfile';
import type { IHexTerrain } from '@/types/gameplay/TerrainTypes';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { GameSide, type IGameUnit } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { createGameSession } from '@/utils/gameplay/gameSessionCore';

import { boardOf } from '../board';
import { siteProfile } from '../climate';
import { stepsOn } from '../crossing';
import { hexesOf, newDraft, range } from '../draft';
import { generateBattlefield } from '../generate';
import { fillLots, layGardens } from '../settlement/houses';
import { pocketsOf } from '../settlement/pockets';
import { type ISettlementWork, Use, newWork } from '../settlement/site';
import { madeMap } from './townMap';
import { TRIAL_SITES } from './trialSites';

const MOVES = {
  wheeled: GroundMotionType.WHEELED,
  hover: GroundMotionType.HOVER,
  tracked: GroundMotionType.TRACKED,
} as const;

/**
 * The vehicles, 4 a side, that start where they reach less than half of the
 * largest ground there is for them, houses closed.
 */
function shutIn(
  hexes: readonly IHexTerrain[],
  radius: number,
  move: keyof typeof MOVES,
): string[] {
  const motionType = MOVES[move];
  const force = [GameSide.Player, GameSide.Opponent].flatMap((side) =>
    range(4).map(
      (n): IGameUnit => ({
        id: `${side}${n}`,
        name: 'u',
        side,
        unitRef: 'x',
        pilotRef: 'x',
        gunnery: 4,
        piloting: 5,
        unitType: UnitType.VEHICLE,
        motionType,
        vehicleInit: {
          motionType,
          originalCruiseMP: 4,
          armor: {},
          structure: {},
        },
      }),
    ),
  );
  const { currentState } = createGameSession(
    {
      mapRadius: radius,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    force,
    { hexTerrain: hexes, preferOpenStarts: true },
  );
  const board = boardOf(hexagonOf(radius));
  // No step goes into a building.
  const steps = stepsOn(hexes, hexagonOf(radius), move);
  const reach = (from: number) => {
    const reached = new Set([from]);
    for (const i of reached)
      for (let k = 0; k < 6; k++)
        if (steps[i * 6 + k]) reached.add(board.beside[i * 6 + k]!);
    return reached.size;
  };
  const entered = new Set(
    range(steps.length)
      .filter((at) => steps[at])
      .map((at) => board.beside[at]!),
  );
  const largest = Math.max(...Array.from(entered, reach));
  return Object.values(currentState.units).flatMap(({ position: { q, r } }) =>
    reach(board.at(q, r)) * 2 < largest ? [`${move} at ${q},${r}`] : [],
  );
}

describe('the vehicles of a battle', () => {
  // Towns that shut in vehicles when only walkers were asked about.
  it.each([
    ['plain', 'river', 8, 209562729],
    ['plain', 'none', 8, 445392617],
    ['hills', 'river', 8, 448988257],
    ['plain', 'river', 12, 220035629],
    ['plain', 'river', 12, 220140358],
    ['valley', 'river', 12, 303753328],
    ['hills', 'lake', 17, 136252429],
    ['plain', 'lake', 17, 833568444],
    ['hills', 'river', 17, 61259318],
  ] as [Landform, SiteWater, BattlefieldRadius, number][])(
    'drive away from where they start: %s, %s, radius %i, map %i',
    (landform, water, radius, seed) => {
      const site = TRIAL_SITES[landform]![water]!;
      const made = madeMap({ ...site, settlement: 'town' }, seed, radius);
      expect(made.settlementDropped).toBe(false);
      for (const move of ['wheeled', 'hover', 'tracked'] as const)
        expect(shutIn(made.hexes, radius, move)).toEqual([]);
    },
  );

  // Larger pockets, of 21 to 44 hexes, two with a bunker; the last one was
  // opened by a field.
  it.each([
    ['village', 'hills', 'lake', 8, 1001, undefined],
    ['town', 'plain', 'river', 12, 20008, undefined],
    ['town', 'hills', 'none', 12, 20007, undefined],
    ['town', 'hills', 'river', 8, 10048, undefined],
    ['town', 'plain', 'lake', 8, 5200, 'south'],
    ['village', 'hills', 'river', 8, 5206, 'south'],
    ['farmland', 'hills', 'lake', 8, 20057, undefined],
  ] as [
    Settlement,
    Landform,
    SiteWater,
    BattlefieldRadius,
    number,
    MapSide | undefined,
  ][])(
    'have half of the ground to drive on: %s, %s, %s, radius %i, map %i',
    (settlement, landform, water, radius, seed, holder) => {
      const site = siteProfile(
        undefined,
        seed,
        { climate: 'temperate', landform, water, settlement },
        radius,
      );
      const made = generateBattlefield({
        site,
        seed,
        radius,
        ...(holder && { works: { kind: 'ramparts', holder } }),
      });
      if (!made.ok) throw new Error('no map');
      const { hexes, settlementDropped } = made.battlefield;
      expect(settlementDropped).toBe(false);
      for (const move of ['wheeled', 'hover', 'tracked'] as const)
        expect(shutIn(hexes, radius, move)).toEqual([]);
    },
  );
});

/** Flat clear ground of radius 5, by axial coordinates. */
const flat = () => {
  const work: ISettlementWork = newWork(
    newDraft(TRIAL_SITES.plain!.none!, hexagonOf(5), new SeededRandom(1)),
    new SeededRandom(1),
  );
  const at = (q: number, r: number) => work.draft.board.at(q, r);
  return { work, at, ring: work.draft.board.near[at(0, 0)]! };
};

describe('a pocket', () => {
  it('is not made by the last hex around it', () => {
    const { work, ring } = flat();
    const { close } = pocketsOf(work);
    for (const i of ring.slice(1)) expect(close([i], 'building')).toBe(true);
    expect(close([ring[0]!], 'building')).toBe(false);
    expect(close([ring[0]!], 'trees')).toBe(false);
  });

  it('is made by trees for wheels and hovercraft, not for tracks', () => {
    const { work, at, ring } = flat();
    for (const i of ring.slice(1)) work.draft.woods[i] = 1;
    const pockets = pocketsOf(work);
    expect(pockets.holds(at(0, 0))).toBe(false);
    expect(pockets.close([ring[0]!], 'trees')).toBe(false);
    for (const i of ring) work.draft.woods[i] = 1;
    expect(pocketsOf(work).holds(at(0, 0))).toBe(true);
  });

  it('that was there gets no building beside it, and ground that is closed may', () => {
    const { work, at, ring } = flat();
    for (const i of ring) work.draft.woods[i] = 1;
    const { close } = pocketsOf(work);
    expect(close([ring[0]!], 'building')).toBe(false);
    expect(close([at(2, 0)], 'building')).toBe(true);
  });

  it('is ground smaller than half of the largest', () => {
    // South of a wall lie 30 hexes and north of it 51, or 21 and 61.
    for (const [wall, closes] of [
      [1, true],
      [2, false],
    ] as const) {
      const { work, at } = flat();
      const { board, level } = work.draft;
      for (const i of range(board.count)) if (board.r[i] === wall) level[i] = 9;
      const { close, holds } = pocketsOf(work);
      expect(holds(at(-1, 4))).toBe(!closes);
      expect(close([at(-1, 4)], 'building')).toBe(closes);
    }
  });
});

const houses = (work: ISettlementWork, lots: readonly number[]) => ({
  lots,
  first: new Set(lots),
  middle: work.centre,
  reach: 5,
  density: 1,
  floors: { middle: 1, edge: 1 },
  strength: { middle: 25, edge: 25 },
  fewer: 0,
  sizes: [1],
  steps: stepsOn(hexesOf(work.draft), hexagonOf(5), 'walk'),
});

it('leaves out a house beside a clearing in the woods', () => {
  const { work, at, ring } = flat();
  for (const i of ring) work.draft.woods[i] = 1;
  for (const [q, r] of [
    [2, 0],
    [3, -1],
  ] as const)
    work.use[at(q, r)] = Use.Road;
  const lots = [at(1, 0), at(3, 0)];
  fillLots(work, houses(work, lots));
  expect(lots.map((i) => work.use[i])).toEqual([Use.Free, Use.Building]);
});

it('leaves out a house in the only way of a walker to a wood', () => {
  for (const [trees, built] of [
    [2, Use.Free],
    [0, Use.Building],
  ] as const) {
    const { work, at, ring } = flat();
    const gate = at(1, 0);
    for (const i of ring) if (i !== gate) work.draft.level[i] = 9;
    // No vehicle goes into heavy woods, so they are no pocket of any.
    work.draft.woods[at(0, 0)] = trees;
    if (trees === 0) work.draft.level[at(0, 0)] = 9;
    work.use[at(2, 0)] = Use.Road;
    fillLots(work, houses(work, [gate]));
    expect(work.use[gate]).toBe(built);
  }
});

describe('gardens', () => {
  const featureAt = (work: ISettlementWork, i: number) =>
    hexesOf(work.draft)[i]!.features[0]!.type;

  it('leave a gap where they would close in a hex', () => {
    const { work, ring } = flat();
    const { board } = work.draft;
    for (const i of ring)
      for (const n of board.near[i]!)
        if (n !== work.centre && !ring.includes(n)) work.use[n] = Use.Road;
    layGardens(work, ring, 1);
    const planted = ring.filter(
      (i) => featureAt(work, i) === TerrainType.LightWoods,
    );
    expect(planted).toHaveLength(5);
  });

  it('take the wild woods and rough from free ground beside a street', () => {
    const { work, at } = flat();
    const { board, woods, ground } = work.draft;
    woods.fill(2);
    for (const i of range(board.count))
      if (board.q[i]! % 2) {
        woods[i] = 0;
        ground[i] = TerrainType.Rough;
      }
    const street = range(9).map((k) => at(k - 4, 0));
    for (const i of street) work.use[i] = Use.Road;
    layGardens(work, range(board.count), 0.3);
    for (const i of range(board.count)) {
      if (work.use[i] !== Use.Free) continue;
      const wild = [TerrainType.HeavyWoods, TerrainType.Rough].includes(
        featureAt(work, i),
      );
      expect(wild).toBe(!board.near[i]!.some((n) => street.includes(n)));
    }
  });

  it('leave wild woods where a hex cleared beside a house would be shut in', () => {
    const { work, at } = flat();
    const { woods, board } = work.draft;
    const bed = at(0, 0);
    for (const i of [bed, ...board.near[bed]!]) woods[i] = 2;
    const house = at(1, 0);
    work.use[house] = Use.Building;
    woods[house] = 0;
    work.draft.built.set(house, [
      { type: TerrainType.Building, level: 1, constructionFactor: 15 },
    ]);
    layGardens(work, [bed], 1);
    expect(featureAt(work, bed)).toBe(TerrainType.HeavyWoods);
  });
});
