import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { calculateAge } from '@/lib/campaign/events/eventProbability';
import {
  effectiveFatigue,
  fatigueTurnoverModifier,
} from '@/lib/campaign/fatigue/fatigue';
import {
  EXPERIENCE_RANK,
  experienceRank,
} from '@/lib/campaign/personnel/supportSkills';
import { birthDateOf } from '@/lib/campaign/progression/aging';
import { isOfficer } from '@/lib/campaign/ranks/rankService';
import { campaignRankSystem } from '@/lib/campaign/ranks/rankSystems';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';

/** Whole months a promotion counts as recent, the last one included. */
const MONTHS_FOR_RECENT_PROMOTION = 6;

/** From this age people retire rather than look for a better place. */
export const RETIREMENT_AGE = 50;
/** People sign for three years. MekHQ `Person` MONTHS_OF_SERVICE (e7adc2c). */
const SERVICE_CONTRACT_MONTHS = 36;

/** What age adds, oldest first: MekHQ `getAgeMod` (e7adc2c). */
const AGE_MODIFIERS = [
  [105, 8],
  [95, 7],
  [85, 6],
  [75, 5],
  [65, 4],
  [RETIREMENT_AGE, 3],
  [21, 0],
  [0, -1],
] as const;

/** What a loyalty score adds, highest first: MekHQ `getLoyaltyModifier`. */
const LOYALTY_MODIFIERS = [
  [18, -3],
  [17, -2],
  [15, -1],
  [7, 0],
  [5, 1],
  [4, 2],
  [-Infinity, 3],
] as const;

const FOUNDER_MODIFIER = -2;
const OFFICER_MODIFIER = -1;
const RECENT_PROMOTION_MODIFIER = -1;
const SERVICE_CONTRACT_MODIFIER = -3;
const COMMANDER_LOYALTY = 2;

function toDate(value: Date | string | undefined): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Returns -2 if the roster entry is a founder, 0 otherwise.
 *
 * NPC behavior: PROCESS — departure rolls apply to everyone; founder flag
 * lives on the roster entry so NPCs with `isFounder` set are treated
 * identically to PCs.
 */
export function getFounderModifier(
  entry: ICampaignRosterEntry,
  _pilot: IPilot | null,
): number {
  return entry.isFounder ? FOUNDER_MODIFIER : 0;
}

/**
 * Returns -1 while at most 6 whole months have passed since the promotion, so
 * until the day before the seventh; 0 otherwise. MekHQ
 * `RetirementDefectionTracker`, "Recent Promotion Modifier" (e7adc2c).
 *
 * NPC behavior: PROCESS — `lastPromotionDate` lives on the roster entry so
 * this modifier fires for NPCs and PCs alike.
 */
export function getRecentPromotionModifier(
  entry: ICampaignRosterEntry,
  _pilot: IPilot | null,
  campaign: ICampaign,
): number {
  const now = toDate(campaign.currentDate);
  const promotionDate = toDate(
    entry.lastPromotionDate as Date | string | undefined,
  );

  if (!now || !promotionDate) return 0;

  return monthsBetween(promotionDate, now) <= MONTHS_FOR_RECENT_PROMOTION
    ? RECENT_PROMOTION_MODIFIER
    : 0;
}

/** Whole months between two days, 0 when the second comes first. */
export function monthsBetween(from: Date, to: Date): number {
  const months =
    (to.getUTCFullYear() - from.getUTCFullYear()) * 12 +
    (to.getUTCMonth() - from.getUTCMonth()) -
    (to.getUTCDate() < from.getUTCDate() ? 1 : 0);
  return Math.max(0, months);
}

export function monthsOfService(
  entry: ICampaignRosterEntry,
  campaign: ICampaign,
): number {
  const hired = toDate(entry.hireDate);
  const now = toDate(campaign.currentDate);
  return hired && now ? monthsBetween(hired, now) : 0;
}

