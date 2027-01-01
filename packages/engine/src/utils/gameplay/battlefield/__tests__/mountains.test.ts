/**
 * Mountains: one range between the two forces that a walking 'Mech crosses only
 * through its passes, and that looks like one.
 */
import type { BattlefieldRadius } from '@/types/battlefield/Battlefield';
import type { ISiteProfile, SiteWater } from '@/types/battlefield/SiteProfile';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { type IHexTerrain, TerrainType } from '@/types/gameplay/TerrainTypes';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { startRowOf } from '@/utils/gameplay/deployRows';
import { hiddenDeployRow } from '@/utils/gameplay/hiddenDeployRow';
import { identitySeed } from '@/utils/gameplay/identitySeed';
import { calculateLOS } from '@/utils/gameplay/lineOfSight';
import { createGridFromHexTerrain } from '@/utils/gameplay/sessionTerrain';

import { hexGap, spreadFrom } from '../board';
import { crossingGround, routesAcross, spread, startRowsOf } from '../crossing';
import {
  type IBattlefieldDraft,
  type IRidge,
  DRY,
  hexesOf,
  isStart,
  parts,
  range,
  wetHexes,
} from '../draft';
import { generateBattlefield } from '../generate';
import { GENERATOR_VERSION } from '../generatorVersion';
import { makeGround } from '../ground';
import { joinRows, openLanes } from '../lanes';
import { mixSeed } from '../mixSeed';
import { LEAST_RADIUS } from '../pairs';
import { readRecipe, recipeText } from '../recipe';
import { ridgeFaults } from '../shapes/mountains';
import { bankOf } from '../slopes';
import { TRIAL_SITES } from '../trialSites';
import { inFrontOfForces, straightRun } from '../water';

const WATERS: readonly SiteWater[] = ['none', 'river', 'lake'];
const RADII = [8, 12, 17] as const;
const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);

const siteOf = (water: SiteWater): ISiteProfile =>
  TRIAL_SITES.mountains![water]!;

const ground = (
  water: SiteWater,
  seed: number,
  radius: number,
): IBattlefieldDraft =>
  makeGround(siteOf(water), hexagonOf(radius), new SeededRandom(seed));

const madeGround = new Map<string, IBattlefieldDraft[]>();

/** The ground of seeds 1 to 40, without lanes. */
const groundsOf = (water: SiteWater, radius: number): IBattlefieldDraft[] => {
  const key = `${water} ${radius}`;
  const known =
    madeGround.get(key) ?? SEEDS.map((seed) => ground(water, seed, radius));
  madeGround.set(key, known);
  return known;
};

/** A finished map and the draft of the try that made it. */
interface IFinished {
  readonly draft: IBattlefieldDraft;
  readonly ridge: IRidge;
  readonly hexes: readonly IHexTerrain[];
}

/** The hexes with the lowest dry ground at level 0, as `generate.ts` returns them. */
const fromZero = (draft: IBattlefieldDraft): string => {
  const lowest = Math.min(
    ...range(draft.board.count)
      .filter((i) => draft.depth[i] === DRY)
      .map((i) => draft.level[i]!),
  );
  return JSON.stringify(
    hexesOf(draft).map((hex) => ({
      ...hex,
      elevation: hex.elevation - lowest,
    })),
  );
};

/**
 * The map `generateBattlefield` returns, with the draft behind it: the try
 * whose ground and lanes give the same hexes.
 */
function finished(
  water: SiteWater,
  seed: number,
  radius: BattlefieldRadius,
): IFinished {
  const site = siteOf(water);
  const result = generateBattlefield({ site, seed, radius });
  if (!result.ok) throw new Error(`No map for ${water} ${radius} seed ${seed}`);
  const { hexes } = result.battlefield;
  const wanted = JSON.stringify(hexes);
  for (let k = 0; k < 8; k++) {
    const random = new SeededRandom(mixSeed(seed, k));
    const draft = makeGround(site, hexagonOf(radius), random);
    openLanes(draft);
    joinRows(draft);
    if (fromZero(draft) === wanted)
      return { draft, ridge: draft.ridge!, hexes };
  }
  throw new Error(`No try gives the map ${water} ${radius} seed ${seed}`);
}

