/** Field works on generated maps: where they lie, what they shelter, what they leave alone. */
import type { IBattlefield, MapSide } from '@/types/battlefield/Battlefield';
import type { ISiteProfile, Landform } from '@/types/battlefield/SiteProfile';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { isBunker } from '@/types/gameplay/Bunker';
import { type IHexTerrain, TerrainType } from '@/types/gameplay/TerrainTypes';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { convoyDeployRow } from '@/utils/gameplay/convoy/convoy';
import { hexDistance } from '@/utils/gameplay/hexMath';
import { hiddenDeployRow } from '@/utils/gameplay/hiddenDeployRow';
import { identitySeed } from '@/utils/gameplay/identitySeed';
import { calculateLOS } from '@/utils/gameplay/lineOfSight';
import {
  RECTANGLE_SIZES,
  SUPPORTED_MAP_RADII,
} from '@/utils/gameplay/mapRadii';
import { createGridFromHexTerrain } from '@/utils/gameplay/sessionTerrain';
import { getTargetCoverInfo } from '@/utils/gameplay/terrainCover';

import { boardOf, coordOf } from '../board';
import { startRowsOf } from '../crossing';
import { type IBattlefieldDraft, DRY, hexesOf, range } from '../draft';
import { figureWarnings } from '../figures';
import { GENERATOR_VERSION, generateBattlefield } from '../generate';
import { makeGround } from '../ground';
import { guaranteeFaults } from '../guarantees';
import { joinRows, openLanes } from '../lanes';
import { mixSeed } from '../mixSeed';
import { worksRefusal } from '../pairs';
import { readRecipe, recipeText } from '../recipe';
import { newWork } from '../settlement/site';
import { layWorks } from '../works';
import { findLine, frontOf, mayBuild } from '../worksLine';
import { TRIAL_SITES } from './trialSites';

type HexagonRadius = (typeof SUPPORTED_MAP_RADII)[number];

const bare = (landform: Landform) =>
  ({ landform, settlement: 'none' }) as const;
const SITES = Object.entries(TRIAL_SITES)
  .filter(
    ([landform]) => !worksRefusal(bare(landform as Landform), hexagonOf(8)),
  )
  .flatMap(([landform, waters]) =>
    Object.entries(waters).map(
      ([water, site]) => [`${landform} ${water}`, site] as const,
    ),
  );
const ramparts = (holder: MapSide) => ({ kind: 'ramparts', holder }) as const;

const make = (
  site: ISiteProfile,
  seed: number,
  radius: HexagonRadius,
  holder?: MapSide,
): IBattlefield => {
  const result = generateBattlefield({
    site,
    seed,
    radius,
    ...(holder && { works: ramparts(holder) }),
  });
  if (!result.ok)
    throw new Error(`seed ${seed}: ${JSON.stringify(result.faults)}`);
  return result.battlefield;
};

const isRampart = ({ features }: IHexTerrain) =>
  features.some(({ type }) => type === TerrainType.Rampart);
/** The ramparts of a finished map, as its ground names them. */
const rampartsIn = (hexes: readonly IHexTerrain[]) =>
  hexes.filter(isRampart).map(({ coordinate }) => coordinate);

/** Hexes held by the line, ramparts at most, gaps at least and bunkers, by radius. */
const AMOUNTS = {
  5: { held: 4, ramparts: 1, gaps: 1, bunkers: 1 },
  8: { held: 7, ramparts: 2, gaps: 2, bunkers: 2 },
  12: { held: 11, ramparts: 3, gaps: 2, bunkers: 3 },
  17: { held: 15, ramparts: 4, gaps: 2, bunkers: 4 },
} as const;

/** The connected pieces of these hexes. */
const piecesOf = (
  hexes: readonly number[],
  { near }: IBattlefieldDraft['board'],
): readonly (readonly number[])[] => {
  const left = new Set(hexes);
  return hexes.flatMap((first) => {
    if (!left.has(first)) return [];
    const piece = new Set([first]);
    for (const i of piece)
      for (const n of near[i]!) if (left.has(n)) piece.add(n);
    piece.forEach((i) => left.delete(i));
    return [Array.from(piece)];
  });
};

