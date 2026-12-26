/** Alternate Advanced Medical, against MekHQ e7adc2c6f. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IInjury } from '@/types/campaign/Person';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';
import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';

import { processHealing } from '../../healingProcessing';
import { alternateInjuriesAfterBattle } from '../alternateInjuries';
import { alternateMedicalCheck, healingEffect } from '../alternateMedical';

/** A Monday in the campaign calendar, and the day after. */
const MONDAY = new Date('3025-01-03T00:00:00Z');
const TUESDAY = new Date('3025-01-04T00:00:00Z');

/** The random number that rolls `face` on a die. */
const die = (face: number) => (face - 0.5) / 6;

function person(
  pilotId: string,
  overrides: Partial<ICampaignRosterEntry> = {},
): ICampaignRosterEntry {
  return {
    pilotId,
    pilotName: pilotId,
    status: CampaignPilotStatus.Active,
    wounds: 0,
    recoveryTime: 0,
    xp: 0,
    campaignXpEarned: 0,
    campaignKills: 0,
    campaignMissions: 0,
    hireDate: MONDAY,
    primaryRole: CampaignPersonnelRole.PILOT,
    rankIndex: 0,
    ...overrides,
  };
}

const injury = (
  id: string,
  daysToHeal: number,
  extra: Partial<IInjury> = {},
): IInjury => ({
  id,
  type: 'Left Elbow Fracture (Compound)',
  location: 'Left Elbow',
  severity: 1,
  daysToHeal,
  originalDays: 21,
  permanent: false,
  acquired: MONDAY,
  ...extra,
});

const patient = (
  injuries: IInjury[],
  overrides: Partial<ICampaignRosterEntry> = {},
) =>
  person('ann', {
    status: CampaignPilotStatus.Wounded,
    wounds: injuries.length,
    recoveryTime: Math.max(0, ...injuries.map((one) => one.daysToHeal)),
    injuries,
    ...overrides,
  });

/** A Veteran doctor: Surgery 11 less level 4, so 7. */
const doctor = person('doc', {
  primaryRole: CampaignPersonnelRole.DOCTOR,
  experienceLevel: MarketExperienceLevel.VETERAN,
});

const options = {
  ...createDefaultCampaignOptions(),
  medicalSystem: MedicalSystem.ALTERNATE,
};

/** One day; `dice` are the faces the day is expected to roll. */
function day(
  entries: ICampaignRosterEntry[],
  dice: number[],
  date = TUESDAY,
  extra: Partial<ICampaign['options']> = {},
  annsAbilities: string[] = [],
) {
  let drawn = 0;
  const ann = {
    id: 'ann',
    abilities: annsAbilities.map((abilityId) => ({ abilityId })),
  } as unknown as IPilot;
  const result = processHealing({
    campaign: { options: { ...options, ...extra } } as ICampaign,
    date,
    entries,
    pilots: new Map([['ann', ann]]),
    random: () => die(dice[drawn++] ?? NaN),
  });
  expect(drawn).toBe(dice.length);
  return result;
}

describe('the number to roll', () => {
  const target = (
    who: ICampaignRosterEntry,
    by: ICampaignRosterEntry | null,
    extra: Partial<ICampaign['options']> = {},
  ) =>
    alternateMedicalCheck(
      who,
      who.injuries![0]!,
      by,
      null,
      { ...options, ...extra },
      () => 0,
    ).targetNumber;
  const one = [injury('a', 1)];

  it('is the Surgery number plus one for each injury', () => {
    expect(target(patient(one), doctor)).toBe(8);
    expect(target(patient([...one, injury('b', 1)]), doctor)).toBe(9);
  });

  it('is 12 less Body and then 3 less when nobody treats them', () => {
    expect(target(patient(one), null)).toBe(12 - 5 - 3 + 1);
    expect(target(patient(one, { body: 8 }), null)).toBe(12 - 8 - 3 + 1);
  });

  it('counts broken ribs and age against Body', () => {
    const ribs = [injury('a', 1, { type: 'Ribs Fracture', location: 'Ribs' })];
    expect(target(patient(ribs), null)).toBe(12 - 4 - 3 + 1);
    const old = patient(one, { agedTo: 75 });
    expect(target(old, null)).toBe(12 - 5 - 3 + 1);
    // Body 5 less 2 for the years, once the campaign ages people.
    expect(target(old, null, { useAgingEffects: true })).toBe(12 - 3 - 3 + 1);
  });

  it('takes 1 off for Toughness', () => {
    expect(target(patient(one, { traits: { toughness: true } }), doctor)).toBe(
      7,
    );
  });

  it('adds 4 for an injury in a limb with an implant, which itself counts nothing', () => {
    const implant = injury('old', 0, { permanent: true, hasProsthetic: true });
    expect(target(patient([...one, implant]), doctor)).toBe(12);
    const elsewhere = { ...implant, location: 'Right Elbow' };
    expect(target(patient([...one, elsewhere]), doctor)).toBe(8);
  });
});

