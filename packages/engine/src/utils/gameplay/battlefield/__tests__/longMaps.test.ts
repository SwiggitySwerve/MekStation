/** Maps on the long board, and that the hexagons stay what they were. */
import { createHash } from 'node:crypto';

import type {
  IBattlefieldRecipe,
  IBattlefieldRequest,
} from '@/types/battlefield/Battlefield';
import type { IImportedBoard } from '@/types/encounter';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { TerrainPreset } from '@/types/encounter';
import {
  type IBoardSize,
  boardHexes,
  hexagonOf,
} from '@/utils/gameplay/boardShape';
import {
  generatedBoardError,
  importedBoardError,
} from '@/utils/gameplay/importedBoard';
import { RECTANGLE_SIZES } from '@/utils/gameplay/mapRadii';

import { asImportedBoard } from '../asBoard';
import { boardOf } from '../board';
import { generateBattlefield, GENERATOR_VERSION } from '../generate';
import { makeGround } from '../ground';
import { guaranteeFaults } from '../guarantees';
import { mixSeed } from '../mixSeed';
import { hashHexes, originOf } from '../origin';
import { prepareBattlefield } from '../prepare';
import { readRecipe, recipeText, withSize } from '../recipe';
import { TRIAL_SITES } from '../trialSites';
import { type Ground, hexesOn } from './maps';

const LONG = RECTANGLE_SIZES.long;
const RIVER = TRIAL_SITES.valley!.river!;
const longMap = (
  seed: number,
  changes: Partial<IBattlefieldRequest> = {},
): IBattlefieldRequest => ({ site: RIVER, seed, ...LONG, ...changes });
const LONG_RECIPE: IBattlefieldRecipe = {
  ...longMap(7),
  generatorVersion: GENERATOR_VERSION,
};

/** The map of a request that must have one. */
function made(request: IBattlefieldRequest) {
  const result = generateBattlefield(request);
  if (!result.ok) throw new Error(result.faults[0]!.text);
  return result.battlefield;
}

/** Why a request gets no map. */
function refusalOf(...args: Parameters<typeof generateBattlefield>): string {
  const result = generateBattlefield(...args);
  return result.ok ? 'made' : result.faults.map(({ text }) => text).join(' ');
}

const codeOf = (value: unknown) =>
  `mekmap1-${Buffer.from(JSON.stringify(value)).toString('base64url')}`;

describe('hexagon maps', () => {
  // Taken at generator version 2 from code without rectangles: the whole answer
  // with its figures, the map code and the label of the stored board.
  it.each([
    ['valley', 'river', 17, 1, '73ee7fe67e0723c8'],
    ['hills', 'lake', 8, 2, '55af224828168fba'],
  ] as const)('%s with a %s at radius %i, seed %i', (...pinned) => {
    const [landform, water, radius, seed, hash] = pinned;
    const site = { ...Object.values(TRIAL_SITES[landform]!)[0]!, water };
    const result = generateBattlefield({ site, seed, radius });
    if (!result.ok) throw new Error('no map');
    const { recipe, hexes } = result.battlefield;
    expect(
      createHash('sha256')
        .update(JSON.stringify(result))
        .update(recipeText(recipe))
        .update(hashHexes({ radius, hexes }))
        .digest('hex')
        .slice(0, 16),
    ).toBe(hash);
  });
});

describe('a long map', () => {
  it('has all its hexes and its start rows two from the ends', () => {
    const { hexes, recipe } = made(longMap(3));
    expect(hexes).toHaveLength(877);
    expect(Math.max(...hexes.map(({ coordinate }) => coordinate.r))).toBe(19);
    expect(boardOf({ radius: 19, halfWidth: 11 }).rows).toEqual({
      north: -17,
      south: 17,
    });
    expect(recipe).toMatchObject(LONG);
  });

  it('is the same map each time', () => {
    expect(generateBattlefield(longMap(3))).toEqual(
      generateBattlefield(longMap(3)),
    );
  });

  it('says how many of the start hexes see each other, a hexagon does not', () => {
    const { startsInSight } = made(longMap(3)).figures;
    expect(startsInSight).toBeGreaterThan(0);
    expect(startsInSight).toBeLessThan(1);
    expect(
      made({ site: RIVER, seed: 1, radius: 8 }).figures,
    ).not.toHaveProperty('startsInSight');
  });
});

