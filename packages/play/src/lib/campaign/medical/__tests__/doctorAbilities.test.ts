/**
 * A doctor's Edge and abilities over days of care, against MekHQ e7adc2c6f:
 * `ActionCheck.java:298-324` (Standard), `InjuryUtil.java:465-477`
 * (Advanced) and `AdvancedMedicalAlternateHealing.java` (Alternate).
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IInjury } from '@/types/campaign/Person';

import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';
import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';

import { processHealing } from '../../healingProcessing';

const MONDAY = new Date('3025-01-03T00:00:00Z');
const TUESDAY = new Date('3025-01-04T00:00:00Z');

const die = (face: number) => (face - 0.5) / 6;
const dice = (...faces: number[]) => faces.map(die);
/** The random number for a percentile roll of 0 to 99. */
const percent = (roll: number) => (roll + 0.5) / 100;
/** The one in twenty of Expert Holistic Care, and the other nineteen. */
const lucky = 0.01;
const plain = 0.5;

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
    recoveryTime: Math.max(...injuries.map((one) => one.daysToHeal)),
    injuries,
    ...overrides,
  });

/** A Veteran doctor: Surgery 11 less level 4, so 7. */
const doctor = (overrides: Partial<ICampaignRosterEntry> = {}) =>
  person('doc', {
    primaryRole: CampaignPersonnelRole.DOCTOR,
    experienceLevel: MarketExperienceLevel.VETERAN,
    ...overrides,
  });

/** One day that must take exactly these random numbers. */
function day(
  medicalSystem: MedicalSystem,
  entries: ICampaignRosterEntry[],
  random: number[],
  date = TUESDAY,
  useSupportEdge = true,
) {
  let drawn = 0;
  const { patches, news } = processHealing({
    campaign: {
      options: {
        ...createDefaultCampaignOptions(),
        medicalSystem,
        useSupportEdge,
      },
    } as ICampaign,
    date,
    entries,
    pilots: new Map(),
    random: () => random[drawn++] ?? NaN,
  });
  expect(drawn).toBe(random.length);
  return {
    ann: patches.get('ann'),
    doc: patches.get('doc'),
    news: news.map(({ text }) => text),
  };
}

describe('a doctor with Edge', () => {
  const { STANDARD, ADVANCED, ALTERNATE } = MedicalSystem;

  it('rolls a failed Standard check again', () => {
    const entries = [patient([injury('a', 7)]), doctor({ edge: 1 })];
    // Needs 7: a 6, then a 7.
    const again = day(STANDARD, entries, dice(3, 3, 3, 4));
    expect(again.ann?.injuries).toEqual([]);
    expect(again.doc?.edgeSpent).toEqual({ points: 1, until: '3025-01-10' });
    expect(again.news).toContain(
      'doc used a point of Edge while treating ann.',
    );
    // A made check costs nothing.
    expect(day(STANDARD, entries, dice(3, 4)).doc?.edgeSpent).toBeUndefined();
  });

  it('uses none while the campaign has Edge off, as by default', () => {
    expect(createDefaultCampaignOptions().useSupportEdge).toBe(false);
    const entries = [patient([injury('a', 7)]), doctor({ edge: 1 })];
    const off = day(STANDARD, entries, dice(3, 3), TUESDAY, false);
    expect(off.doc?.edgeSpent).toBeUndefined();
    expect(off.news).toEqual([]);
  });

  it('does not waste Edge on a check that cannot be made', () => {
    // 7, and 1 more for each of the six injuries beyond two: 13.
    const many = Array.from({ length: 8 }, (_, index) => injury(`${index}`, 7));
    const { doc } = day(
      STANDARD,
      [patient(many, { wounds: 5 }), doctor({ edge: 1 })],
      dice(6, 6),
    );
    expect(doc?.edgeSpent).toBeUndefined();
  });

  it('rolls an Advanced mistake again, once', () => {
    // A Veteran makes a mistake below 12.
    const entries = [patient([injury('a', 30)]), doctor({ edge: 2 })];
    const saved = day(ADVANCED, entries, [percent(5), percent(50)]);
    expect(saved.ann?.injuries).toMatchObject([{ daysToHeal: 29 }]);
    const twice = day(ADVANCED, entries, [percent(5), percent(6)]);
    expect(twice.ann?.injuries).toMatchObject([{ daysToHeal: 35 }]);
    expect(twice.doc?.edgeSpent?.points).toBe(1);
  });

  it('rolls an Alternate result again only when it would be permanent', () => {
    // Needs 8: a 5 is 3 short and permanent, a 6 only delays.
    const last = [patient([injury('a', 1)]), doctor({ edge: 1 })];
    const saved = day(ALTERNATE, last, dice(2, 3, 6, 6));
    expect(saved.ann?.injuries).toEqual([]);
    expect(saved.doc?.edgeSpent?.points).toBe(1);
    const delayed = day(ALTERNATE, last, dice(3, 3, 4));
    expect(delayed.doc?.edgeSpent).toBeUndefined();
    // Before the last day a bad roll only costs the day.
    const early = [patient([injury('a', 9)]), doctor({ edge: 1 })];
    expect(day(ALTERNATE, early, dice(1, 1)).doc?.edgeSpent).toBeUndefined();
  });

  it('has only as many rolls as points until Monday has passed', () => {
    const spent = { points: 1, until: '3025-01-10' };
    const entries = [
      patient([injury('a', 7)]),
      doctor({ edge: 1, edgeSpent: spent }),
    ];
    for (const date of ['3025-01-05', '3025-01-10'])
      expect(
        day(STANDARD, entries, dice(3, 3), new Date(date)).doc?.edgeSpent,
      ).toBeUndefined();
    const { doc } = day(
      STANDARD,
      entries,
      dice(3, 3, 3, 3),
      new Date('3025-01-11'),
    );
    expect(doc?.edgeSpent).toEqual({ points: 1, until: '3025-01-17' });
  });

  it('shares the points among the patients of one day', () => {
    const entries = [
      patient([injury('a', 7)]),
      { ...patient([injury('b', 7)]), pilotId: 'bob' },
      doctor({ edge: 1 }),
    ];
    // Ann: 6 and 6 again. Bob: a 6, and no point left.
    const { doc } = day(STANDARD, entries, dice(3, 3, 3, 3, 3, 3));
    expect(doc?.edgeSpent?.points).toBe(1);
  });
});

