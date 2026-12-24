/**
 * Personnel Market - Generates random personnel for hire in campaign
 *
 * Provides daily personnel generation with role-weighted selection,
 * experience-based expiration, and hire cost calculation.
 * Only MekHQ style is implemented; CamOps styles are stubs.
 *
 * Based on MekHQ PersonnelMarket.java, simplified for MVP.
 *
 * @module lib/campaign/markets/personnelMarket
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { IPersonnelMarketOffer } from '@/types/campaign/markets/marketTypes';

import {
  createDailyRandom,
  resolveCampaignSeed,
} from '@/lib/campaign/utils/campaignRng';
import { RECRUIT_SALARY_MONTHS } from '@/lib/finances/salaryRoles';
import { monthlySalary } from '@/lib/finances/salaryService';
import { CampaignType } from '@/types/campaign/CampaignType';
import {
  CampaignPersonnelRole,
  getRoleCategory,
  type RoleCategory,
} from '@/types/campaign/enums/CampaignPersonnelRole';
import {
  PersonnelMarketStyle,
  MarketExperienceLevel,
} from '@/types/campaign/markets/marketTypes';
import { itemAt } from '@/utils/indexed';

import { recruitTrainingCost } from '../progression/skillTrainingCost';
import { recruitRosterEntry } from './hiredRecruit';

// =============================================================================
// Types
// =============================================================================

/** Injectable random function for testability. */
export type RandomFn = () => number;

// =============================================================================
// Constants
// =============================================================================

/** Shared by creation, local first-open recovery and the daily processor. */
export const PERSONNEL_MARKET_STREAM_ID = 'personnel-market';

/** Combat roles available on the personnel market. */
const COMBAT_ROLES: readonly CampaignPersonnelRole[] = Object.freeze([
  CampaignPersonnelRole.PILOT,
  CampaignPersonnelRole.AEROSPACE_PILOT,
  CampaignPersonnelRole.VEHICLE_DRIVER,
  CampaignPersonnelRole.BATTLE_ARMOUR,
  CampaignPersonnelRole.SOLDIER,
]);

/** How many applicants are of a combat trade. */
const COMBAT_SHARE = 0.6;

/** Ground crews on an average day: 2 applicants, one combat trade of these. */
const GROUND_CREWS_A_DAY = (2 * COMBAT_SHARE) / COMBAT_ROLES.length;

/**
 * VTOL pilots beside ground vehicle crews in MekHQ's market tables, by the
 * weights NewPersonnelMarket.java:1188 (MekHQ e7adc2c6f) picks from: mm-data
 * 50f7efef data/universe/markets/personnelMarket,
 * innerSphereMarketMekHQ.yaml:116 over :109 and clanMarketMekHQ.yaml:109 over
 * :102.
 */
const VTOL_PER_GROUND_CREW = { innerSphere: 222 / 1888, clan: 114 / 943 };

/** Support roles available on the personnel market. */
const SUPPORT_ROLES: readonly CampaignPersonnelRole[] = Object.freeze([
  CampaignPersonnelRole.MEK_TECH,
  CampaignPersonnelRole.MECHANIC,
  CampaignPersonnelRole.DOCTOR,
  CampaignPersonnelRole.MEDIC,
  CampaignPersonnelRole.ADMIN_LOGISTICS,
  CampaignPersonnelRole.ADMIN_HR,
]);

const FIRST_NAMES: readonly string[] = Object.freeze([
  'Alexander',
  'Natasha',
  'Morgan',
  'Hanse',
  'Katrina',
  'Victor',
  'Kai',
  'Phelan',
  'Aidan',
  'Joanna',
  'Takashi',
  'Melissa',
]);

const LAST_NAMES: readonly string[] = Object.freeze([
  'Kerensky',
  'Davion',
  'Steiner',
  'Liao',
  'Marik',
  'Kurita',
  'Allard',
  'Ward',
  'Pryde',
  'Sortek',
  'Cameron',
  'Hazen',
]);

/** Expiration days by experience level. */
const EXPIRATION_DAYS: Record<MarketExperienceLevel, number> = {
  [MarketExperienceLevel.ELITE]: 3,
  [MarketExperienceLevel.VETERAN]: 7,
  [MarketExperienceLevel.REGULAR]: 14,
  [MarketExperienceLevel.GREEN]: 30,
};

/** Skill level by experience (lower is better in BattleTech). */
const SKILL_BY_EXPERIENCE: Record<MarketExperienceLevel, number> = {
  [MarketExperienceLevel.GREEN]: 5,
  [MarketExperienceLevel.REGULAR]: 4,
  [MarketExperienceLevel.VETERAN]: 3,
  [MarketExperienceLevel.ELITE]: 2,
};

