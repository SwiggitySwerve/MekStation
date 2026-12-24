/** Experience and abilities from service, over real campaign days. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { getSPADefinition } from '@/lib/spa';
import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';

import { usePilotStore } from '../../__tests__/campaignDayStores.test-helpers';
import { convertToLegacyDayReport } from '../../dayAdvancement';
import { campaignPilotRecords } from '../../personnel/campaignPilotRecords';
import {
  makeRosterPilot,
  playDay,
  playDays,
  resetCampaignDays,
  rosterPilot,
} from './campaignDays.test-helpers';

function campaignWith(options: Partial<ICampaignOptions> = {}): ICampaign {
  return {
    ...createCampaign('Service Co.', 'mercenary', {
      useTurnover: false,
      useRandomEvents: false,
      ...options,
    }),
    id: 'service-co',
    rngSeed: 1,
    currentDate: new Date('3025-06-10T00:00:00.000Z'),
  };
}

const staff = (
  id: string,
  primaryRole: CampaignPersonnelRole,
  experienceLevel = MarketExperienceLevel.ELITE,
) => makeRosterPilot(id, { primaryRole, experienceLevel });

const newsOf = (result: ReturnType<typeof playDay>) =>
  convertToLegacyDayReport(result).personnelNews ?? [];

it('gives a doctor experience for treatments that worked', () => {
  resetCampaignDays([
    ...['a', 'b', 'c'].map((id) =>
      makeRosterPilot(id, {
        status: CampaignPilotStatus.Wounded,
        wounds: 6,
        recoveryTime: 42,
        injuries: Array.from({ length: 6 }, (_, index) => ({
          id: `${id}-${index}`,
          type: 'Torn Muscle',
          location: 'Back',
          severity: 1,
          daysToHeal: 7,
          permanent: false,
          acquired: new Date('3025-06-09T00:00:00Z'),
        })),
      }),
    ),
    staff('doc', CampaignPersonnelRole.DOCTOR),
  ]);
  playDays(campaignWith({ taskXP: 2, nTasksXP: 2 }), 6);
  // Rest alone heals nothing in six days, so each cured injury is a treatment.
  const cured = ['a', 'b', 'c'].reduce(
    (sum, id) => sum + 6 - (rosterPilot(id).injuries?.length ?? 0),
    0,
  );
  expect(cured).toBeGreaterThan(1);
  const { xp, campaignXpEarned, tasksTowardXp } = rosterPilot('doc');
  expect(xp).toBe(2 * Math.floor(cured / 2));
  expect(campaignXpEarned).toBe(xp);
  expect(tasksTowardXp).toBe(cured % 2);
});

it('gives nobody experience for work when that is off', () => {
  resetCampaignDays([staff('tech', CampaignPersonnelRole.MEK_TECH)]);
  playDay({ ...repaired(3), options: campaignWith({ taskXP: 0 }).options });
  expect(rosterPilot('tech').xp).toBe(0);
  expect(rosterPilot('tech').tasksTowardXp).toBeUndefined();
});

/** A campaign whose repair queue holds this many jobs of an hour each. */
function repaired(jobs: number, options: Partial<ICampaignOptions> = {}) {
  return {
    ...campaignWith(options),
    repairQueue: Array.from({ length: jobs }, (_, index) => ({
      ticketId: `t${index}`,
      unitId: 'unit-A',
      kind: 'armor',
      location: 'CT',
      status: 'queued',
      expectedHours: 1,
      partsRequired: [],
      createdAt: '3025-06-09T00:00:00.000Z',
    })),
  } as unknown as ICampaign;
}

it('shares finished repairs among the technicians', () => {
  resetCampaignDays([
    staff('one', CampaignPersonnelRole.MEK_TECH),
    staff('two', CampaignPersonnelRole.MECHANIC),
    makeRosterPilot('warrior'),
  ]);
  const day = playDay(repaired(5, { nTasksXP: 2 }));
  expect(rosterPilot('one')).toMatchObject({ xp: 1, tasksTowardXp: 1 });
  expect(rosterPilot('two')).toMatchObject({ xp: 1, tasksTowardXp: 0 });
  expect(rosterPilot('warrior').xp).toBe(0);
  playDay(day.campaign);
  expect(rosterPilot('one')).toMatchObject({ xp: 1, tasksTowardXp: 1 });
});