/** The draft of a try as it is when the works are laid, and those works. */
const laid = (
  site: ISiteProfile,
  seed: number,
  radius: HexagonRadius,
  holder: MapSide,
  k = 0,
) => {
  const draft = makeGround(
    site,
    hexagonOf(radius),
    new SeededRandom(mixSeed(seed, k)),
  );
  openLanes(draft);
  joinRows(draft);
  const level = Int16Array.from(draft.level);
  const woods = Uint8Array.from(draft.woods);
  const works = layWorks(
    newWork(draft, new SeededRandom(0)),
    ramparts(holder),
    new SeededRandom(mixSeed(mixSeed(seed, k), 0x3a7)),
  );
  return { draft, level, woods, works };
};

const sideOf = (seed: number): MapSide => (seed % 2 ? 'south' : 'north');
const isWet = (draft: IBattlefieldDraft, i: number) =>
  draft.depth[i] !== DRY || draft.ice[i] === 1;

describe.each(SITES)('ramparts on %s', (_, site) => {
  it.each(SUPPORTED_MAP_RADII)(
    'keeps every guarantee and lies before its holder, radius %i',
    (radius) => {
      if (worksRefusal(site, hexagonOf(radius))) return;
      const { ramparts: most, gaps, bunkers } = AMOUNTS[radius];
      const { north, south } = boardOf(hexagonOf(radius)).rows;
      const seeds = radius > 8 ? 12 : 40;
      for (let seed = 1; seed <= seeds; seed++) {
        const holder = sideOf(seed);
        const { works, worksDropped, hexes } = make(site, seed, radius, holder);
        const at = `${seed} ${holder}`;
        if (worksDropped) continue;
        expect({
          at,
          faults: guaranteeFaults(hexes, hexagonOf(radius)),
        }).toEqual({
          at,
          faults: [],
        });
        // In front of the start row and on this side of the middle.
        for (const { r } of [...rampartsIn(hexes), ...works!.gaps])
          expect({
            at,
            r,
            fits: holder === 'south' ? r > 0 && r < south : r < 0 && r > north,
          }).toMatchObject({ fits: true });
        expect(works!.bunkers).toHaveLength(bunkers);
        expect(works!.gaps.length).toBeGreaterThanOrEqual(gaps);
        const board = boardOf(hexagonOf(radius));
        const pieces = piecesOf(
          rampartsIn(hexes).map(({ q, r }) => board.at(q, r)),
          board,
        ).map(({ length }) => length);
        expect(pieces.length).toBeGreaterThanOrEqual(1);
        expect(pieces.length).toBeLessThanOrEqual(most);
        expect({
          at,
          wrong: pieces.filter((size) => size < 2 || size > 4),
        }).toEqual({ at, wrong: [] });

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
        const built = new Set([...works.ramparts, ...works.bunkers]);
        for (const i of built) {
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
          if (works.ramparts.includes(i)) {
            // Every hex of a rampart: a level up, a step of one at most all round.
            expect(draft.level[i]! - level[i]!).toBe(1);
            for (const n of board.near[i]!)
              expect(
                Math.abs(draft.level[i]! - draft.level[n]!),
              ).toBeLessThanOrEqual(1);
            continue;
          }
          expect(draft.level[i]).toBe(level[i]);
          if (!built.has(i)) expect(draft.woods[i]).toBe(woods[i]);
        }
      }
  });

  it("stand where they are needed, with room for a 'Mech behind", () => {
    for (const radius of [5, 8, 12, 17] as const)
      for (let seed = 1; seed <= (radius > 12 ? 8 : 20); seed++) {
        const holder = sideOf(seed);
        const { draft, level, works } = laid(site, seed, radius, holder);
        if (!works) continue;
        const { board } = draft;
        const s = ahead[holder];
        const beside = (i: number, steps: readonly (readonly number[])[]) =>
          steps
            .map(([q, r]) => board.at(board.q[i]! + q!, board.r[i]! + r!))
            .filter((j) => j >= 0);
        const back = (i: number) =>
          beside(i, [
            [0, -s],
            [s, -s],
          ]);
        const fore = (i: number, rows: number) =>
          beside(
            i,
            range(rows + 1).map((k) => [-s * k, s * rows]),
          );
        const ways = new Set(draft.lanes.flat());
        const grid = createGridFromHexTerrain(radius, hexesOf(draft));
        const pieces = piecesOf(works.ramparts, board);
        for (const piece of pieces) {
          const at = `${seed} ${piece.join()}`;
          // It faces the enemy, with one step back at most, and none in two hexes.
          const rows = piece.map((i) => board.r[i]!);
          expect({
            at,
            rows:
              Math.max(...rows) - Math.min(...rows) <=
              (piece.length > 2 ? 1 : 0),
            edge: piece.filter((i) => board.onEdge[i]),
          }).toEqual({ at, rows: true, edge: [] });
          // Never one long wall, by a gap or elsewhere.
          const others = works.ramparts.filter((i) => !piece.includes(i));
          expect({
            at,
            close: others.filter((j) =>
              piece.some(
                (i) => hexDistance(coordOf(board, i), coordOf(board, j)) < 4,
              ),
            ),
          }).toEqual({ at, close: [] });
          // The ground does not do the work already: nothing lower behind, as on
          // a crest, and nothing higher in front.
          for (const i of piece) {
            expect({
              at,
              lower: back(i).filter((j) => level[j]! < level[i]!),
              higher: fore(i, 1).filter((j) => level[j]! > level[i]!),
            }).toEqual({ at, lower: [], higher: [] });
            expect(back(i).some((j) => draft.level[j] === level[i])).toBe(true);
          }
          // No bunker stands right before it. One on the line, where that bends
          // to the front at an end of the rampart, touches one hex of it only.
          const faced = piece.flatMap((i) => fore(i, 1));
          expect({
            at,
            shut: works.bunkers.filter(
              (b) => faced.filter((i) => i === b).length > 1,
            ),
          }).toEqual({ at, shut: [] });
          const sees = (i: number) => {
            const seen = [3, 5, 7, 9]
              .flatMap((rows) => fore(i, rows))
              .map(
                (j) =>
                  calculateLOS(coordOf(board, i), coordOf(board, j), grid)
                    .hasLOS,
              );
            return seen.filter(Boolean).length / seen.length;
          };
          const room = piece
            .flatMap(back)
            .filter(
              (i) =>
                !piece.includes(i) && !isWet(draft, i) && !draft.built.has(i),
            );
          expect({
            at,
            view: Math.max(0, ...room.map(sees)) > 0.3,
          }).toEqual({ at, view: true });
          const gate = piece.some((i) =>
            board.near[i]!.some(
              (n) => ways.has(n) || board.near[n]!.some((far) => ways.has(far)),
            ),
          );
          const ford = piece.some((i) =>
            range(7).some((k) =>
              fore(i, k + 1).some((j) => draft.fords.has(j)),
            ),
          );
          const low = range(board.count).some(
            (j) =>
              level[j]! > level[piece[0]!]! &&
              piece.some(
                (i) => hexDistance(coordOf(board, i), coordOf(board, j)) <= 3,
              ),
          );
          expect({ at, why: gate || ford || low }).toEqual({ at, why: true });
        }
      }
  });
});

