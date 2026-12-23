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
 *
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/specs/personnel-progression/spec.md
 */
import type { ICampaignOptions } from '@/types/campaign/Campaign';
import type { SerializedCampaignRosterEntry } from '@/types/campaign/SerializedCampaign';
import type { IPilot, IPilotSkills } from '@/types/pilot/PilotInterfaces';

import { SKILL_CATALOG } from '@/constants/campaign/skillCatalog';
import {
  isValidSkillValue,
  isValidWoundsValue,
  MIN_SKILL_VALUE,
} from '@/constants/PilotConstants';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { formatCostFull } from '@/utils/formatting/gameValueFormatters';

import type { ISoloRecoveryWork } from './soloRecoveryWork';

import { deserializeRosterEntry } from '../persistence/rosterEntry';
import {
  canReturnToDuty,
  isRosterPilotDeparted,
  isRosterPilotDeployable,
} from '../personnel/statusRules';
import { getSkillImprovementCostWithTraits } from '../progression/skillCostTraits';
import { awardVocationalXP } from '../progression/xpAwards';

/** Provisional Solo price for one clinic or simulator day, in C-bills. */
export const SOLO_PILOT_DAY_PRICE = 1000;

type TrainableSkill = keyof IPilotSkills;
const TRAINABLE_SKILLS: readonly TrainableSkill[] = ['gunnery', 'piloting'];

function isRecovering(entry: SerializedCampaignRosterEntry): boolean {
  return (
    !isRosterPilotDeparted(entry) &&
    (entry.status === CampaignPilotStatus.Wounded ||
      entry.status === CampaignPilotStatus.Critical)
  );
}

/** Solo settlement records a wound count and a recovery clock. A separate
 * medical case must clear its own injuries before Solo can release a pilot.
 */
function recoveryBlocker(
  entry: SerializedCampaignRosterEntry,
): string | undefined {
  if (
    !isValidWoundsValue(entry.wounds) ||
    !Number.isSafeInteger(entry.recoveryTime) ||
    entry.recoveryTime < 0
  )
    return 'The medical record has an invalid wound count or recovery time.';
  if (!canReturnToDuty(entry.injuries, 0))
    return 'An injury still needs treatment through the medical system.';
  return undefined;
}

/** A stored count, or undefined when the record is missing or invalid. */
function storedCount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? value
    : undefined;
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

/** Back on duty: wounds and the recovery counter cleared; injuries kept. */
function returnedToDuty(
  entry: SerializedCampaignRosterEntry,
): SerializedCampaignRosterEntry {
  return {
    ...entry,
    wounds: 0,
    recoveryTime: 0,
    status: CampaignPilotStatus.Active,
  };
}

/**
 * Apply `days` of passive recovery. A Wounded or Critical pilot's counter
 * drops by the elapsed days. Some older saves already restored Active after
 * the last day of recovery but retained the wound count.
 */
export function recoverPilotOverTime(
  entry: SerializedCampaignRosterEntry,
  days: number,
): SerializedCampaignRosterEntry {
  if (!Number.isInteger(days) || days < 0)
    throw new RangeError(`Elapsed days must be a whole number, got ${days}`);
  const residualWounds =
    isRosterPilotDeployable(entry) &&
    entry.wounds > 0 &&
    entry.recoveryTime === 0;
  if (
    days === 0 ||
    (!isRecovering(entry) && !residualWounds) ||
    recoveryBlocker(entry)
  )
    return entry;
  const remaining = Math.max(0, entry.recoveryTime - days);
  return remaining > 0
    ? { ...entry, recoveryTime: remaining }
    : returnedToDuty(entry);
}

