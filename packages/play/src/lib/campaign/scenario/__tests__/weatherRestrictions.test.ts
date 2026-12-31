/**
 * The weather a planet's air and heat rule out.
 *
 * @module campaign/scenario/__tests__/weatherRestrictions
 */

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { type IScenarioConditions } from '@/types/campaign/scenario/scenarioTypes';

import { generateRandomConditions } from '../scenarioConditions';
import { withoutImpossibleWeather } from '../weatherRestrictions';

type Weather = NonNullable<IScenarioConditions['weather']>;
type Planet = Parameters<typeof withoutImpossibleWeather>[1];

const after = (weather: Weather, planet: Planet) =>
  withoutImpossibleWeather({ weather, wind: 'none' }, planet).weather;

/** A random stream that hands out `values` and counts what was taken. */
function scripted(...values: number[]) {
  let used = 0;
  return { random: () => values[used++ % values.length]!, used: () => used };
}

describe('withoutImpossibleWeather', () => {
  it.each(['light_rain', 'heavy_rain', 'fog'] as const)(
    '%s needs standard air, at any temperature',
    (weather) => {
      expect(after(weather, { pressure: 'thin' })).toBe('clear');
      expect(after(weather, { pressure: 'trace' })).toBe('clear');
      expect(after(weather, { pressure: 'vacuum' })).toBe('clear');
      expect(after(weather, { pressure: 'standard' })).toBe(weather);
      expect(after(weather, { pressure: 'high' })).toBe(weather);
      expect(after(weather, { pressure: 'very_high' })).toBe(weather);
      expect(after(weather, { pressure: 'standard', celsius: 90 })).toBe(
        weather,
      );
      expect(after(weather, { pressure: 'standard', celsius: -90 })).toBe(
        weather,
      );
    },
  );

  it.each(['snow', 'sleet'] as const)(
    '%s needs standard air and less than 30 °C',
    (weather) => {
      expect(after(weather, { pressure: 'standard', celsius: 29 })).toBe(
        weather,
      );
      expect(after(weather, { pressure: 'standard', celsius: 30 })).toBe(
        'clear',
      );
      expect(after(weather, { pressure: 'standard', celsius: 31 })).toBe(
        'clear',
      );
      expect(after(weather, { pressure: 'thin', celsius: 0 })).toBe('clear');
      expect(after(weather, { pressure: 'standard' })).toBe(weather);
    },
  );

  it('keeps a sandstorm in any air but none', () => {
    expect(after('sandstorm', { pressure: 'vacuum' })).toBe('clear');
    expect(after('sandstorm', { pressure: 'trace', celsius: 90 })).toBe(
      'sandstorm',
    );
  });

  it.each(['moderate', 'strong'] as const)(
    'keeps a %s wind in any air but none',
    (wind) => {
      const windOn = (pressure: Planet['pressure']) =>
        withoutImpossibleWeather({ weather: 'clear', wind }, { pressure }).wind;
      expect(windOn('vacuum')).toBe('none');
      expect(windOn('trace')).toBe(wind);
    },
  );
});

describe('generateRandomConditions on a planet whose weather must fit', () => {
  const HOT_THIN = { pressure: 'thin', celsius: 45 } as const;
  const GROUND = { gravity: 1, atmosphere: 'thin' } as const;

  it('rains, snows and fogs on no hot world with thin air', () => {
    const random = new SeededRandom(3025);
    const drawn = new Set(
      Array.from(
        { length: 2000 },
        () =>
          generateRandomConditions(() => random.next(), GROUND, HOT_THIN)
            .weather,
      ),
    );
    expect([...drawn].sort()).toEqual(['clear', 'sandstorm']);
  });

  // Daylight, sleet, strong wind: what these numbers gave before the option.
  it('changes nothing for the same numbers without it', () => {
    const { random, used } = scripted(0.5, 0.8, 0.9);
    expect(generateRandomConditions(random, GROUND)).toEqual({
      light: 'daylight',
      weather: 'sleet',
      wind: 'strong',
      ...GROUND,
    });
    expect(used()).toBe(3);
  });

  it('replaces a refused result without drawing again', () => {
    const { random, used } = scripted(0.5, 0.8, 0.9);
    expect(
      generateRandomConditions(random, GROUND, { pressure: 'vacuum' }),
    ).toMatchObject({ light: 'daylight', weather: 'clear', wind: 'none' });
    expect(used()).toBe(3);
  });
});