// Hidden forces and convoys start near the edge, where the rows are shorter.
it.each(
  ([12, 17] as const).flatMap((radius) =>
    SITES.map(([name, site]) => [name, radius, site] as const),
  ),
)('fits before start rows near the edge: %s, radius %i', (_, radius, site) => {
  const hidden = {
    rows: startRowsOf(hexagonOf(radius), hiddenDeployRow(radius)),
  };
  const row = convoyDeployRow({ kind: 'convoy', attacker: 'player' }, radius);
  const convoy = {
    rows: startRowsOf(hexagonOf(radius), row),
    convoy: 'player',
  } as const;
  const dropped = [hidden, convoy].flatMap((needs) =>
    (['north', 'south'] as const).flatMap((holder) =>
      [1, 2].flatMap((seed) => {
        const result = generateBattlefield(
          { site, seed, radius, works: ramparts(holder) },
          needs,
        );
        if (!result.ok) throw new Error(JSON.stringify(result.faults));
        const { works, hexes } = result.battlefield;
        expect(guaranteeFaults(hexes, hexagonOf(radius), needs.rows)).toEqual(
          [],
        );
        const start = needs.rows[holder];
        for (const { r } of rampartsIn(hexes))
          expect(r * start > 0 && Math.abs(r) < Math.abs(start)).toBe(true);
        return works ? [] : [`${needs.rows.south} ${holder} ${seed}`];
      }),
    ),
  );
  expect(dropped).toEqual([]);
});

it('builds nothing on an island', () => {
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
      for (const i of [...(works?.ramparts ?? []), ...(works?.bunkers ?? [])])
        expect({ seed, i, reached: reached.has(i) }).toMatchObject({
          reached: true,
        });
    }
  expect(islands).toBeGreaterThan(20);
});

