/** What prisoners are worth, the offers for them and how they leave. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  IPrisoner,
  IPrisonerRansomOffer,
} from '@/types/campaign/Prisoner';

import { PILOT_TEMPLATES } from '@/constants/PilotConstants';
import { PilotExperienceLevel } from '@/types/pilot';

/** MekWarrior ransom by experience (Person.java:496-504, e7adc2c). */
const RANSOM_VALUES: Record<PilotExperienceLevel, number> = {
  [PilotExperienceLevel.Green]: 10_000,
  [PilotExperienceLevel.Regular]: 25_000,
  [PilotExperienceLevel.Veteran]: 50_000,
  [PilotExperienceLevel.Elite]: 100_000,
};

/** A prisoner's skills; a regular's where the battle recorded none. */
export function prisonerSkills(prisoner: IPrisoner): {
  readonly gunnery: number;
  readonly piloting: number;
} {
  const regular = PILOT_TEMPLATES[PilotExperienceLevel.Regular].skills;
  return {
    gunnery: prisoner.gunnery ?? regular.gunnery,
    piloting: prisoner.piloting ?? regular.piloting,
  };
}

/**
 * Our rule: the best level whose template skills, added up, the prisoner
 * matches or beats; otherwise green.
 */
export function prisonerExperience(prisoner: IPrisoner): PilotExperienceLevel {
  const { gunnery, piloting } = prisonerSkills(prisoner);
  return (
    [
      PilotExperienceLevel.Elite,
      PilotExperienceLevel.Veteran,
      PilotExperienceLevel.Regular,
    ].find((one) => {
      const { skills } = PILOT_TEMPLATES[one];
      return gunnery + piloting <= skills.gunnery + skills.piloting;
    }) ?? PilotExperienceLevel.Green
  );
}

const ransomValue = (prisoner: IPrisoner): number =>
  RANSOM_VALUES[prisonerExperience(prisoner)];

const totalValue = (prisoners: readonly IPrisoner[]): number =>
  prisoners.reduce((sum, one) => sum + ransomValue(one), 0);

const offerFor = (
  prisoners: readonly IPrisoner[],
  amount: number,
  offeredOn: string,
): IPrisonerRansomOffer => ({
  prisonerIds: prisoners.map(({ id }) => id),
  amount: Math.round(amount),
  offeredOn,
});

/**
 * The monthly offer: the best tenth of the prisoners, at least one, at a
 * fifth of their value (PrisonerRansomEvent.java:58-60,97-124, e7adc2c).
 */
export function monthlyRansomOffer(
  prisoners: readonly IPrisoner[],
  offeredOn: string,
): IPrisonerRansomOffer {
  const best = [...prisoners]
    .sort((a, b) => ransomValue(b) - ransomValue(a))
    .slice(0, Math.max(1, Math.ceil(prisoners.length * 0.1)));
  return offerFor(best, totalValue(best) / 5, offeredOn);
}

/** The end of a contract: all of them at full value (PrisonerMissionEndEvent.java:278-286). */
export function contractEndRansomOffer(
  prisoners: readonly IPrisoner[],
  offeredOn: string,
): IPrisonerRansomOffer {
  return offerFor(prisoners, totalValue(prisoners), offeredOn);
}

/**
 * The campaign fields after these prisoners are gone. An open offer drops
 * them and its amount shrinks by their share of its value.
 */
export function withoutPrisoners(
  campaign: Pick<ICampaign, 'prisoners' | 'prisonerRansomOffer'>,
  gone: readonly string[],
): Pick<ICampaign, 'prisoners' | 'prisonerRansomOffer'> {
  const held = campaign.prisoners ?? [];
  const left = held.filter((one) => !gone.includes(one.id));
  const offer = campaign.prisonerRansomOffer;
  const offered = held.filter((one) => offer?.prisonerIds.includes(one.id));
  const still = offered.filter((one) => !gone.includes(one.id));
  return {
    prisoners: left.length ? left : undefined,
    prisonerRansomOffer:
      offer && still.length
        ? offerFor(
            still,
            (offer.amount * totalValue(still)) / totalValue(offered),
            offer.offeredOn,
          )
        : undefined,
  };
}
