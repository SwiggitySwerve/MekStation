/**
 * Solo pilot orders between deployments: clinic care for the wounded,
 * simulator practice and paid skill training for pilots fit for duty, and
 * the passive recovery that elapsed days give every wounded pilot.
 *
 * Planning only. Nothing here writes; the caller applies a chosen order's
 * `pilot` and `skills` and applies passive recovery to everyone else.
 *
 * The day price is a provisional Solo clinic and simulator price. It is not
 * an upstream parity value. Skill costs and vocational XP come from their
 * campaign owners.
 */
import type { ICampaign, ICampaignOptions } from '@/types/campaign/Campaign';
import type {
  SerializedCampaignRosterEntry,
  SerializedCampaignRosterState,
} from '@/types/campaign/SerializedCampaign';
import type { IPilot, IPilotSkills } from '@/types/pilot/PilotInterfaces';

import { SKILL_CATALOG } from '@/constants/campaign/skillCatalog';
import {
  isValidSkillValue,
  isValidWoundsValue,
  MIN_SKILL_VALUE,
} from '@/constants/PilotConstants';
import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';
import {
  canReturnToDuty,
  hasLeftoverWounds,
  isRosterPilotDeployable,
  isRosterPilotRecovering,
  recoveryDaysOn,
  recovered,
} from '@/lib/campaign/personnel/statusRules';
import { formatCBills } from '@/types/campaign/Money';
import { plural } from '@/utils/formatting/plural';
import { entryAt } from '@/utils/indexed';

import type { ISoloRecoveryWork } from './soloRecoveryWork';

import { addCampaignDays } from '../campaignCalendar';
import { workingDoctors } from '../medical/doctorCapacity';
import { healInjuries } from '../medical/healing';
import { deserializeRosterEntry } from '../persistence/rosterEntry';
import { keptSkills, laterTrades } from '../personnel/tradeSkills';
import { campaignSkillUpgradeCost } from '../progression/combatSkillUpgrade';
import { skillTrainingPrice } from '../progression/skillTrainingCost';
import { awardVocationalXP } from '../progression/xpAwards';

/** Provisional Solo price for one clinic or simulator day, in C-bills. */
export const SOLO_PILOT_DAY_PRICE = 1000;

type TrainableSkill = keyof IPilotSkills;
const TRAINABLE_SKILLS: readonly TrainableSkill[] = ['gunnery', 'piloting'];

/** Why this pilot's medical record cannot be used, if it cannot. */
function recoveryBlocker(
  entry: SerializedCampaignRosterEntry,
): string | undefined {
  if (
    !isValidWoundsValue(entry.wounds) ||
    !Number.isSafeInteger(entry.recoveryTime) ||
    entry.recoveryTime < 0
  )
    return 'The medical record has an invalid wound count or recovery time.';
  return undefined;
}

/** A stored count, or undefined when the record is missing or invalid. */
function storedCount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? value
    : undefined;
}

/** Back on duty: everything that can heal has healed. */
function returnedToDuty(
  entry: SerializedCampaignRosterEntry,
): SerializedCampaignRosterEntry {
  const injuries = entry.injuries?.filter(({ permanent }) => permanent);
  return { ...entry, ...recovered(entry), ...(injuries ? { injuries } : {}) };
}

/**
 * Apply `days` of passive recovery. A Wounded or Critical pilot's counter
 * and injuries drop by the elapsed days: one injury after another, or under
 * Advanced Medical all of them at once, the counter then being the longest
 * one's. No doctor treats anyone here and nothing is rolled: an untreated
 * injury simply rests, it neither stalls nor becomes permanent. Under
 * Alternate Medical no injury heals without a roll, so this changes nothing
 * and the day's checks do the healing (`runSoloDayChecks`). Some older
 * saves already restored Active after the last day of recovery but retained
 * the wound count.
 */
export function recoverPilotOverTime(
  entry: SerializedCampaignRosterEntry,
  days: number,
  medicalSystem?: MedicalSystem,
): SerializedCampaignRosterEntry {
  if (!Number.isInteger(days) || days < 0)
    throw new RangeError(`Elapsed days must be a whole number, got ${days}`);
  if (
    days === 0 ||
    (!hasLeftoverWounds(entry) &&
      (medicalSystem === MedicalSystem.ALTERNATE ||
        !isRosterPilotRecovering(entry))) ||
    recoveryBlocker(entry)
  )
    return entry;
  const { injuries, recoveryTime, wounds } = healInjuries(
    entry,
    days,
    medicalSystem === MedicalSystem.ADVANCED,
  );
  return canReturnToDuty(injuries, recoveryTime)
    ? returnedToDuty(entry)
    : {
        ...entry,
        recoveryTime,
        wounds,
        ...(entry.injuries ? { injuries } : {}),
      };
}