it('gives administrators experience once each period', () => {
  resetCampaignDays([
    {
      ...staff('admin', CampaignPersonnelRole.ADMIN_HR),
      hireDate: new Date('3025-06-10T00:00:00Z'),
    },
    makeRosterPilot('warrior'),
  ]);
  const start = campaignWith({ adminXP: 2, adminXPPeriod: 3 });
  const third = playDays(start, 3);
  expect(rosterPilot('admin').xp).toBe(0);
  const after = playDay(third);
  expect(rosterPilot('admin').xp).toBe(2);
  playDays(after.campaign, 3);
  expect(rosterPilot('admin').xp).toBe(4);
  expect(rosterPilot('warrior').xp).toBe(0);
});

it.each([
  [MissionStatus.SUCCESS, 3],
  [MissionStatus.PARTIAL, 3],
  [MissionStatus.FAILED, 1],
])('gives everyone experience once when a contract ends (%s)', (status, xp) => {
  resetCampaignDays([
    makeRosterPilot('p1'),
    makeRosterPilot('gone', { status: CampaignPilotStatus.Retired }),
  ]);
  const base = campaignWith();
  const contract = {
    ...createContract({
      id: 'raid',
      name: 'Raid',
      employerId: 'davion',
      targetId: 'liao',
    }),
    status,
  };
  const day = playDay({
    ...base,
    missions: new Map([[contract.id, contract]]),
    finances: {
      ...base.finances,
      transactions: [
        {
          id: `tx-contract-close-${contract.id}-2026-01-01T00:00:00.000Z`,
          type: TransactionType.Income,
          amount: new Money(1000),
          date: base.currentDate,
          description: 'Final payment',
        },
      ],
    },
  });
  expect(rosterPilot('p1')).toMatchObject({ xp, campaignXpEarned: xp });
  expect(rosterPilot('gone').xp).toBe(0);
  expect(newsOf(day)).toEqual([
    `Everyone earned ${xp} experience from the contract Raid.`,
  ]);
  playDay(day.campaign);
  expect(rosterPilot('p1').xp).toBe(xp);
});

describe('abilities for veterans', () => {
  const flyer = (gunnery: number, piloting: number) =>
    ({
      id: 'p1',
      name: 'p1',
      skills: { gunnery, piloting },
      wounds: 0,
      abilities: [],
    }) as unknown as IPilot;
  const train = (gunnery: number, piloting: number) =>
    usePilotStore.setState({
      pilots: [flyer(gunnery, piloting)],
      vaultLoaded: true,
    });

  it('gives one ability to a pilot who becomes a veteran', () => {
    resetCampaignDays([
      makeRosterPilot('p1', { experienceLevel: MarketExperienceLevel.GREEN }),
    ]);
    train(4, 5);
    const start = campaignWith({ awardVeterancyAbilities: true });
    const first = playDay(start);
    expect(rosterPilot('p1').veteranAbility).toBeUndefined();

    train(3, 4);
    const second = playDay(first.campaign);
    const { veteranAbility = '' } = rosterPilot('p1');
    const spa = getSPADefinition(veteranAbility);
    expect(spa).toMatchObject({
      isOriginOnly: false,
      requiresDesignation: false,
    });
    expect(newsOf(second)).toEqual([
      `Pilot p1 is now a veteran and gained ${spa?.displayName}.`,
    ]);
    // The pilot record receives it with the next sync.
    expect(
      campaignPilotRecords('service-co', [rosterPilot('p1')]).pilots[0]
        .veteranAbility,
    ).toBe(veteranAbility);

    train(2, 3);
    expect(newsOf(playDay(second.campaign))).toEqual([]);
    expect(rosterPilot('p1').veteranAbility).toBe(veteranAbility);
  });

  it.each([
    ['already is one', true, [3, 4]],
    ['becomes one while the option is off', false, [4, 5]],
  ] as const)('gives none to a pilot who %s', (_name, on, [gun, pilot]) => {
    resetCampaignDays([makeRosterPilot('p1')]);
    train(gun, pilot);
    const day = playDay(campaignWith({ awardVeterancyAbilities: on }));
    train(3, 4);
    playDay(day.campaign);
    expect(rosterPilot('p1').veteranAbility).toBeUndefined();
  });
});