it.each([
  [3, 'recovery'],
  [2, 'recoveryWithFatigue'],
  [0, 'recoveryWithFatigue'],
  [-1, 'delayed'],
  [-2, 'delayed'],
  [-3, 'permanent'],
  [-5, 'permanent'],
  [-6, 'permanentWithComplication'],
] as const)('a margin of %i ends in %s', (margin, effect) => {
  expect(healingEffect(margin)).toBe(effect);
});

describe('a day of Alternate Medical', () => {
  it('counts a day down on a made roll and keeps it on a failed one', () => {
    const left = (dice: number[]) =>
      day([patient([injury('a', 10)]), doctor], dice).patches.get('ann')!
        .injuries![0]!.daysToHeal;
    expect(left([4, 4])).toBe(9);
    expect(left([3, 4])).toBe(10);
  });

  // Target 8 without an ability.
  it.each([
    ['nothing', [], 7, 10],
    ['Fit', ['atow_fit'], 7, 9],
    ['nothing', [], 8, 9],
    ['Hypochondriac', ['unofficial_hypochondriac'], 8, 10],
    ['both', ['atow_fit', 'unofficial_hypochondriac'], 8, 9],
    ['Unfit', ['flaw_unfit'], 8, 9],
  ])('with %s %j a roll of %i leaves %i days', (_name, own, roll, left) => {
    const { patches } = day(
      [patient([injury('a', 10)]), doctor],
      [4, roll - 4],
      TUESDAY,
      {},
      own,
    );
    expect(patches.get('ann')!.injuries![0]!.daysToHeal).toBe(left);
  });

  it('counts the abilities of a patient nobody treats', () => {
    // Target 5 without an ability.
    const left = (own: string[]) =>
      day([patient([injury('a', 10)])], [2, 3], MONDAY, {}, own).patches.get(
        'ann',
      )!.injuries![0]!.daysToHeal;
    expect(left([])).toBe(9);
    expect(left(['unofficial_hypochondriac'])).toBe(10);
  });

  it('heals on the last day and counts a job for the doctor', () => {
    const { patches, events } = day(
      [patient([injury('a', 1)]), doctor],
      [6, 6],
      TUESDAY,
      { nTasksXP: 1, taskXP: 1 },
    );
    expect(patches.get('ann')).toMatchObject({
      injuries: [],
      wounds: 0,
      status: CampaignPilotStatus.Active,
    });
    expect(patches.get('doc')?.xp).toBe(1);
    expect(events).toMatchObject([{ healedInjuries: ['a'] }]);
  });

  // Target 8: a 6 is 2 short, a 5 is 3 short.
  it('delays the injury up to a d6 when the last roll is just short', () => {
    const patch = day([patient([injury('a', 1)]), doctor], [3, 3, 4]).patches;
    expect(patch.get('ann')!.injuries).toMatchObject([
      { daysToHeal: 4, permanent: false },
    ]);
  });

  it('leaves it permanent when the last roll is 3 short', () => {
    const { patches, news } = day([patient([injury('a', 1)]), doctor], [2, 3]);
    expect(patches.get('ann')).toMatchObject({
      injuries: [{ permanent: true, daysToHeal: 0 }],
      wounds: 0,
      status: CampaignPilotStatus.Active,
    });
    expect(news[0]?.text).toContain('permanent');
  });

  it('adds a complication 6 short, and that kills at 6 injuries', () => {
    // Target 8, roll 2.
    const hurt = day([patient([injury('a', 1)]), doctor], [1, 1, 3]).patches;
    expect(hurt.get('ann')!.injuries).toMatchObject([
      { permanent: true },
      { type: 'Medical Complication', permanent: false },
    ]);

    const five = Array.from({ length: 5 }, (_, index) => injury(`${index}`, 1));
    // Target 12 for the first injury; a roll of 2 is far past 6 short.
    const dead = day([patient(five), doctor], [1, 1, 3]).patches.get('ann')!;
    expect(dead.status).toBe(CampaignPilotStatus.KIA);
  });

  it('tires the patient for a narrow recovery while fatigue is on', () => {
    // Target 8, roll 8, then 3 points.
    const patch = day([patient([injury('a', 1)]), doctor], [4, 4, 3], TUESDAY, {
      useFatigue: true,
    }).patches.get('ann')!;
    expect(patch.fatigue).toBe(3);
  });

  it('rolls only on Mondays when nobody treats them', () => {
    const entries = [patient([injury('a', 10)])];
    expect(day(entries, []).patches.get('ann')!.injuries).toMatchObject([
      { daysToHeal: 10 },
    ]);
    expect(
      day(entries, [6, 6], MONDAY).patches.get('ann')!.injuries,
    ).toMatchObject([{ daysToHeal: 9 }]);
  });

  it('keeps the rest left for wounds no injury stands for', () => {
    const old = patient([], { wounds: 2, recoveryTime: 14 });
    expect(day([old], []).patches.get('ann')).toMatchObject({
      recoveryTime: 13,
      wounds: 2,
    });
  });
});