const madeFinished = new Map<string, IFinished[]>();

const finishedOf = (
  water: SiteWater,
  radius: BattlefieldRadius,
): IFinished[] => {
  const key = `${water} ${radius}`;
  const known =
    madeFinished.get(key) ?? SEEDS.map((seed) => finished(water, seed, radius));
  madeFinished.set(key, known);
  return known;
};

/** Whether a walking 'Mech, by the engine's own steps, gets from edge to edge. */
function walksAcross(
  radius: number,
  hexes: readonly IHexTerrain[],
  shut: ReadonlySet<number>,
): boolean {
  const { board, moves } = crossingGround(hexes, hexagonOf(radius));
  const { steps } = moves.walk;
  const seen = new Set(
    range(board.count).filter((i) => board.r[i] === -radius && !shut.has(i)),
  );
  for (const i of seen)
    for (let k = 0; k < 6; k++) {
      const n = board.beside[i * 6 + k]!;
      if (steps[i * 6 + k] && !shut.has(n)) seen.add(n);
    }
  return Array.from(seen).some((i) => board.r[i] === radius);
}

/** The same on bare ground: levels only, two a step. */
function climbsAcross(
  draft: IBattlefieldDraft,
  shut: ReadonlySet<number>,
): boolean {
  const { board, level } = draft;
  const seen = new Set(
    range(board.count).filter(
      (i) => board.r[i] === -board.radius && !shut.has(i),
    ),
  );
  for (const i of seen)
    for (const n of board.near[i]!)
      if (!shut.has(n) && Math.abs(level[n]! - level[i]!) <= 2) seen.add(n);
  return Array.from(seen).some((i) => board.r[i] === board.radius);
}

/** The hexes on the side of the range without the cliff, passes aside. */
function gentleSide(draft: IBattlefieldDraft): Set<number> {
  const { crest, passes, foot } = draft.ridge!;
  return new Set(
    parts(draft.board, (i) => !crest.has(i) && !passes.has(i))
      .filter((side) => !side.some((i) => foot.includes(i)))
      .flat(),
  );
}

/**
 * The hexes that shut each pass: all pass hexes nearer to its gap in the crest
 * than to another one.
 */
function passesOf(draft: IBattlefieldDraft): number[][] {
  const { board } = draft;
  const { passes } = draft.ridge!;
  const gaps = gapsOf(draft).map(({ u }) => u);
  return gaps.map((gap) =>
    Array.from(passes).filter((i) =>
      gaps.every(
        (other) => Math.abs(board.u[i]! - gap) <= Math.abs(board.u[i]! - other),
      ),
    ),
  );
}

const mean = (values: readonly number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

const median = (values: readonly number[]): number =>
  values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]!;

const kindOf = ({ ridge }: IBattlefieldDraft): 'wall' | 'spur' =>
  ridge!.spur ? 'spur' : 'wall';

/** The pieces of the crest from west to east. */
const piecesOf = ({ board, ridge }: IBattlefieldDraft): number[][] =>
  parts(board, (i) => ridge!.crest.has(i)).toSorted(
    (a, b) => mean(a.map((i) => board.u[i]!)) - mean(b.map((i) => board.u[i]!)),
  );

/** The middle and the width of each gap in the crest, from west to east. */
function gapsOf(draft: IBattlefieldDraft) {
  const { board } = draft;
  const pieces = piecesOf(draft);
  return pieces.slice(1).map((east, at) => {
    const west = pieces[at]!;
    return {
      u:
        (Math.max(...west.map((i) => board.u[i]!)) +
          Math.min(...east.map((i) => board.u[i]!))) /
        2,
      width: Math.min(
        ...west.flatMap((i) => east.map((j) => hexGap(board, i, j))),
      ),
    };
  });
}