/** The day this person's service contract runs out. */
export function serviceContractEnd(entry: ICampaignRosterEntry): Date | null {
  const hired = toDate(entry.hireDate);
  if (!hired) return null;
  const end = new Date(hired);
  end.setUTCMonth(end.getUTCMonth() + SERVICE_CONTRACT_MONTHS);
  return end;
}

export function isUnderContract(
  entry: ICampaignRosterEntry,
  campaign: ICampaign,
): boolean {
  const end = serviceContractEnd(entry);
  const now = toDate(campaign.currentDate);
  return end !== null && now !== null && now < end;
}

export function ageOn(
  entry: ICampaignRosterEntry,
  pilot: IPilot | null,
  campaign: ICampaign,
): number | null {
  const now = toDate(campaign.currentDate);
  const birth = toDate(birthDateOf(entry, pilot));
  return now && birth ? calculateAge(birth, now.toISOString()) : null;
}

/**
 * An unknown age changes nothing, and nobody retires for age while under
 * contract.
 */
export function getAgeModifier(
  entry: ICampaignRosterEntry,
  pilot: IPilot | null,
  campaign: ICampaign,
): number {
  const age = ageOn(entry, pilot, campaign);
  if (age === null) return 0;
  const value = AGE_MODIFIERS.find(([from]) => age >= from)?.[1] ?? 0;
  return value > 0 && isUnderContract(entry, campaign) ? 0 : value;
}

/**
 * Returns the number of permanent injuries the entry carries.
 *
 * NPC behavior: PROCESS — injuries live on the roster entry so NPCs and PCs
 * are treated identically.
 */
export function getInjuryModifier(
  entry: ICampaignRosterEntry,
  _pilot: IPilot | null,
): number {
  return (entry.injuries ?? []).filter(
    (injury) => injury.permanent && !injury.hasProsthetic,
  ).length;
}

/** Officers and the commander, staff as well as pilots, are more likely to stay. */
export function getOfficerModifier(
  entry: ICampaignRosterEntry,
  _pilot: IPilot | null,
  campaign: ICampaign,
): number {
  return entry.isCommander ||
    isOfficer(entry, campaignRankSystem(campaign.options.rankSystemCode))
    ? OFFICER_MODIFIER
    : 0;
}

/** Someone under contract who leaves breaks it. */
export function getServiceContractModifier(
  entry: ICampaignRosterEntry,
  _pilot: IPilot | null,
  campaign: ICampaign,
): number {
  return isUnderContract(entry, campaign) ? SERVICE_CONTRACT_MODIFIER : 0;
}

/**
 * Others want skilled people: Green -1, Regular 0, Veteran +1, Elite +2, until
 * they reach the age of retirement.
 */
export function getSkillDesirabilityModifier(
  entry: ICampaignRosterEntry,
  pilot: IPilot | null,
  campaign: ICampaign,
): number {
  const age = ageOn(entry, pilot, campaign);
  if (age !== null && age >= RETIREMENT_AGE) return 0;
  return (
    experienceRank(entry, pilot) -
    EXPERIENCE_RANK[MarketExperienceLevel.REGULAR]
  );
}

/** People from before loyalty was rolled count as neither loyal nor disloyal. */
export function getLoyaltyModifier(entry: ICampaignRosterEntry): number {
  if (entry.loyalty === undefined) return 0;
  const score = entry.loyalty + (entry.isCommander ? COMMANDER_LOYALTY : 0);
  return LOYALTY_MODIFIERS.find(([from]) => score >= from)?.[1] ?? 0;
}

/** Listed only while fatigue is on: `RetirementDefectionTracker.java:487-495`. */
export function getFatigueModifier(
  entry: ICampaignRosterEntry,
  pilot: IPilot | null,
  campaign: ICampaign,
): number {
  return fatigueTurnoverModifier(effectiveFatigue(entry, pilot, campaign));
}
