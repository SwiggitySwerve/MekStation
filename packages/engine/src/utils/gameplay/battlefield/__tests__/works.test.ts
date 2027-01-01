/** Field works on generated maps: where they lie, what they shelter, what they leave alone. */
import type {
  BattlefieldRadius,
  IBattlefield,
  MapSide,
} from '@/types/battlefield/Battlefield';
import type { ISiteProfile } from '@/types/battlefield/SiteProfile';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { type IHexTerrain, TerrainType } from '@/types/gameplay/TerrainTypes';
import { hexDistance } from '@/utils/gameplay/hexMath';
import { identitySeed } from '@/utils/gameplay/identitySeed';
import { calculateLOS } from '@/utils/gameplay/lineOfSight';
import { SUPPORTED_MAP_RADII } from '@/utils/gameplay/mapRadii';
import { createGridFromHexTerrain } from '@/utils/gameplay/sessionTerrain';
import { getTargetCoverInfo } from '@/utils/gameplay/terrainCover';
import { isBunker } from '@/utils/terrain/bunker';

import { boardOf, coordOf } from '../board';
import { type IBattlefieldDraft, DRY, hexesOf, range } from '../draft';
import { figureWarnings } from '../figures';
import { generateBattlefield } from '../generate';
import { makeGround } from '../ground';
import { guaranteeFaults } from '../guarantees';
import { joinRows, openLanes } from '../lanes';
import { mixSeed } from '../mixSeed';
import { canHaveWorks } from '../pairs';
import { readRecipe, recipeText } from '../recipe';
import { TRIAL_SITES } from '../trialSites';
import { layWorks } from '../works';

const SITES = Object.entries(TRIAL_SITES).flatMap(([landform, waters]) =>
  Object.entries(waters).map(
    ([water, site]) => [`${landform} ${water}`, site] as const,
  ),
);
const trench = (holder: MapSide) => ({ kind: 'trench_line', holder }) as const;

const make = (
  site: ISiteProfile,
  seed: number,
  radius: BattlefieldRadius,
  holder?: MapSide,
): IBattlefield => {
  const result = generateBattlefield({
    site,
    seed,
    radius,
    ...(holder && { works: trench(holder) }),
  });
  if (!result.ok)
    throw new Error(`seed ${seed}: ${JSON.stringify(result.faults)}`);
  return result.battlefield;
};

/** Trench hexes, gaps at least and bunkers, by radius. */
const AMOUNTS = {
  5: { line: 4, gaps: 1, bunkers: 1 },
  8: { line: 7, gaps: 2, bunkers: 2 },
  12: { line: 11, gaps: 2, bunkers: 3 },
  17: { line: 15, gaps: 2, bunkers: 4 },
} as const;

/** The draft of a try as it is when the works are laid, and those works. */
const laid = (
  site: ISiteProfile,
  seed: number,
  radius: BattlefieldRadius,
  holder: MapSide,
  k = 0,
) => {
  const draft = makeGround(site, radius, new SeededRandom(mixSeed(seed, k)));
  openLanes(draft);
  joinRows(draft);
  const level = Int16Array.from(draft.level);
  const woods = Uint8Array.from(draft.woods);
  const works = layWorks(
    draft,
    trench(holder),
    new SeededRandom(mixSeed(mixSeed(seed, k), 0x3a7)),
  );
  return { draft, level, woods, works };
};

const sideOf = (seed: number): MapSide => (seed % 2 ? 'south' : 'north');
const isWet = (draft: IBattlefieldDraft, i: number) =>
  draft.depth[i] !== DRY || draft.ice[i] === 1;

