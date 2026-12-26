/**
 * planAutoAwards: the store-free auto-award plan a server settlement uses.
 *
 * It returns each changed vault pilot's complete updated `awards`, from the
 * roster and vault it is given, without reading or writing any store.
 *
 * `first-blood` is made stackable through the catalog module the evaluator
 * reads; no catalog award is stackable today.
 */

import type { IAward, IPilotAward } from '@/types/award/AwardInterfaces';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import {
  AutoAwardCategory,
  createDefaultAutoAwardConfig,
} from '@/types/campaign/awards/autoAwardTypes';
import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignType } from '@/types/campaign/CampaignType';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { Money } from '@/types/campaign/Money';
import { PilotStatus, PilotType } from '@/types/pilot/PilotInterfaces';

import {
  type IAutoAwardInput,
  planAutoAwards,
  stackAwardGrants,
} from '../planAutoAwards';

jest.mock('@/types/award/AwardCatalog', () => {
  const actual = jest.requireActual<
    typeof import('@/types/award/AwardCatalog')
  >('@/types/award/AwardCatalog');
  return {
    ...actual,
    getAutoGrantableAwards: (): IAward[] =>
      actual.getAutoGrantableAwards().map((award) =>
        award.id === 'first-blood'
          ? {
              ...award,
              autoGrantCriteria: {
                ...award.autoGrantCriteria!,
                stackable: true,
              },
            }
          : award,
      ),
  };
});

const BATTLE_DATE = '3025-07-01T00:00:00.000Z';

const entry = (
  pilotId: string,
  overrides: Partial<ICampaignRosterEntry> = {},
): ICampaignRosterEntry => ({
  pilotId,
  pilotName: pilotId,
  status: CampaignPilotStatus.Active,
  wounds: 0,
  recoveryTime: 0,
  xp: 0,
  campaignXpEarned: 0,
  campaignKills: 0,
  campaignMissions: 0,
  hireDate: new Date('3025-07-01'),
  primaryRole: CampaignPersonnelRole.PILOT,
  rankIndex: 0,
  ...overrides,
});

const vaultPilot = (
  id: string,
  awards: readonly IPilotAward[] = [],
): IPilot => ({
  id,
  name: id,
  type: PilotType.Persistent,
  status: PilotStatus.Active,
  skills: { gunnery: 4, piloting: 5 },
  wounds: 0,
  abilities: [],
  awards,
  createdAt: '3000-01-01T00:00:00Z',
  updatedAt: '3025-06-15T00:00:00Z',
});

const OLD_FIRST_BLOOD: IPilotAward = {
  awardId: 'first-blood',
  earnedAt: '3025-01-01T00:00:00.000Z',
  context: { campaignId: 'earlier' },
  timesEarned: 2,
};
const OLD_WARRIOR: IPilotAward = {
  awardId: 'warrior',
  earnedAt: '3025-02-01T00:00:00.000Z',
  context: { campaignId: 'earlier' },
  timesEarned: 1,
};

const campaign = (
  autoAwardConfig = createDefaultAutoAwardConfig(),
): ICampaign => ({
  id: 'campaign-plan',
  name: 'Plan',
  currentDate: new Date(BATTLE_DATE),
  factionId: 'mercenary',
  forces: new Map(),
  rootForceId: 'root',
  missions: new Map(),
  finances: { transactions: [], balance: new Money(0) },
  factionStandings: {},
  // A campaign saved without `automaticAwards`: its config decides.
  options: {
    ...createDefaultCampaignOptions(),
    automaticAwards: undefined,
    autoAwardConfig,
  },
  campaignType: CampaignType.MERCENARY,
  createdAt: '3020-01-01T00:00:00Z',
  updatedAt: '3025-06-15T00:00:00Z',
  unitCombatStates: {},
});

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

function input(overrides: Partial<IAutoAwardInput> = {}): IAutoAwardInput {
  return deepFreeze({
    campaign: campaign(),
    trigger: 'post_mission' as const,
    roster: [
      entry('held', { campaignKills: 5, campaignMissions: 1 }),
      entry('fresh'),
      entry('retired', {
        status: CampaignPilotStatus.Retired,
        campaignKills: 10,
      }),
      entry('npc', { campaignKills: 10 }),
    ],
    pilots: [
      vaultPilot('vault-only'),
      vaultPilot('fresh'),
      vaultPilot('retired'),
      vaultPilot('held', [OLD_FIRST_BLOOD, OLD_WARRIOR]),
    ],
    ...overrides,
  });
}

