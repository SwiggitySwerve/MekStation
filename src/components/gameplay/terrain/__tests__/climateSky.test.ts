import { SITE_CLIMATES } from '@/types/battlefield/SiteProfile';

import { CLIMATE_SKY, skyClimate } from '../climateSky';

describe('the sky of a climate', () => {
  it.each(SITE_CLIMATES)('has colours of its own for %s', (climate) => {
    const { horizon, middle, top } = CLIMATE_SKY[climate];
    for (const colour of [horizon, middle, top])
      expect(colour).toMatch(/^#[0-9a-f]{6}$/);
    const same = SITE_CLIMATES.filter(
      (other) => CLIMATE_SKY[other].horizon === horizon,
    );
    expect(same).toEqual([climate]);
  });

  it('has stars without air only', () => {
    expect(SITE_CLIMATES.filter((c) => CLIMATE_SKY[c].stars)).toEqual([
      'airless',
    ]);
  });

  it('follows recorded air before the map, and is temperate when neither is known', () => {
    expect(skyClimate({ atmosphere: 'vacuum' }, 'desert')).toBe('airless');
    expect(skyClimate({ atmosphere: 'trace' }, undefined)).toBe('airless');
    expect(skyClimate({ atmosphere: 'thin' }, 'desert')).toBe('desert');
    expect(
      skyClimate({ atmosphere: 'standard', taint: 'toxic' }, undefined),
    ).toBe('toxic');
    expect(skyClimate(undefined, undefined)).toBe('temperate');
  });
});
