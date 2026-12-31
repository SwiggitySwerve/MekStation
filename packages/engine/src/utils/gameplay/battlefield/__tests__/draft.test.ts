import type { ISiteProfile } from '@/types/battlefield/SiteProfile';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { type IHexTerrain, TerrainType } from '@/types/gameplay/TerrainTypes';
import { importedBoardError } from '@/utils/gameplay/importedBoard';
import { SUPPORTED_MAP_RADII } from '@/utils/gameplay/mapRadii';

import {
  type IBattlefieldDraft,
  DRY,
  between,
  clamp,
  hexesOf,
  isStart,
  newDraft,
  parts,
  pick,
  range,
  wetHexes,
} from '../draft';

const SITE: ISiteProfile = {
  version: 1,
  climate: 'temperate',
  latitude: 'temperate',
  celsius: 15,
  landform: 'valley',
  water: 'river',
  relief: 0.45,
  moisture: 0.6,
  plants: 'woods',
  vegetation: 0.3,
  groundCover: [],
  settlement: 'none',
  style: 'open',
  airless: false,
  sources: {},
};

const draftOf = (radius = 5, site: ISiteProfile = SITE) =>
  newDraft(site, radius, new SeededRandom(1));

/** The error of these hexes as a loaded board, as the guarantees will ask. */
const boardError = (hexes: readonly IHexTerrain[], radius: number) =>
  importedBoardError({
    name: 'Draft',
    radius,
    width: 2 * radius + 1,
    height: 2 * radius + 1,
    hexesOutside: 0,
    hexes,
    leftOut: [],
    simplified: [],
  });

const featuresAt = (draft: IBattlefieldDraft, i: number) =>
  hexesOf(draft)[i]!.features;

describe('a new draft', () => {
  it.each(SUPPORTED_MAP_RADII)(
    'has every hex of radius %i clear at level 0',
    (radius) => {
      const draft = draftOf(radius);
      const hexes = hexesOf(draft);
      expect(hexes).toHaveLength(draft.board.count);
      expect(new Set(hexes.map((h) => JSON.stringify(h.coordinate))).size).toBe(
        draft.board.count,
      );
      hexes.forEach((hex, i) =>
        expect(hex).toEqual({
          coordinate: { q: draft.board.q[i], r: draft.board.r[i] },
          elevation: 0,
          features: [{ type: TerrainType.Clear, level: 0 }],
        }),
      );
      expect(boardError(hexes, radius)).toBeUndefined();
    },
  );

  it('starts dry, with gentle steps and nothing laid', () => {
    const draft = draftOf();
    expect([...draft.depth].every((depth) => depth === DRY)).toBe(true);
    expect([...draft.limit].every((limit) => limit === 1)).toBe(true);
    expect([...draft.groundLevel].every((level) => level === 1)).toBe(true);
    expect(draft.ground).toHaveLength(draft.board.count);
    expect(draft.built.size).toBe(0);
    expect(draft.ridge).toBeUndefined();
    expect([draft.rivers, draft.lanes, [...draft.fords]]).toEqual([[], [], []]);
  });
});

describe('hexesOf', () => {
  it('turns water, ice, snow, woods and height into features', () => {
    const draft = draftOf();
    const wood = { ground: TerrainType.Mud, woods: 1 };
    draft.depth[0] = 0;
    draft.depth[1] = 3;
    draft.ice[1] = 1;
    // Nothing that grows on dry ground shows in water.
    draft.ground[1] = wood.ground;
    draft.woods[1] = wood.woods;
    draft.ground[2] = TerrainType.Snow;
    draft.groundLevel[2] = 2;
    draft.woods[3] = 2;
    draft.ground[4] = wood.ground;
    draft.woods[4] = wood.woods;
    draft.level[4] = 3;

    expect(featuresAt(draft, 0)).toEqual([
      { type: TerrainType.Water, level: 0 },
    ]);
    expect(featuresAt(draft, 1)).toEqual([
      { type: TerrainType.Water, level: 3 },
      { type: TerrainType.Ice, level: 1 },
    ]);
    expect(featuresAt(draft, 2)).toEqual([
      { type: TerrainType.Snow, level: 2 },
    ]);
    expect(featuresAt(draft, 3)).toEqual([
      { type: TerrainType.HeavyWoods, level: 1 },
    ]);
    expect(featuresAt(draft, 4)).toEqual([
      { type: TerrainType.Mud, level: 1 },
      { type: TerrainType.LightWoods, level: 1 },
    ]);
    expect(hexesOf(draft)[4]!.elevation).toBe(3);
    expect(boardError(hexesOf(draft), 5)).toBeUndefined();
  });

  it('grows jungle where the site says so, with its density as level', () => {
    const draft = draftOf(5, { ...SITE, plants: 'jungle' });
    draft.woods[0] = 2;
    expect(featuresAt(draft, 0)).toEqual([
      { type: TerrainType.Jungle, level: 2 },
    ]);
  });

  it('puts what is built in place of the ground, and keeps water and ice', () => {
    const draft = draftOf();
    const road = { type: TerrainType.Road, level: 3 };
    const bridge = { type: TerrainType.Bridge, level: 1 };
    draft.ground[0] = TerrainType.Rough;
    draft.woods[0] = 2;
    draft.built.set(0, [road]);
    draft.depth[1] = 2;
    draft.ice[1] = 1;
    draft.built.set(1, [bridge]);

    expect(featuresAt(draft, 0)).toEqual([road]);
    expect(featuresAt(draft, 1)).toEqual([
      { type: TerrainType.Water, level: 2 },
      { type: TerrainType.Ice, level: 1 },
      bridge,
    ]);
  });
});

describe('draft tools', () => {
  it('knows the start rows of each side, on the edge of a small board', () => {
    const board = draftOf(12).board;
    const rows = (side: number) =>
      new Set(
        range(board.count)
          .filter((i) => isStart(board, i, side))
          .map((i) => board.r[i]),
      );
    expect(rows(0)).toEqual(new Set([-5, 5]));
    expect(rows(1)).toEqual(new Set([5]));
    expect(rows(-1)).toEqual(new Set([-5]));

    const small = draftOf(5).board;
    expect(range(small.count).filter((i) => isStart(small, i, 1))).toHaveLength(
      6,
    );
  });

  it('lists the wet hexes and joins those that touch', () => {
    const draft = draftOf();
    const { board } = draft;
    const touching = board.near[0]![0]!;
    const far = board.count - 1;
    for (const i of [0, touching, far]) draft.depth[i] = 0;
    expect(wetHexes(draft)).toEqual([0, touching, far]);
    expect(parts(board, (i) => draft.depth[i] !== DRY)).toEqual([
      [0, touching],
      [far],
    ]);
  });

  it('draws within its bounds from the random stream it is given', () => {
    expect([clamp(-1, 0, 5), clamp(3, 0, 5), clamp(9, 0, 5)]).toEqual([
      0, 3, 5,
    ]);
    const one = new SeededRandom(3);
    const two = new SeededRandom(3);
    expect(between(one, 2, 4)).toBe(2 + two.next() * 2);
    expect(pick(one, ['a', 'b', 'c'])).toBe(['a', 'b', 'c'][two.nextInt(3)]);
  });
});