/** The dates and options that decide how far a day of rest heals someone. */
type RestCampaign = Pick<ICampaign, 'options' | 'currentDate'>;

/** Ten years; a longer record is reported by its stored counter. */
const LONGEST_REST = 3650;

/** Days of recovery made up on the `index`th day from the campaign's date. */
function healedOn(campaign: RestCampaign, index: number): number {
  return recoveryDaysOn(
    campaign.options,
    addCampaignDays(campaign.currentDate, index),
  );
}

/**
 * `recoverPilotOverTime` after `days` calendar days from the campaign's date,
 * each making up what an ordinary campaign day makes up at the healing speed.
 * Wounds left over from a finished recovery clear on any day.
 */
export function restPilot(
  entry: SerializedCampaignRosterEntry,
  campaign: RestCampaign,
  days: number,
): SerializedCampaignRosterEntry {
  let healing = 0;
  for (let index = 0; index < days; index += 1)
    healing += healedOn(campaign, index);
  return recoverPilotOverTime(
    entry,
    hasLeftoverWounds(entry) ? days : healing,
    campaign.options.medicalSystem,
  );
}

/**
 * The calendar days of rest until a recovering pilot is back on duty, at least
 * one. It counts the injuries still open, which can outlast the stored counter
 * after a change of medical system.
 */
export function restDaysNeeded(
  entry: SerializedCampaignRosterEntry,
  campaign: RestCampaign,
): number {
  let healing = 0;
  for (let index = 0; index < LONGEST_REST; index += 1) {
    healing += healedOn(campaign, index);
    const rested = recoverPilotOverTime(
      entry,
      healing,
      campaign.options.medicalSystem,
    );
    if (canReturnToDuty(rested.injuries, rested.recoveryTime)) return index + 1;
  }
  return Math.max(1, entry.recoveryTime);
}

/**
 * The lengths of rest worth offering for this pilot: none when a day changes
 * nothing, else a day, and until a recovering pilot is back on duty. Alternate Medical promises no such day: a week holds the one
 * check of somebody without a doctor, and with one the last check comes after
 * `recoveryTime` days at the earliest.
 */
export function restsToOffer(
  entry: SerializedCampaignRosterEntry,
  campaign: RestCampaign,
  { pilots }: Pick<SerializedCampaignRosterState, 'pilots'>,
): number[] {
  if (recoverPilotOverTime(entry, 1) === entry) return [];
  if (!isRosterPilotRecovering(entry)) return [1];
  if (campaign.options.medicalSystem !== MedicalSystem.ALTERNATE)
    return [1, restDaysNeeded(entry, campaign)];
  return workingDoctors(pilots.map(deserializeRosterEntry)).length
    ? [1, 7, Math.max(1, entry.recoveryTime)]
    : [1, 7];
}

/**
 * The clinic takes one day a wound under Standard or Advanced Medical and
 * returns the pilot to duty. It is offered only when that beats the days of rest left
 * at the campaign's healing speed.
 */
function careOrder(
  entry: SerializedCampaignRosterEntry,
  campaign: RestCampaign,
): ISoloRecoveryWork {
  const base = {
    kind: 'care' as const,
    pilotId: entry.pilotId,
    title: `Clinic care for ${entry.pilotName}`,
    stock: [],
  };
  const blocker =
    campaign.options.medicalSystem === MedicalSystem.ALTERNATE
      ? 'Under Alternate Medical every injury heals by its own checks, so the clinic cannot promise a day. Rest, and hire a doctor for a check every day.'
      : recoveryBlocker(entry);
  if (blocker)
    return { ...base, days: 0, cost: 0, details: [], blocked: blocker };
  const { wounds } = entry;
  const rest = restDaysNeeded(entry, campaign);
  const days = Math.max(1, wounds);
  const cost = days * SOLO_PILOT_DAY_PRICE;
  const blocked =
    rest <= days
      ? `Rest alone returns ${entry.pilotName} to duty in ${plural(rest, 'day')}`
      : undefined;
  const injuries =
    entry.injuries?.filter(({ permanent }) => permanent).length ?? 0;
  return {
    ...base,
    details: [
      `${plural(wounds, 'wound')}, ${plural(rest, 'day')} of rest left`,
      `${plural(days, 'clinic day')} at ${formatCBills(SOLO_PILOT_DAY_PRICE)} a day`,
      `Returns to active duty after ${plural(days, 'day')}`,
      ...(injuries > 0
        ? [
            `Tracked ${injuries === 1 ? 'injury' : 'injuries'} unchanged (${injuries})`,
          ]
        : []),
    ],
    days,
    cost,
    ...(blocked ? { blocked } : { pilot: returnedToDuty(entry) }),
  };
}