/** The places at which a line turns back by `least` hexes or more. */
function bends(
  line: readonly { readonly r: number; readonly u: number }[],
  least: number,
) {
  const found: (typeof line)[number][] = [];
  let farthest = line[0]!;
  let to = 0;
  for (const at of line) {
    const gone = at.u - farthest.u;
    if (to === 0 && Math.abs(gone) >= least) to = Math.sign(gone);
    if (to !== 0 && gone * to >= 0) farthest = at;
    else if (to !== 0 && Math.abs(gone) >= least) {
      found.push(farthest);
      to = -to;
      farthest = at;
    }
  }
  return found;
}

describe('the river of a long map', () => {
  const groundOf = (size: IBoardSize) => (_: unknown, n: number) =>
    makeGround(RIVER, size, new SeededRandom(mixSeed(n + 1, 0)));
  const grounds = Array.from({ length: 40 }, groundOf(LONG));
  const rivers = grounds.map(({ board, rivers }) =>
    rivers[0]!.map((i) => ({ r: board.r[i]!, u: board.u[i]! })),
  );
  /** Of each map how many side streams it has, in order. */
  const streamsOf = (all: typeof grounds) =>
    all.map((ground) => ground.rivers.length - 1).toSorted((a, b) => a - b);

  it('runs from one end to the other', () => {
    for (const river of rivers)
      expect([river[0]!.r, river.at(-1)!.r].toSorted((a, b) => a - b)).toEqual([
        -19, 19,
      ]);
  });

  it('keeps off the outer sixth of the width for most of its course', () => {
    for (const river of rivers) {
      const outside = river.filter(({ u }) => Math.abs(u) > (11 * 5) / 6);
      expect(outside.length / river.length).toBeLessThan(0.25);
    }
  });

  it('bends as often as its length asks, over the whole of it', () => {
    const turns = rivers.map((river) => bends(river, 3));
    const often = turns.filter((found) => found.length >= 3);
    expect(turns.filter((found) => found.length >= 2).length).toBeGreaterThan(
      33,
    );
    expect(often.length).toBeGreaterThan(15);
    // Rows from the first bend to the last.
    const apart = often.map((found) => Math.abs(found[0]!.r - found.at(-1)!.r));
    expect(Math.min(...apart)).toBeGreaterThan(12);
  });

  it('has up to two side streams and five fords, a hexagon one and three', () => {
    const hexagons = Array.from({ length: 40 }, groundOf(hexagonOf(17)));
    expect(streamsOf(hexagons).at(-1)).toBe(1);
    expect(streamsOf(grounds).at(-1)).toBe(2);
    /** The least fords any of the rivers has. */
    const fords = (all: typeof grounds) =>
      Math.min(
        ...all.map(
          (ground) =>
            ground.rivers[0]!.filter((i) => ground.fords.has(i)).length,
        ),
      );
    expect([fords(hexagons), fords(grounds)]).toEqual([3, 5]);
  });

  it('keeps its side streams away from the ends', () => {
    for (const { board, rivers } of grounds)
      for (const stream of rivers.slice(1))
        // The last hex is the river's own.
        for (const i of stream.slice(0, -1))
          expect(Math.abs(board.r[i]!)).toBeLessThan(15);
  });

  it('crosses the start rows and does not run along them', () => {
    for (const river of rivers)
      for (const end of [1, -1]) {
        const there = river.filter(({ r }) => r * end >= 17).map(({ u }) => u);
        expect(Math.max(...there) - Math.min(...there)).toBeLessThanOrEqual(6);
      }
  });
});

