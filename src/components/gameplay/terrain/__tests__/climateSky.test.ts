import {
  LIGHT_OPTIONS,
  WEATHER_OPTIONS,
} from '@/constants/scenario/battleConditions';
import { SITE_CLIMATES } from '@/types/battlefield/SiteProfile';

import { tabletopChannels } from '../../tabletop/tabletopColor';
import { CLIMATE_SKY, skyOf } from '../climateSky';

/** How bright a colour is, 0 to 255. */
const bright = (colour: string): number => {
  const [r, g, b] = tabletopChannels(colour);
  return 0.3 * r + 0.59 * g + 0.11 * b;
};
const AIRY = SITE_CLIMATES.filter((climate) => climate !== 'airless');
const BRIGHT = AIRY.filter((climate) => climate !== 'volcanic');
const NIGHTS = ['full_moon', 'moonless', 'pitch_black'] as const;

describe('the sky of a climate', () => {
  it.each(SITE_CLIMATES)('has colours of its own for %s', (climate) => {
    const { horizon, middle, top } = CLIMATE_SKY[climate];
    for (const colour of [horizon, middle, top])
      expect(colour).toMatch(/^#[0-9a-f]{6}$/);
    expect(
      SITE_CLIMATES.filter((other) => CLIMATE_SKY[other].horizon === horizon),
    ).toEqual([climate]);
  });

  it('has stars by day without air only', () => {
    expect(SITE_CLIMATES.filter((c) => skyOf(c).stars)).toEqual(['airless']);
  });
});

describe('the sky under recorded conditions', () => {
  it('is that of the climate on a clear day', () => {
    for (const climate of SITE_CLIMATES) {
      expect(skyOf(climate)).toEqual(CLIMATE_SKY[climate]);
      expect(skyOf(climate, { light: 'daylight', wind: 'strong' })).toEqual(
        CLIMATE_SKY[climate],
      );
    }
  });

  it.each(AIRY)('is dark at night over %s, whatever the weather', (climate) => {
    for (const light of NIGHTS)
      for (const { sets } of WEATHER_OPTIONS) {
        const sky = skyOf(climate, { light, ...sets });
        for (const colour of [sky.horizon, sky.middle, sky.top])
          expect(bright(colour)).toBeLessThan(80);
      }
  });

  it('shows stars on a clear night that is not pitch black', () => {
    expect(skyOf('temperate', { light: 'full_moon' }).stars).toBe(true);
    expect(skyOf('temperate', { light: 'moonless' }).stars).toBe(true);
    expect(skyOf('temperate', { light: 'pitch_black' }).stars).toBeUndefined();
    for (const { value, sets } of WEATHER_OPTIONS)
      if (value !== 'clear')
        expect(
          skyOf('temperate', { light: 'full_moon', ...sets }).stars,
        ).toBeUndefined();
  });

  it.each(BRIGHT)(
    'has no blue over %s in rain, snow, fog or dust',
    (climate) => {
      for (const { value, sets } of WEATHER_OPTIONS) {
        if (value === 'clear') continue;
        const { top } = skyOf(climate, sets);
        const [r, , b] = tabletopChannels(top);
        expect(b - r).toBeLessThan(50);
        // Veiled: the three colours lie closer together than on a clear day.
        const spread = (of: { horizon: string; top: string }) =>
          Math.abs(bright(of.horizon) - bright(of.top));
        expect(spread(skyOf(climate, sets))).toBeLessThan(
          spread(CLIMATE_SKY[climate]),
        );
      }
      const [r, , b] = tabletopChannels(
        skyOf(climate, { blowingSand: true }).top,
      );
      expect(r - b).toBeGreaterThan(40);
    },
  );

  it('reddens the horizon at dusk and pales in glare', () => {
    const [r, , b] = tabletopChannels(skyOf('cold', { light: 'dusk' }).horizon);
    expect(r - b).toBeGreaterThan(40);
    expect(bright(skyOf('cold', { light: 'glare' }).top)).toBeGreaterThan(
      bright(CLIMATE_SKY.cold.top) + 40,
    );
  });

  it('reads the light of older battles', () => {
    expect(skyOf('dry', { light: 'night' })).toBe(
      skyOf('dry', { light: 'full_moon' }),
    );
    expect(skyOf('dry', { light: 'dawn' })).toBe(
      skyOf('dry', { light: 'dusk' }),
    );
  });

  it('stays black without air', () => {
    for (const { value: light } of LIGHT_OPTIONS)
      expect(skyOf('airless', { light })).toBe(CLIMATE_SKY.airless);
    for (const { sets } of WEATHER_OPTIONS)
      expect(skyOf('airless', { atmosphere: 'vacuum', ...sets })).toBe(
        CLIMATE_SKY.airless,
      );
  });

  it('shows the sand that blows in a trace of air, and no other weather', () => {
    for (const { value, sets } of WEATHER_OPTIONS) {
      const sky = skyOf('airless', { atmosphere: 'trace', ...sets });
      if (value !== 'blowing_sand') {
        expect(sky).toBe(CLIMATE_SKY.airless);
        continue;
      }
      const [r, , b] = tabletopChannels(sky.top);
      expect(r - b).toBeGreaterThan(40);
      expect(sky.stars).toBeUndefined();
    }
    const night = skyOf('airless', {
      atmosphere: 'trace',
      blowingSand: true,
      light: 'moonless',
    });
    expect(bright(night.horizon)).toBeLessThan(80);
    expect(night.stars).toBeUndefined();
  });

  it('is the same object for the same sky', () => {
    expect(skyOf('wet', { fog: 'light_fog' })).toBe(
      skyOf('wet', { fog: 'light_fog' }),
    );
  });
});
