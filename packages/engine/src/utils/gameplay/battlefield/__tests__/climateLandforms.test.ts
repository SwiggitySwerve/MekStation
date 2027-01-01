/**
 * The landforms on worlds unlike the trial sites: dried streams, hills where
 * nothing grows, varied rises and frozen water beside the start rows.
 */
import type {
  ISiteProfile,
  Landform,
  SiteClimate,
  SiteWater,
} from '@/types/battlefield/SiteProfile';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { startRowOf } from '@/utils/gameplay/deployRows';
import { identitySeed } from '@/utils/gameplay/identitySeed';
import { calculateLOS } from '@/utils/gameplay/lineOfSight';

import { boardOf, coordOf, hexGap } from '../board';
import { CLIMATE_TABLE } from '../climateTable';
import { crossingGround } from '../crossing';
import {
  type IBattlefieldDraft,
  DRY,
  isStart,
  newDraft,
  parts,
} from '../draft';
import { generateBattlefield } from '../generate';
import { makeGround } from '../ground';
import { plain } from '../shapes/plain';

const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);

/** °C and the share of trees of a middling site of each climate. */
const OF: Record<SiteClimate, readonly [number, number]> = {
  scorched: [70, 0],
  frozen: [-10, 0.03],
  cold: [-1, 0.2],
  desert: [25, 0.01],
  dry: [26, 0.06],
  tropical: [35, 0.35],
  wet: [12, 0.3],
  temperate: [15, 0.25],
  airless: [10, 0],
  toxic: [40, 0],
  volcanic: [30, 0.03],
};

function siteOf(
  climate: SiteClimate,
  landform: Landform,
  water: SiteWater = 'none',
): ISiteProfile {
  const [celsius, vegetation] = OF[climate];
  return {
    version: 1,
    climate,
    latitude: 'temperate',
    celsius,
    landform,
    water,
    relief: landform === 'plain' ? 0.12 : landform === 'hills' ? 0.42 : 0.6,
    moisture: 0.4,
    plants: vegetation ? CLIMATE_TABLE[climate].plants : 'none',
    vegetation,
    groundCover: CLIMATE_TABLE[climate].ground,
    settlement: 'none',
    style: 'open',
    airless: climate === 'airless',
    sources: {},
  };
}

const groundsOf = (site: ISiteProfile, radius: number): IBattlefieldDraft[] =>
  SEEDS.map((seed) =>
    makeGround(site, hexagonOf(radius), new SeededRandom(seed)),
  );

const share = <T>(of: readonly T[], is: (one: T) => boolean): number =>
  of.filter(is).length / of.length;

