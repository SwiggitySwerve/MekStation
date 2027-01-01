/** Streets, houses and gardens on ground made by hand. */
import type { ISiteProfile } from '@/types/battlefield/SiteProfile';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { hexagonOf } from '@/utils/gameplay/boardShape';

import { stepsOn } from '../crossing';
import { hexesOf, newDraft, range } from '../draft';
import { mainGround } from '../lanes';
import { chooseCentres, isBetween } from '../settlement/centre';
import { fillLots, layGardens, onStreet } from '../settlement/houses';
import { ROAD_LEVEL_PAVED, layRoad } from '../settlement/roads';
import {
  type ISettlementWork,
  Use,
  isWater,
  lot,
  newWork,
} from '../settlement/site';
import {
  type IMesh,
  firstBlock,
  layStreets,
  meshPieces,
  streetsOf,
} from '../settlement/streets';
import { TRIAL_SITES } from './trialSites';

const SITE: ISiteProfile = TRIAL_SITES.plain!.none!;

const flat = (radius = 8, seed = 1): ISettlementWork => ({
  ...newWork(
    newDraft(SITE, hexagonOf(radius), new SeededRandom(1)),
    new SeededRandom(seed),
  ),
  reach: 5,
});
const at = (work: ISettlementWork, q: number, r: number) =>
  work.draft.board.at(q, r);

/** Forks two hexes apart in every direction. */
const mesh = (work: ISettlementWork): IMesh => ({
  from: at(work, 0, 0),
  heading: 0,
  long: () => 2,
});
const ANYWHERE = { may: () => true, span: 0 };

describe('streets', () => {
  it('fork without three hexes side by side, whatever the length of a side', () => {
    for (const long of [1, 2, 3]) {
      const work = flat();
      const { near } = work.draft.board;
      const pieces = meshPieces(
        work,
        { ...mesh(work), long: () => long },
        ANYWHERE,
      );
      const streets = streetsOf(pieces, at(work, 0, 0), () => true);
      expect(streets.size).toBeGreaterThan(40);
      for (const [i, ways] of streets) {
        expect(ways.size).toBeLessThanOrEqual(3);
        for (const a of ways)
          for (const b of ways) expect(near[a]!.includes(b)).toBe(false);
        // Side by side means joined, but for forks one hex apart.
        if (long > 1)
          for (const n of near[i]!)
            if (streets.has(n)) expect(ways).toContain(n);
      }
    }
  });

  it('close a block around the hexes inside it', () => {
    const work = flat();
    const block = firstBlock(work, mesh(work));
    const streets = streetsOf(
      meshPieces(work, mesh(work), ANYWHERE),
      at(work, 0, 0),
      () => true,
    );
    expect(block).toHaveLength(7);
    for (const i of block)
      for (const n of work.draft.board.near[i]!)
        expect(block.includes(n) !== streets.has(n)).toBe(true);
  });

  it('climb a level at most and cross water only with dry ends', () => {
    const work = flat();
    const { board, level, depth } = work.draft;
    for (const i of range(board.count)) {
      if (board.q[i]! > 2) level[i] = 2;
      if (board.r[i] === -3) depth[i] = 1;
    }
    const of = (span: number) =>
      meshPieces(work, mesh(work), { may: () => true, span });
    for (const { path } of of(2))
      path.slice(1).forEach((i, k) => {
        expect(Math.abs(level[i]! - level[path[k]!]!)).toBeLessThan(2);
      });
    const wet = of(2).filter((piece) => piece.wet);
    expect(wet.length).toBeGreaterThan(0);
    for (const { path } of wet) {
      expect(isWater(work, path[0]!)).toBe(false);
      expect(isWater(work, path.at(-1)!)).toBe(false);
    }
    expect(of(0).filter((piece) => piece.wet)).toEqual([]);
  });

  it('are cut back where they lead nowhere', () => {
    const path = range(6);
    const piece = { family: 0, i: 0, j: 0, path, wet: false } as const;
    const streets = streetsOf([piece], 0, (i) => i === 0 || i === 3);
    expect(Array.from(streets.keys())).toEqual([0, 1, 2, 3]);
    expect(streets.get(3)).toEqual(new Set([2]));
  });
});

describe('the middle of a town', () => {
  it('lies between the rows, near the middle, on dry even ground', () => {
    for (const seed of range(20)) {
      const work = flat(12, seed);
      const { board, depth, level } = work.draft;
      for (const i of range(board.count)) {
        if (board.q[i]! < -1) level[i] = (i * 7) % 4;
        if (board.q[i]! > 6) depth[i] = 1;
      }
      const centres = chooseCentres(work, 5, false);
      expect(centres).toHaveLength(5);
      for (const i of centres) {
        expect(isBetween(work, i, 3)).toBe(true);
        expect(isWater(work, i)).toBe(false);
        expect(board.q[i]).toBeGreaterThanOrEqual(-1);
      }
    }
  });
});

