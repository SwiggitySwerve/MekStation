/**
 * Repay Excess Salvage: at the final payment of a contract the company repays
 * what it kept beyond its share (MekHQ ContractSettlement.java:75-94).
 */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { IContract } from '@/types/campaign/Mission';
import type { ISalvageCandidate } from '@/types/campaign/Salvage';

import { unitSaleId } from '@/lib/campaign/markets/unitSale';
import { createCampaign, type ICampaign } from '@/types/campaign/Campaign';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import { createPaymentTerms } from '@/types/campaign/PaymentTerms';
import { DamageLevel } from '@/types/campaign/Salvage';
import { CombatEndReason } from '@/types/combat/CombatOutcome';

import { newContractRules } from '../../contracts/contractCompletion';
import { makeForce } from '../../coop/__tests__/coopForce.test-helpers';
import { contractProcessor } from '../../processors/contractProcessor';
import { splitByContract } from '../salvageEngine';
import { splitForCash } from '../salvageEngine.allocation';
import { declineIsFinal, salvageOverage } from '../salvageRepayment';

const wreck = (unitId: string, recoveredValue: number): ISalvageCandidate => ({
  source: 'unit',
  unitId,
  designation: unitId,
  destroyedFromBattle: 'b1',
  finalStatus: 'destroyed',
  damageLevel: DamageLevel.Heavy,
  originalValue: recoveredValue,
  recoveredValue,
  recoveryPercentage: 1,
  repairCostEstimate: 0,
  disposition: 'mercenary',
  status: 'pending',
});

const pool = (battleId: string, values: readonly number[]) => ({
  battleId,
  contractId: 'c1',
  candidates: values.map((value, i) => wreck(`${battleId}-${i}`, value)),
  totalEstimatedValue: values.reduce((sum, value) => sum + value, 0),
  hostileTerritory: false,
});

const contract: IContract = {
  ...createContract({
    id: 'c1',
    name: 'Raid',
    employerId: 'davion',
    targetId: 'liao',
    status: MissionStatus.ACTIVE,
    startDate: '3025-01-01',
    endDate: '3025-01-31',
    paymentTerms: createPaymentTerms({
      basePayment: new Money(100_000),
      successPayment: new Money(100_000),
      partialPayment: new Money(100_000),
      failurePayment: new Money(100_000),
    }),
  }),
  salvagePercent: 60,
  ...newContractRules({ startDate: '3025-01-01', endDate: '3025-01-31' }),
};

/** One wreck of 1,000,000: at 60% the split gives it to the company whole. */
const allocation = splitByContract(pool('b1', [1_000_000]), 60);

function company(
  options: Partial<ICampaignOptions>,
  allocations: ICampaign['salvageAllocations'] = { b1: allocation },
): ICampaign {
  const made = createCampaign('Salvage', 'MERC', options);
  return {
    ...made,
    currentDate: new Date('3025-03-15T00:00:00.000Z'),
    missions: new Map([[contract.id, contract]]),
    salvageAllocations: allocations,
  };
}

/** The ledger after the day that settles the contract. */
function settle(campaign: ICampaign) {
  const { campaign: after, events } = contractProcessor.process(
    campaign,
    campaign.currentDate,
  );
  return { ...after.finances, events, after };
}

describe('salvage beyond the share', () => {
  it('is what was kept past the share of all the salvage of the contract', () => {
    expect(salvageOverage(company({}), contract).amount).toBe(400_000);
    // A second battle the employer got whole raises what the share allows.
    const both = company(
      {},
      { b1: allocation, b2: splitByContract(pool('b2', [500_000]), 0) },
    );
    expect(salvageOverage(both, contract).amount).toBe(100_000);
  });

  it('is nothing once declined, within the share, or paid in cash', () => {
    const [taken] = allocation.mercenaryAward.candidates;
    const declined = {
      ...allocation,
      mercenaryAward: {
        ...allocation.mercenaryAward,
        candidates: [{ ...taken, status: 'declined' as const }],
      },
    };
    for (const one of [
      declined,
      splitByContract(pool('b1', [1_000_000]), 30),
      splitForCash(pool('b1', [1_000_000]), 60, {
        endReason: CombatEndReason.Destruction,
      }),
    ])
      expect(
        salvageOverage(company({}, { b1: one as never }), contract).amount,
      ).toBe(0);
  });

  it('keeps the old share when a sold wreck was later declined', () => {
    const [taken] = allocation.mercenaryAward.candidates;
    const declined = { ...taken, status: 'declined' as const };
    const saved = company(
      { repaySalvageOverage: true },
      {
        b1: {
          ...allocation,
          mercenaryAward: {
            ...allocation.mercenaryAward,
            candidates: [declined],
          },
        },
      },
    );
    const sold = {
      ...saved,
      finances: {
        ...saved.finances,
        transactions: [
          {
            id: unitSaleId(taken.unitId),
            type: TransactionType.Income,
            amount: new Money(100_000),
            date: saved.currentDate,
            description: 'Sale of wreck',
          },
        ],
      },
    };
    expect(salvageOverage(sold, contract).amount).toBe(0);
    // An older declined flag cannot exclude a unit the force still holds.
    const held = {
      ...saved,
      forces: new Map([['lance', makeForce('lance', [taken.unitId])]]),
    };
    expect(salvageOverage(held, contract).amount).toBe(400_000);
  });

  it('comes out of the final payment once when the option is on', () => {
    const off = settle(company({}));
    const on = settle(company({ repaySalvageOverage: true }));
    expect(on.after.missions.get('c1')!.status).not.toBe(MissionStatus.ACTIVE);
    expect(on.transactions).toHaveLength(off.transactions.length + 1);
    expect(off.balance.amount - on.balance.amount).toBe(400_000);
    expect(on.events.map(({ type }) => type)).toContain('salvage_repaid');
    const again = settle({ ...on.after, currentDate: on.after.currentDate });
    expect(again.balance.amount).toBe(on.balance.amount);
  });

  it('keeps declined salvage declined once the contract has ended', () => {
    const on = company({ repaySalvageOverage: true });
    expect(declineIsFinal(on, allocation)).toBe(false);
    const ended = settle(on).after;
    expect(declineIsFinal(ended, allocation)).toBe(true);
    const off = settle(company({})).after;
    expect(declineIsFinal(off, allocation)).toBe(false);
  });
});
