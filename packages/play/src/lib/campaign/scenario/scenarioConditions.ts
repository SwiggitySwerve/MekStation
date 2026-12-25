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
 * Gravity and air of the planet a contract is fought on, as MekHQ e7adc2c6f
 * sets them (AtBDynamicScenarioFactory.java:2135, Planet.java:656): 1 G and
 * standard air where nobody recorded them. Gravity stays within what a battle
 * can be set up with, very high pressure counts as high, and air that only
 * burns is left out because it harms nothing a battle here has. Needs the star
 * map (loadStarMap).
 */
export function contractPlanetConditions(
  { systemId }: Pick<IContract, 'systemId'>,
  date: Date,
): Pick<IScenarioConditions, 'gravity' | 'atmosphere' | 'taint'> {
  const id = starMap().resolveId(systemId);
  const { gravity, pressure, taint } = id ? starMap().planetOn(id, date) : {};
  return {
    gravity: Math.min(
      GRAVITY_RANGE.max,
      Math.max(GRAVITY_RANGE.min, gravity || 1),
    ),
    atmosphere: pressure === 'very_high' ? 'high' : (pressure ?? 'standard'),
    ...(taint &&
      !taint.endsWith('_flame') && {
        taint: taint.startsWith('toxic') ? 'toxic' : 'tainted',
      }),
  };
}

/**
 * Generate random scenario conditions.
 *
 * Creates a complete set of environmental conditions for a scenario.
 *
 * - Light, weather and wind: by MekHQ's odds (above)
 * - Gravity and air: the planet's (`contractPlanetConditions`)
 * - Temperature: random value between -30 and +50 Celsius
 *
 * @param random - Random number generator function (0 to 1)
 * @param planet - Gravity and air of the planet the battle is on
 * @returns Complete scenario conditions with all fields populated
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
): IScenarioConditions {
  const light = drawFrom(LIGHT_ODDS, random);
  const weather = drawFrom(WEATHER_ODDS, random);

  // Generate temperature (-30 to +50 range)
  const tempRange = 50 - -30;
  const temperature = Math.floor(random() * tempRange - 30);

  return {
    light,
    weather,
    wind: drawFrom(WIND_ODDS, random),
    temperature,
    ...planet,
  };
}
