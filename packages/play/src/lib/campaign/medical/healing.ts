/**
 * How injuries get better with rest. The day step, a Solo rest and the game
 * master's skipped days all count the same way: a patient works through the
 * healable injuries one after another, and each one that heals takes a wound
 * with it.
 */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IInjury } from '@/types/campaign/Person';

import { itemAt } from '@/utils/indexed';

/** Days one battle wound takes to heal with rest alone. */
export const DAYS_PER_WOUND = 7;

type Patient = Pick<
  ICampaignRosterEntry,
  'wounds' | 'recoveryTime' | 'injuries'
>;

export interface IHealedPatient {
  readonly injuries: readonly IInjury[];
  readonly recoveryTime: number;
  readonly wounds: number;
  /** The injuries that ended, as they were before. */
  readonly healed: readonly IInjury[];
}

/**
 * Take `days` off the patient's injuries and off the recovery time. People
 * from older saves have wounds and a recovery time but no injuries; only the
 * time counts for them.
 */
export function healInjuries(patient: Patient, days: number): IHealedPatient {
  const healed: IInjury[] = [];
  const injuries: IInjury[] = [];
  let left = days;
  for (const injury of patient.injuries ?? []) {
    if (injury.permanent) {
      injuries.push(injury);
      continue;
    }
    const daysToHeal = Math.max(0, injury.daysToHeal - left);
    left -= injury.daysToHeal - daysToHeal;
    if (daysToHeal === 0) healed.push(injury);
    else injuries.push({ ...injury, daysToHeal });
  }
  return {
    injuries,
    recoveryTime: Math.max(0, patient.recoveryTime - days),
    wounds: Math.max(0, patient.wounds - healed.length),
    healed,
  };
}

const BATTLE_INJURIES: readonly (readonly [type: string, location: string])[] =
  [
    ['Concussion', 'Head'],
    ['Broken Collarbone', 'Chest'],
    ['Torn Muscle', 'Back'],
    ['Broken Arm', 'Left Arm'],
    ['Broken Arm', 'Right Arm'],
    ['Broken Leg', 'Left Leg'],
    ['Broken Leg', 'Right Leg'],
  ];

/**
 * One injury for each wound a battle caused. The ids come from the battle, so
 * applying the same battle again gives the same injuries.
 */
export function battleInjuries({
  matchId,
  pilotId,
  wounds,
  date,
  random,
}: {
  readonly matchId: string;
  readonly pilotId: string;
  readonly wounds: number;
  readonly date: Date;
  readonly random: () => number;
}): IInjury[] {
  return Array.from({ length: wounds }, (_, index) => {
    const [type, location] = itemAt(
      BATTLE_INJURIES,
      Math.floor(random() * BATTLE_INJURIES.length),
    );
    return {
      id: `${matchId}:${pilotId}:${index}`,
      type,
      location,
      severity: 1,
      daysToHeal: DAYS_PER_WOUND,
      permanent: false,
      acquired: date,
    };
  });
}
