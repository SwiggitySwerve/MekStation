import type { Landform, SiteClimate } from '@/types/battlefield/SiteProfile';
import type { IEnvironmentalConditions } from '@/types/gameplay';

import { TerrainPreset } from '@/types/encounter';
import { TerrainType } from '@/types/gameplay';
import { siteProfile } from '@/utils/gameplay/battlefield/climate';
import { generateBattlefield } from '@/utils/gameplay/battlefield/generate';
import { boardHexes, hexagonOf } from '@/utils/gameplay/boardShape';
import {
  createEncounterGrid,
  createGridWithTerrain,
  seedHexTerrainFromGrid,
} from '@/utils/gameplay/sessionTerrain';

import { battleClimate } from '../battleClimate';

const RADIUS = 8;
/** The ground as the opening of a battle records it. */
function recordedGround(
  climate: SiteClimate,
  seed: number,
  landform: Landform = 'hills',
) {
  const made = generateBattlefield({
    site: siteProfile(undefined, seed, { climate, landform }, RADIUS),
    seed,
    radius: RADIUS,
  });
  if (!made.ok) throw new Error(`No map for ${climate}`);
  return seedHexTerrainFromGrid(
    createGridWithTerrain(hexagonOf(RADIUS), made.battlefield.hexes),
  );
}
const opening = (
  hexTerrain: ReturnType<typeof recordedGround> | undefined,
  conditions?: Partial<IEnvironmentalConditions>,
) => ({
  hexTerrain,
  config: {
    mapRadius: RADIUS,
    environmentalConditions: conditions as IEnvironmentalConditions,
  },
});

describe('the climate of a battle', () => {
  it.each<SiteClimate>([
    'temperate',
    'wet',
    'tropical',
    'dry',
    'desert',
    'scorched',
    'cold',
    'frozen',
    'volcanic',
  ])('is read from the ground of a %s map', (climate) => {
    const ground = recordedGround(climate, 7001);
    expect(battleClimate(opening(ground))).toBe(climate);
    expect(battleClimate(opening(ground, { atmosphere: 'thin' }))).toBe(
      climate,
    );
  });

  it.each<[SiteClimate, Landform]>([
    ['temperate', 'islands'],
    ['wet', 'islands'],
    ['tropical', 'islands'],
    ['dry', 'islands'],
    ['cold', 'islands'],
    ['volcanic', 'islands'],
    ['temperate', 'coast'],
    ['dry', 'coast'],
    ['desert', 'coast'],
    ['scorched', 'coast'],
  ])('takes no beach of a %s map with %s for a desert', (climate, landform) => {
    for (const seed of [7101, 7102, 7103])
      expect(
        battleClimate(opening(recordedGround(climate, seed, landform))),
      ).toBe(climate);
  });

  it('takes the air from the conditions alone', () => {
    const rock = recordedGround('airless', 7001);
    expect(battleClimate(opening(rock, { atmosphere: 'standard' }))).toBe(
      'temperate',
    );
    for (const atmosphere of ['vacuum', 'trace'] as const)
      expect(battleClimate(opening(rock, { atmosphere }))).toBe('airless');
    const sand = recordedGround('desert', 7001);
    expect(battleClimate(opening(sand, { taint: 'toxic' }))).toBe('toxic');
    expect(battleClimate(opening(sand, { taint: 'tainted' }))).toBe('desert');
    // No sandbox map puts weather and air where the battle has none.
    expect(
      battleClimate(opening(sand, { atmosphere: 'vacuum' }), 'temperate'),
    ).toBe('airless');
  });

  it.each(Object.values(TerrainPreset))(
    'is temperate on the preset %s',
    (terrain) => {
      for (const mapNumber of [1, 2, 3])
        expect(
          battleClimate(
            opening(
              seedHexTerrainFromGrid(
                createEncounterGrid({ radius: RADIUS, terrain, mapNumber }),
              ),
            ),
          ),
        ).toBe('temperate');
    },
  );

  it('counts the plain ground, which the opening leaves out', () => {
    const snow = (count: number) =>
      opening(
        boardHexes(hexagonOf(RADIUS))
          .slice(0, count)
          .map((coordinate) => ({
            coordinate,
            elevation: 0,
            features: [{ type: TerrainType.Snow, level: 1 }],
          })),
      );
    expect(battleClimate(snow(10))).toBe('temperate');
    expect(battleClimate(snow(30))).toBe('cold');
    expect(battleClimate(snow(100))).toBe('frozen');
  });

  it('is temperate where nothing is recorded', () => {
    expect(battleClimate(undefined)).toBe('temperate');
    expect(battleClimate(opening(undefined))).toBe('temperate');
  });
});