describe('abilities under Alternate Medical', () => {
  /** What is left of an injury that needs `daysToHeal` more days. */
  const left = (
    doctorAbilities: string[],
    random: number[],
    injuries = [injury('a', 10)],
  ) =>
    day(
      MedicalSystem.ALTERNATE,
      [patient(injuries), doctor({ doctorAbilities })],
      random,
    ).ann?.injuries?.[0]?.daysToHeal;

  it('takes one injury off for a Trauma Surgeon', () => {
    // 7 and the one injury.
    expect(left([], dice(3, 4))).toBe(10);
    expect(left(['trauma_surgeon'], dice(3, 4))).toBe(9);
    expect(left(['trauma_surgeon'], dice(3, 3))).toBe(10);
  });

  it('takes one off an implant for a Prosthesis Technician', () => {
    const implant = injury('old', 0, { permanent: true, hasProsthetic: true });
    const both = [injury('a', 10), implant];
    // 7, the one injury and 4 for the implant.
    expect(left([], dice(5, 6), both)).toBe(10);
    expect(left(['prosthesis_technician'], dice(5, 6), both)).toBe(9);
    expect(left(['prosthesis_technician'], dice(3, 4))).toBe(10);
  });

  it('sometimes gains a second day with Expert Holistic Care', () => {
    const care = ['holistic_care'];
    expect(left(care, [plain, ...dice(4, 4)])).toBe(9);
    expect(left(care, [lucky, ...dice(4, 4)])).toBe(8);
    // A failed roll takes back one day, not both.
    expect(left(care, [lucky, ...dice(1, 1)])).toBe(9);
  });

  it('works for a doctor who treats themselves on a Monday', () => {
    // 12 less Body 5, 3 less, and the one injury the ability takes off: 4.
    const self = doctor({
      status: CampaignPilotStatus.Wounded,
      wounds: 1,
      recoveryTime: 10,
      injuries: [injury('a', 10)],
      doctorAbilities: ['trauma_surgeon'],
    });
    const { doc } = day(MedicalSystem.ALTERNATE, [self], dice(2, 2), MONDAY);
    expect(doc?.injuries).toMatchObject([{ daysToHeal: 9 }]);
  });
});