/** Share of the pairs of start hexes, one of each side, that see each other. */
function inSight(radius: number, hexes: readonly IHexTerrain[]): number {
  const grid = createGridFromHexTerrain(radius, hexes);
  const row = startRowOf('player', hexagonOf(radius));
  const on = (r: number) => hexes.filter((hex) => hex.coordinate.r === r);
  const north = on(-row);
  const pairs = on(row).flatMap((a) =>
    north.map((b) => calculateLOS(a.coordinate, b.coordinate, grid).hasLOS),
  );
  return pairs.filter(Boolean).length / pairs.length;
}

describe.each(RADII)('mountains at radius %i', (radius) => {
  it.each(WATERS)('are one range from flank to flank, water %s', (water) => {
    for (const draft of groundsOf(water, radius)) {
      if (kindOf(draft) === 'spur') continue;
      const { board } = draft;
      const { crest, passes } = draft.ridge!;
      const body = parts(board, (i) => crest.has(i) || passes.has(i));
      expect(body).toHaveLength(1);
      const edge = body[0]!.filter((i) => board.onEdge[i]);
      expect(edge.some((i) => board.u[i]! < -radius / 2)).toBe(true);
      expect(edge.some((i) => board.u[i]! > radius / 2)).toBe(true);
    }
  });

  // The guarantee, on the finished hexes: after lanes, water and cover.
  it.each(WATERS)(
    'stop a walker everywhere but in the passes, water %s',
    (water) => {
      for (const [at, { draft, ridge, hexes }] of finishedOf(
        water,
        radius,
      ).entries()) {
        const seed = SEEDS[at];
        expect({
          seed,
          walks: walksAcross(radius, hexes, ridge.passes),
        }).toEqual({ seed, walks: false });
        expect(climbsAcross(draft, ridge.passes)).toBe(false);
      }
    },
  );

  it.each(WATERS)('let every ground move cross, water %s', (water) => {
    for (const { hexes } of finishedOf(water, radius)) {
      const { board, moves } = crossingGround(hexes, hexagonOf(radius));
      for (const move of ['walk', 'tracked', 'wheeled', 'hover'] as const)
        expect(routesAcross(board, moves[move], 1)).toBe(1);
    }
  });

  it.each(WATERS)('have passes wide enough to use, water %s', (water) => {
    for (const draft of groundsOf(water, radius)) {
      const { board } = draft;
      const { crest, passes } = draft.ridge!;
      // The passes cut the crest into one piece more than there are passes.
      const pieces = parts(board, (i) => crest.has(i));
      const one = radius === 8 || kindOf(draft) === 'spur';
      expect(pieces.length - 1).toBeGreaterThanOrEqual(one ? 1 : 2);
      expect(pieces.length - 1).toBeLessThanOrEqual(
        one ? 1 : radius === 12 ? 2 : 3,
      );
      // Three hexes of a pass or more lie between two pieces of the crest.
      for (const [at, one] of pieces.entries())
        for (const other of pieces.slice(at + 1))
          expect(
            Math.min(
              ...one.flatMap((i) => other.map((j) => hexGap(board, i, j))),
            ),
          ).toBeGreaterThanOrEqual(4);
      for (const pass of parts(board, (i) => passes.has(i)))
        expect(
          pass.filter((i) => board.near[i]!.some((n) => crest.has(n))).length,
        ).toBeGreaterThanOrEqual(3);
    }
  });

  it.each(WATERS)('leave both forces off the crest, water %s', (water) => {
    for (const draft of groundsOf(water, radius)) {
      const { board } = draft;
      for (const side of [1, -1]) {
        const row = range(board.count)
          .filter((i) => isStart(board, i, side))
          .toSorted((a, b) => Math.abs(board.u[a]!) - Math.abs(board.u[b]!));
        const middle = row.slice(0, Math.ceil((row.length * 2) / 3));
        expect(middle.filter((i) => draft.ridge!.crest.has(i))).toEqual([]);
      }
    }
  });

  it.each(WATERS)('keep lanes and water off the crest, water %s', (water) => {
    for (const { draft, ridge } of finishedOf(water, radius)) {
      const on = (i: number) => ridge.crest.has(i);
      expect(draft.lanes.flat().filter(on)).toEqual([]);
      expect(draft.rivers.flat().filter(on)).toEqual([]);
      expect(wetHexes(draft).filter(on)).toEqual([]);
      expect(
        range(draft.board.count).filter((i) => draft.bed[i] && on(i)),
      ).toEqual([]);
    }
  });

  it.each(WATERS)(
    'have a slope that a walker climbs on the other side, water %s',
    (water) => {
      for (const draft of groundsOf(water, radius)) {
        const { board, level } = draft;
        const { crest } = draft.ridge!;
        const gentle = gentleSide(draft);
        const steep = Array.from(crest).filter(
          (i) =>
            bankOf(draft, i) === -Infinity &&
            board.near[i]!.some(
              (n) => gentle.has(n) && level[i]! - level[n]! > 2,
            ),
        );
        expect(steep).toEqual([]);
      }
    },
  );

  it.each(WATERS)('have a cliff on one side, water %s', (water) => {
    for (const draft of groundsOf(water, radius)) {
      const { board, level } = draft;
      const { crest, foot } = draft.ridge!;
      expect(foot.length).toBeGreaterThan(radius / 2);
      const climbable = foot.filter(
        (i) =>
          draft.depth[i] === DRY &&
          !draft.bed[i] &&
          bankOf(draft, i) === -Infinity &&
          board.near[i]!.some((n) => crest.has(n) && level[n]! - level[i]! < 3),
      );
      expect(climbable).toEqual([]);
    }
  });

  it('have one winding river from a spring in the foothills', () => {
    for (const draft of groundsOf('river', radius)) {
      const { board } = draft;
      const { crest, passes, foot } = draft.ridge!;
      expect(draft.rivers).toHaveLength(1);
      const line = draft.rivers[0]!;
      const spring = line[0]!;
      expect(crest.has(spring) || passes.has(spring)).toBe(false);
      expect(foot).not.toContain(spring);
      const { gap } = spreadFrom(board, Array.from(crest));
      expect(gap[spring]).toBeLessThanOrEqual(5);
      expect(Math.abs(board.r[spring]!)).toBeLessThan(
        startRowOf('player', hexagonOf(radius)),
      );
      expect(board.onEdge[line.at(-1)!]).toBe(true);
      // No more than three hexes straight on.
      expect(straightRun(board, line)).toBeLessThanOrEqual(3);
    }
  });

  it('cross a start row briefly and off its middle, with the river', () => {
    for (const draft of groundsOf('river', radius)) {
      const { board } = draft;
      const row = wetHexes(draft).filter((i) => isStart(board, i));
      expect(row.length).toBeLessThanOrEqual(6);
      expect(
        row.filter((i) => Math.abs(board.u[i]!) <= (radius - 2.5) / 3),
      ).toEqual([]);
    }
  });

  it('widen the river on its way down, above radius 8', () => {
    // Share of the course with water beside it, in its upper and lower half.
    const wide = groundsOf('river', radius).map((draft) => {
      const line = draft.rivers[0]!;
      const on = new Set(line);
      const share = (half: readonly number[]) =>
        mean(
          half.map((i) =>
            draft.board.near[i]!.some(
              (n) => !on.has(n) && draft.depth[n] !== DRY,
            )
              ? 1
              : 0,
          ),
        );
      const middle = Math.ceil(line.length / 2);
      return [share(line.slice(0, middle)), share(line.slice(middle))];
    });
    const lower = mean(wide.map(([, low]) => low!));
    if (radius === 8) expect(lower).toBeLessThan(0.5);
    else {
      expect(lower).toBeGreaterThanOrEqual(0.8);
      expect(mean(wide.map(([high]) => high!))).toBeLessThan(0.5);
    }
  });

  it('have one lake at the foot of the gentle slope', () => {
    for (const { draft } of finishedOf('lake', radius)) {
      const { board, depth } = draft;
      const wet = wetHexes(draft);
      expect(parts(board, (i) => depth[i] !== DRY)).toHaveLength(1);
      expect(wet.length).toBeGreaterThanOrEqual(5);
      const gentle = gentleSide(draft);
      expect(wet.filter((i) => !gentle.has(i))).toEqual([]);
      // At the foot, not anywhere on that side: no hex far from the crest.
      const { gap } = spreadFrom(board, Array.from(draft.ridge!.crest));
      expect(wet.filter((i) => gap[i]! > 6)).toEqual([]);
      // The range already cuts the straight way: no wooded spur besides.
      expect(draft.grove.size).toBe(0);
    }
  });

  it('make maps of every seed', () => {
    for (const water of WATERS)
      for (const { hexes } of finishedOf(water, radius))
        expect(hexes.length).toBeGreaterThan(0);
  });
});