/** The line on the ground of a first try, before anything is built on it. */
const lineOn = (site: ISiteProfile, seed: number, radius: HexagonRadius) => {
  const draft = makeGround(
    site,
    hexagonOf(radius),
    new SeededRandom(mixSeed(seed, 0)),
  );
  openLanes(draft);
  joinRows(draft);
  const front = frontOf(newWork(draft, new SeededRandom(0)), sideOf(seed));
  const line = findLine(
    front,
    new SeededRandom(mixSeed(mixSeed(seed, 0), 0x3a7)),
    AMOUNTS[radius],
  );
  return { draft, front, line };
};

it('leaves no small piece of the line beyond water or swamp', () => {
  let cut = 0;
  for (const [name, site] of SITES)
    for (const radius of [8, 12, 17] as const)
      for (let seed = 1; seed <= (radius > 12 ? 8 : 20); seed++) {
        const { draft, front, line } = lineOn(site, seed, radius);
        if (!line) continue;
        const pieces = piecesOf(
          line.way.filter((i) => mayBuild(front, i) || front.kept.has(i)),
          draft.board,
        )
          .filter((piece) => piece.some((i) => !line.gaps.includes(i)))
          .map(({ length }) => length);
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
    if (!works) continue;
    const lanes = new Set(draft.lanes.flat());
    crossings += works.gaps.filter((i) => lanes.has(i)).length;
    for (const i of works.gaps)
      expect(
        draft.built.has(i) ||
          works.ramparts.includes(i) ||
          draft.depth[i] !== DRY,
      ).toBe(false);
  }
  expect(crossings).toBeGreaterThan(40);
});

// A change to the works must never be able to move a river, and the other way
// round: they are laid with a stream of their own.
it('draws the works from their own stream', () => {
  for (const [, site] of SITES)
    for (let seed = 1; seed <= 5; seed++) {
      const map = make(site, seed, 8, 'south');
      const { works, tries, worksDropped } = map;
      if (worksDropped) continue;
      // The try that was kept need not be the last one.
      const own = range(tries).map((k) => {
        const { draft, works: byItself } = laid(site, seed, 8, 'south', k);
        const at = (hexes: readonly number[]) =>
          hexes.map((i) => coordOf(draft.board, i));
        return (
          byItself && {
            // In the order of the map, where the hexes name them.
            ramparts: at(byItself.ramparts.toSorted((a, b) => a - b)),
            bunkers: at(byItself.bunkers),
            gaps: at(byItself.gaps),
          }
        );
      });
      expect(own).toContainEqual({
        ramparts: rampartsIn(map.hexes),
        ...works,
      });
    }
});

const ahead = { north: 1, south: -1 } as const;

/**
 * Standing 'Mechs directly behind the ramparts, shot at from 3 to 9 hexes ahead:
 * the share of shots that find them in partial cover on the map asked.
 */
