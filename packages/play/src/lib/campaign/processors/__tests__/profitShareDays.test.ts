import type { ICampaign, ICampaignOptions } from '@/types/campaign/Campaign';
import type { IContract } from '@/types/campaign/Mission';

import { assertLedgerReconciles } from '@/lib/campaign/fastForward/invariants/ledger';
import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import { createPaymentTerms } from '@/types/campaign/PaymentTerms';

import { newContractRules } from '../../contracts/contractCompletion';
import { convertToLegacyDayReport } from '../../dayAdvancement';
import { applyContractClosure } from '../contractClosure';
import {
  makeRosterPilot,
  playDay,
  resetCampaignDays,
} from './campaignDays.test-helpers';

const DUE = '3025-01-31T00:00:00Z';
const START = 1_000_000;

const contract: IContract = (() => {
  const offer = createContract({
    id: 'c1',
    name: 'Garrison',
    employerId: 'davion',
    targetId: 'liao',
    status: MissionStatus.ACTIVE,
    startDate: '3025-01-01T00:00:00Z',
    endDate: '3025-04-01T00:00:00Z',
    paymentTerms: createPaymentTerms({ basePayment: new Money(300_000) }),
  });
  return { ...offer, ...newContractRules(offer) };
})();

function company(
  options: Partial<ICampaignOptions> = {},
  balance = START,
): ICampaign {
  const campaign = createCampaign('Shares Co.', 'mercenary', {
    useShareSystem: true,
    payForSalaries: false,
    useTurnover: false,
    ...options,
  });
  return {
    ...campaign,
    currentDate: new Date(DUE),
    missions: new Map([[contract.id, contract]]),
    finances: { transactions: [], balance: new Money(balance) },
  };
}

const shares = (campaign: ICampaign) =>
  campaign.finances.transactions
    .filter((tx) => tx.id.startsWith('tx-shares-'))
    .map((tx) => [tx.id, tx.amount.amount]);

describe('profit shares over campaign days', () => {
  beforeEach(() => resetCampaignDays([makeRosterPilot('ann')]));

  it('pays a share of a contract payment once', () => {
    const paid = playDay(company()).campaign;
    const expected = [['tx-shares-tx-contract-installment-c1-1', 20_000]];
    expect(shares(paid)).toEqual(expected);
    assertLedgerReconciles(
      new Money(START),
      paid.finances.transactions,
      paid.finances.balance,
    );
    expect(shares(playDay(paid, DUE).campaign)).toEqual(expected);
    expect(shares(playDay(paid).campaign)).toEqual(expected);
  });

  it('shares out a contract that closed after a battle, before the day ran', () => {
    const open = { ...company(), missions: new Map() };
    const closure = applyContractClosure(
      open,
      { ...contract, status: MissionStatus.SUCCESS },
      '2026-01-01T00:00:00.000Z',
    );
    const payment = closure.transactions[0];
    const day = playDay({
      ...open,
      finances: {
        balance: closure.balance,
        transactions: closure.transactions,
      },
    });
    expect(shares(day.campaign)).toEqual([
      [`tx-shares-${payment.id}`, payment.amount.amount * 0.2],
    ]);
  });

  it('pays nothing with the option off, and nothing for earlier days', () => {
    const paid = playDay(company({ useShareSystem: false })).campaign;
    expect(shares(paid)).toEqual([]);
    const later = playDay({
      ...paid,
      options: { ...paid.options, useShareSystem: true },
    }).campaign;
    expect(shares(later)).toEqual([]);
  });

  it('pays nothing when nobody holds a share', () => {
    resetCampaignDays([
      makeRosterPilot('gone', { status: CampaignPilotStatus.KIA }),
    ]);
    expect(shares(playDay(company()).campaign)).toEqual([]);
  });

  it('without shares for everyone, pays none to a company of technicians', () => {
    resetCampaignDays([
      makeRosterPilot('tess', { primaryRole: CampaignPersonnelRole.TECH }),
    ]);
    expect(shares(playDay(company({ sharesForAll: false })).campaign)).toEqual(
      [],
    );
    expect(shares(playDay(company()).campaign)).toHaveLength(1);
  });

  it('pays nothing and says so when the money is not there', () => {
    // The payment arrived, and was spent before the day ran.
    const spent = company({}, 100);
    const day = playDay({
      ...spent,
      missions: new Map(),
      finances: {
        ...spent.finances,
        transactions: [
          {
            ...playDay(company()).campaign.finances.transactions[0],
            date: new Date(DUE),
          },
        ],
      },
    });
    expect(shares(day.campaign)).toEqual([]);
    expect(convertToLegacyDayReport(day).personnelNews).toContainEqual(
      expect.stringMatching(/not paid: there is not enough money/),
    );
  });
});
