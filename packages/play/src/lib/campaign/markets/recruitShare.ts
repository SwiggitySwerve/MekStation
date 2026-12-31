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
  const system = starMap().findSystem(currentSystemId, currentDate);
  if (!system) return 1;
  const monthEnd = Date.UTC(
    currentDate.getUTCFullYear(),
    currentDate.getUTCMonth() + 1,
    0,
  );
  // A system with no population recorded counts as empty.
  return recruitShare(system.population ?? 0, new Date(monthEnd).getUTCDate());
}
