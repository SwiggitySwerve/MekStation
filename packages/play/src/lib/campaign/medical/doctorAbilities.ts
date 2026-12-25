/**
 * What a doctor can buy beside their level: Edge, which rolls a failed
 * treatment again, and three abilities that only Alternate Medical reads. Edge
 * is for everyone who treats patients. The abilities need a Regular doctor or
 * better, which nobody is in a second job.
 * Prices, needs and limits are MekHQ's: `CampaignOption.java` at e7adc2c6f and
 * `defaultspa.xml` in its data. Pathologic Insight is about diseases, which
 * nobody here catches.
 */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import {
  EXPERIENCE_RANK,
  isDoctor,
  medicalLevel,
} from '@/lib/campaign/personnel/supportSkills';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';

/** `EDGE_COST` and `MAXIMUM_EDGE`. */
const EDGE_COST = 10;
export const MAXIMUM_EDGE = 10;
/** Said to whoever has that many. */
export const ALL_EDGE = 'They have all the Edge anyone can have.';

export type DoctorAbilityId =
  | 'trauma_surgeon'
  | 'holistic_care'
  | 'prosthesis_technician';

interface IDoctorAbility {
  readonly id: DoctorAbilityId;
  readonly name: string;
  readonly description: string;
  readonly baseCost: number;
  readonly level: MarketExperienceLevel;
}

export const DOCTOR_ABILITIES: readonly IDoctorAbility[] = [
  {
    id: 'trauma_surgeon',
    name: 'Trauma Surgeon',
    description:
      "A patient's injuries make their treatment harder by one injury less.",
    baseCost: 100,
    level: MarketExperienceLevel.REGULAR,
  },
  {
    id: 'holistic_care',
    name: 'Expert Holistic Care',
    description:
      'Each day an injury has a 1 in 20 chance to come two days closer to healing instead of one.',
    baseCost: 200,
    level: MarketExperienceLevel.VETERAN,
  },
  {
    id: 'prosthesis_technician',
    name: 'Experienced Prosthesis Technician',
    description:
      'An implant in the same limb makes treatment harder by 3 instead of 4.',
    baseCost: 100,
    level: MarketExperienceLevel.REGULAR,
  },
];

export const hasDoctorAbility = (
  entry: ICampaignRosterEntry,
  id: DoctorAbilityId,
): boolean => entry.doctorAbilities?.includes(id) ?? false;

type PriceTerms = Partial<Pick<ICampaignOptions, 'xpCostMultiplier'>>;

const price = (base: number, { xpCostMultiplier }: PriceTerms) =>
  Math.max(1, Math.round(base * (xpCostMultiplier ?? 1)));

export const edgeCost = (terms: PriceTerms): number => price(EDGE_COST, terms);

export const doctorAbilityCost = (
  { baseCost }: IDoctorAbility,
  terms: PriceTerms,
): number => price(baseCost, terms);

/** Whether treating patients is this person's first job. */
export const isFullTimeDoctor = ({
  primaryRole,
}: Pick<ICampaignRosterEntry, 'primaryRole'>): boolean =>
  isDoctor({ primaryRole });

/**
 * Why this doctor cannot learn the ability, whatever they can pay. A doctor
 * from before staff had levels works as a Veteran does.
 */
export function doctorAbilityRefusal(
  entry: ICampaignRosterEntry,
  { id, level }: IDoctorAbility,
): string | undefined {
  if (hasDoctorAbility(entry, id)) return 'They already have this ability.';
  const own = medicalLevel(entry) ?? MarketExperienceLevel.VETERAN;
  return EXPERIENCE_RANK[own] < EXPERIENCE_RANK[level]
    ? `Needs a ${level[0]!.toUpperCase()}${level.slice(1)} doctor.`
    : undefined;
}

const isoDay = (date: Date) => date.toISOString().slice(0, 10);

/**
 * The Edge points this person can still use on `date`. Used points come back
 * every Monday, once that day's patients have been treated
 * (`EDGE_REFRESH_PERIOD`).
 */
export function edgeLeft(
  { edge = 0, edgeSpent }: ICampaignRosterEntry,
  date: Date,
): number {
  const spent =
    edgeSpent && isoDay(date) <= edgeSpent.until ? edgeSpent.points : 0;
  return Math.max(0, edge - spent);
}

/** Use one point, or undefined when none is left. */
export function spendEdge(
  entry: ICampaignRosterEntry,
  date: Date,
): Pick<ICampaignRosterEntry, 'edgeSpent'> | undefined {
  const left = edgeLeft(entry, date);
  if (left === 0) return undefined;
  const monday = new Date(date);
  monday.setUTCDate(date.getUTCDate() + ((8 - date.getUTCDay()) % 7));
  return {
    edgeSpent: {
      points: (entry.edge ?? 0) - left + 1,
      until: isoDay(monday),
    },
  };
}
