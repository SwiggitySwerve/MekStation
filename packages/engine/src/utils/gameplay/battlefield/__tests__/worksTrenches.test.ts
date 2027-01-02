/** Infantry trenches on generated maps: where they are dug, and that nothing else moves. */
import type {
  IBattlefield,
  IWorksRequest,
  MapSide,
} from '@/types/battlefield/Battlefield';

import {
  type Landform,
  type SiteClimate,
  type SiteWater,
} from '@/types/battlefield/SiteProfile';
import { type IHexTerrain, TerrainType } from '@/types/gameplay/TerrainTypes';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { hexDistance } from '@/utils/gameplay/hexMath';
import { identitySeed } from '@/utils/gameplay/identitySeed';
import { SUPPORTED_MAP_RADII } from '@/utils/gameplay/mapRadii';

import { boardOf } from '../board';
import { siteProfile } from '../climate';
import { GENERATOR_VERSION, generateBattlefield } from '../generate';
import { guaranteeFaults } from '../guarantees';
import { worksRefusal } from '../pairs';
import { readRecipe, recipeText } from '../recipe';
import { TRIAL_SITES } from './trialSites';

type HexagonRadius = (typeof SUPPORTED_MAP_RADII)[number];

const SITES = Object.entries(TRIAL_SITES)
  .filter(
    ([landform]) =>
      !worksRefusal(
        { landform: landform as Landform, settlement: 'none' },
        hexagonOf(8),
      ),
  )
  .flatMap(([landform, waters]) =>
    Object.entries(waters).map(
      ([water, site]) => [`${landform} ${water}`, () => site] as const,
    ),
  );
const COLD = (
  [
    ['frozen', 'plain', 'frozen_river'],
    ['frozen', 'hills', 'frozen_lake'],
    ['frozen', 'valley', 'frozen_river'],
    ['desert', 'plain', 'dry_bed'],
  ] as readonly (readonly [SiteClimate, Landform, SiteWater])[]
).map(
  ([climate, landform, water]) =>
    [
      `${climate} ${landform} ${water}`,
      (seed: number, radius: number) =>
        siteProfile(
          undefined,
          seed,
          { climate, landform, water, settlement: 'none' },
          radius,
        ),
    ] as const,
);
const sideOf = (seed: number): MapSide => (seed % 2 ? 'south' : 'north');

const make = (
  site: ReturnType<(typeof COLD)[number][1]>,
  seed: number,
  radius: HexagonRadius,
  kind: IWorksRequest['kind'],
): IBattlefield => {
  const works = { kind, holder: sideOf(seed) };
  const result = generateBattlefield({ site, seed, radius, works });
  if (!result.ok) throw new Error(JSON.stringify(result.faults));
  return result.battlefield;
};

const has = ({ features }: IHexTerrain, ...types: readonly TerrainType[]) =>
  features.some(({ type }) => types.includes(type));
const key = ({ q, r }: { q: number; r: number }) => `${q},${r}`;

/** Both maps of a seed, the trenches and their connected pieces. */
const dig = (
  siteOf: (typeof COLD)[number][1],
  seed: number,
  radius: HexagonRadius,
) => {
  const site = siteOf(seed, radius);
  const bare = make(site, seed, radius, 'ramparts');
  const dug = make(site, seed, radius, 'ramparts_and_trenches');
  const trenches = dug.hexes.filter((hex) => has(hex, TerrainType.Trench));
  const left = new Set(trenches.map(({ coordinate }) => coordinate));
  const pieces = Array.from(left).flatMap((first) => {
    if (!left.has(first)) return [];
    const piece = new Set([first]);
    for (const a of piece)
      for (const b of left) if (hexDistance(a, b) === 1) piece.add(b);
    piece.forEach((a) => left.delete(a));
    return [Array.from(piece)];
  });
  return { bare, dug, trenches, pieces };
};

describe.each([...SITES, ...COLD])('trenches on %s', (_, siteOf) => {
  it.each(SUPPORTED_MAP_RADII)(
    'change only their own hexes, radius %i',
    (radius) => {
      if (worksRefusal(siteOf(1, radius)!, hexagonOf(radius))) return;
      const { rows } = boardOf(hexagonOf(radius));
      for (
        let seed = 1;
        seed <= { 5: 12, 8: 6, 12: 2, 17: 1 }[radius];
        seed++
      ) {
        const { bare, dug, trenches, pieces } = dig(
          siteOf as never,
          seed,
          radius,
        );
        const at = `seed ${seed}`;
        expect(bare.hexes.some((hex) => has(hex, TerrainType.Trench))).toBe(
          false,
        );
        // The same try, ramparts, bunkers, gaps and figures as without them.
        expect({ ...dug, recipe: 0, hexes: 0, figures: 0 }).toEqual({
          ...bare,
          recipe: 0,
          hexes: 0,
          figures: 0,
        });
        if (!dug.works) {
          expect(trenches).toEqual([]);
          continue;
        }
        expect({ at, dug: trenches.length > 0 }).toEqual({ at, dug: true });
        const { bunkers, gaps } = dug.works;
        const ramparts = dug.hexes
          .filter((hex) => has(hex, TerrainType.Rampart))
          .map(({ coordinate }) => coordinate);
        expect(ramparts.length).toBeGreaterThan(1);
        const closed = new Set([...ramparts, ...bunkers, ...gaps].map(key));
        dug.hexes.forEach((hex, i) => {
          const before = bare.hexes[i]!;
          if (!trenches.includes(hex)) {
            expect(hex).toEqual(before);
            return;
          }
          const { r } = hex.coordinate;
          const row = rows[dug.recipe.works!.holder];
          expect({
            at,
            hex,
            closed: closed.has(key(hex.coordinate)),
            ground: has(
              before,
              TerrainType.Water,
              TerrainType.Ice,
              TerrainType.Swamp,
              TerrainType.Road,
              TerrainType.Bridge,
              TerrainType.Building,
            ),
            before: r * row > 0 && Math.abs(r) < Math.abs(row),
          }).toEqual({
            at,
            // As high as it was, with nothing but the trench.
            hex: {
              ...before,
              features: [{ type: TerrainType.Trench, level: 1 }],
            },
            closed: false,
            ground: false,
            before: true,
          });
        });
        expect(guaranteeFaults(dug.hexes, hexagonOf(radius))).toEqual([]);
        const works = [...ramparts, ...bunkers];
        const line = [...works, ...gaps];
        for (const piece of pieces) {
          const near = (a: { q: number; r: number }, to: typeof line) =>
            Math.min(...to.map((b) => hexDistance(a, b)));
          expect({
            at,
            piece,
            // A single hex by itself only where the map has room for no other.
            lone:
              piece.length === 1 &&
              near(piece[0]!, works) > 1 &&
              pieces.some((p) => p.length > 1 || near(p[0]!, works) === 1),
            // A lane or two hexes of water at most to the next part of the line.
            far: piece.every(
              (a) =>
                near(a, [
                  ...line,
                  ...pieces.filter((other) => other !== piece).flat(),
                ]) > 3,
            ),
          }).toEqual({ at, piece, lone: false, far: false });
        }
      }
    },
  );
});

