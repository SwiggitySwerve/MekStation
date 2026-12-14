/**
 * planAutoAwards: the store-free auto-award plan a server settlement uses.
 *
 * It returns each changed vault pilot's complete updated `awards`, from the
 * roster and vault it is given, without reading or writing any store. The
 * store modules are mocked to throw on import, so the plan (and everything
 * it imports) must stay store-free to load here.
 *
 * `first-blood` is made stackable through the catalog module the evaluator
 * reads; no catalog award is stackable today.
 * @spec openspec/specs/awards/spec.md
 */

import type { IAward, IPilotAward } from '@/types/award/AwardInterfaces';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { createDefaultAutoAwardConfig } from '@/types/campaign/awards/autoAwardTypes';
import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignInterfaces.types';
import { CampaignType } from '@/types/campaign/CampaignType';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { Money } from '@/types/campaign/Money';
import { PilotStatus, PilotType } from '@/types/pilot/PilotInterfaces';

import { IAutoAwardInput, planAutoAwards } from '../planAutoAwards';

jest.mock('@/stores/usePilotStore', () => {
  throw new Error('planAutoAwards must not import usePilotStore');
});
jest.mock('@/stores/campaign/useCampaignRosterStore', () => {
  throw new Error('planAutoAwards must not import useCampaignRosterStore');
});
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
  options: { ...createDefaultCampaignOptions(), autoAwardConfig },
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
      // Stackable repeat: one entry, timesEarned + 1, first earnedAt kept.
      { ...OLD_FIRST_BLOOD, timesEarned: 3 },
      // Held non-stackable award: unchanged, not granted again.
      OLD_WARRIOR,
      // New awards append in evaluation order.
      granted('ace'),
      granted('campaign-initiate'),
    ]);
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

  it('leaves its (frozen) inputs untouched', () => {
    const given = input();
    const before = JSON.stringify(given);

    const plan = planAutoAwards(given);

    expect(JSON.stringify(given)).toBe(before);
    expect(plan.get('held')).not.toBe(given.pilots[3].awards);
  });
});
