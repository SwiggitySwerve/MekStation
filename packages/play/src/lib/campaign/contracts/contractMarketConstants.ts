/**
 * Contract Market Constants - Static data for contract generation
 *
 * Holds the frozen lookup tables (contract types, employers) and the
 * numeric tuning constants (payment rates, duration/salvage ranges, group
 * weights) used across the contract market. Extracted from contractMarket.ts
 * so the generation logic stays small and these magic numbers live in one place.
 *
 * @module lib/campaign/contracts/contractMarketConstants
 */

import { EARLIEST_CAMPAIGN_START } from '@/types/campaign/campaignStart';
import {
  AtBContractType,
  type ContractGroup,
} from '@/types/campaign/contracts/contractTypes';

/**
 * Available contract types for random selection.
 */
export const CONTRACT_TYPES: readonly string[] = Object.freeze([
  'Garrison Duty',
  'Recon',
  'Raid',
  'Extraction',
  'Escort',
]);

export const HOUSE_EMPLOYERS: readonly string[] = Object.freeze([
  'Davion',
  'Steiner',
  'Liao',
  'Marik',
  'Kurita',
]);

export const CLAN_EMPLOYERS: readonly string[] = Object.freeze([
  'Wolf',
  'Jade Falcon',
  'Ghost Bear',
]);

export const MERCENARY_EMPLOYERS: readonly string[] = Object.freeze([
  'Kell Hounds',
  "Wolf's Dragoons",
]);

/**
 * Available employer factions for random selection.
 */
export const EMPLOYER_FACTIONS: readonly string[] = Object.freeze([
  ...HOUSE_EMPLOYERS,
  ...CLAN_EMPLOYERS,
  ...MERCENARY_EMPLOYERS,
]);

const EARLIEST_YEAR = Number(EARLIEST_CAMPAIGN_START.slice(0, 4));

/**
 * The years a faction offers and suffers contracts, where they are not all of
 * them (`yearsActive` in mm-data 0.51.01.1: CW.yml, CGB.yml, MERC.KH.yml,
 * MERC.WD.yml). A Clan is met here only from the invasion on.
 */
const EMPLOYER_YEARS: Readonly<
  Record<string, { readonly from: number; readonly to?: number }>
> = {
  Wolf: { from: 3050, to: 3142 },
  'Jade Falcon': { from: 3050 },
  'Ghost Bear': { from: 3050, to: 3103 },
  'Kell Hounds': { from: 3010 },
  "Wolf's Dragoons": { from: 3005 },
};

/**
 * Whether the date is one a campaign can start on. Older campaigns run on the
 * real calendar, where no faction's years fit.
 */
export const isDatedCampaign = (date: Date): boolean =>
  date.getUTCFullYear() >= EARLIEST_YEAR;

/**
 * The older faction names with contracts on a date; all of them for a campaign
 * without a date of its own. With the star map loaded, a market offer takes
 * factions and their years from its data (contractLocation.ts) and reads this
 * only for the mercenary commands' share.
 */
export function employersOn(date: Date): readonly string[] {
  const year = date.getUTCFullYear();
  if (!isDatedCampaign(date)) return EMPLOYER_FACTIONS;
  return EMPLOYER_FACTIONS.filter((faction) => {
    const { from = 0, to = Infinity } = EMPLOYER_YEARS[faction] ?? {};
    return year >= from && year <= to;
  });
}

/** Whether the faction no longer exists on `date`. */
export const hasEnded = (faction: string, date: Date): boolean =>
  date.getUTCFullYear() > (EMPLOYER_YEARS[faction]?.to ?? Infinity);

/**
 * Placeholder BV per unit (until real BV calculator is integrated).
 */
export const PLACEHOLDER_BV_PER_UNIT = 1000;

/**
 * Payment rate: C-bills per BV point.
 */
export const CBILLS_PER_BV = 1000;

/**
 * Placeholder AtB base-pay rates in C-bills per contract month.
 * These intentionally live in one table so later economy tuning does not
 * require changing generation logic.
 */
export const ATB_BASE_PAY_PER_MONTH_BY_TYPE: Readonly<
  Record<AtBContractType, number>
> = Object.freeze({
  [AtBContractType.GARRISON_DUTY]: 120_000,
  [AtBContractType.CADRE_DUTY]: 100_000,
  [AtBContractType.SECURITY_DUTY]: 145_000,
  [AtBContractType.RIOT_DUTY]: 130_000,
  [AtBContractType.RETAINER]: 110_000,
  [AtBContractType.DIVERSIONARY_RAID]: 260_000,
  [AtBContractType.OBJECTIVE_RAID]: 240_000,
  [AtBContractType.RECON_RAID]: 240_000,
  [AtBContractType.EXTRACTION_RAID]: 240_000,
  [AtBContractType.ASSASSINATION]: 300_000,
  [AtBContractType.OBSERVATION_RAID]: 240_000,
  [AtBContractType.GUERRILLA_WARFARE]: 320_000,
  [AtBContractType.ESPIONAGE]: 360_000,
  [AtBContractType.SABOTAGE]: 360_000,
  [AtBContractType.TERRORISM]: 300_000,
  [AtBContractType.PLANETARY_ASSAULT]: 280_000,
  [AtBContractType.RELIEF_DUTY]: 180_000,
  [AtBContractType.PIRATE_HUNTING]: 220_000,
  [AtBContractType.MOLE_HUNTING]: 220_000,
});

export const ATB_MIN_CONTRACT_BASE_PAY = 100_000;

/**
 * Payment multipliers for contract outcomes.
 */
export const PAYMENT_MULTIPLIERS = Object.freeze({
  success: 2.0,
  partial: 1.5,
  failure: 0.5,
});

/**
 * Duration range in days.
 */
export const DURATION_MIN_DAYS = 30;
export const DURATION_MAX_DAYS = 90;

/**
 * Salvage percentage range.
 */
export const SALVAGE_MIN_PERCENT = 40;
export const SALVAGE_MAX_PERCENT = 60;

/**
 * Weights for contract group selection.
 * Garrison is most common, guerrilla is rarest.
 */
export const CONTRACT_GROUP_WEIGHTS: Record<ContractGroup, number> = {
  garrison: 40,
  raid: 30,
  guerrilla: 10,
  special: 20,
};
