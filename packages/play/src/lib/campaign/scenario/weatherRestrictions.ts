/**
 * The weather a planet's air and heat rule out, for a campaign that asks for
 * it. The limits are MegaMek's (WeatherRestriction.java:49-133, 173-186,
 * commit 48fcb2f64), which MekHQ applies to what it rolls for a scenario. The
 * sandstorm limit is MekHQ's own (AtBScenario.java:411-446, commit e7adc2c6f).
 *
 * @module campaign/scenario/weatherRestrictions
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IBattleSite } from '@/types/campaign/ContractBattle';
import type { IContract } from '@/types/campaign/Mission';
import type { IScenarioConditions } from '@/types/campaign/scenario/scenarioTypes';
import type { PlanetPressure } from '@/types/starmap/StarSystem';

import { starMap } from '@/lib/starmap/starMap';

/** What of a planet decides which weather it can have. */
export interface IWeatherPlanet {
  readonly pressure: PlanetPressure | 'standard';
  /** In °C. Absent when nobody recorded it, and then no heat rules anything out. */
  readonly celsius?: number;
}

/** Snow and sleet need less than this, in °C. */
const FROZEN_BELOW = 30;

/** The drawn conditions without what this planet cannot have. */
export function withoutImpossibleWeather(
  drawn: Pick<IScenarioConditions, 'weather' | 'wind'>,
  planet: IWeatherPlanet,
): Pick<IScenarioConditions, 'weather' | 'wind'> {
  const vacuum = planet.pressure === 'vacuum';
  const thin =
    vacuum || planet.pressure === 'trace' || planet.pressure === 'thin';
  const hot = planet.celsius !== undefined && planet.celsius >= FROZEN_BELOW;
  const { weather, wind } = drawn;
  const refused =
    weather === 'sandstorm'
      ? vacuum
      : weather === 'snow' || weather === 'sleet'
        ? thin || hot
        : thin;
  return {
    weather: refused ? 'clear' : weather,
    wind: vacuum ? 'none' : wind,
  };
}

/**
 * The planet of a contract as the rule above reads it, or nothing when the
 * campaign does not ask for weather that fits. The heat is that of the battle's
 * site where it has one. Needs the star map (loadStarMap).
 */
export function weatherLimits(
  { options }: Pick<ICampaign, 'options'>,
  { systemId }: Pick<IContract, 'systemId'>,
  date: Date,
  site?: IBattleSite,
): IWeatherPlanet | undefined {
  if (!options.weatherFitsPlanet) return undefined;
  const id = starMap().resolveId(systemId);
  const { pressure = 'standard', celsius } = id
    ? starMap().planetOn(id, date)
    : {};
  return { pressure, celsius: site?.profile.celsius ?? celsius };
}