it('names a range that can be crossed', () => {
  const draft = ground('none', 1, 12);
  expect(ridgeFaults(draft)).toEqual([]);
  draft.level.fill(0);
  expect(ridgeFaults(draft)).toEqual([
    {
      guarantee: 'ridge',
      text: 'The range can be crossed outside its passes.',
    },
  ]);
});

// A try of this map has no room for a pond beside its range.
it('makes another try rather than a lake map without a lake', () => {
  const result = generateBattlefield({
    site: siteOf('lake'),
    seed: 113,
    radius: 8,
  });
  if (!result.ok) throw new Error('no map');
  expect(result.battlefield.tries).toBeGreaterThan(1);
  expect(
    result.battlefield.hexes.filter(({ features }) =>
      features.some(({ type }) => type === TerrainType.Water),
    ).length,
  ).toBeGreaterThanOrEqual(5);
});

// Found among seeds 1 to 1000: a try of this map leaves a way past the passes.
it('refuses a try with such a hole', () => {
  const refused: string[] = [];
  generateBattlefield(
    { site: siteOf('river'), seed: 26, radius: 12 },
    {},
    (faults) => refused.push(...faults.map(({ guarantee }) => guarantee)),
  );
  expect(refused).toContain('ridge');
});

/*
 * What makes mountains what they are, as the mean of 40 seeds at radius 12.
 * Ten runs of 40 seeds give a rise of 4.44 to 5.08 levels and a share of cliff
 * of 0.49 to 0.51; the limits are a little wider.
 */