describe('where a hit lands', () => {
  const after = (
    injuries: IInjury[],
    hits: number,
    random: number[],
  ): IInjury[] => {
    let drawn = 0;
    const result = alternateInjuriesAfterBattle(injuries, hits, (suffix) => ({
      id: suffix,
      date: MONDAY,
      abilities: [],
      random: () => random[drawn++] ?? NaN,
    }));
    expect(drawn).toBe(random.length);
    return result;
  };
  /** The spread that leaves a healing time as it is. */
  const even = 20.5 / 41;

  it('picks a place on 2d6 and the injury on a d6', () => {
    expect(after([], 1, [die(4), die(4), die(2), even])).toMatchObject([
      {
        type: 'Ribs Fracture',
        location: 'Ribs',
        severity: 1,
        daysToHeal: 21,
        originalDays: 21,
      },
    ]);
  });

  it('takes twice as long after a 6', () => {
    const rolls = [die(4), die(4), die(6), die(2), even];
    expect(after([], 1, rolls)).toMatchObject([
      { severity: 2, daysToHeal: 42 },
    ]);
  });

  it('severs a limb after two 6s, which then needs time to recover', () => {
    const made = after([], 1, [die(5), die(5), die(6), die(6), die(1), even]);
    expect(made).toMatchObject([
      { type: 'Severed Right Arm', permanent: true },
      {
        type: 'Amputation Recovery',
        location: 'Right Arm',
        daysToHeal: 10,
        permanent: false,
      },
    ]);
  });

  it('drops injuries on a limb that is gone and hits the chest instead', () => {
    const lost = injury('lost', 0, {
      type: 'Severed Left Arm',
      location: 'Left Arm',
      permanent: true,
    });
    // 2d6 of 5 is the left arm, then the chest.
    const made = after([injury('elbow', 5), lost], 1, [
      die(2),
      die(3),
      die(1),
      even,
    ]);
    expect(made.map(({ type }) => type)).toEqual([
      'Severed Left Arm',
      'Burned Chest',
    ]);
  });

  it('bleeds someone who fights with a heart trauma', () => {
    const heart = injury('h', 5, { type: 'Heart Trauma', location: 'Heart' });
    expect(after([heart], 0, [even])).toMatchObject([
      { type: 'Heart Trauma' },
      { type: 'Blood Loss', daysToHeal: 14 },
    ]);
  });
});
