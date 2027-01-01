/**
 * Draws random environmental conditions for scenarios.
 *
 * @module campaign/scenario/scenarioConditions
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContract } from '@/types/campaign/Mission';

import { GRAVITY_RANGE } from '@/constants/scenario/battleConditions';
import { selectActiveContracts } from '@/lib/campaign/campaignCommandSelectors';
import { starMap } from '@/lib/starmap/starMap';
import { type IScenarioConditions } from '@/types/campaign/scenario/scenarioTypes';
import { itemAt } from '@/utils/indexed';

import { type RandomFn } from './battleChance';
import {
  type IWeatherPlanet,
  withoutImpossibleWeather,
} from './weatherRestrictions';

// =============================================================================
// Condition Generation
// =============================================================================

/**
 * How often each condition comes up, in thousandths: MekHQ's odds on plains
 * (mm-data 50f7efe TerrainConditionsOddsManifest.yaml, "standard" light,
 * weather, fog and sand, "high" wind). What a battle here does not tell apart
 * is added up: light snow, light fog and light wind count as nothing, every
 * rain above light is heavy, and a storm or tornado is the gale MekHQ tones
 * tornadoes down to (AtBScenario.java:423-427, e7adc2c). MekHQ rolls fog and
 * sand beside the rain; here one of them comes at a time.
 */
type Odds<T> = readonly (readonly [T, number])[];

const LIGHT_ODDS: Odds<NonNullable<IScenarioConditions['light']>> = [
  ['daylight', 680],
  ['dusk', 180],
  ['full_moon', 60],
  ['glare', 10],
  ['moonless', 60],
  ['solar_flare', 9],
  ['pitch_black', 1],
];

const WEATHER_ODDS: Odds<NonNullable<IScenarioConditions['weather']>> = [
  ['clear', 580],
  ['light_rain', 70],
  ['heavy_rain', 125],
  ['sleet', 30],
  ['snow', 45],
  ['fog', 50],
  ['sandstorm', 100],
];

const WIND_ODDS: Odds<NonNullable<IScenarioConditions['wind']>> = [
  ['none', 700],
  ['moderate', 187],
  ['strong', 113],
];

function drawFrom<T>(odds: Odds<T>, random: RandomFn): T {
  let left = random() * odds.reduce((sum, [, weight]) => sum + weight, 0);
  const drawn = odds.find(([, weight]) => (left -= weight) < 0);
  return (drawn ?? itemAt(odds, odds.length - 1))[0];
}

/**
 * Whether a day of this campaign may offer a contract battle, which is fought
 * in the planet's gravity and air and so needs the star map (loadStarMap).
 */
export function mayOfferContractBattle(campaign: ICampaign): boolean {
  return (
    campaign.options.useAtBScenarios === true &&
    selectActiveContracts(campaign).length > 0
  );
}

/**
 * Gravity, air and extreme temperature of the planet a contract is fought on,
 * as MekHQ e7adc2c6f sets them (AtBDynamicScenarioFactory.java:2135-2142,
 * Planet.java:641-678): 1 G and standard air where nobody recorded them.
 * Gravity stays within what a battle can be set up with, very high pressure
 * counts as high, and air that only burns is left out because it harms nothing
 * a battle here has. An asteroid belt has no weather and no wind, whatever a
 * scenario draws. Needs the star map (loadStarMap).
 */
export function contractPlanetConditions(
  { systemId }: Pick<IContract, 'systemId'>,
  date: Date,
): Pick<
  IScenarioConditions,
  'gravity' | 'atmosphere' | 'taint' | 'taintKind' | 'temperature'
> &
  Partial<Pick<IScenarioConditions, 'weather' | 'wind'>> {
  const id = starMap().resolveId(systemId);
  const { gravity, pressure, taint, temperature, kind } = id
    ? starMap().planetOn(id, date)
    : {};
  return {
    gravity: Math.min(
      GRAVITY_RANGE.max,
      Math.max(GRAVITY_RANGE.min, gravity || 1),
    ),
    atmosphere: pressure === 'very_high' ? 'high' : (pressure ?? 'standard'),
    ...(taint &&
      !taint.endsWith('_flame') && {
        taint: taint.startsWith('toxic') ? 'toxic' : 'tainted',
        taintKind: taint.endsWith('_poison') ? 'poison' : 'caustic',
      }),
    ...(temperature !== undefined && { temperature }),
    ...(kind === 'belt' && { weather: 'clear', wind: 'none' }),
  };
}

/**
 * Generate random scenario conditions.
 *
 * Creates a complete set of environmental conditions for a scenario.
 *
 * - Light, weather and wind: by MekHQ's odds (above)
 * - Gravity, air and temperature: the planet's (`contractPlanetConditions`)
 *
 * @param random - Random number generator function (0 to 1)
 * @param planet - Gravity, air and temperature of the planet the battle is on
 * @param fits - Given, the drawn weather and wind this planet cannot have are
 *   replaced (`withoutImpossibleWeather`); the numbers used stay the same
 * @returns The scenario's conditions
 *
 * @example
 * const conditions = generateRandomConditions(Math.random, {
 *   gravity: 0.8,
 *   atmosphere: 'thin',
 * });
 */
export function generateRandomConditions(
  random: RandomFn,
  planet: ReturnType<typeof contractPlanetConditions>,
  fits?: IWeatherPlanet,
): IScenarioConditions {
  const light = drawFrom(LIGHT_ODDS, random);
  const drawn = {
    weather: drawFrom(WEATHER_ODDS, random),
    wind: drawFrom(WIND_ODDS, random),
  };

  return {
    light,
    ...(fits ? withoutImpossibleWeather(drawn, fits) : drawn),
    ...planet,
  };
}