const granted = (awardId: string): IPilotAward => ({
  awardId,
  earnedAt: BATTLE_DATE,
  context: { campaignId: 'campaign-plan' },
  timesEarned: 1,
});

describe('planAutoAwards', () => {
  it('returns the complete updated awards of changed vault pilots only', () => {
    const plan = planAutoAwards(input());

    expect([...plan.keys()]).toEqual(['held']);
    expect(plan.get('held')).toEqual([
      // Held awards, stackable or not: unchanged, not granted again.
      OLD_FIRST_BLOOD,
      OLD_WARRIOR,
      // New awards append in evaluation order.
      granted('ace'),
      granted('campaign-initiate'),
    ]);
  });

  it('folds a repeat grant into the held entry, keeping its first earnedAt', () => {
    const [pilotId, awards] = [
      ...stackAwardGrants(
        [vaultPilot('held', [OLD_FIRST_BLOOD])],
        'campaign-plan',
        [
          {
            personId: 'held',
            awardId: 'first-blood',
            awardName: 'First Blood',
            category: AutoAwardCategory.KILL,
            trigger: 'monthly',
            timestamp: BATTLE_DATE,
          },
        ],
      ),
    ][0];

    expect(pilotId).toBe('held');
    expect(awards).toEqual([{ ...OLD_FIRST_BLOOD, timesEarned: 3 }]);
  });

  it('keys changed pilots in vault order and skips roster-only NPCs', () => {
    const plan = planAutoAwards(
      input({
        roster: [
          entry('b', { campaignKills: 1 }),
          entry('npc', { campaignKills: 1 }),
          entry('a', { campaignKills: 1 }),
        ],
        pilots: [vaultPilot('a'), vaultPilot('b')],
      }),
    );

    expect([...plan.keys()]).toEqual(['a', 'b']);
    expect(plan.get('a')).toEqual([granted('first-blood')]);
  });

  it('limits the plan to participantPilotIds', () => {
    const roster = [
      entry('a', { campaignKills: 1 }),
      entry('b', { campaignKills: 1 }),
    ];
    const pilots = [vaultPilot('a'), vaultPilot('b')];

    expect([
      ...planAutoAwards(
        input({ roster, pilots, participantPilotIds: ['b'] }),
      ).keys(),
    ]).toEqual(['b']);
    expect(
      planAutoAwards(input({ roster, pilots, participantPilotIds: [] })).size,
    ).toBe(0);
  });

  it('is empty when auto-awards are off', () => {
    const off = { ...createDefaultAutoAwardConfig(), enableAutoAwards: false };
    expect(planAutoAwards(input({ campaign: campaign(off) })).size).toBe(0);
  });
});

it('counts only retained battles of a repaired campaign for awards', () => {
  const battle = {
    matchId: 'retained',
    campaignId: 'damaged',
    contractId: null,
    scenarioId: null,
    appliedOn: BATTLE_DATE,
    kills: 0,
    damageDealt: 0,
    damageReceived: 0,
    survived: true,
    result: 'victory',
    wonOutnumbered: true,
  } as const;
  const repaired: ICampaign = {
    ...campaign(),
    processedBattleIds: ['retained', 'lost'],
    battleCorrections: [
      {
        correctedAt: BATTLE_DATE,
        repairOf: { campaignId: 'damaged', name: 'Old' },
        lost: {
          backTo: BATTLE_DATE,
          from: BATTLE_DATE,
          battleIds: ['lost'],
          recountedBattleIds: ['pending'],
          balanceChange: 0,
          transactions: 0,
          pilots: [],
          units: [],
          missions: [],
        },
      },
    ],
  };
  const awards = (matchId: string, campaignId = 'damaged') =>
    planAutoAwards(
      input({
        campaign: repaired,
        roster: [entry('p')],
        pilots: [
          {
            ...vaultPilot('p'),
            battleRecords: [{ ...battle, matchId, campaignId }],
          },
        ],
      }),
    )
      .get('p')
      ?.map((a) => a.awardId) ?? [];
  expect(awards('retained', 'campaign-plan')).toContain('against-all-odds');
  expect(awards('retained')).toContain('against-all-odds');
  expect(awards('lost')).not.toContain('against-all-odds');
  expect(awards('pending')).not.toContain('against-all-odds');
  expect(awards('retained', 'unrelated')).not.toContain('against-all-odds');
});