describe('on average, at radius 12', () => {
  /** Levels the crest stands above the mean of the start hexes. */
  const height = (draft: IBattlefieldDraft): number => {
    const { board, level } = draft;
    return (
      mean(Array.from(draft.ridge!.crest, (i) => level[i]!)) -
      mean(
        range(board.count)
          .filter((i) => isStart(board, i))
          .map((i) => level[i]!),
      )
    );
  };

  /** Share of the steps off the crest that fall three levels or more. */
  const cliff = (draft: IBattlefieldDraft): number => {
    const { board, level } = draft;
    const { crest, passes } = draft.ridge!;
    const falls = Array.from(crest).flatMap((i) =>
      board.near[i]!.filter((n) => !crest.has(n) && !passes.has(n)).map(
        (n) => level[i]! - level[n]!,
      ),
    );
    return falls.filter((fall) => fall >= 3).length / falls.length;
  };

  it.each(WATERS)(
    'the crest stands high over the forces, water %s',
    (water) => {
      const rise = mean(groundsOf(water, 12).map(height));
      expect(rise).toBeGreaterThanOrEqual(4.3);
      expect(rise).toBeLessThanOrEqual(5.3);
    },
  );

  it.each(WATERS)('one flank of the crest is a cliff, water %s', (water) => {
    const share = mean(groundsOf(water, 12).map(cliff));
    expect(share).toBeGreaterThanOrEqual(0.45);
    expect(share).toBeLessThanOrEqual(0.55);
  });

  /*
   * A second pass worth using: what a walker pays to cross by each pass alone,
   * the dearer as a part of the cheaper.
   */
  it.each([12, 17] as const)(
    'no pass is the only one worth using, radius %i',
    (radius) => {
      const walls = finishedOf('none', radius).filter(
        ({ draft }) => kindOf(draft) === 'wall',
      );
      const worst = walls.map(({ draft, hexes }) => {
        const passes = passesOf(draft);
        const { board, moves } = crossingGround(hexes, hexagonOf(radius));
        const costs = passes.map((open) => {
          const shut = new Set(passes.filter((p) => p !== open).flat());
          const steps = moves.walk.steps.slice();
          for (const i of shut)
            for (let k = 0; k < 6; k++) steps[i * 6 + k] = 0;
          for (let i = 0; i < board.count; i++)
            for (let k = 0; k < 6; k++)
              if (shut.has(board.beside[i * 6 + k]!)) steps[i * 6 + k] = 0;
          const paid = spread(board, steps, moves.walk.starts.north);
          return Math.min(...moves.walk.starts.south.map((i) => paid[i]!));
        });
        const sorted = costs.toSorted((a, b) => a - b);
        return sorted[1]! / sorted[0]!;
      });
      // On most maps the second pass costs at most half as much again.
      expect(
        worst.filter((ratio) => ratio <= 1.5).length / walls.length,
      ).toBeGreaterThanOrEqual(0.85);
    },
  );
});

