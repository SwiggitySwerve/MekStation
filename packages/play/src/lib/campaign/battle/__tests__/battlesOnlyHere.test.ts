import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IContract } from '@/types/campaign/Mission';
import type { IAppliedCombatOutcome } from '@/types/combat/CombatOutcome';

import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { isContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';

import { wasDecidedOtherwise } from '../../contracts/contractBattles';
import { battlesOnlyHere, withBattlesOnlyHere } from '../battlesOnlyHere';

const base = buildPopulatedCampaign();
const contract = {
  id: 'contract-1',
  name: 'Garrison',
  type: 'contract',
  status: 'Active',
  employerId: 'davion',
  targetId: 'liao',
  systemId: 'x',
  scenarioIds: [],
  salvageRights: 'None',
  commandRights: 'Independent',
  paymentTerms: {
    basePayment: new Money(1),
    successPayment: new Money(1),
    partialPayment: new Money(1),
    failurePayment: new Money(1),
    salvagePercent: 0,
    transportPayment: new Money(0),
    supportPayment: new Money(0),
  },
  createdAt: '',
  updatedAt: '',
} as unknown as IContract;

const result = (
  matchId: string,
  extra: Partial<IAppliedCombatOutcome> = {},
): IAppliedCombatOutcome =>
  ({
    matchId,
    contractId: contract.id,
    scenarioId: 'encounter-1',
    report: { log: [] },
    unitDeltas: [],
    ...extra,
  }) as unknown as IAppliedCombatOutcome;

const campaign = (
  extra: Partial<ICampaign> = {},
  battle: Partial<IContractBattle> = {},
): ICampaign => ({
  ...base,
  pendingBattleOutcomes: [],
  processedBattleIds: [],
  recentlyAppliedOutcomes: [],
  battleUnitManifests: {},
  missions: new Map(base.missions).set(contract.id, {
    ...contract,
    battles: [
      { id: 'battle-1', forceId: 'f', offeredOn: '', dueOn: '', ...battle },
    ],
  } as unknown as IContract),
  ...extra,
});

const battleOf = (from: ICampaign): IContractBattle | undefined =>
  (from.missions.get(contract.id) as IContract).battles?.[0];

it('builds a contract the rules accept', () => {
  expect(isContract(contract)).toBe(true);
});

describe('the battles only this browser has', () => {
  it('wait on the server version with their encounter and unit list', () => {
    const launched = { units: {}, complete: true, recordedOn: '3025-01-01' };
    const here = campaign(
      {
        pendingBattleOutcomes: [result('m-1')],
        battleUnitManifests: { 'm-1': launched },
      },
      { encounterId: 'encounter-1' },
    );

    const taken = withBattlesOnlyHere(campaign(), here);

    expect(taken.pendingBattleOutcomes).toEqual([result('m-1')]);
    expect(taken.battleUnitManifests).toEqual({ 'm-1': launched });
    expect(battleOf(taken)?.encounterId).toBe('encounter-1');
  });

  it('wait again when they counted here, without the day of that', () => {
    const units = { u: { rosterUnitId: 'r' } } as never;
    const here = campaign(
      {
        processedBattleIds: ['m-1'],
        recentlyAppliedOutcomes: [
          result('m-1', { appliedOn: '3025-01-01', unitManifest: units }),
        ],
      },
      { encounterId: 'encounter-1', matchId: 'm-1' },
    );

    const taken = withBattlesOnlyHere(campaign(), here);

    expect(taken.processedBattleIds).toEqual([]);
    expect(taken.pendingBattleOutcomes).toEqual([
      result('m-1', { unitManifest: units }),
    ]);
    // Open there until the result is applied, and not offered for a new fight.
    expect(battleOf(taken)).toMatchObject({ encounterId: 'encounter-1' });
    expect(battleOf(taken)?.matchId).toBeUndefined();
  });

  it.each([
    ['counted', {}, { matchId: 'm-2' }],
    [
      'waiting',
      {
        pendingBattleOutcomes: [result('m-2', { scenarioId: 'battle-1' })],
      },
      {},
    ],
  ])(
    'are lost when the same contract battle has another result there: %s',
    (_name, extra, battle) => {
      const here = campaign(
        { pendingBattleOutcomes: [result('m-1')] },
        { encounterId: 'encounter-1' },
      );
      const server = campaign(extra, battle);

      expect(battlesOnlyHere(here, server)).toEqual({
        kept: [],
        lost: ['m-1'],
      });
      expect(withBattlesOnlyHere(server, here)).toBe(server);
    },
  );

  it('take the place of an encounter that was opened there for the same battle', () => {
    const here = campaign(
      { pendingBattleOutcomes: [result('m-1')] },
      { encounterId: 'encounter-1' },
    );
    const server = campaign(
      {},
      { encounterId: 'encounter-2', replacedEncounterIds: ['encounter-1'] },
    );

    const taken = withBattlesOnlyHere(server, here);

    expect(taken.pendingBattleOutcomes).toEqual([result('m-1')]);
    const mission = taken.missions.get(contract.id);
    const late = (scenarioId: string) =>
      wasDecidedOtherwise(mission, { matchId: 'm-2', scenarioId }, []);
    expect([late('encounter-1'), late('encounter-2')]).toEqual([false, true]);
  });

  it('are lost when only the count is left', () => {
    expect(
      battlesOnlyHere(campaign({ processedBattleIds: ['old'] }), campaign()),
    ).toEqual({ kept: [], lost: ['old'] });
  });

  it('do not include one that a correction took off the server version', () => {
    const server = campaign({
      battleCorrections: [{ lost: { battleIds: ['m-1'] } }] as never,
    });
    expect(
      battlesOnlyHere(
        campaign({ pendingBattleOutcomes: [result('m-1')] }),
        server,
      ),
    ).toEqual({ kept: [], lost: [] });
  });
});