function practiceOrder(
  entry: SerializedCampaignRosterEntry,
  dailyXP: number,
  days = 1,
  skill?: string,
): ISoloRecoveryWork {
  const xp = storedCount(entry.xp);
  const earned = storedCount(entry.campaignXpEarned);
  const amount = dailyXP * days;
  const nextXP = xp === undefined ? undefined : storedCount(xp + amount);
  const nextEarned =
    earned === undefined ? undefined : storedCount(earned + amount);
  const trained =
    nextXP !== undefined && nextEarned !== undefined && amount > 0
      ? { ...entry, xp: nextXP, campaignXpEarned: nextEarned }
      : undefined;
  return {
    kind: 'practice',
    pilotId: entry.pilotId,
    title: skill
      ? `${entry.pilotName} · ${days} days of practice for ${skill}`
      : `Simulator practice for ${entry.pilotName}`,
    details: [
      `${plural(days, 'simulator day')} at ${formatCBills(SOLO_PILOT_DAY_PRICE)} a day`,
      nextXP === undefined
        ? 'Campaign XP unknown'
        : `Campaign XP ${xp} → ${nextXP} (+${amount})`,
      'Career XP stays the same.',
      ...(skill
        ? [
            `Earn enough XP for ${skill}. Confirm the skill purchase separately.`,
          ]
        : []),
    ],
    days,
    cost: days * SOLO_PILOT_DAY_PRICE,
    stock: [],
    ...(trained
      ? { pilot: trained }
      : {
          blocked:
            nextXP === undefined || nextEarned === undefined
              ? 'XP record is missing or outside the supported range'
              : 'Simulator XP is off in campaign options',
        }),
  };
}

function trainOrder(
  skill: TrainableSkill,
  entry: SerializedCampaignRosterEntry,
  pilot: IPilot,
  options: ICampaignOptions,
): ISoloRecoveryWork {
  const catalog = entryAt(SKILL_CATALOG, skill);
  const name = catalog.name;
  const rating: unknown = pilot.skills?.[skill];
  const xp = storedCount(entry.xp);
  const common = {
    kind: 'train' as const,
    pilotId: entry.pilotId,
    days: 1,
    cost: SOLO_PILOT_DAY_PRICE,
    stock: [],
  };
  const price = `1 simulator day at ${formatCBills(SOLO_PILOT_DAY_PRICE)}`;
  const xpNow = xp === undefined ? 'Campaign XP unknown' : `Campaign XP ${xp}`;

  if (typeof rating !== 'number' || !isValidSkillValue(rating))
    return {
      ...common,
      title: `Train ${entry.pilotName} in ${name}`,
      details: [price, xpNow],
      blocked: `${name} record is missing`,
    };

  const next = rating - 1;
  const title = `Train ${entry.pilotName} in ${name} ${rating} → ${next}`;
  if (rating === MIN_SKILL_VALUE)
    return {
      ...common,
      title: `Train ${entry.pilotName} in ${name} ${rating}`,
      details: [price, xpNow],
      blocked: `${name} ${rating} is already the best rating`,
    };

  const level = catalog.targetNumber - rating;
  if (level < 0)
    return {
      ...common,
      title,
      details: [price, xpNow],
      blocked: `${name} ${rating} is outside the campaign skill table`,
    };

  const cost = campaignSkillUpgradeCost(skill, rating, {
    traits: entry.traits,
    xpCostMultiplier: options.xpCostMultiplier,
  });
  if (cost === undefined)
    return {
      ...common,
      title,
      details: [price, xpNow],
      blocked: 'The campaign XP cost could not be verified.',
    };
  const training = { skill: name, xpCost: cost };
  const fee = skillTrainingPrice(skill, rating, options);
  const details = [
    `${name} ${rating} → ${next} (lower is better)`,
    xp === undefined || xp < cost
      ? `Costs ${cost} XP. ${xpNow}.`
      : `Campaign XP ${xp} → ${xp - cost} (${cost} XP)`,
    price,
    ...(fee > 0 ? [`Training costs ${formatCBills(fee)}`] : []),
  ];
  if (xp === undefined)
    return { ...common, title, details, blocked: 'XP record is missing' };
  if (xp < cost)
    return {
      ...common,
      training,
      title,
      details,
      blocked: `${entry.pilotName} has ${xp} XP and needs ${cost} XP.`,
    };
  return {
    ...common,
    cost: common.cost + fee,
    training,
    title,
    details,
    pilot: {
      ...entry,
      ...keptSkills(entry, skill, pilot.skills, options),
      xp: xp - cost,
    },
    skills: { ...pilot.skills, [skill]: next },
  };
}