describe('more than one kind of range', () => {
  const many = (radius: number): IBattlefieldDraft[] =>
    Array.from({ length: 200 }, (_, i) => ground('none', i + 1, radius));

  it.each([
    [8, 0, 0],
    [12, 0.27, 0.45],
    [17, 0.27, 0.45],
  ])('has spurs at radius %i in a share of %f to %f', (radius, low, high) => {
    const share = mean(
      many(radius).map((draft) => (kindOf(draft) === 'spur' ? 1 : 0)),
    );
    expect(share).toBeGreaterThanOrEqual(low);
    expect(share).toBeLessThanOrEqual(high);
  });

  it.each([12, 17])(
    'ends a spur a quarter to a third short, radius %i',
    (radius) => {
      const open = many(radius)
        .filter((draft) => kindOf(draft) === 'spur')
        .map(({ board, ridge }) => {
          const reach = (side: number) =>
            Math.max(...Array.from(ridge!.crest, (i) => side * board.u[i]!));
          // Open width as a part of the board's, on the side it stops short.
          return (radius - Math.min(reach(1), reach(-1))) / (2 * radius);
        });
      expect(Math.min(...open)).toBeGreaterThanOrEqual(0.2);
      expect(median(open)).toBeGreaterThanOrEqual(0.25);
      expect(median(open)).toBeLessThanOrEqual(0.36);
    },
  );

  it('rarely places two passes as mirror images', () => {
    const sums = many(12)
      .filter((draft) => kindOf(draft) === 'wall')
      .map((draft) => {
        const [west, east] = gapsOf(draft);
        return Math.abs(west!.u + east!.u);
      });
    const mirrored = sums.filter((sum) => sum <= 1).length / sums.length;
    expect(mirrored).toBeLessThanOrEqual(0.12);
  });

  it('cuts passes of uneven width, most of them wide', () => {
    const widths = many(12).flatMap((draft) =>
      gapsOf(draft).map(({ width }) => width),
    );
    expect(new Set(widths).size).toBeGreaterThanOrEqual(3);
    expect(mean(widths)).toBeGreaterThanOrEqual(4.8);
  });

  it('lays the one pass of the smallest board anywhere in the middle', () => {
    const places = many(8).map((draft) => Math.abs(gapsOf(draft)[0]!.u));
    expect(
      places.filter((u) => u >= 2).length / places.length,
    ).toBeGreaterThanOrEqual(0.25);
  });

  // Plains show about half of the pairs; mountains stay well below that.
  it.each([12, 17] as const)(
    'lets some of the two forces see each other, radius %i',
    (radius) => {
      const shares = finishedOf('none', radius).map(({ hexes }) =>
        inSight(radius, hexes),
      );
      expect(median(shares)).toBeGreaterThanOrEqual(0.1);
      expect(median(shares)).toBeLessThanOrEqual(0.25);
      expect(shares.filter((share) => share === 0).length).toBeLessThanOrEqual(
        shares.length / 10,
      );
    },
  );

  it('has a pond where the battle is, on the smallest board', () => {
    for (const draft of groundsOf('lake', 8)) {
      const { board } = draft;
      const behind = wetHexes(draft).filter(
        (i) => Math.abs(board.r[i]!) > startRowOf('player', hexagonOf(8)),
      );
      expect(behind).toEqual([]);
    }
  });
});