describe.each(SITES)('a trench line on %s', (_, site) => {
  it.each(SUPPORTED_MAP_RADII)(
    'keeps every guarantee and lies before its holder, radius %i',
    (radius) => {
      const { line, gaps, bunkers } = AMOUNTS[radius];
      const { north, south } = boardOf(radius).rows;
      const seeds = radius > 8 ? 12 : 40;
      for (let seed = 1; seed <= seeds; seed++) {
        const holder = sideOf(seed);
        const { works, worksDropped, hexes } = make(site, seed, radius, holder);
        const at = `${seed} ${holder}`;
        if (worksDropped) continue;
        expect({ at, faults: guaranteeFaults(hexes, radius) }).toEqual({
          at,
          faults: [],
        });
        // In front of the start row and on this side of the middle.
        for (const { r } of [...works!.trench, ...works!.gaps])
          expect({
            at,
            r,
            fits: holder === 'south' ? r > 0 && r < south : r < 0 && r > north,
          }).toMatchObject({ fits: true });
        expect(works!.bunkers).toHaveLength(bunkers);
        expect(works!.gaps.length).toBeGreaterThanOrEqual(gaps);
        // Those on the line take the place of a trench hex.
        expect(works!.trench.length).toBeLessThanOrEqual(line);
        expect(works!.trench.length + bunkers).toBeGreaterThanOrEqual(line);

        const built = hexes.filter(({ features }) => features.some(isBunker));
        expect(built.map(({ coordinate }) => coordinate)).toEqual(
          expect.arrayContaining([...works!.bunkers]),
        );
        expect(
          built.map(({ features }) => [features.length, features[0]]),
        ).toEqual(
          built.map(({ coordinate: { q, r } }) => [
            1,
            {
              type: TerrainType.Building,
              level: 1,
              constructionFactor: 120,
              buildingId: `bunker-${q}-${r}`,
            },
          ]),
        );
        for (const a of works!.bunkers)
          for (const b of works!.bunkers)
            if (a !== b) expect(hexDistance(a, b)).toBeGreaterThanOrEqual(3);
      }
    },
  );

  it('changes only its own hexes, and leaves the rest of the map alone', () => {
    for (const radius of [5, 8, 12] as const)
      for (let seed = 1; seed <= 20; seed++) {
        const { draft, level, woods, works } = laid(
          site,
          seed,
          radius,
          sideOf(seed),
        );
        if (!works) continue;
        const { board } = draft;
        const lanes = new Set(draft.lanes.flat());
        const dug = new Set([...works.trench, ...works.bunkers]);
        for (const i of dug) {
          const { north, south } = board.rows;
          expect({
            seed,
            i,
            wet: isWet(draft, i),
            bed: draft.bed[i],
            lane: lanes.has(i),
            gap: works.gaps.includes(i),
            start: board.r[i] === north || board.r[i] === south,
            woods: draft.woods[i],
            ground: draft.ground[i],
          }).toEqual({
            seed,
            i,
            wet: false,
            bed: 0,
            lane: false,
            gap: false,
            start: false,
            woods: 0,
            ground: undefined,
          });
        }
        for (const i of range(board.count)) {
          if (dug.has(i)) {
            if (draft.level[i] === level[i]) continue;
            // The bank: a level up, and a step of one at most all round.
            expect(draft.level[i]! - level[i]!).toBe(1);
            for (const n of board.near[i]!)
              expect(
                Math.abs(draft.level[i]! - draft.level[n]!),
              ).toBeLessThanOrEqual(1);
            continue;
          }
          expect(draft.level[i]).toBe(level[i]);
          expect(draft.woods[i]).toBe(woods[i]);
        }
      }
  });
});

it('digs nothing on an island', () => {
  let islands = 0;
  for (const [, site] of SITES)
    for (let seed = 1; seed <= 25; seed++) {
      const holder = sideOf(seed);
      const { draft, works } = laid(site, seed, 12, holder);
      const { board, depth, ice } = draft;
      const s = ahead[holder];
      const dry = (i: number) => depth[i]! <= 0 || ice[i] === 1;
      const home = range(board.count).filter(
        (i) => dry(i) && (board.r[i]! - board.rows[holder]) * s <= 0,
      );
      const reached = new Set(home);
      for (const i of reached)
        for (const n of board.near[i]!) if (dry(n)) reached.add(n);
      islands += range(board.count).filter(
        (i) => dry(i) && !reached.has(i),
      ).length;
      for (const i of [...(works?.trench ?? []), ...(works?.bunkers ?? [])])
        expect({ seed, i, reached: reached.has(i) }).toMatchObject({
          reached: true,
        });
    }
  expect(islands).toBeGreaterThan(20);
});

// Works that touch, gaps too, make one piece. A bunker behind the line may stand
// alone.
it('leaves no small piece of the line beyond water or swamp', () => {
  let cut = 0;
  for (const [name, site] of SITES)
    for (const radius of [8, 12, 17] as const)
      for (let seed = 1; seed <= (radius > 12 ? 8 : 20); seed++) {
        const { draft, works } = laid(site, seed, radius, sideOf(seed));
        if (!works) continue;
        const { near } = draft.board;
        const left = new Set([
          ...works.trench,
          ...works.gaps,
          ...works.bunkers,
        ]);
        const pieces: number[] = [];
        for (const first of left) {
          const piece = new Set([first]);
          for (const i of piece)
            for (const n of near[i]!) if (left.has(n)) piece.add(n);
          piece.forEach((i) => left.delete(i));
          if (works.trench.some((i) => piece.has(i))) pieces.push(piece.size);
        }
        if (pieces.length > 1) cut++;
        const least = { 8: 2, 12: 3, 17: 4 }[radius];
        const at = `${name} ${radius} ${seed}`;
        expect({ at, small: pieces.filter((size) => size < least) }).toEqual({
          at,
          small: [],
        });
      }
  expect(cut).toBeGreaterThan(20);
});