/** Training in the skills of later trades, which the roster entry holds. */
function laterTradeOrders(
  entry: SerializedCampaignRosterEntry,
  pilot: IPilot,
  options: ICampaignOptions,
): ISoloRecoveryWork[] {
  const xp = storedCount(entry.xp);
  return laterTrades(entry, pilot.skills, {
    ...options,
    traits: entry.traits,
  }).flatMap(({ trade, steps }) =>
    steps.flatMap(({ name, rating, value, cost }) => {
      if (cost === undefined || xp === undefined) return [];
      const skill = `${trade} ${entryAt(SKILL_CATALOG, rating).name}`;
      const short = xp < cost;
      return [
        {
          kind: 'train' as const,
          pilotId: entry.pilotId,
          days: 1,
          cost: SOLO_PILOT_DAY_PRICE,
          stock: [],
          title: `Train ${entry.pilotName} in ${skill} ${value} → ${value - 1}`,
          training: { skill, xpCost: cost },
          details: [
            `${skill} ${value} → ${value - 1} (lower is better)`,
            short
              ? `Costs ${cost} XP. Campaign XP ${xp}.`
              : `Campaign XP ${xp} → ${xp - cost} (${cost} XP)`,
            `1 simulator day at ${formatCBills(SOLO_PILOT_DAY_PRICE)}`,
          ],
          ...(short
            ? {
                blocked: `${entry.pilotName} has ${xp} XP and needs ${cost} XP.`,
              }
            : {
                pilot: {
                  ...entry,
                  tradeSkills: { ...entry.tradeSkills, [name]: value - 1 },
                  xp: xp - cost,
                },
              }),
        },
      ];
    }),
  );
}

/**
 * Every order this pilot can take now, in display order. Wounded and
 * Critical pilots get clinic care; uninjured pilots fit for duty get
 * practice and one training order per combat skill. Killed, missing and
 * departed pilots, and a vault record for someone else, get nothing.
 */
export function soloPilotOrders(
  entry: SerializedCampaignRosterEntry,
  pilot: IPilot,
  campaign: RestCampaign,
): ISoloRecoveryWork[] {
  const { options } = campaign;
  if (pilot.id !== entry.pilotId) return [];
  if (isRosterPilotRecovering(entry)) return [careOrder(entry, campaign)];
  if (
    !isRosterPilotDeployable(entry) ||
    entry.wounds !== 0 ||
    !canReturnToDuty(entry.injuries, entry.recoveryTime)
  )
    return [];
  const training = [
    ...TRAINABLE_SKILLS.map((skill) =>
      trainOrder(skill, entry, pilot, options),
    ),
    ...laterTradeOrders(entry, pilot, options),
  ];
  const dailyXP =
    storedCount(
      awardVocationalXP(deserializeRosterEntry(entry), pilot, options)?.amount,
    ) ?? 0;
  const oneDay = practiceOrder(entry, dailyXP);
  const practice = [oneDay];
  // Offer a shortcut to the next XP threshold, preserving the one-day choice
  // and requiring a separate confirmation for the actual skill purchase.
  const [next] = training
    .flatMap(({ training: target }) =>
      target && target.xpCost > entry.xp ? [target] : [],
    )
    .sort((a, b) => a.xpCost - b.xpCost);
  if (next && !oneDay.blocked) {
    const days = Math.ceil((next.xpCost - entry.xp) / dailyXP);
    if (days > 1 && Number.isSafeInteger(days))
      practice.push(practiceOrder(entry, dailyXP, days, next.skill));
  }
  return [...practice, ...training];
}