describe('the site', () => {
  it('offers mountains dry, with a river and with a lake', () => {
    expect(Object.keys(TRIAL_SITES.mountains!)).toEqual(WATERS);
  });

  it('needs radius 8', () => {
    expect(LEAST_RADIUS.mountains).toBe(8);
    const site = siteOf('none');
    expect(generateBattlefield({ site, seed: 1, radius: 5 })).toMatchObject({
      ok: false,
      faults: [{ text: 'Mountains need a map of radius 8 or more.' }],
    });
    const code = recipeText({
      site,
      seed: 1,
      radius: 5,
      generatorVersion: GENERATOR_VERSION,
    });
    expect(readRecipe(code)).toEqual({
      error: 'Mountains need a map of radius 8 or more.',
    });
  });
});

// Hidden forces start a hex in from the edges, so the ground behind the usual
// rows lies between the sides.
it('places river and pond by the start rows of the battle', () => {
  const rows = startRowsOf(hexagonOf(8), hiddenDeployRow(8));
  const usual = startRowOf('player', hexagonOf(8));
  const beyond = (water: SiteWater) =>
    SEEDS.flatMap((seed) => {
      const random = new SeededRandom(seed);
      const draft = makeGround(siteOf(water), hexagonOf(8), random, rows);
      return wetHexes(draft).filter(
        (i) =>
          Math.abs(draft.board.r[i]!) > usual &&
          Math.abs(draft.board.r[i]!) < rows.south &&
          Math.abs(draft.board.u[i]!) < 1,
      );
    });
  expect(beyond('river').length).toBeGreaterThan(0);
  for (const seed of SEEDS) {
    const draft = makeGround(
      siteOf('river'),
      hexagonOf(8),
      new SeededRandom(seed),
      rows,
    );
    expect(
      wetHexes(draft).filter((i) => inFrontOfForces(draft.board, i)),
    ).toEqual([]);
  }
});

// Until step 28 is merged nobody has stored a generated map, so a step that
// changes maps on purpose updates these hashes and says why in its pull
// request.
it.each([
  ['none', 8, [4191953665, 2356598998]],
  ['none', 12, [862139820, 99581744]],
  ['river', 8, [675961167, 3243895031]],
  ['river', 12, [86387217, 3591799203]],
  ['lake', 8, [1421800622, 3665296353]],
  ['lake', 12, [3315034301, 3802991942]],
] as const)('makes the pinned maps: %s, radius %i', (water, radius, hashes) => {
  expect(
    [1, 2].map((seed) => {
      const result = generateBattlefield({
        site: siteOf(water),
        seed,
        radius,
      });
      return identitySeed(
        JSON.stringify(result.ok ? result.battlefield.hexes : result.faults),
      );
    }),
  ).toEqual(hashes);
});