function careOrder(entry: SerializedCampaignRosterEntry): ISoloRecoveryWork {
  const base = {
    kind: 'care' as const,
    pilotId: entry.pilotId,
    title: `Clinic care for ${entry.pilotName}`,
    stock: [],
  };
  const blocker = recoveryBlocker(entry);
  if (blocker)
    return { ...base, days: 0, cost: 0, details: [], blocked: blocker };
  const { wounds, recoveryTime } = entry;
  const rest = Math.max(1, recoveryTime);
  const days = Math.max(1, wounds);
  const cost = days * SOLO_PILOT_DAY_PRICE;
  const blocked =
    rest <= days
      ? `Rest alone returns ${entry.pilotName} to duty in ${plural(rest, 'day')}`
      : undefined;
  const injuries = entry.injuries?.length ?? 0;
  return {
    ...base,
    details: [
      `${plural(wounds, 'wound')}, ${plural(rest, 'day')} of rest left`,
      `${plural(days, 'clinic day')} at ${formatCostFull(SOLO_PILOT_DAY_PRICE)} a day`,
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
      `${plural(days, 'simulator day')} at ${formatCostFull(SOLO_PILOT_DAY_PRICE)} a day`,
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

/**
 * XP to lower `rating` by one. The campaign skill level is the catalog base
 * target number minus the vault rating. Trait modifiers come from the skill
 * owner; the campaign XP cost multiplier is applied on top, never below 1.
 */
function trainingCost(
  skill: TrainableSkill,
  level: number,
  entry: SerializedCampaignRosterEntry,
  pilot: IPilot,
  options: ICampaignOptions,
): number | undefined {
  const base = getSkillImprovementCostWithTraits(
    skill,
    level,
    deserializeRosterEntry(entry),
    pilot,
    options,
  );
  const multiplier = options.xpCostMultiplier ?? 1;
  if (!Number.isFinite(multiplier) || multiplier < 0) return undefined;
  return storedCount(Math.max(1, Math.round(base * multiplier)));
}

function trainOrder(
  skill: TrainableSkill,
  entry: SerializedCampaignRosterEntry,
  pilot: IPilot,
  options: ICampaignOptions,
): ISoloRecoveryWork {
  const catalog = SKILL_CATALOG[skill];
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
  const price = `1 simulator day at ${formatCostFull(SOLO_PILOT_DAY_PRICE)}`;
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

  const cost = trainingCost(skill, level, entry, pilot, options);
  if (cost === undefined)
    return {
      ...common,
      title,
      details: [price, xpNow],
      blocked: 'The campaign XP cost could not be verified.',
    };
  const training = { skill: name, xpCost: cost };
  const details = [
    `${name} ${rating} → ${next} (lower is better)`,
    xp === undefined || xp < cost
      ? `Costs ${cost} XP. ${xpNow}.`
      : `Campaign XP ${xp} → ${xp - cost} (${cost} XP)`,
    price,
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
    training,
    title,
    details,
    pilot: { ...entry, xp: xp - cost },
    skills: { ...pilot.skills, [skill]: next },
  };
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
  options: ICampaignOptions,
): ISoloRecoveryWork[] {
  if (pilot.id !== entry.pilotId) return [];
  if (isRecovering(entry)) return [careOrder(entry)];
  if (
    !isRosterPilotDeployable(entry) ||
    entry.wounds !== 0 ||
    !canReturnToDuty(entry.injuries, entry.recoveryTime)
  )
    return [];
  const training = TRAINABLE_SKILLS.map((skill) =>
    trainOrder(skill, entry, pilot, options),
  );
  const dailyXP =
    storedCount(
      awardVocationalXP(deserializeRosterEntry(entry), pilot, options)?.amount,
    ) ?? 0;
  const practice = [practiceOrder(entry, dailyXP)];
  // Offer a shortcut to the next XP threshold, preserving the one-day choice
  // and requiring a separate confirmation for the actual skill purchase.
  const [next] = training
    .flatMap(({ training: target }) =>
      target && target.xpCost > entry.xp ? [target] : [],
    )
    .sort((a, b) => a.xpCost - b.xpCost);
  if (next && !practice[0].blocked) {
    const days = Math.ceil((next.xpCost - entry.xp) / dailyXP);
    if (days > 1 && Number.isSafeInteger(days))
      practice.push(practiceOrder(entry, dailyXP, days, next.skill));
  }
  return [...practice, ...training];
}