/** Base hire cost by role category. */
const BASE_COST: Record<RoleCategory, number> = {
  combat: 50000,
  support: 30000,
  civilian: 15000,
};

/** Cost multiplier by experience level. */
const EXPERIENCE_COST_MULTIPLIER: Record<MarketExperienceLevel, number> = {
  [MarketExperienceLevel.GREEN]: 0.5,
  [MarketExperienceLevel.REGULAR]: 1.0,
  [MarketExperienceLevel.VETERAN]: 2.0,
  [MarketExperienceLevel.ELITE]: 4.0,
};

// =============================================================================
// Core Functions
// =============================================================================

/** Returns expiration days for a given experience level. */
export function getExpirationDays(experience: MarketExperienceLevel): number {
  return EXPIRATION_DAYS[experience];
}

/** Returns 1-3 daily recruits (MekHQ style). */
export function calculateDailyRecruits(random: RandomFn): number {
  return Math.floor(random() * 3) + 1;
}

/** Selects a random role: 60% combat, 40% support. VTOL crews come apart. */
export function selectRandomRole(random: RandomFn): CampaignPersonnelRole {
  if (random() < COMBAT_SHARE) {
    const index = Math.floor(random() * COMBAT_ROLES.length);
    return itemAt(COMBAT_ROLES, index);
  }
  const index = Math.floor(random() * SUPPORT_ROLES.length);
  return itemAt(SUPPORT_ROLES, index);
}

/** Selects experience level: GREEN=40%, REGULAR=35%, VETERAN=20%, ELITE=5%. */
export function selectExperienceLevel(random: RandomFn): MarketExperienceLevel {
  const roll = random();
  if (roll < 0.4) return MarketExperienceLevel.GREEN;
  if (roll < 0.75) return MarketExperienceLevel.REGULAR;
  if (roll < 0.95) return MarketExperienceLevel.VETERAN;
  return MarketExperienceLevel.ELITE;
}

/** Returns default skills for a role and experience level. */
export function generateDefaultSkills(
  role: CampaignPersonnelRole,
  experience: MarketExperienceLevel,
): Record<string, number> {
  const level = SKILL_BY_EXPERIENCE[experience];
  const category = getRoleCategory(role);

  if (category === 'combat') {
    return { gunnery: level, piloting: level };
  }
  return { technician: level };
}

/** Calculates C-bill hire cost based on role category and experience. */
export function calculateHireCost(
  role: CampaignPersonnelRole,
  experience: MarketExperienceLevel,
): number {
  const category = getRoleCategory(role);
  const base = BASE_COST[category] ?? BASE_COST.civilian;
  return base * EXPERIENCE_COST_MULTIPLIER[experience];
}

/**
 * What a new offer costs to hire, by the campaign's `hirePriceRule`
 * (MekHQ RecruitmentCosts.java): two months of the salary the table gives for
 * the recruit's job and skill, or what their training would have cost. MekHQ
 * has no flat pay, so the table counts even where the campaign pays everyone
 * alike. Without the rule, the fixed price by job and experience.
 */
export function offerHireCost(
  options: ICampaignOptions,
  offer: Pick<
    IPersonnelMarketOffer,
    'id' | 'name' | 'role' | 'skills' | 'experienceLevel'
  >,
  hireDate: Date,
): number {
  if (options.hirePriceRule === 'salary') {
    const hired = recruitRosterEntry(offer, hireDate);
    return Math.round(
      RECRUIT_SALARY_MONTHS *
        monthlySalary(hired, null, {
          ...options,
          useRoleBasedSalaries: true,
        }).amount,
    );
  }
  if (options.hirePriceRule === 'training')
    return Math.round(
      recruitTrainingCost(offer) * (options.hireTrainingMultiplier ?? 1.5),
    );
  return calculateHireCost(offer.role, offer.experienceLevel);
}

/** Generates a random name from first/last name arrays. */
export function generateRandomName(random: RandomFn): string {
  const firstIndex = Math.floor(random() * FIRST_NAMES.length);
  const lastIndex = Math.floor(random() * LAST_NAMES.length);
  return `${FIRST_NAMES[firstIndex]} ${LAST_NAMES[lastIndex]}`;
}

/** Adds days to an ISO date string, returns YYYY-MM-DD. */
export function addDays(dateStr: string, days: number): string {
  const date = new Date(dateStr);
  date.setUTCDate(date.getUTCDate() + days);
  return itemAt(date.toISOString().split('T'), 0);
}