describe('two ways that stay apart', () => {
  /** Flat ground with a wall on row `row`, open from column 0 on. */
  const walled = (size: IBoardSize, row: number, open: number) =>
    hexesOn(size, (q, r): Ground | undefined => {
      const east = q - Math.round(-row / 2);
      return r === row && (east < 0 || east >= open)
        ? { elevation: 3 }
        : undefined;
    });
  const textOf = (hexes: ReturnType<typeof walled>, size: IBoardSize) =>
    guaranteeFaults(hexes, size).map(({ text }) => text);
  const TOGETHER = ['Walkers have no two ways that stay apart.'];

  it('are not two files through one gap', () => {
    expect(textOf(walled(LONG, 0, 2), LONG)).toEqual(TOGETHER);
    expect(textOf(walled(LONG, 0, 3), LONG)).toEqual(TOGETHER);
    // The outer hexes of this gap are 3 apart.
    expect(textOf(walled(LONG, 0, 4), LONG)).toEqual([]);
  });

  it('may run together within 4 rows of a start row only', () => {
    for (const side of [1, -1]) {
      // Two hexes apart in the gap, and three on the next row inward.
      expect(textOf(walled(LONG, side * 13, 3), LONG)).toEqual([]);
      expect(textOf(walled(LONG, side * 12, 3), LONG)).toEqual(TOGETHER);
    }
  });

  it('may each take a gap of its own', () => {
    const hexes = hexesOn(LONG, (q, r) =>
      r === 0 && Math.abs(q) !== 8 ? { elevation: 3 } : undefined,
    );
    expect(textOf(hexes, LONG)).toEqual([]);
  });

  it('may lie at the sides with a dead end between them', () => {
    const hexes = hexesOn(LONG, (q, r) => {
      const u = q + r / 2;
      const cup = Math.abs(u) < 5 && (r === 3 || (Math.abs(u) > 4 && r < 3));
      return cup && r > -6 ? { elevation: 4 } : undefined;
    });
    expect(textOf(hexes, LONG)).toEqual([]);
  });

  it('are not asked of a hexagon', () => {
    const size = hexagonOf(17);
    expect(textOf(walled(size, 0, 2), size)).toEqual([]);
  });
});

describe('the code of a long map', () => {
  it('reads back, with the half width after the radius', () => {
    const code = recipeText(LONG_RECIPE);
    const json = Buffer.from(code.slice(8), 'base64url').toString();
    expect(json).toContain(
      `"radius":19,"halfWidth":11,"generatorVersion":${GENERATOR_VERSION}}`,
    );
    expect(readRecipe(code)).toEqual({ recipe: LONG_RECIPE });
  });

  it.each([
    ['the radius alone', { halfWidth: undefined }],
    ['the half width on a hexagon', { radius: 17 }],
    ['another half width', { halfWidth: 12 }],
    ['a half width that is no number', { halfWidth: '11' }],
  ])('is refused with %s', (_, changes) => {
    expect(readRecipe(codeOf({ ...LONG_RECIPE, ...changes }))).toEqual({
      error:
        'This is not a complete map code. Paste all of it, from mekmap1- on.',
    });
  });

  it('is refused for what cannot be made at that size', () => {
    const plain = { ...RIVER, landform: 'plain' as const };
    expect(readRecipe(recipeText({ ...LONG_RECIPE, site: plain }))).toEqual({
      error: 'A long map can only be a valley so far.',
    });
    expect(
      readRecipe(recipeText(withSize(LONG_RECIPE, RECTANGLE_SIZES.wide))),
    ).toEqual({ error: 'A wide map cannot be made yet.' });
  });

  it('changes both numbers with the size', () => {
    const hexagon = withSize(LONG_RECIPE, { radius: 12 });
    expect(Object.keys(hexagon)).not.toContain('halfWidth');
    expect(readRecipe(recipeText(hexagon))).toEqual({
      recipe: {
        site: RIVER,
        seed: 7,
        radius: 12,
        generatorVersion: GENERATOR_VERSION,
      },
    });
    expect(withSize(hexagon, LONG)).toEqual(LONG_RECIPE);
  });
});