describe('houses', () => {
  /** One street through the middle with houses wherever they may stand. */
  const built = (seed: number, sizes: readonly number[]) => {
    const work = flat(8, seed);
    const { board } = work.draft;
    layRoad(
      work,
      range(9).map((k) => at(work, k - 4, 0)),
      ROAD_LEVEL_PAVED,
    );
    const steps = stepsOn(hexesOf(work.draft), hexagonOf(8), 'walk');
    fillLots(work, {
      lots: range(board.count).filter((i) => lot(work, i)),
      first: new Set(),
      middle: at(work, 0, 0),
      reach: 5,
      density: 1,
      floors: { middle: 3, edge: 1 },
      strength: { middle: 60, edge: 25 },
      fewer: 0,
      sizes,
      steps,
    });
    return work;
  };

  it('front on the street and cover as many hexes as they are told at most', () => {
    const work = built(1, [2]);
    const { board, built: laid } = work.draft;
    const cells = new Map<string, number[]>();
    for (const [i, [feature]] of laid)
      if (feature!.type === TerrainType.Building)
        cells.set(feature!.buildingId!, [
          ...(cells.get(feature!.buildingId!) ?? []),
          i,
        ]);
    expect(cells.size).toBeGreaterThan(4);
    for (const house of cells.values()) {
      expect(house.length).toBeLessThanOrEqual(2);
      expect(house.some((i) => onStreet(work, i))).toBe(true);
      for (const i of house)
        expect(Math.abs(board.r[i]!)).toBeLessThan(board.rows.south);
    }
  });

  it('close no yard', () => {
    for (const seed of range(20)) {
      const work = built(seed, [1, 2, 3]);
      const { board } = work.draft;
      const main = mainGround(
        board,
        stepsOn(hexesOf(work.draft), hexagonOf(8), 'walk'),
      );
      const houses = range(board.count).filter(
        (i) => work.use[i] === Use.Building,
      );
      expect(main.size + houses.length).toBe(board.count);
    }
  });

  it('leave a gap where the last house would close a yard', () => {
    const work = flat();
    const { board } = work.draft;
    const yard = at(work, 2, 0);
    const ring = board.near[yard]!;
    // A street beside each hex around the yard, but not in it.
    for (const i of ring)
      for (const n of board.near[i]!)
        if (n !== yard && !ring.includes(n)) work.use[n] = Use.Road;
    fillLots(work, {
      lots: ring,
      first: new Set(ring),
      middle: yard,
      reach: 5,
      density: 1,
      floors: { middle: 1, edge: 1 },
      strength: { middle: 25, edge: 25 },
      fewer: 0,
      sizes: [1],
      steps: stepsOn(hexesOf(work.draft), hexagonOf(8), 'walk'),
    });
    expect(ring.filter((i) => work.use[i] === Use.Building)).toHaveLength(5);
  });

  it('have gardens beside them, and everything else stays as it was', () => {
    const work = built(1, [1]);
    const { board, woods, built: laid } = work.draft;
    woods.fill(2);
    layGardens(work, range(board.count), 1);
    const gardens = range(board.count).filter(
      (i) => laid.get(i)?.[0]?.type === TerrainType.LightWoods,
    );
    expect(gardens.length).toBeGreaterThan(10);
    for (const i of range(board.count)) {
      if (work.use[i] !== Use.Free) continue;
      const beside = board.near[i]!.some((n) => work.use[n] !== Use.Free);
      if (gardens.includes(i)) expect(beside && lot(work, i)).toBe(true);
      if (!beside) expect(woods[i]).toBe(2);
    }
  });
});

it('paves the hex beside an older road where a street meets it', () => {
  const work = flat();
  layRoad(
    work,
    range(17).map((k) => at(work, 0, 8 - k)),
    ROAD_LEVEL_PAVED,
  );
  const path = [3, 2, 1, 0].map((q) => at(work, q, 0));
  const piece = { family: 0, i: 0, j: 0, path, wet: false } as const;
  layStreets(
    work,
    streetsOf([piece], path[0]!, () => true),
    ROAD_LEVEL_PAVED,
  );
  expect(path.map((i) => work.use[i])).toEqual([
    Use.Road,
    Use.Road,
    Use.Paved,
    Use.Road,
  ]);
});
