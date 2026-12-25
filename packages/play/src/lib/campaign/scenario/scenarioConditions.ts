/**
 * Scenario conditions generation and effects system
 *
 * Generates random environmental conditions for scenarios and determines
 * force composition restrictions based on those conditions.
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
// Condition Effects Interface
// =============================================================================

/**
 * Effects of scenario conditions on force composition.
 *
 * Determines which unit types are restricted or banned based on
 * environmental conditions like gravity, atmosphere, etc.
 *
 * @example
 * const effects = getConditionEffects({ gravity: 0.15 });
 * if (effects.noTanks) {
 *   // Cannot deploy tanks in this scenario
 * }
 */
export interface IConditionEffect {
  /** Tanks are banned from this scenario */
  readonly noTanks: boolean;

  /** Conventional infantry are banned from this scenario */
  readonly noConvInfantry: boolean;

  /** Battle armor are banned from this scenario */
  readonly noBattleArmor: boolean;

  /** Aerospace units are banned from this scenario */
  readonly noAerospace: boolean;

  /** Human-readable description of restrictions */
  readonly description: string;
}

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
 * Atmosphere options for scenario generation.
 */
const ATMOSPHERE_TYPES = [
  'standard',
  'thin',
  'dense',
  'toxic',
  'tainted',
] as const;

/**
 * Whether a day of this campaign may offer a contract battle, which is fought
 * in the planet's gravity and so needs the star map (loadStarMap).
 */
export function mayOfferContractBattle(campaign: ICampaign): boolean {
  return (
    campaign.options.useAtBScenarios === true &&
    selectActiveContracts(campaign).length > 0
  );
}

/**
 * Gravity of the planet a contract is fought on, as MekHQ e7adc2c6f sets it
 * (AtBDynamicScenarioFactory.java:2135): 1 G where nobody recorded it, and
 * within what a battle can be set up with. Needs the star map (loadStarMap).
 */
export function contractGravity(
  { systemId }: Pick<IContract, 'systemId'>,
  date: Date,
): number {
  const id = starMap().resolveId(systemId);
  const gravity = (id && starMap().planetOn(id, date).gravity) || 1;
  return Math.min(GRAVITY_RANGE.max, Math.max(GRAVITY_RANGE.min, gravity));
}

/**
 * Generate random scenario conditions.
 *
 * Creates a complete set of environmental conditions for a scenario.
 *
 * - Light, weather and wind: by MekHQ's odds (above)
 * - Gravity: the planet's (`contractGravity`)
 * - Temperature: random value between -30 and +50 Celsius
 * - Atmosphere: randomly selected from 5 types
 *
 * @param random - Random number generator function (0 to 1)
 * @param gravity - Gravity of the planet the battle is on, in G
 * @returns Complete scenario conditions with all fields populated
 *
 * @example
 * const conditions = generateRandomConditions(Math.random, 0.8);
 * logger.debug(conditions.atmosphere); // 'toxic'
 */
export function generateRandomConditions(
  random: RandomFn,
  gravity: number,
): IScenarioConditions {
  const light = drawFrom(LIGHT_ODDS, random);
  const weather = drawFrom(WEATHER_ODDS, random);

  // Generate temperature (-30 to +50 range)
  const tempRange = 50 - -30;
  const temperature = Math.floor(random() * tempRange - 30);

  // Select atmosphere (5 options)
  const atmosphereIndex = Math.floor(random() * ATMOSPHERE_TYPES.length);
  const atmosphere = ATMOSPHERE_TYPES[atmosphereIndex];

  return {
    light,
    weather,
    wind: drawFrom(WIND_ODDS, random),
    gravity,
    temperature,
    atmosphere,
  };
}

// =============================================================================
// Condition Effects
// =============================================================================

/**
 * Determine force composition restrictions based on scenario conditions.
 *
 * Analyzes environmental conditions and returns which unit types are
 * restricted or banned. Builds a human-readable description of all
 * restrictions.
 *
 * Restriction rules:
 * - Low gravity (≤0.2 G): Tanks banned (too heavy for low-G environment)
 * - Toxic/Tainted atmosphere: Conventional infantry and tanks banned
 *   (require environmental protection)
 *
 * @param conditions - Scenario environmental conditions
 * @returns Effects object with restriction flags and description
 *
 * Not connected: only its tests call it.
 *
 * @example
 * const effects = getConditionEffects({
 *   gravity: 0.15,
 *   atmosphere: 'toxic',
 * });
 * logger.debug(effects.noTanks); // true
 * logger.debug(effects.noConvInfantry); // true
 * logger.debug(effects.description);
 * // "Low gravity restricts tanks. Toxic atmosphere restricts infantry and tanks. "
 */
export function getConditionEffects(
  conditions: IScenarioConditions,
): IConditionEffect {
  let noTanks = false;
  let noConvInfantry = false;
  const noBattleArmor = false;
  const noAerospace = false;
  let description = '';

  // Low gravity restricts tanks
  if (conditions.gravity !== undefined && conditions.gravity <= 0.2) {
    noTanks = true;
    description += 'Low gravity restricts tanks. ';
  }

  // Toxic/tainted atmosphere restricts conventional infantry and tanks
  if (
    conditions.atmosphere === 'toxic' ||
    conditions.atmosphere === 'tainted'
  ) {
    noConvInfantry = true;
    noTanks = true;
    description += 'Toxic atmosphere restricts infantry and tanks. ';
  }

  return {
    noTanks,
    noConvInfantry,
    noBattleArmor,
    noAerospace,
    description,
  };
}
