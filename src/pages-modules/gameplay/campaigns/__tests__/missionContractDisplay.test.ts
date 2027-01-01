import type { IContractBattle } from '@/types/campaign/ContractBattle';

import {
  completeContract,
  newContractRules,
  recordContractResult,
} from '@/lib/campaign/contracts/contractCompletion';
import { buildOutcomePaymentTerms } from '@/lib/campaign/contracts/contractPayment';
import { createDefaultCampaignOptions } from '@/types/campaign/createDefaultCampaignOptions';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract, type IContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import { createPaymentTerms } from '@/types/campaign/PaymentTerms';
import {
  AtBMoraleLevel,
  CombatRole,
} from '@/types/campaign/scenario/scenarioTypes';
import { siteProfile } from '@/utils/gameplay/battlefield/climate';

import {
  battleFacts,
  contractPayTotals,
  contractProgress,
  contractSalvageShare,
  formatContractSalvageShare,
} from '../missionContractDisplay';

const old = createContract({
  id: 'c1',
  name: 'Raid',
  employerId: 'davion',
  targetId: 'liao',
  startDate: '3025-01-01T12:00:00.000Z',
  endDate: '3025-04-01T12:00:00.000Z',
  paymentTerms: createPaymentTerms({ basePayment: new Money(900) }),
});

const shown = (contract: IContract) =>
  contractProgress(contract).map(({ label, value }) => `${label}: ${value}`);

it('shows what a running contract has done and when it pays next', () => {
  const contract = recordContractResult(
    { ...old, ...newContractRules(old), moraleLevel: AtBMoraleLevel.WEAKENED },
    { matchId: 'm1', appliedOn: '3025-01-05T12:00:00.000Z', result: 'victory' },
  );
  expect(shown(contract)).toEqual([
    'Battles Won / Lost: 1 / 0',
    'Enemy Morale: Weakened',
    'Paid So Far: 0 C-bills',
    expect.stringMatching(/^Next Payment: 300 C-bills on .*3025/),
  ]);
  // Nothing monthly is left once a rout has moved the end date up.
  expect(
    shown({ ...contract, endDate: '3025-01-10T12:00:00.000Z' }).at(-1),
  ).toBe('Next Payment: The rest, when the contract ends');
});

it.each([
  ['Total if Won', MissionStatus.SUCCESS, '1,296,000 C-bills'],
  ['Total if Partial', MissionStatus.PARTIAL, '1,080,000 C-bills'],
  ['Total if Lost', MissionStatus.FAILED, '648,000 C-bills'],
] as const)(
  'shows as %s what the end of the contract pays',
  (label, verdict, total) => {
    const contract: IContract = {
      ...old,
      status: MissionStatus.ACTIVE,
      paymentTerms: buildOutcomePaymentTerms(new Money(432_000), 50),
    };
    expect(
      contractPayTotals(contract).find((one) => one.label === label)?.value,
    ).toBe(total);
    const ended = completeContract(
      { ...contract, ...newContractRules(contract) },
      '3025-04-01T12:00:00.000Z',
      verdict,
      [],
    );
    if (ended.kind !== 'completed') throw new Error(ended.kind);
    expect(ended.transaction?.amount.format()).toBe(total);
  },
);

it('names the employer’s units lost once there are any', () => {
  const lost = (...counts: (number | undefined)[]) =>
    shown({
      ...old,
      ...newContractRules(old),
      battles: counts.map(
        (alliesLost, index) =>
          ({ id: `b${index}`, matchId: `m${index}`, alliesLost }) as never,
      ),
    });
  expect(lost(2, undefined, 1)).toContain('Employer’s Units Lost: 3');
  expect(lost(undefined).join()).not.toContain('Units Lost');
});

const PATROL_BATTLE: IContractBattle = {
  id: 'b',
  forceId: 'f',
  role: CombatRole.PATROL,
  enemy: 'Liao',
  scenarioType: 'probe',
  conditions: {},
  strengthPercent: 100,
  offeredOn: '3025-01-03',
  dueOn: '3025-01-10',
};

it('tells the player what a battle will be fought in', () => {
  const facts = battleFacts(
    {
      ...PATROL_BATTLE,
      conditions: { light: 'moonless', wind: 'moderate', gravity: 0.8 },
    },
    { forces: new Map() },
  );
  expect(facts).toContainEqual({
    label: 'Conditions',
    value: 'Moonless Night, Clear, Moderate Gale, 0.8 G',
  });
});

it('names the ground of its site, or of its preset without one', () => {
  const ground = (battle: IContractBattle) =>
    battleFacts(battle, { forces: new Map() }).find(
      ({ label }) => label === 'Ground',
    )?.value;
  const profile = siteProfile(
    undefined,
    1,
    { climate: 'temperate', landform: 'hills', water: 'river' },
    8,
  );
  const site = { profile, seed: 1, siteNumber: 1, generatorVersion: 1 };
  expect(ground({ ...PATROL_BATTLE, site })).toBe('Temperate Hills, River');
  expect(ground(PATROL_BATTLE)).toBe('Clear');
});

it('warns of enemy aircraft before the player picks units', () => {
  const labels = (enemyAirSupport: number) =>
    battleFacts(PATROL_BATTLE, {
      forces: new Map(),
      options: { ...createDefaultCampaignOptions(), enemyAirSupport },
    }).map(({ label }) => label);
  expect(labels(100)).toContain('Enemy Aircraft');
  expect(labels(0)).not.toContain('Enemy Aircraft');
});

it('says what stopping a convoy takes, and that the trucks come on top', () => {
  const facts = battleFacts(
    {
      ...PATROL_BATTLE,
      scenarioType: 'convoy_interdiction',
      isAttacker: true,
    },
    { forces: new Map() },
  );
  expect(facts).toContainEqual({
    label: 'Enemy Strength',
    value:
      '100% of the units you start with, never less than its own force, and the trucks',
  });
  expect(facts).toContainEqual({
    label: 'Goal',
    value: 'Destroy 3 of 4 trucks before they escape.',
  });
});

it('adds nothing to a contract on the old rules', () => {
  expect(shown(old)).toEqual([]);
});

describe('formatContractSalvageShare', () => {
  it('displays None only for zero salvage share', () => {
    expect(formatContractSalvageShare(0)).toBe('None');
  });
});

it('shows the share in cash when the employer keeps Clan salvage', () => {
  const contract = {
    ...old,
    employerId: 'Davion',
    targetId: 'Wolf',
    salvageRights: 'Integrated',
    salvagePercent: 40,
  } as typeof old;
  const share = (useClanSalvageClause: boolean, day = '3050-06-15') =>
    contractSalvageShare(contract, {
      options: { useClanSalvageClause },
      currentDate: new Date(day),
    } as never);
  expect(share(true)).toBe('40% in Cash');
  expect(share(false)).toBe('40%');
  expect(share(true, '3053-01-01')).toBe('40%');
});
