/**
 * What skill training is worth in C-bills. The one owner of that price: the
 * upgrade buttons, the refusal, whoever charges for an upgrade and the hire
 * price by training all ask here.
 *
 * MekHQ e7adc2c `SkillTrainingCosts.java`: a step costs money only when it
 * reaches a new experience level of Regular or better. Every skill here is a
 * profession skill.
 */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { IPersonnelMarketOffer } from '@/types/campaign/markets/marketTypes';
import type { IPilotSkills } from '@/types/pilot/PilotInterfaces';

import { EXPERIENCE_RANK } from '@/lib/campaign/personnel/supportSkills';
import { formatCBills, wholeCBills } from '@/types/campaign/Money';

export type SkillTrainingTerms = Partial<
  Pick<ICampaignOptions, 'trainingCostsMoney' | 'trainingCostMultiplier'>
>;

/**
 * Support points of one profession skill level, by MekHQ experience level:
 * 0 Ultra-Green, 1 Green, 2 Regular, 3 Veteran, 4 Elite, 5 Heroic,
 * 6 Legendary (SkillTrainingCosts.java:68).
 */
const SUPPORT_POINTS = [0, 0, 100, 200, 700, 1200, 1200] as const;

/** ChaosCampaignUtilities.java:40. */
const CBILLS_PER_SUPPORT_POINT = 10_000;

const REGULAR = 2;

/**
 * The skill level at which Green, Regular, Veteran, Elite, Heroic and
 * Legendary begin. A rating here is a target number of a skill with base 8, so
 * its level is 8 minus the rating (SkillType.java:1627-1658, Mek piloting and
 * Mek gunnery; unset levels default at :581-586).
 */
const LEVEL_STARTS: Readonly<Record<keyof IPilotSkills, readonly number[]>> = {
  gunnery: [2, 4, 5, 6, 7, 9],
  piloting: [2, 3, 4, 5, 6, 7],
};

/** MekHQ experience level (0 to 6) of a gunnery or piloting rating. */
function experienceOf(skill: keyof IPilotSkills, rating: number): number {
  return LEVEL_STARTS[skill].filter((start) => 8 - rating >= start).length;
}

/** C-bills of every priced level up to `experience`, before any multiplier. */
function accumulatedCost(experience: number): number {
  const points = SUPPORT_POINTS.slice(0, experience + 1).reduce<number>(
    (sum, one) => sum + one,
    0,
  );
  return points * CBILLS_PER_SUPPORT_POINT;
}

/**
 * C-bills to lower `rating` by one; 0 while the campaign does not charge for
 * training or the step reaches no new level of Regular or better.
 */
export function skillTrainingPrice(
  skill: keyof IPilotSkills,
  rating: number,
  { trainingCostsMoney, trainingCostMultiplier = 1 }: SkillTrainingTerms,
): number {
  if (!trainingCostsMoney || rating <= 0) return 0;
  const next = experienceOf(skill, rating - 1);
  if (next <= experienceOf(skill, rating) || next < REGULAR) return 0;
  return Math.round(
    (SUPPORT_POINTS[next] ?? 0) *
      CBILLS_PER_SUPPORT_POINT *
      trainingCostMultiplier,
  );
}

/** Why the campaign cannot pay `price` for training, if it cannot. */
export function skillTrainingRefusal(
  price: number,
  funds: number,
): string | undefined {
  return price > 0 && price > funds
    ? `Training costs ${formatCBills(price)} and the campaign has ${wholeCBills(funds)}.`
    : undefined;
}

/**
 * C-bills the training of a recruit would have cost
 * (SkillTrainingCosts.java `getAccumulatedSkillTrainingCosts`). A combat
 * recruit is priced by both ratings; support staff have one skill, at their
 * experience level.
 */
export function recruitTrainingCost({
  skills,
  experienceLevel,
}: Pick<IPersonnelMarketOffer, 'skills' | 'experienceLevel'>): number {
  const { gunnery, piloting } = skills;
  if (gunnery === undefined || piloting === undefined)
    return accumulatedCost(EXPERIENCE_RANK[experienceLevel]);
  return (
    accumulatedCost(experienceOf('gunnery', gunnery)) +
    accumulatedCost(experienceOf('piloting', piloting))
  );
}