function sheltered(
  hexes: readonly IHexTerrain[],
  radius: HexagonRadius,
  holder: MapSide,
  banks: readonly { q: number; r: number }[],
): number {
  const grid = createGridFromHexTerrain(radius, hexes);
  const on = new Set(banks.map(({ q, r }) => `${q},${r}`));
  const s = ahead[holder];
  const behind = new Map(
    banks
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

/** Averages over 40 seeds at radius 12, the holder changing sides. */
const measured = (site: ISiteProfile) => {
  let [with_, without, seen, watchedBanks, rows, number, maps] = Array(7).fill(
    0,
  ) as number[] as [number, number, number, number, number, number, number];
  for (let seed = 1; seed <= 40; seed++) {
    const holder = sideOf(seed);
    const { draft, level, works } = laid(site, seed, 12, holder);
    if (!works) continue;
    maps++;
    const { board } = draft;
    const hexes = hexesOf(draft);
    const banks = works.ramparts.map((i) => coordOf(board, i));
    number += piecesOf(works.ramparts, board).length;
    with_ += sheltered(hexes, 12, holder, banks);
    // The same ground without the banks; the trees stay off them.
    const bare = hexes.map((hex, i) => ({
      ...hex,
      elevation: level[i]!,
      features: works.bunkers.includes(i)
        ? [{ type: TerrainType.Clear, level: 0 }]
        : hex.features,
    }));
    without += sheltered(bare, 12, holder, banks);
    const all = [...works.ramparts, ...works.bunkers, ...works.gaps];
    rows += new Set(all.map((i) => board.r[i])).size;
    const grid = createGridFromHexTerrain(12, hexes);
    const s = ahead[holder];
    const ground = new Set<number>();
    const watched = new Set<number>();
    for (const b of works.bunkers)
      for (const i of range(board.count)) {
        const rowsOut = (board.r[i]! - board.r[b]!) * s;
        const [from, to] = [coordOf(board, b), coordOf(board, i)];
        if (hexDistance(from, to) > 9) continue;
        if (rowsOut >= 1) ground.add(i);
        // Troops stand on the floor of a bunker.
        if (calculateLOS(from, to, grid, draft.level[b]).hasLOS) watched.add(i);
      }
    seen +=
      Array.from(ground).filter((i) => watched.has(i)).length / ground.size;
    // The hex before each hex of a bank, where somebody would storm it.
    const before = works.ramparts
      .map((i) => board.at(board.q[i]!, board.r[i]! + s))
      .filter((i) => i >= 0);
    watchedBanks += before.filter((i) => watched.has(i)).length / before.length;
  }
  return {
    maps,
    gain: (with_ - without) / maps,
    bare: without / maps,
    seen: seen / maps,
    banks: watchedBanks / maps,
    rows: rows / maps,
    number: number / maps,
  };
};

/**
 * Limits from seeds 1 to 400 in ten lots of 40, a little under the worst lot.
 * `gain`: how much more often a shot finds partial cover than without the bank;
 * the averages are 0.68, 0.69, 0.65, 0.61, 0.62, 0.55 and 0.56, the worst lots
 * 0.63, 0.66, 0.59, 0.54, 0.56, 0.47 and 0.49. Without it, it is 0.02 at most.
 * `seen`: the share of the ground ahead that the bunkers watch; the worst lots
 * are 0.83, 0.90, 0.83, 0.83, 0.85, 0.77 and 0.81. `number`: ramparts on a map,
 * at worst 1.9, 1.8, 1.7, 1.5, 1.1, 1.2 and 1.2: fewer where the ground shelters
 * by itself. `maps`: first tries with room, at worst 33, 36, 32, 35, 25, 24 and
 * 22 of 40. Bunkers watch 0.92 of the ground right before the ramparts, and the
 * works keep to 2.3 rows or more, in every lot.
 */
const LEAST: Record<
  string,
  { gain: number; seen: number; number: number; maps: number }
> = {
  'plain none': { gain: 0.61, seen: 0.81, number: 1.85, maps: 31 },
  'plain river': { gain: 0.64, seen: 0.88, number: 1.75, maps: 34 },
  'plain lake': { gain: 0.57, seen: 0.81, number: 1.65, maps: 30 },
  'hills none': { gain: 0.52, seen: 0.81, number: 1.4, maps: 33 },
  'hills river': { gain: 0.54, seen: 0.83, number: 1.03, maps: 23 },
  'hills lake': { gain: 0.45, seen: 0.75, number: 1.17, maps: 22 },
  'valley river': { gain: 0.47, seen: 0.79, number: 1.13, maps: 20 },
};
it.each(SITES)('shelters, watches and bends on %s', (name, site) => {
  const { maps, gain, bare, seen, banks, rows, number } = measured(site);
  const least = LEAST[name]!;
  expect(maps).toBeGreaterThanOrEqual(least.maps);
  expect(gain).toBeGreaterThan(least.gain);
  expect(bare).toBeLessThan(0.04);
  expect(seen).toBeGreaterThan(least.seen);
  expect(banks).toBeGreaterThan(0.92);
  expect(rows).toBeGreaterThan(2.2);
  expect(number).toBeGreaterThan(least.number);
});

it('has more ramparts on a larger plain', () => {
  const average = (radius: HexagonRadius) => {
    const numbers = range(20).flatMap((k) => {
      const { draft, works } = laid(SITES[0]![1], k + 1, radius, sideOf(k));
      return works ? [piecesOf(works.ramparts, draft.board).length] : [];
    });
    return numbers.reduce((sum, n) => sum + n, 0) / numbers.length;
  };
  expect(average(5)).toBe(1);
  const [small, medium, large] = [average(8), average(12), average(17)];
  expect(small).toBeGreaterThan(1);
  expect(small).toBeLessThan(1.9);
  expect(medium).toBeGreaterThan(1.8);
  expect(large).toBeGreaterThan(2.4);
});

describe('the recipe', () => {
  const recipe = {
    site: SITES[0]![1],
    seed: 3,
    radius: 8,
    generatorVersion: GENERATOR_VERSION,
  } as const;

  it('carries the works, and says nothing when there are none', () => {
    const asked = { ...recipe, works: ramparts('south') };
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
      { kind: 'ramparts', holder: 'east' },
      { kind: 'ramparts' },
    ])
      expect(
        readRecipe(recipeText({ ...recipe, works } as never)),
      ).toHaveProperty('error');
  });

  it.each([
    ['hills', 'none', 5, 'Ramparts on hills need'],
    ['hills', 'lake', 5, 'Ramparts on hills need'],
    ['valley', 'river', 5, 'Ramparts in a valley need'],
    ['canyon', 'river', 12, 'Ramparts cannot be laid in a canyon yet.'],
    ['mountains', 'none', 12, 'Ramparts cannot be laid in mountains yet.'],
  ] as const)(
    'are refused alike everywhere: %s, %s, radius %i',
    (landform, water, radius, start) => {
      const text = start.endsWith('.')
        ? start
        : `${start} a map of radius 8 or more.`;
      const site = {
        ...(TRIAL_SITES[landform]![water] ?? SITES[0]![1]),
        landform,
        water,
      };
      const asked = { site, seed: 1, radius, works: ramparts('south') };
      expect(worksRefusal(bare(landform), hexagonOf(radius))).toBe(text);
      expect(generateBattlefield(asked)).toMatchObject({
        ok: false,
        faults: [{ guarantee: 'board_format', text }],
      });
      expect(
        readRecipe(
          recipeText({ ...asked, generatorVersion: GENERATOR_VERSION }),
        ),
      ).toEqual({ error: text });
      // The same map without them can be made.
      expect(
        generateBattlefield({ ...asked, works: undefined }),
      ).toHaveProperty('ok', true);
    },
  );

  it('are refused on a long map, which can be made without them', () => {
    const text = 'A long or wide map cannot have ramparts yet.';
    const site = TRIAL_SITES.valley!.river!;
    const long = { site, seed: 1, ...RECTANGLE_SIZES.long };
    const asked = { ...long, works: ramparts('south') };
    expect(worksRefusal(bare('valley'), RECTANGLE_SIZES.long)).toBe(text);
    expect(generateBattlefield(asked)).toMatchObject({
      ok: false,
      faults: [{ guarantee: 'board_format', text }],
    });
    expect(
      readRecipe(recipeText({ ...asked, generatorVersion: GENERATOR_VERSION })),
    ).toEqual({ error: text });
    expect(generateBattlefield(long)).toHaveProperty('ok', true);
  });

  it('are laid on plains of every size, on larger hills and valleys', () => {
    for (const radius of SUPPORTED_MAP_RADII) {
      expect(worksRefusal(bare('plain'), hexagonOf(radius))).toBeUndefined();
      for (const landform of ['hills', 'valley'] as const)
        expect(
          worksRefusal(bare(landform), hexagonOf(radius)) === undefined,
        ).toBe(radius >= 8);
    }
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

// The second pair is the same map with clear ground in place of each rampart:
// the mark is all that a rampart adds beside its level.
it.each([
  ['plain none', [1973477816, 2695217075], [1733485005, 3835078649]],
  ['hills none', [3012667194, 769375473], [2664946294, 1006254127]],
  ['valley river', [3226588863, 1888514315], [1699043271, 3274298677]],
])('lays the pinned ramparts on %s', (name, marked, unmarked) => {
  const site = SITES.find(([known]) => known === name)![1];
  const maps = [1, 2].map((seed) => make(site, seed, 12, 'south').hexes);
  const hash = (hexes: readonly IHexTerrain[]) =>
    identitySeed(JSON.stringify(hexes));
  for (const hex of maps.flat().filter(isRampart))
    expect(hex.features).toEqual([{ type: TerrainType.Rampart, level: 1 }]);
  expect(
    maps.map((hexes) =>
      hash(
        hexes.map((hex) =>
          isRampart(hex)
            ? { ...hex, features: [{ type: TerrainType.Clear, level: 0 }] }
            : hex,
        ),
      ),
    ),
  ).toEqual(unmarked);
  expect(maps.map(hash)).toEqual(marked);
});