describe('a long map is refused', () => {
  it('for a settlement, a convoy and another landform', () => {
    expect(
      refusalOf(longMap(1, { site: { ...RIVER, settlement: 'town' } })),
    ).toBe('A long map cannot have a settlement yet.');
    expect(refusalOf(longMap(1), { convoy: 'player' })).toBe(
      'A long map cannot have a convoy yet.',
    );
    expect(
      refusalOf(longMap(1, { site: { ...RIVER, landform: 'hills' } })),
    ).toBe('A long map can only be a valley so far.');
  });

  it('when only one of its numbers arrives, and a wide one always', () => {
    expect(refusalOf({ site: RIVER, seed: 1, radius: 19 })).toBe(
      'No map of this size can be made.',
    );
    expect(refusalOf(longMap(1, RECTANGLE_SIZES.wide))).toBe(
      'A wide map cannot be made yet.',
    );
  });
});

describe('a long map as a stored board', () => {
  let recipe: IBattlefieldRecipe;
  let board: IImportedBoard;
  beforeAll(() => {
    const map = made(longMap(7));
    recipe = map.recipe;
    board = asImportedBoard(map.hexes, LONG, 'Long');
  });

  it('has its size and passes the check of the generator only', () => {
    expect(board).toMatchObject({ ...LONG, width: 23, height: 39 });
    expect(generatedBoardError(board)).toBeUndefined();
    expect(importedBoardError(board)).toBe(
      'A long or wide map can only be used in the sandbox so far.',
    );
  });

  it('is refused with a hex off its shape or more hexes than it has', () => {
    const at = (q: number, r: number) => ({
      coordinate: { q, r },
      elevation: 1,
      features: [],
    });
    const withHexes = (more: readonly ReturnType<typeof at>[]) =>
      generatedBoardError({ ...board, hexes: more });
    expect(withHexes([at(11, 0)])).toBeUndefined();
    // On the hexagon of its radius, past the side of the long map.
    expect(withHexes([at(12, 0)])).toContain('a hex lies outside the map');
    const all = boardHexes(LONG).map(({ q, r }) => at(q, r));
    expect(withHexes(all)).toBeUndefined();
    expect(withHexes([...all, at(0, 0)])).toContain(
      'the board has too many hexes',
    );
    expect(generatedBoardError({ ...board, halfWidth: 12 })).toContain(
      'no map of this size is on offer',
    );
  });

  it('keeps its label at its own size only', () => {
    const origin = { recipe, hexesHash: hashHexes(board) };
    expect(originOf(board, origin)).toEqual(origin);
    const { halfWidth: _, ...hexagon } = board;
    expect(hashHexes(hexagon)).not.toBe(origin.hexesHash);
    expect(
      originOf(hexagon, { recipe, hexesHash: hashHexes(hexagon) }),
    ).toBeUndefined();
  });

  it('is the ground of a battle of its size and of no other', () => {
    const rows = { north: -17, south: 17 };
    const map = { kind: 'generated' as const, recipe };
    const ready = prepareBattlefield(map, { ...LONG, rows });
    expect(ready).toMatchObject({ ...LONG, faults: [] });
    expect(ready.hexes).toHaveLength(877);
    expect(() => prepareBattlefield(map, { radius: 19, rows })).toThrow(
      'A map of radius 19 and half width 11 cannot be used for a battle of radius 19.',
    );
    expect(() =>
      prepareBattlefield(
        { kind: 'preset', terrain: TerrainPreset.Clear, radius: 12 },
        { ...LONG, rows },
      ),
    ).toThrow('Only a generated map can be long or wide.');
  });
});