const mean = (values: readonly number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

const within = (value: number, low: number, high: number) => {
  expect(value).toBeGreaterThanOrEqual(low);
  expect(value).toBeLessThanOrEqual(high);
};

const hexesWhere = (
  d: IBattlefieldDraft,
  is: (i: number) => boolean,
): number[] =>
  Array.from({ length: d.board.count }, (_, i) => i).filter((i) => is(i));

describe('the dried stream of a plain', () => {
  it.each([
    'airless',
    'frozen',
    'cold',
    'temperate',
    'wet',
    'tropical',
  ] as const)('does not lie on a %s plain', (climate) => {
    for (const d of groundsOf(siteOf(climate, 'plain'), 12))
      expect(d.bed.includes(1)).toBe(false);
  });

  // The shape alone, before the site's own scattered rough is laid.
  it('gives way to a rise or a field of rough on an airless plain', () => {
    for (const seed of SEEDS) {
      const d = newDraft(
        siteOf('airless', 'plain'),
        hexagonOf(12),
        new SeededRandom(seed),
      );
      plain(d);
      const rough = d.ground.filter((g) => g === TerrainType.Rough).length;
      expect(d.limit.includes(2) || rough >= d.board.count * 0.04).toBe(true);
    }
  });

  describe.each(['desert', 'dry'] as const)('on a %s plain', (climate) => {
    const beds = () =>
      groundsOf(siteOf(climate, 'plain'), 12).filter((d) => d.bed.includes(1));
    const bedBeside = (d: IBattlefieldDraft, i: number) =>
      d.board.near[i]!.filter((n) => d.bed[n]).length;

    it('lies on some', () => {
      within(beds().length / SEEDS.length, 0.15, 0.6);
    });

    it('is one to three hexes wide, and not all one width', () => {
      // A hex of a line one wide has two neighbours on it, a hex of a broad
      // part four and more.
      const broad = (d: IBattlefieldDraft) =>
        hexesWhere(d, (i) => d.bed[i] === 1 && bedBeside(d, i) >= 4).length;
      const thin = (d: IBattlefieldDraft) =>
        hexesWhere(d, (i) => d.bed[i] === 1 && bedBeside(d, i) <= 2).length;
      expect(share(beds(), (d) => broad(d) >= 2)).toBeGreaterThanOrEqual(0.8);
      expect(share(beds(), (d) => thin(d) >= 3)).toBeGreaterThanOrEqual(0.8);
    });

    it('fades out at its ends', () => {
      expect(
        share(beds(), (d) => parts(d.board, (i) => d.bed[i] === 1).length >= 3),
      ).toBeGreaterThanOrEqual(0.8);
    });

    it('has rough along it', () => {
      const banks = beds().map((d) => {
        const bank = hexesWhere(
          d,
          (i) => !d.bed[i] && bedBeside(d, i) > 0 && !isStart(d.board, i),
        );
        return share(bank, (i) => d.ground[i] === TerrainType.Rough);
      });
      within(mean(banks), 0.45, 0.75);
    });
  });
});

/** The share of the pairs of start hexes of the two sides that see each other. */
function seen(site: ISiteProfile, radius: 12 | 17): number[] {
  const board = boardOf(hexagonOf(radius));
  const [north, south] = [-1, 1].map((side) =>
    Array.from({ length: board.count }, (_, i) => i).filter((i) =>
      isStart(board, i, side),
    ),
  );
  return SEEDS.slice(0, 24).map((seed) => {
    const result = generateBattlefield({ site, seed, radius });
    if (!result.ok) throw new Error(`No map for seed ${seed}`);
    const { grid } = crossingGround(
      result.battlefield.hexes,
      hexagonOf(radius),
    );
    let clear = 0;
    for (const i of north!)
      for (const j of south!)
        if (calculateLOS(coordOf(board, i), coordOf(board, j), grid).hasLOS)
          clear++;
    return clear / (north!.length * south!.length);
  });
}

describe.each(['airless', 'desert'] as const)('%s hills', (climate) => {
  it.each([12, 17] as const)(
    'cut the sight between the sides on most maps, radius %i',
    (radius) => {
      const values = seen(siteOf(climate, 'hills'), radius);
      const sorted = values.toSorted((x, y) => x - y);
      expect(sorted[12]).toBeLessThanOrEqual(0.7);
      // Some maps stay open.
      within(
        share(values, (v) => v > 0.8),
        0.04,
        0.45,
      );
    },
  );
});

describe('the rise of a bare plain', () => {
  const R = 12;
  /** The hexes of the rise: two levels above a neighbour. */
  const rises = () =>
    groundsOf(siteOf('airless', 'plain'), R)
      .map((d) => ({
        d,
        on: new Set(
          hexesWhere(d, (i) =>
            d.board.near[i]!.some((n) => d.level[i]! - d.level[n]! === 2),
          ),
        ),
      }))
      .filter(({ on }) => on.size >= 5);
  /** The widest and narrowest the rise is across a fitted straight line. */
  const bend = (d: IBattlefieldDraft, on: ReadonlySet<number>): number => {
    const at = Array.from(on, (i) => [d.board.u[i]!, d.board.v[i]!] as const);
    const mu = mean(at.map(([u]) => u));
    const mv = mean(at.map(([, v]) => v));
    const flank = at.map(([u, v]) => [u - mu, v - mv] as const);
    // The least spread across any of the straight lines through the middle.
    return Math.min(
      ...[
        [1, 0],
        [0.966, 0.259],
        [0.866, 0.5],
        [0.966, -0.259],
        [0.866, -0.5],
      ].map(([du, dv]) =>
        Math.max(...flank.map(([u, v]) => Math.abs(v * du! - u * dv!))),
      ),
    );
  };

  it('is short on some plains and long on others', () => {
    const sizes = rises().map(({ on }) => on.size);
    expect(share(sizes, (n) => n <= R)).toBeGreaterThanOrEqual(0.15);
    expect(share(sizes, (n) => n >= R * 1.6)).toBeGreaterThanOrEqual(0.15);
  });

  it('is bent on some and straight on others', () => {
    within(
      share(rises(), ({ d, on }) => bend(d, on) >= 2.5),
      0.15,
      0.75,
    );
  });

  it('is broader in places on some', () => {
    // A rise hex with three rise neighbours is in a part two or three wide.
    const broad = ({ d, on }: { d: IBattlefieldDraft; on: Set<number> }) =>
      Array.from(on).filter(
        (i) => d.board.near[i]!.filter((n) => on.has(n)).length >= 3,
      ).length >= 3;
    within(share(rises(), broad), 0.2, 0.8);
  });

  it('lies in two pieces apart on some', () => {
    // A break of five hexes or more: more than a gap or two in one line leaves.
    const apart = ({ d, on }: { d: IBattlefieldDraft; on: Set<number> }) => {
      const pieces = parts(d.board, (i) => on.has(i));
      const near = [pieces[0]!];
      for (const one of near)
        for (const other of pieces)
          if (
            !near.includes(other) &&
            one.some((i) => other.some((j) => hexGap(d.board, i, j) <= 4))
          )
            near.push(other);
      return near.length < pieces.length;
    };
    within(share(rises(), apart), 0.25, 0.8);
  });

  it('keeps off the start rows', () => {
    for (const { d, on } of rises())
      for (const i of on)
        expect(Math.abs(d.board.r[i]!)).toBeLessThan(
          startRowOf('player', hexagonOf(R)) - 1,
        );
  });
});

/** Whether a hex of a finished map is water under ice. */
const icedAt = (
  result: ReturnType<typeof generateBattlefield>,
  i: number,
): boolean =>
  result.ok &&
  [TerrainType.Water, TerrainType.Ice].every((type) =>
    result.battlefield.hexes[i]!.features.some((f) => f.type === type),
  );

describe.each(['plain', 'hills'] as const)(
  'a frozen lake on a %s, radius 17',
  (landform) => {
    const site = siteOf('frozen', landform, 'frozen_lake');
    const board = boardOf(hexagonOf(17));
    const middle = [-1, 1].map((side) =>
      Array.from({ length: board.count }, (_, i) => i)
        .filter((i) => isStart(board, i, side))
        .toSorted((x, y) => Math.abs(board.u[x]!) - Math.abs(board.u[y]!))
        .slice(0, 13),
    );
    const results = () =>
      SEEDS.map((seed) => generateBattlefield({ site, seed, radius: 17 }));

    it('seldom ices one side more than the other, in few tries', () => {
      const made = results();
      expect(made.every((result) => result.ok)).toBe(true);
      const uneven = made.filter((result) => {
        const [a, b] = middle.map(
          (row) => row.filter((i) => icedAt(result, i)).length,
        );
        return Math.abs(a! - b!) >= 3;
      });
      expect(uneven.length / SEEDS.length).toBeLessThanOrEqual(0.05);
      expect(
        mean(made.map((r) => (r.ok ? r.battlefield.tries : 8))),
      ).toBeLessThan(2);
    });

    // A shore that runs along a start row for a dozen hexes looks ruled.
    it('has no straight shore along the start rows', () => {
      const row = startRowOf('player', hexagonOf(17));
      const ruled = groundsOf(site, 17).filter((d) =>
        [-1, 1].some((side) => {
          let run = 0;
          return hexesWhere(d, (i) => d.board.r[i] === side * (row - 1))
            .toSorted((x, y) => d.board.u[x]! - d.board.u[y]!)
            .some((i) => {
              run = d.depth[i] === DRY ? 0 : run + 1;
              return run >= 12;
            });
        }),
      );
      expect(ruled.length / SEEDS.length).toBeLessThanOrEqual(0.1);
    });

    // It is placed, not cut down.
    it('is as large as an open one', () => {
      const wet = (of: ISiteProfile) =>
        mean(
          groundsOf(of, 17).map(
            (d) => hexesWhere(d, (i) => d.depth[i] !== DRY).length,
          ),
        );
      expect(wet(site)).toBeGreaterThanOrEqual(
        wet({ ...site, water: 'lake' }) * 0.9,
      );
    });
  },
);

describe('a frozen river in a valley', () => {
  it.each([12, 17] as const)(
    'seldom puts a start hex on ice, radius %i',
    (radius) => {
      const site = siteOf('frozen', 'valley', 'frozen_river');
      const board = boardOf(hexagonOf(radius));
      const rows = Array.from({ length: board.count }, (_, i) => i).filter(
        (i) => isStart(board, i),
      );
      const on = SEEDS.filter((seed) => {
        const result = generateBattlefield({ site, seed, radius });
        return rows.some((i) => icedAt(result, i));
      });
      expect(on.length / SEEDS.length).toBeLessThanOrEqual(0.05);
    },
  );
});

// Hashes of the maps as they were: no ridge and no ruled place for open water.
describe('bare ground with open water', () => {
  it.each([
    ['hills', 'lake', [1518663416, 2964821023, 4285682505]],
    ['hills', 'river', [3825625494, 644412450, 2977590280]],
    ['plain', 'lake', [3405241987, 633436471, 704198793]],
  ] as const)('is as it was: %s, %s', (landform, water, hashes) => {
    expect(
      [1, 2, 3].map((seed) => {
        const result = generateBattlefield({
          site: siteOf('toxic', landform, water),
          seed,
          radius: 12,
        });
        return identitySeed(
          JSON.stringify(result.ok ? result.battlefield.hexes : result.faults),
        );
      }),
    ).toEqual(hashes);
  });
});
