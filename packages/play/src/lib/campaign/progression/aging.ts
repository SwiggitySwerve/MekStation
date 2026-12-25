/**
 * Birth dates and birthdays of the people in a campaign. These functions only
 * compute; `processors/agingProcessor.ts` writes the results.
 */

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { experienceRank } from '@/lib/campaign/personnel/supportSkills';

import { roll1d6 } from '../utils/campaignDice';

const COMING_OF_AGE = 16;
const COMING_OF_AGE_XP = 5;

/** The birthdays at which old age changes traits, when aging effects are on. */
const OLD_AGE_BIRTHDAYS: readonly number[] = [61, 71, 81, 91, 101];

/**
 * From `from` on, each of those birthdays takes the good trait, or else leaves
 * the flaw: Aging.java:146 and AgingMilestone.java:45 (MekHQ e7adc2c).
 */
const OLD_AGE_TRAITS = [
  {
    from: 71,
    good: 'toughness',
    goodName: 'Toughness',
    flaw: 'glassJaw',
    flawName: 'Glass Jaw',
  },
  {
    from: 61,
    good: 'fastLearner',
    goodName: 'Fast Learner',
    flaw: 'slowLearner',
    flawName: 'Slow Learner',
  },
] as const;

/** The birth date of a person: the campaign's own, else the vault pilot's. */
export function birthDateOf(
  entry: Pick<ICampaignRosterEntry, 'birthDate'>,
  pilot: Pick<IPilot, 'birthDate'> | null | undefined,
): string | Date | undefined {
  return entry.birthDate ?? pilot?.birthDate;
}

/**
 * Rolls a `YYYY-MM-DD` birth date for someone of this experience: 14 plus
 * three (Green) to nine (Elite) dice, each six adding one more die less one,
 * at least 16, born on a random day of the year so that they are that old on
 * `today`.
 * Utilities.java:1160 and AbstractPersonnelGenerator.java:251 (MekHQ e7adc2c).
 */
export function rollBirthDate(
  entry: ICampaignRosterEntry,
  pilot: IPilot | null,
  random: () => number,
  today: Date,
): string {
  const die = () => roll1d6(random);
  const dice = 2 * experienceRank(entry, pilot) + 1;
  let age = 14;
  for (let count = 0; count < dice; count++) {
    const roll = die();
    age += roll === 6 ? roll + die() - 1 : roll;
  }
  const birth = new Date(
    Date.UTC(
      today.getUTCFullYear() - Math.max(16, age),
      0,
      1 + Math.floor(random() * 365),
    ),
  );
  if (birth.toISOString().slice(5, 10) > today.toISOString().slice(5, 10)) {
    birth.setUTCFullYear(birth.getUTCFullYear() - 1);
  }
  return birth.toISOString().slice(0, 10);
}

/**
 * What the birthdays after `agedTo`, up to `age`, do to a person: 5 experience
 * at 16 and, with aging effects on, the trait changes of old age. Returns the
 * roster patch (without `agedTo`) and one sentence for each birthday that
 * changed something.
 */
export function passBirthdays(
  entry: ICampaignRosterEntry,
  agedTo: number,
  age: number,
  useAgingEffects: boolean,
): { patch: Partial<ICampaignRosterEntry>; news: string[] } {
  let patch: Partial<ICampaignRosterEntry> = {};
  let traits = entry.traits ?? {};
  const news: string[] = [];
  for (let birthday = agedTo + 1; birthday <= age; birthday++) {
    if (birthday === COMING_OF_AGE) {
      patch = {
        ...patch,
        xp: entry.xp + COMING_OF_AGE_XP,
        campaignXpEarned: entry.campaignXpEarned + COMING_OF_AGE_XP,
      };
      news.push(
        `${entry.pilotName} turned ${birthday} and has come of age: +${COMING_OF_AGE_XP} experience.`,
      );
    }
    if (!useAgingEffects || !OLD_AGE_BIRTHDAYS.includes(birthday)) continue;
    const changes: string[] = [];
    for (const { from, good, goodName, flaw, flawName } of OLD_AGE_TRAITS) {
      if (birthday < from) continue;
      if (traits[good]) {
        traits = { ...traits, [good]: false };
        changes.push(`lost ${goodName}`);
      } else if (!traits[flaw]) {
        traits = { ...traits, [flaw]: true };
        changes.push(`gained ${flawName}`);
      }
    }
    if (changes.length === 0) continue;
    patch = { ...patch, traits };
    news.push(
      `${entry.pilotName} turned ${birthday} and has ${changes.join(' and ')}.`,
    );
  }
  return { patch, news };
}