it('leaves a way open where a lane crosses the line', () => {
  let crossings = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const { draft, works } = laid(SITES[0]![1], seed, 12, 'south');
    const lanes = new Set(draft.lanes.flat());
    crossings += works!.gaps.filter((i) => lanes.has(i)).length;
    for (const i of works!.gaps)
      expect(draft.built.has(i) || draft.depth[i] !== DRY).toBe(false);
  }
  expect(crossings).toBeGreaterThan(40);
});

// A change to the works must never be able to move a river, and the other way
// round: they are laid with a stream of their own.
it('draws the works from their own stream', () => {
  for (const [, site] of SITES)
    for (let seed = 1; seed <= 5; seed++) {
      const { works, tries, worksDropped } = make(site, seed, 8, 'south');
      if (worksDropped) continue;
      const own = laid(site, seed, 8, 'south', tries - 1);
      const { board } = own.draft;
      expect(works).toEqual({
        trench: own.works!.trench.map((i) => coordOf(board, i)),
        bunkers: own.works!.bunkers.map((i) => coordOf(board, i)),
        gaps: own.works!.gaps.map((i) => coordOf(board, i)),
      });
    }
});

const ahead = { north: 1, south: -1 } as const;

/**
 * Standing 'Mechs directly behind the line, shot at from 3 to 9 hexes ahead:
 * the share of shots that find them in partial cover. `from` is the map asked.
 */
function sheltered(
  hexes: readonly IHexTerrain[],
  radius: BattlefieldRadius,
  holder: MapSide,
  line: readonly { q: number; r: number }[],
): number {
  const grid = createGridFromHexTerrain(radius, hexes);
  const on = new Set(line.map(({ q, r }) => `${q},${r}`));
  const s = ahead[holder];
  const behind = new Map(
    line
      .flatMap(({ q, r }) => [
        { q, r: r - s },
        { q: q + s, r: r - s },
      ])
      .filter(({ q, r }) => grid.hexes.has(`${q},${r}`) && !on.has(`${q},${r}`))
      .map((at) => [`${at.q},${at.r}`, at]),
  );
  let shots = 0;
  let covered = 0;
  for (const target of behind.values())
    for (const row of [3, 5, 7, 9])
      for (const share of [0.3, 0.7]) {
        const from = {
          q: target.q - s * Math.round(row * share),
          r: target.r + s * row,
        };
        if (!grid.hexes.has(`${from.q},${from.r}`)) continue;
        const sight = calculateLOS(from, target, grid);
        if (!sight.hasLOS) continue;
        shots++;
        if (getTargetCoverInfo(grid, from, target, {}, sight).partialCover)
          covered++;
      }
  return shots ? covered / shots : 0;
}

/** Averages over seeds 1 to 40 at radius 12, the holder changing sides. */
const measured = (site: ISiteProfile) => {
  let [with_, without, seen, rows, maps] = [0, 0, 0, 0, 0];
  for (let seed = 1; seed <= 40; seed++) {
    const holder = sideOf(seed);
    const { draft, level, works } = laid(site, seed, 12, holder);
    if (!works) continue;
    maps++;
    const { board } = draft;
    const hexes = hexesOf(draft);
    const line = [...works.trench, ...works.gaps].map((i) => coordOf(board, i));
    with_ += sheltered(hexes, 12, holder, line);
    // The same ground without the bank; the trees stay off the line.
    const flat = hexes.map((hex, i) => ({
      ...hex,
      elevation: level[i]!,
      features: works.bunkers.includes(i)
        ? [{ type: TerrainType.Clear, level: 0 }]
        : hex.features,
    }));
    without += sheltered(flat, 12, holder, line);
    rows += new Set(works.trench.map((i) => board.r[i])).size;
    const grid = createGridFromHexTerrain(12, hexes);
    const s = ahead[holder];
    const ground = new Set<number>();
    const watched = new Set<number>();
    for (const b of works.bunkers)
      for (const i of range(board.count)) {
        const rowsOut = (board.r[i]! - board.r[b]!) * s;
        const [from, to] = [coordOf(board, b), coordOf(board, i)];
        if (rowsOut < 1 || hexDistance(from, to) > 9) continue;
        ground.add(i);
        // Troops stand on the floor of a bunker.
        if (calculateLOS(from, to, grid, draft.level[b]).hasLOS) watched.add(i);
      }
    seen += watched.size / ground.size;
  }
  return {
    maps,
    gain: (with_ - without) / maps,
    seen: seen / maps,
    rows: rows / maps,
  };
};