// Counted over the sites above; the pieces of a line may touch where it bends.
it('are dug on every ground works are laid on', () => {
  expect(SITES).toHaveLength(7);
});

it('are short pieces, and more of them on a larger map', () => {
  const of = (radius: HexagonRadius) => {
    const maps = Array.from({ length: 16 }, (_, k) =>
      dig(SITES[0]![1] as never, k + 1, radius),
    );
    const lengths = maps.flatMap(({ pieces }) => pieces.map((p) => p.length));
    return {
      longest: Math.max(...lengths),
      average: lengths.reduce((a, b) => a + b, 0) / maps.length,
    };
  };
  const [tiny, small, medium, large] = SUPPORTED_MAP_RADII.map(of);
  for (const { longest } of [tiny!, small!, medium!, large!])
    expect(longest).toBeLessThanOrEqual(5);
  expect(tiny!.average).toBeGreaterThan(1.5);
  expect(small!.average).toBeGreaterThan(tiny!.average);
  expect(medium!.average).toBeGreaterThan(small!.average);
  expect(large!.average).toBeGreaterThan(medium!.average);
});

/** The hexes around the end of one trench: how high, and what lies there. */
const around = (
  site: ReturnType<(typeof COLD)[number][1]>,
  seed: number,
  at: readonly string[],
) => {
  const { hexes } = make(site, seed, 8, 'ramparts_and_trenches');
  return at.map((name) => {
    const hex = hexes.find(({ coordinate }) => key(coordinate) === name)!;
    return [hex.elevation, hex.features[0]!.type];
  });
};

it('end before a step of two levels', () => {
  const site = TRIAL_SITES.plain!.none!;
  // From the first hex the way goes level to the third, not up to the second.
  expect(around(site, 9, ['5,2', '6,2', '5,3'])).toEqual([
    [0, TerrainType.Trench],
    [2, TerrainType.Rough],
    [0, TerrainType.Trench],
  ]);
});

it('end at water, also at a ford', () => {
  const site = TRIAL_SITES.valley!.river!;
  // Two dry hexes wait beyond the ford; the trench bends back before it instead.
  expect(around(site, 4, ['1,-2', '-1,-2', '-2,-2', '-3,-2', '0,-3'])).toEqual([
    [1, TerrainType.Trench],
    [0, TerrainType.Water],
    [1, TerrainType.Clear],
    [1, TerrainType.Clear],
    [1, TerrainType.Trench],
  ]);
});

it('are reported as left out where a map has no room for one', () => {
  const site = COLD.find(([name]) => name === 'desert plain dry_bed')![1];
  const asked = (kind: IWorksRequest['kind']) => {
    const works = { kind, holder: 'north' } as const;
    const result = generateBattlefield({
      site: site(2565, 5),
      seed: 2565,
      radius: 5,
      works,
    });
    if (!result.ok) throw new Error(JSON.stringify(result.faults));
    return result.battlefield;
  };
  const undug = asked('ramparts_and_trenches');
  const bare = asked('ramparts');
  expect(undug.works).toBeDefined();
  // The map without trenches, and the word that they are missing.
  expect(undug).toEqual({
    ...bare,
    recipe: undug.recipe,
    trenchesDropped: true,
  });
});

it('are asked for in the map code, and change no code without them', () => {
  const recipe = {
    site: SITES[0]![1]()!,
    seed: 3,
    radius: 8,
    generatorVersion: GENERATOR_VERSION,
  } as const;
  const codes = (['ramparts', 'ramparts_and_trenches'] as const).map((kind) => {
    const asked = { ...recipe, works: { kind, holder: 'south' } as const };
    expect(readRecipe(recipeText(asked))).toEqual({ recipe: asked });
    return recipeText(asked);
  });
  expect(new Set([recipeText(recipe), ...codes]).size).toBe(3);
  expect(
    readRecipe(
      recipeText({
        ...recipe,
        works: { kind: 'trenches', holder: 'south' },
      } as never),
    ),
  ).toHaveProperty('error');
});
