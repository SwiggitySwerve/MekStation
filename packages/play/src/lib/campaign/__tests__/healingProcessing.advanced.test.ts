/** Days of care under Advanced Medical, through `processHealing`. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IInjury } from '@/types/campaign/Person';

import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';
import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';

import { processHealing } from '../healingProcessing';
import { healingDays } from '../medical/advancedMedical';
import {
  battleInjuries,
  healInjuries,
  withInjuryDays,
} from '../medical/healing';

const START = new Date('3025-01-01T00:00:00Z');
const dayAfter = (days: number) =>
  new Date(START.getTime() + days * 86_400_000);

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
    hireDate: START,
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
  type: 'Broken Arm',
  location: 'Left Arm',
  severity: 1,
  daysToHeal,
  permanent: false,
  acquired: START,
  ...extra,
});

const patient = (...injuries: IInjury[]) =>
  person('ann', {
    status: CampaignPilotStatus.Wounded,
    wounds: injuries.length,
    recoveryTime: 7 * injuries.length,
    injuries,
  });

const doctor = person('doc', {
  primaryRole: CampaignPersonnelRole.DOCTOR,
  experienceLevel: MarketExperienceLevel.REGULAR,
});

/** One day; `rolls` are the percentile rolls the day is expected to draw. */
function day(
  entries: ICampaignRosterEntry[],
  rolls: number[],
  options: Partial<ICampaign['options']> = {},
  date = dayAfter(1),
) {
  let drawn = 0;
  const result = processHealing({
    campaign: {
      options: {
        ...createDefaultCampaignOptions(),
        medicalSystem: MedicalSystem.ADVANCED,
        ...options,
      },
    } as ICampaign,
    date,
    entries,
    pilots: new Map(),
    random: () => ((rolls[drawn++] ?? NaN) + 0.5) / 100,
  });
  expect(drawn).toBe(rolls.length);
  return result;
}

describe('a day of Advanced Medical', () => {
  it('treats somebody on leave, who stays on leave when healed', () => {
    const away = {
      ...patient(injury('a', 2)),
      status: CampaignPilotStatus.OnLeave,
    };
    const first = day([away, doctor], [50]).patches.get('ann')!;
    expect(first.injuries).toMatchObject([{ daysToHeal: 1, treated: true }]);
    const last = day([{ ...away, ...first }, doctor], []).patches.get('ann');
    expect(last).toMatchObject({
      status: CampaignPilotStatus.OnLeave,
      wounds: 0,
      recoveryTime: 0,
    });
  });

  it('treats every injury once, and heals them side by side', () => {
    const first = day(
      [patient(injury('a', 3), injury('b', 5)), doctor],
      [50, 50],
    ).patches.get('ann')!;
    expect(first.injuries).toMatchObject([
      { id: 'a', daysToHeal: 2, treated: true },
      { id: 'b', daysToHeal: 4, treated: true },
    ]);
    expect(first.recoveryTime).toBe(4);

    day([{ ...patient(), ...first }, doctor], []);
  });

  it('applies a mistake to the treated injury before the day of healing', () => {
    const patch = day([patient(injury('a', 10)), doctor], [0]).patches.get(
      'ann',
    )!;
    expect(patch.injuries).toMatchObject([{ daysToHeal: 14 }]);
    expect(patch.recoveryTime).toBe(14);
  });

  it('returns someone to duty when the longest injury has healed', () => {
    const { patches, events } = day(
      [patient(injury('a', 1), injury('b', 1)), doctor],
      [50, 50],
    );
    expect(patches.get('ann')).toMatchObject({
      injuries: [],
      wounds: 0,
      recoveryTime: 0,
      status: CampaignPilotStatus.Active,
    });
    expect(events).toMatchObject([
      { healedInjuries: ['a', 'b'], returnedToActive: true },
    ]);
  });

  it.each([
    [29, 10],
    [30, 9],
  ])('without a doctor a roll of %i leaves %i days of 10', (roll, left) => {
    const patch = day([patient(injury('a', 10))], [roll]).patches.get('ann')!;
    expect(patch.injuries).toMatchObject([{ daysToHeal: left }]);
    expect(patch.injuries![0].treated).toBeUndefined();
  });

  it('does not stall an injury a doctor has treated', () => {
    const patch = day(
      [patient(injury('a', 10, { treated: true }))],
      [],
    ).patches.get('ann')!;
    expect(patch.injuries).toMatchObject([{ daysToHeal: 9 }]);
  });

  it.each([
    [true, 16, true],
    [true, 17, false],
  ])(
    'an injury no doctor treated may heal badly (%s, roll %i)',
    (permanentInjuries, roll, lasting) => {
      const patch = day([patient(injury('a', 1, {}))], [50, roll], {
        permanentInjuries,
      }).patches.get('ann')!;
      expect(patch.injuries).toHaveLength(lasting ? 1 : 0);
    },
  );

  it('waits for the healing waiting period before the treatment', () => {
    const options = { healingWaitingPeriod: 3 };
    const entries = [patient(injury('a', 10)), doctor];
    day(entries, [], options, dayAfter(2));
    day(entries, [50], options, dayAfter(3));
  });

  it('counts only an ordinary treatment as a finished job', () => {
    const options = { nTasksXP: 1, taskXP: 1 };
    const xp = (roll: number) =>
      day([patient(injury('a', 10)), doctor], [roll], options).patches.get(
        'doc',
      )?.xp;
    expect(xp(50)).toBe(1);
    expect(xp(0)).toBeUndefined();
    expect(xp(99)).toBeUndefined();
  });
});

it('keeps a week and one roll a wound under Standard', () => {
  let drawn = 0;
  const injuries = battleInjuries({
    matchId: 'm',
    pilotId: 'ann',
    wounds: 1,
    date: START,
    random: () => {
      drawn += 1;
      return 0;
    },
  });
  expect(drawn).toBe(1);
  expect(injuries).toMatchObject([{ type: 'Concussion', daysToHeal: 7 }]);
});

it.each([
  [[], 0, 24],
  [[], 0.999, 36],
  [['pain_resistance'], 20.5 / 41, 26],
  [['iron_man'], 20.5 / 41, 27],
])(
  'an injury of 30 days takes 80 to 120 percent of it (%j, %f)',
  (abilities, spread, days) => {
    expect(healingDays(30, abilities, () => spread)).toBe(days);
  },
);

it('keeps the rest left for wounds from before injuries were recorded', () => {
  const old = {
    ...patient(injury('new', 12)),
    wounds: 3,
    recoveryTime: 20,
  };
  expect(healInjuries(old, 1, true).recoveryTime).toBe(19);
  expect(healInjuries({ ...old, recoveryTime: 5 }, 1, true).recoveryTime).toBe(
    11,
  );
});

describe('the bay under Advanced Medical', () => {
  it('counts a patient down to the longest injury', () => {
    const item = {
      pilotId: 'ann',
      pilotName: 'ann',
      injuryLevel: 'light',
      daysToRecover: 14,
      status: 'recovering',
    } as const;
    expect(
      withInjuryDays([item], [patient(injury('a', 12), injury('b', 30))]),
    ).toMatchObject([{ daysToRecover: 30 }]);
  });
});
