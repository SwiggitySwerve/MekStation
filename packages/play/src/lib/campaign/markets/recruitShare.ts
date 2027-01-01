/**
 * How many of a day's applicants a world keeps, for a campaign that asks for it
 * (`populationLimitsRecruits`). MekHQ e7adc2c6f
 * market/personnelMarket/markets/PersonnelMarketMekHQ.java scales a month's
 * rolls by the population (:387-402). Ours draws a few people a day, so the
 * whole day is drawn and each applicant stays with that share as a chance.
 *
 * @module campaign/markets/recruitShare
 */
import type { ICampaign } from '@/types/campaign/Campaign';

import { isInTransit } from '@/lib/campaign/isInTransit';
import { starMap } from '@/lib/starmap/starMap';

/** From this many people on, everyone applies (:115, :375-379). */
export const FULL_RECRUITMENT_POPULATION = 7_500_000;

/**
 * The share of `population`, at most 1 and at least one roll in a month of
 * `daysInMonth` days (:387-402).
 */
export function recruitShare(population: number, daysInMonth: number): number {
  return Math.max(
    Math.min(population / FULL_RECRUITMENT_POPULATION, 1),
    1 / daysInMonth,
  );
}

const daysInMonthOf = (date: Date): number =>
  new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0),
  ).getUTCDate();

/**
 * Whether a world of `population` keeps fewer than half of the applicants in
 * the month of `date`: what the screens call rare.
 */
export function recruitsAreRare(population: number, date: Date): boolean {
  return recruitShare(population, daysInMonthOf(date)) < 0.5;
}

/**
 * What is said of a world with rare recruits where there is no count to give:
 * an abandoned one, or one with no population recorded. None otherwise.
 */
export function uncountedRecruitsLine({
  name,
  population,
  isAbandoned,
}: {
  readonly name: string;
  readonly population?: number;
  readonly isAbandoned?: boolean;
}): string | undefined {
  // `isAbandoned` only says that nobody owns it: a world never found has no
  // owner either, and some without one have people.
  if (population === undefined)
    return `No population is recorded for ${name}, so applicants are very rare.`;
  if (isAbandoned && population === 0)
    return `${name} is abandoned, so applicants are very rare.`;
  return undefined;
}

/**
 * The chance that one applicant of `campaign.currentDate` stays: 1 with the
 * option off, 0 while the company travels (:246-253), 1 with no system recorded
 * (Terra) or one the star map does not know. The star map is read only for a
 * recorded system, and must then be loaded.
 */
export function recruitChance(campaign: ICampaign): number {
  const { arrivesOn, currentDate, currentSystemId, options } = campaign;
  if (!options.populationLimitsRecruits) return 1;
  if (isInTransit(arrivesOn, currentDate)) return 0;
  if (!currentSystemId) return 1;
  const map = starMap();
  if (!map.findSystem(currentSystemId, currentDate)) return 1;
  // The people of the whole system (:376); none recorded counts as empty.
  return recruitShare(
    map.systemPopulationOn(currentSystemId, currentDate) ?? 0,
    daysInMonthOf(currentDate),
  );
}
