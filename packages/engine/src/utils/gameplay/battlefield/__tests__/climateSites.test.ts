/** The pairs that can be made, and the frozen start rows. */
import type {
  ISiteProfile,
  Landform,
  SiteWater,
} from '@/types/battlefield/SiteProfile';

import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { startRowOf } from '@/utils/gameplay/deployRows';
import { RECTANGLE_SIZES } from '@/utils/gameplay/mapRadii';

import { generateBattlefield } from '../generate';
import { GENERATOR_VERSION } from '../generatorVersion';
import { canMake } from '../pairs';
import { readRecipe, recipeText, siteRefusal } from '../recipe';
import { TRIAL_SITES } from './trialSites';

const PLAIN = TRIAL_SITES.plain!.none!;

describe('the pairs that can be made', () => {
  const made: Partial<Record<Landform, readonly SiteWater[]>> = {
    plain: ['none', 'dry_bed', 'river', 'lake', 'frozen_river', 'frozen_lake'],
    hills: ['none', 'dry_bed', 'river', 'lake', 'frozen_river', 'frozen_lake'],
    valley: ['river', 'dry_bed', 'frozen_river'],
    mountain_side: ['none'],
    coast: ['sea'],
    islands: ['sea'],
  };
  it.each(Object.entries(made))('%s', (landform, waters) => {
    for (const water of waters) {
      expect(canMake(landform as Landform, water)).toBe(true);
      const site = { ...PLAIN, landform: landform as Landform, water };
      const size =
        landform === 'mountain_side' ? RECTANGLE_SIZES.long : { radius: 12 };
      expect(
        siteRefusal(site, size as Parameters<typeof siteRefusal>[1]),
      ).toBeUndefined();
      for (const settlement of ['town', 'village', 'farmland'] as const)
        expect(canMake(landform as Landform, water, settlement)).toBe(
          ['plain', 'hills', 'valley'].includes(landform),
        );
      expect(canMake(landform as Landform, water, 'city')).toBe(false);
    }
  });
  // A pair offered without a line in `ground.ts` would have its codes refused.
  it('holds every trial site', () => {
    for (const [landform, waters] of Object.entries(TRIAL_SITES))
      for (const water of Object.keys(waters!))
        expect(canMake(landform as Landform, water as SiteWater)).toBe(true);
  });

  it('makes no other', () => {
    expect(canMake('valley', 'lake')).toBe(false);
    expect(canMake('plain', 'sea')).toBe(false);
    expect(canMake('coast', 'frozen_sea')).toBe(false);
  });

  it('reads the code of a site with ice on its ground', () => {
    const recipe = {
      site: {
        ...PLAIN,
        groundCover: [{ terrain: 'ice' as never, share: 0.06 }],
      },
      seed: 1,
      radius: 8,
      generatorVersion: GENERATOR_VERSION,
    } as const;
    expect(readRecipe(recipeText(recipe))).toEqual({ recipe });
  });
});

/** Hexes of each start row with water under ice, over seeds 1 to 60. */
const iced = (
  landform: Landform,
  water: SiteWater,
  radius: 8 | 12,
): (readonly [number, number])[] => {
  const site = { ...PLAIN, landform, water, celsius: -20, relief: 0.4 };
  const row = startRowOf('player', hexagonOf(radius));
  return Array.from({ length: 60 }, (_, i) => {
    const made = generateBattlefield({ site, seed: i + 1, radius });
    if (!made.ok) throw new Error(`No map for seed ${i + 1}`);
    const on = (r: number) =>
      made.battlefield.hexes.filter(
        ({ coordinate, features }) =>
          coordinate.r === r &&
          features.some(({ type }) => type === TerrainType.Water) &&
          features.some(({ type }) => type === TerrainType.Ice),
      ).length;
    return [on(row), on(-row)] as const;
  });
};
const uneven = (maps: (readonly [number, number])[]) =>
  maps.filter(([south, north]) => Math.abs(south - north) >= 3).length;
const any = (maps: (readonly [number, number])[]) =>
  maps.filter(([south, north]) => south + north > 0).length;

describe('the start rows of a frozen site', () => {
  // Without the preference a river crosses them on nearly every map.
  it.each<Landform>(['plain', 'hills', 'valley'])(
    'keeps a frozen river off them on most maps: %s',
    (landform) => {
      const maps = iced(landform, 'frozen_river', 12);
      expect(uneven(maps)).toBeLessThanOrEqual(1);
      expect(any(maps)).toBeLessThanOrEqual(15);
    },
  );

  it.each<Landform>(['plain', 'hills'])(
    'keeps a frozen lake off them on a middle board: %s',
    (landform) => {
      expect(any(iced(landform, 'frozen_lake', 8))).toBe(0);
    },
  );
});