// =============================================================================
// Market Operations
// =============================================================================

function isPersonnelMarketEnabled(campaign: ICampaign): boolean {
  return (
    (campaign.options.personnelMarketStyle ?? PersonnelMarketStyle.DISABLED) !==
    PersonnelMarketStyle.DISABLED
  );
}

/** One applicant for `role`: experience, then name, from the given dice. */
function applicant(
  campaign: ICampaign,
  id: string,
  role: CampaignPersonnelRole,
  random: RandomFn,
): IPersonnelMarketOffer {
  const currentDate = itemAt(campaign.currentDate.toISOString().split('T'), 0);
  const experience = selectExperienceLevel(random);
  const recruit = {
    id,
    name: generateRandomName(random),
    role,
    experienceLevel: experience,
    skills: generateDefaultSkills(role, experience),
  };
  return {
    ...recruit,
    hireCost: offerHireCost(campaign.options, recruit, campaign.currentDate),
    expirationDate: addDays(currentDate, getExpirationDays(experience)),
  };
}

/**
 * The day's VTOL pilot, on the few days there is one. Rolled from dice of its
 * own, so the other applicants are those of a market without VTOL crews.
 */
function vtolApplicant(
  campaign: ICampaign,
  marketId: string,
  multiplier: number,
): IPersonnelMarketOffer[] {
  const random = createDailyRandom(
    campaign,
    campaign.currentDate,
    `${PERSONNEL_MARKET_STREAM_ID}-vtol`,
  );
  const share =
    campaign.campaignType === CampaignType.CLAN
      ? VTOL_PER_GROUND_CREW.clan
      : VTOL_PER_GROUND_CREW.innerSphere;
  if (random() >= GROUND_CREWS_A_DAY * share * multiplier) return [];
  const role = CampaignPersonnelRole.VEHICLE_CREW_VTOL;
  return [applicant(campaign, `${marketId}-vtol`, role, random)];
}

/** Generates personnel offers for a single day. */
export function generatePersonnelForDay(
  campaign: ICampaign,
  random: RandomFn,
): IPersonnelMarketOffer[] {
  if (!isPersonnelMarketEnabled(campaign)) {
    return [];
  }

  // NewPersonnelMarket.java:1251-1258; never below a tenth (:110).
  const multiplier = Math.max(
    0.1,
    campaign.options.personnelMarketApplicantMultiplier ?? 1,
  );
  const count = Math.round(calculateDailyRecruits(random) * multiplier);
  const currentDate = itemAt(campaign.currentDate.toISOString().split('T'), 0);
  const marketId = `pmo-${campaign.id}-${resolveCampaignSeed(campaign)}-${currentDate}`;
  const offers: IPersonnelMarketOffer[] = [];

  for (let i = 0; i < count; i++) {
    const role = selectRandomRole(random);
    offers.push(applicant(campaign, `${marketId}-${i}`, role, random));
  }

  return [...offers, ...vtolApplicant(campaign, marketId, multiplier)];
}

/**
 * Seed an absent source market before its first save, or on a local legacy
 * campaign's first open. Empty saved pools are exhausted, not uninitialized.
 * Guests receive source facts and must never invent their own applicants.
 */
export function initializePersonnelMarket(
  campaign: ICampaignWithCommand,
): ICampaignWithCommand {
  if (
    campaign.personnelMarket !== undefined ||
    campaign.coopSession?.mode === 'guest' ||
    !isPersonnelMarketEnabled(campaign)
  )
    return campaign;
  return {
    ...campaign,
    personnelMarket: generatePersonnelForDay(
      campaign,
      createDailyRandom(
        campaign,
        campaign.currentDate,
        PERSONNEL_MARKET_STREAM_ID,
      ),
    ),
  };
}

/** Removes offers whose expirationDate is before currentDate. */
export function removeExpiredOffers(
  offers: readonly IPersonnelMarketOffer[],
  currentDate: string,
): IPersonnelMarketOffer[] {
  return offers.filter((offer) => offer.expirationDate >= currentDate);
}

/** Finds and returns an offer by ID for hiring. */
export function hirePerson(
  offerId: string,
  offers: readonly IPersonnelMarketOffer[],
): { hired: IPersonnelMarketOffer | null; reason?: string } {
  const offer = offers.find((o) => o.id === offerId);
  if (!offer) {
    return { hired: null, reason: 'Offer not found' };
  }
  return { hired: offer };
}
