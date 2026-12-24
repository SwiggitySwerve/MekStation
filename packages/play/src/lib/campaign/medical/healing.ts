/**
 * How injuries get better with rest, in the day step and in a Solo rest. The
 * healable injuries heal one after another, or under Advanced Medical all at
 * once (`InjuryUtil.java:583` at e7adc2c6f3b17ec8ad243d30843e22207fe935e4).
 * Each one that heals takes a wound with it. A game master's skipped days are
 * ordinary day steps (`dayRehearsal.ts`).
 */
import type { IMedicalBayItem } from '@/types/campaign/CampaignInventory';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IInjury } from '@/types/campaign/Person';

import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';
import { itemAt } from '@/utils/indexed';

import { advancedHealingDays, type BattleInjuryType } from './advancedMedical';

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

/** The days until the last healable injury is gone, all healing at once. */
function longestInjury(injuries: readonly IInjury[]): number {
  return Math.max(
    0,
    ...injuries.filter((one) => !one.permanent).map((one) => one.daysToHeal),
  );
}

/** Bay rows of an Advanced Medical campaign, counting down by the injuries. */
export function withInjuryDays(
  items: readonly IMedicalBayItem[],
  entries: readonly ICampaignRosterEntry[],
): readonly IMedicalBayItem[] {
  return items.map((item) => {
    const patient = entries.find(({ pilotId }) => pilotId === item.pilotId);
    return item.status === 'recovering' &&
      patient?.injuries?.some((one) => !one.permanent)
      ? { ...item, daysToRecover: healInjuries(patient, 0, true).recoveryTime }
      : item;
  });
}

/**
 * Take `days` off the patient's injuries and off the recovery time. With
 * `atOnce` every injury loses the days, and the recovery time is that of the
 * longest one left; otherwise the injuries share the days in order. People
 * from older saves have wounds no injury stands for; their recovery time
 * counts on beside the injuries.
 */
export function healInjuries(
  patient: Patient,
  days: number,
  atOnce = false,
): IHealedPatient {
  const healed: IInjury[] = [];
  const injuries: IInjury[] = [];
  let left = days;
  for (const injury of patient.injuries ?? []) {
    if (injury.permanent) {
      injuries.push(injury);
      continue;
    }
    const daysToHeal = Math.max(0, injury.daysToHeal - left);
    if (!atOnce) left -= injury.daysToHeal - daysToHeal;
    if (daysToHeal === 0) healed.push(injury);
    else injuries.push({ ...injury, daysToHeal });
  }
  const isRecorded =
    patient.injuries?.some((one) => !one.permanent) &&
    patient.wounds <= patient.injuries.length;
  const rest = Math.max(0, patient.recoveryTime - days);
  return {
    injuries,
    recoveryTime: !atOnce
      ? rest
      : Math.max(longestInjury(injuries), isRecorded ? 0 : rest),
    wounds: Math.max(0, patient.wounds - healed.length),
    healed,
  };
}

const BATTLE_INJURIES: readonly (readonly [
  type: BattleInjuryType,
  location: string,
])[] = [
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
 * applying the same battle again gives the same injuries. Under Advanced
 * Medical each takes its type's time, on one more roll; otherwise a week.
 */
export function battleInjuries({
  matchId,
  pilotId,
  wounds,
  date,
  random,
  medicalSystem,
  abilities = [],
}: {
  readonly matchId: string;
  readonly pilotId: string;
  readonly wounds: number;
  readonly date: Date;
  readonly random: () => number;
  readonly medicalSystem?: MedicalSystem;
  /** The wounded pilot's ability ids. */
  readonly abilities?: readonly string[];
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
      daysToHeal:
        medicalSystem === MedicalSystem.ADVANCED
          ? advancedHealingDays(type, abilities, random)
          : DAYS_PER_WOUND,
      permanent: false,
      acquired: date,
    };
  });
}
