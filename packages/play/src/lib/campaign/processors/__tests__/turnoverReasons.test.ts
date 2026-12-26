/** Why people leave and what they are paid, over real campaign days. */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { createCampaign, type ICampaign } from '@/types/campaign/Campaign';
import { CampaignType } from '@/types/campaign/CampaignType';
import { AtBContractType } from '@/types/campaign/contracts/contractTypes';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';
import { createContract } from '@/types/campaign/Mission';

import {
  makeRosterPilot,
  playDay,
  resetCampaignDays,
} from './campaignDays.test-helpers';

const DAY = '3030-02-01T00:00:00.000Z';

/** A campaign from before salaries by role and by skill had options. */
const OLD_SALARIES: Partial<ICampaignOptions> = {
  baseSalaryMekPilot: undefined,
  baseSalaryDoctor: undefined,
  baseSalaryAdministrator: undefined,
  salaryExperienceRule: undefined,
};

/** Everyone leaves: no roll reaches the target number. */
function leaveDay(
  people: readonly ICampaignRosterEntry[],
  options: Partial<ICampaignOptions> = {},
  changes: Partial<ICampaign> = {},
) {
  resetCampaignDays(people);
  const { campaign, events } = playDay({
    ...createCampaign('Leavers', 'mercenary', {
      turnoverFixedTargetNumber: 40,
      useRandomEvents: false,
      ...options,
    }),
    ...changes,
    currentDate: new Date(DAY),
  });
  const left = events.filter(({ type }) => type === 'turnover_departure');
  return {
    campaign,
    /** Every reason that counted for the first person, by name. */
    reasons: Object.fromEntries(
      (
        left[0].data?.modifiers as { displayName: string; value: number }[]
      ).flatMap(({ displayName, value }) =>
        value === 0 || displayName === 'Base Target'
          ? []
          : [[displayName, value]],
      ),
    ),
    paid: left.map(({ data }) => data?.payout),
    how: left.map(({ data }) => data?.departureType),
  };
}

// Ten years of service, 30 years old, Regular, from a great house: no reason
// of their own.
const person = (overrides: Partial<ICampaignRosterEntry> = {}) =>
  makeRosterPilot('p1', {
    hireDate: new Date('3020-01-01T00:00:00Z'),
    birthDate: '3000-01-01',
    agedTo: 30,
    originFaction: 'Davion',
    experienceLevel: MarketExperienceLevel.REGULAR,
    ...overrides,
  });

it.each<[string, Partial<ICampaignRosterEntry>, Record<string, number>]>([
  ['nothing special', {}, {}],
  [
    'under contract',
    { hireDate: new Date('3027-03-01T00:00:00Z') },
    { 'Service Contract': -3 },
  ],
  ['disloyal', { loyalty: 3 }, { Loyalty: 3 }],
  ['loyal', { loyalty: 18 }, { Loyalty: -3 }],
  [
    'a commander is more loyal',
    { loyalty: 13, isCommander: true },
    { Loyalty: -1, 'Officer Status': -1 },
  ],
  [
    'elite',
    { experienceLevel: MarketExperienceLevel.ELITE },
    { 'Skill Desirability': 2, 'Unit Rating': -1 },
  ],
  [
    'green',
    { experienceLevel: MarketExperienceLevel.GREEN },
    { 'Skill Desirability': -1 },
  ],
  [
    'old',
    {
      birthDate: '2975-01-01',
      agedTo: 55,
      experienceLevel: MarketExperienceLevel.ELITE,
    },
    { Age: 3, 'Unit Rating': -1 },
  ],
  ['very old', { birthDate: '2955-01-01', agedTo: 75 }, { Age: 5 }],
  [
    'old but under contract',
    {
      birthDate: '2975-01-01',
      agedTo: 55,
      hireDate: new Date('3029-01-01T00:00:00Z'),
    },
    { 'Service Contract': -3 },
  ],
  ['an officer by rank', { rankIndex: 40 }, { 'Officer Status': -1 }],
])('counts what is true of the person: %s', (_name, overrides, expected) => {
  const { reasons } = leaveDay([person(overrides)], {
    turnoverCommanderImmune: false,
  });
  expect(reasons).toEqual(expected);
});

it('counts a running contract, unless it is only guard duty', () => {
  const on = (atbContractType: AtBContractType) => {
    const contract = {
      ...createContract({
        id: 'job',
        name: 'Job',
        employerId: 'davion',
        targetId: 'liao',
      }),
      status: MissionStatus.ACTIVE,
      atbContractType,
    };
    return leaveDay(
      [person()],
      {},
      {
        missions: new Map([[contract.id, contract]]),
      },
    ).reasons;
  };
  expect(on(AtBContractType.OBJECTIVE_RAID)).toEqual({
    'Hostile Territory': -2,
  });
  expect(on(AtBContractType.GARRISON_DUTY)).toEqual({});
});

