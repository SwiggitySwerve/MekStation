/** The sky of each climate in the 3D view, and what light and weather do to it. */
import type { SiteClimate } from '@/types/battlefield/SiteProfile';
import type {
  IEnvironmentalConditions,
  LightCondition,
} from '@/types/gameplay/EnvironmentalConditions';

import {
  battleConditions,
  type BattleWeather,
  chosenLight,
  chosenWeather,
} from '@/constants/scenario/battleConditions';

import { mixTabletopColor } from '../tabletop/tabletopColor';

export interface IClimateSky {
  /** Where the land ends. The land fades into it. */
  readonly horizon: string;
  readonly middle: string;
  readonly top: string;
  readonly stars?: true;
}

export const CLIMATE_SKY: Readonly<Record<SiteClimate, IClimateSky>> = {
  temperate: { horizon: '#a9c0c2', middle: '#6297bd', top: '#356892' },
  wet: { horizon: '#a3b0ae', middle: '#7c929c', top: '#536e7d' },
  tropical: { horizon: '#a8c9bf', middle: '#4b9dba', top: '#1f6c94' },
  dry: { horizon: '#c4bb9c', middle: '#88a5ae', top: '#4f7a95' },
  desert: { horizon: '#dcc59d', middle: '#cdaf82', top: '#8f9492' },
  scorched: { horizon: '#d0935a', middle: '#ab6b44', top: '#693e35' },
  cold: { horizon: '#b6c5cb', middle: '#87a3b5', top: '#547891' },
  frozen: { horizon: '#ccd7dc', middle: '#a9becb', top: '#7c9aae' },
  airless: {
    horizon: '#1c1d21',
    middle: '#0a0b0e',
    top: '#030304',
    stars: true,
  },
  toxic: { horizon: '#a9a767', middle: '#858b50', top: '#4d5b3d' },
  volcanic: { horizon: '#85604f', middle: '#5d4946', top: '#302c30' },
};

/** A colour each of the three turns into, and how far. */
interface ISkyChange {
  readonly toward: readonly [horizon: string, middle: string, top: string];
  readonly share: number;
  readonly stars?: true;
}

const all = (colour: string): ISkyChange['toward'] => [colour, colour, colour];

const LIGHT: Readonly<Partial<Record<LightCondition, ISkyChange>>> = {
  dusk: { toward: ['#d98f62', '#7b6284', '#28304f'], share: 0.75 },
  full_moon: {
    toward: ['#33435a', '#18233c', '#0a1022'],
    share: 0.9,
    stars: true,
  },
  moonless: {
    toward: ['#1d2636', '#0e1524', '#060a14'],
    share: 0.94,
    stars: true,
  },
  pitch_black: { toward: ['#0d1017', '#07090e', '#030407'], share: 0.97 },
  glare: { toward: all('#f6eccb'), share: 0.5 },
  solar_flare: { toward: all('#f3c56f'), share: 0.5 },
};

const WEATHER: Readonly<Partial<Record<BattleWeather, ISkyChange>>> = {
  light_rain: { toward: all('#85919a'), share: 0.75 },
  heavy_rain: { toward: all('#616c74'), share: 0.8 },
  snow: { toward: all('#bcc6cc'), share: 0.75 },
  light_fog: { toward: all('#b4bcbc'), share: 0.75 },
  heavy_fog: { toward: all('#b4bcbc'), share: 0.92 },
  blowing_sand: { toward: all('#c49d68'), share: 0.85 },
};

function changed(
  sky: IClimateSky,
  change: ISkyChange | undefined,
): IClimateSky {
  if (!change) return sky;
  const { toward, share, stars } = change;
  return {
    horizon: mixTabletopColor(sky.horizon, toward[0], share),
    middle: mixTabletopColor(sky.middle, toward[1], share),
    top: mixTabletopColor(sky.top, toward[2], share),
    ...(stars && { stars }),
  };
}

const made = new Map<string, IClimateSky>();

/**
 * The sky of a climate under the recorded light and weather, which neither
 * contradicts: weather veils it, then the light falls. The same object for the
 * same sky, so that nothing is painted again when a new session tells it.
 */
export function skyOf(
  climate: SiteClimate,
  conditions: Partial<IEnvironmentalConditions> = {},
): IClimateSky {
  // Which weather an air can carry: none in vacuum, but sand in a trace of it.
  const weather = chosenWeather(battleConditions(conditions));
  // The sky is black by day where there is no air or hardly any.
  if (climate === 'airless' && weather === 'clear') return CLIMATE_SKY.airless;
  const light = chosenLight(conditions.light ?? 'daylight');
  const key = `${climate} ${light} ${weather}`;
  const known = made.get(key);
  if (known) return known;
  const { stars, ...sky } = changed(
    changed(CLIMATE_SKY[climate], WEATHER[weather]),
    LIGHT[light],
  );
  const result = stars && weather === 'clear' ? { ...sky, stars } : sky;
  made.set(key, result);
  return result;
}