/**
 * Limits from seeds 1 to 400 in ten lots of 40, a little under the worst lot.
 * `gain`: how much more often a shot finds partial cover than without the bank;
 * the averages are 0.52, 0.44, 0.45, 0.32, 0.20, 0.24 and 0.27, the worst lots
 * 0.47, 0.40, 0.41, 0.26, 0.18, 0.20 and 0.24. `seen`: the share of the ground
 * ahead that the bunkers watch; the worst lots are 0.86, 0.92, 0.83, 0.83, 0.85,
 * 0.78 and 0.81. `maps`: first tries with room for a line, at worst 39, 38, 31,
 * 40, 38, 32 and 37 of 40. The lines keep to 2.1 rows or more in every lot.
 */
const LEAST: Record<string, { gain: number; seen: number; maps: number }> = {
  'plain none': { gain: 0.42, seen: 0.8, maps: 36 },
  'plain river': { gain: 0.35, seen: 0.86, maps: 36 },
  'plain lake': { gain: 0.35, seen: 0.78, maps: 28 },
  'hills none': { gain: 0.22, seen: 0.77, maps: 36 },
  'hills river': { gain: 0.15, seen: 0.79, maps: 36 },
  'hills lake': { gain: 0.17, seen: 0.73, maps: 28 },
  'valley river': { gain: 0.2, seen: 0.76, maps: 34 },
};
it.each(SITES)('shelters, watches and bends on %s', (name, site) => {
  const { maps, gain, seen, rows } = measured(site);
  const least = LEAST[name]!;
  expect(maps).toBeGreaterThanOrEqual(least.maps);
  expect(gain).toBeGreaterThan(least.gain);
  expect(seen).toBeGreaterThan(least.seen);
  expect(rows).toBeGreaterThan(2);
});

describe('the recipe', () => {
  const recipe = {
    site: SITES[0]![1],
    seed: 3,
    radius: 8,
    generatorVersion: 1,
  } as const;

  it('carries the works, and says nothing when there are none', () => {
    const asked = { ...recipe, works: trench('south') };
    expect(readRecipe(recipeText(asked))).toEqual({ recipe: asked });
    expect(recipeText({ ...recipe, works: undefined })).toBe(
      recipeText(recipe),
    );
    const { ok, ...made } = generateBattlefield(recipe);
    expect(ok).toBe(true);
    expect(JSON.stringify(made)).not.toContain('"works"');
  });

  it('refuses works it does not know', () => {
    for (const works of [
      { kind: 'none', holder: 'south' },
      { kind: 'trench_line', holder: 'east' },
      { kind: 'trench_line' },
    ])
      expect(
        readRecipe(recipeText({ ...recipe, works } as never)),
      ).toHaveProperty('error');
  });

  it('allows them on the landforms they are laid on', () => {
    expect(
      (['plain', 'hills', 'valley', 'canyon', 'mountains'] as const).map(
        canHaveWorks,
      ),
    ).toEqual([true, true, true, false, false]);
  });
});

it('warns of the ground only, not of the works', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { hexes, tries, warnings, figures } = make(
      SITES[0]![1],
      seed,
      8,
      'south',
    );
    const bare = laid(SITES[0]![1], seed, 8, 'south', tries - 1);
    expect(hexes).toHaveLength(bare.draft.board.count);
    expect(warnings).toEqual(figureWarnings(figures));
    if (tries > 1) continue;
    const plain = make(SITES[0]![1], seed, 8);
    if (plain.tries > 1) continue;
    expect(warnings).toEqual(plain.warnings);
    expect(figures.coverDifference).toBe(plain.figures.coverDifference);
  }
});

it.each([
  ['plain none', [2445864009, 1542090376]],
  ['hills none', [738787851, 3547066822]],
  ['valley river', [3056523339, 3993664831]],
])('lays the pinned lines on %s', (name, hashes) => {
  const site = SITES.find(([known]) => known === name)![1];
  expect(
    [1, 2].map((seed) =>
      identitySeed(JSON.stringify(make(site, seed, 12, 'south').hexes)),
    ),
  ).toEqual(hashes);
});