it('counts big profit shares and life in a pirate band', () => {
  expect(
    leaveDay([person()], { useShareSystem: true, sharesPercent: 40 }).reasons,
  ).toEqual({ 'Profit Shares': -2 });
  expect(
    leaveDay([person()], { useShareSystem: true, sharesPercent: 20 }).reasons,
  ).toEqual({});
  expect(
    leaveDay([person()], {}, { factionId: CampaignType.PIRATE }).reasons,
  ).toEqual({ 'Pirate Band': 1 });
});

it('leaves out every reason about factions when those are switched off', () => {
  const reasons = (options: Partial<ICampaignOptions>) =>
    leaveDay([person({ originFaction: 'mercenary' })], options, {
      factionId: CampaignType.PIRATE,
    }).reasons;
  const counted = { 'Pirate Band': 1, 'Mercenary Origin': 1 };
  expect(reasons({})).toEqual(counted);
  // A campaign from before the switch.
  expect(reasons({ useFactionModifiers: undefined })).toEqual(counted);
  expect(reasons({ useFactionModifiers: false })).toEqual({});
});

it('counts a recent promotion where that is on, as before the switch', () => {
  const reasons = (options: Partial<ICampaignOptions>) =>
    leaveDay(
      [person({ lastPromotionDate: new Date('3029-11-01T00:00:00Z') })],
      options,
    ).reasons;
  expect(reasons({})).toEqual({});
  expect(reasons({ useRecentPromotionModifier: undefined })).toEqual({
    'Recent Promotion': -1,
  });
  expect(reasons({ useRecentPromotionModifier: true })).toEqual({
    'Recent Promotion': -1,
  });
});

it('counts missing office staff only when that is on', () => {
  const office = (count: number) =>
    Array.from({ length: count }, (_, index) =>
      person({
        pilotId: `admin-${index}`,
        primaryRole: CampaignPersonnelRole.ADMIN_HR,
      }),
    );
  const crew = Array.from({ length: 40 }, (_, index) =>
    person({ pilotId: `crew-${index}` }),
  );
  const strain = (admins: number, on = true) =>
    leaveDay([...crew, ...office(admins)], { useHRStrain: on }).reasons;
  expect(strain(0)).toEqual({ 'Too Few Administrators': 10 });
  // 41 people for one Regular administrator, who looks after 30.
  expect(strain(1)).toEqual({ 'Too Few Administrators': 1 });
  expect(strain(2)).toEqual({});
  expect(strain(0, false)).toEqual({});
});

it('pays from the real salary, and nothing to someone who breaks a contract', () => {
  const roleBased = { ...OLD_SALARIES, useRoleBasedSalaries: true };
  // Low target numbers keep them from deserting: 2d6 is below 13, not below 9.
  const options = { ...roleBased, turnoverFixedTargetNumber: 13 };
  const pay = (overrides: Partial<ICampaignRosterEntry>, extra = {}) => {
    for (let seed = 0; seed < 50; seed++) {
      const day = leaveDay(
        [person(overrides)],
        { ...options, ...extra },
        { rngSeed: seed },
      );
      if (day.how[0] === 'retired') return day.paid[0];
    }
    return undefined;
  };
  // A warrior earns 900 a month here; ten years add one month to the three.
  expect(pay({})).toBe(900 * 4);
  expect(
    pay(
      { birthDate: '2975-01-01', agedTo: 55 },
      { turnoverFixedTargetNumber: 10 },
    ),
  ).toBe(900 * 12);
  expect(pay({ secondaryRole: CampaignPersonnelRole.ADMIN_HR })).toBe(
    (1500 + 400) * 0.6 * 4,
  );
  expect(
    pay(
      { secondaryRole: CampaignPersonnelRole.ADMIN_HR },
      { payForSecondaryRole: false },
    ),
  ).toBe(900 * 4);
  // Flat pay: 50 a day.
  expect(pay({}, { useRoleBasedSalaries: false })).toBe(1500 * 4);

  const broken = leaveDay([
    person({ hireDate: new Date('3029-01-01T00:00:00Z') }),
  ]);
  expect(broken.how).toEqual(['deserted']);
  expect(broken.paid).toEqual([0]);
});

it('pays a second job in the monthly salaries', () => {
  const salaries = (secondaryRole?: CampaignPersonnelRole) => {
    resetCampaignDays([person({ secondaryRole })]);
    const { campaign } = playDay({
      ...createCampaign('Payday', 'mercenary', {
        ...OLD_SALARIES,
        useRoleBasedSalaries: true,
        useTurnover: false,
      }),
      currentDate: new Date(DAY),
    });
    return campaign.finances.transactions.find(({ id }) =>
      id.startsWith('tx-salary-'),
    )?.amount.amount;
  };
  expect(salaries()).toBe(900);
  expect(salaries(CampaignPersonnelRole.DOCTOR)).toBe(900 + 600);
});
