import type { ICampaign, ICampaignOptions } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';

import { recordTransaction } from '@/lib/finances/FinanceService';
import { createCampaign } from '@/types/campaign/Campaign';
import { createCampaignLoan } from '@/types/campaign/CampaignLoan';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';

import type { IDayEvent } from '../../dayPipeline';

import {
  makeRosterPilot,
  playDay,
  resetCampaignDays,
} from './campaignDays.test-helpers';

const START = 3_000_000;

function taxedCampaign(
  taxFrequency: ICampaignOptions['taxFrequency'] = 'monthly',
): ICampaign {
  const campaign = createCampaign('Full Co.', 'mercenary', {
    useTaxes: true,
    taxFrequency,
    taxRate: 10,
    useRoleBasedSalaries: true,
    startingFunds: START,
    // A new campaign's dice are random: a pilot who quits is not charged for.
    useTurnover: false,
  });
  return {
    ...campaign,
    finances: { transactions: [], balance: new Money(START) },
  };
}

function move(
  campaign: ICampaign,
  type: TransactionType,
  amount: number,
): ICampaign {
  return {
    ...campaign,
    finances: recordTransaction(campaign.finances, {
      id: `move-${campaign.finances.transactions.length}`,
      type,
      amount: new Money(amount),
      date: campaign.currentDate,
      description: 'test',
    }),
  };
}

const firstOf = (month: number) =>
  `3025-${String(month).padStart(2, '0')}-01T00:00:00Z`;

function taxesPaid(campaign: ICampaign): number[] {
  return campaign.finances.transactions
    .filter((tx) => tx.type === TransactionType.Tax)
    .map((tx) => tx.amount.amount);
}

describe('monthly tax', () => {
  beforeEach(() => resetCampaignDays());

  it('taxes one profit once', () => {
    let campaign = move(taxedCampaign(), TransactionType.Income, 1_000_000);
    for (const month of [1, 2, 3])
      campaign = playDay(campaign, firstOf(month)).campaign;
    expect(taxesPaid(campaign)).toEqual([100_000]);
    expect(campaign.finances.balance.amount).toBe(START + 900_000);
  });

  it('taxes only what was earned since', () => {
    let campaign = move(taxedCampaign(), TransactionType.Income, 1_000_000);
    campaign = playDay(campaign, firstOf(1)).campaign;
    campaign = move(campaign, TransactionType.Income, 500_000);
    campaign = playDay(campaign, firstOf(2)).campaign;
    expect(taxesPaid(campaign)).toEqual([100_000, 50_000]);
  });

  it('does not tax a loss that was only earned back', () => {
    let campaign = move(taxedCampaign(), TransactionType.Income, 1_000_000);
    campaign = playDay(campaign, firstOf(1)).campaign;
    campaign = move(campaign, TransactionType.Expense, 400_000);
    campaign = playDay(campaign, firstOf(2)).campaign;
    campaign = move(campaign, TransactionType.Income, 400_000);
    campaign = playDay(campaign, firstOf(3)).campaign;
    expect(taxesPaid(campaign)).toEqual([100_000]);
  });

  it('counts what an older save overpaid against later tax', () => {
    // The old rule took 100,000, 90,000 and 81,000 from one 1,000,000 profit.
    let campaign = move(taxedCampaign(), TransactionType.Income, 1_000_000);
    for (const amount of [100_000, 90_000, 81_000])
      campaign = move(campaign, TransactionType.Tax, amount);
    campaign = move(campaign, TransactionType.Income, 2_000_000);
    campaign = playDay(campaign, firstOf(4)).campaign;
    // 10% of 3,000,000 is 300,000, of which 271,000 is already paid.
    expect(taxesPaid(campaign)).toEqual([100_000, 90_000, 81_000, 29_000]);
  });
});

describe('tax schedule', () => {
  beforeEach(() => resetCampaignDays());

  /** The months of one year whose first day collects tax on new income. */
  function taxedMonths(taxFrequency: ICampaignOptions['taxFrequency']) {
    let campaign = taxedCampaign(taxFrequency);
    const months: number[] = [];
    for (let month = 1; month <= 12; month++) {
      campaign = move(campaign, TransactionType.Income, 100_000);
      const paid = taxesPaid(campaign).length;
      campaign = playDay(campaign, firstOf(month)).campaign;
      if (taxesPaid(campaign).length > paid) months.push(month);
    }
    return months;
  }

  it('follows the tax frequency setting', () => {
    expect(taxedMonths('monthly')).toHaveLength(12);
    expect(taxedMonths('quarterly')).toEqual([1, 4, 7, 10]);
    expect(taxedMonths('annually')).toEqual([1]);
  });

  it('taxes a running campaign only on what it has not been taxed for', () => {
    // Taxed monthly until now: 100,000 paid on the first 1,000,000.
    let campaign = move(
      taxedCampaign('annually'),
      TransactionType.Income,
      1_000_000,
    );
    campaign = move(campaign, TransactionType.Tax, 100_000);
    campaign = move(campaign, TransactionType.Income, 500_000);
    const played = campaign.finances.transactions;
    campaign = playDay(campaign, firstOf(12)).campaign;
    expect(taxesPaid(campaign)).toEqual([100_000]);
    campaign = playDay(campaign, '3026-01-01T00:00:00Z').campaign;
    expect(taxesPaid(campaign)).toEqual([100_000, 50_000]);
    expect(campaign.finances.transactions.slice(0, played.length)).toEqual(
      played,
    );
  });
});

describe('tax on borrowed money', () => {
  beforeEach(() => resetCampaignDays());

  function borrow(campaign: ICampaign): ICampaign {
    const loan = createCampaignLoan({
      id: 'loan-1',
      principal: 1_000_000,
      interestRate: 0.1,
      termDays: 10,
      takenOnDate: '3024-12-31T00:00:00Z',
    });
    const borrowed: ICampaignWithCommand = {
      ...campaign,
      finances: {
        ...campaign.finances,
        balance: campaign.finances.balance.add(new Money(1_000_000)),
      },
      loans: [loan],
    };
    return borrowed;
  }

  it('does not tax the loan', () => {
    const { campaign } = playDay(borrow(taxedCampaign()), firstOf(1));
    expect(taxesPaid(campaign)).toEqual([]);
  });

  it('taxes a profit made while the loan is open, less the interest paid', () => {
    const profitable = move(taxedCampaign(), TransactionType.Income, 500_000);
    const { campaign } = playDay(borrow(profitable), firstOf(1));
    // The first instalment repays 100,000 and costs 10,000 in interest.
    expect(taxesPaid(campaign)).toEqual([49_000]);
  });

  it('taxes the profit left once the loan and its interest are repaid', () => {
    let campaign = borrow(
      move(taxedCampaign(), TransactionType.Income, 500_000),
    );
    // Ten daily instalments repay the loan: 100,000 of it is interest.
    for (let day = 2; day <= 11; day++)
      campaign = playDay(
        campaign,
        `3025-01-${String(day).padStart(2, '0')}T00:00:00Z`,
      ).campaign;
    expect(campaign.finances.balance.amount).toBe(START + 400_000);
    campaign = playDay(campaign, firstOf(2)).campaign;
    expect(taxesPaid(campaign)).toEqual([40_000]);
  });
});

/** The options of a campaign saved before food and housing were split. */
function olderOptions(
  base: ICampaign,
  useFoodAndHousing?: boolean,
): ICampaignOptions {
  const {
    payForFood: _food,
    payForHousing: _housing,
    financialYear: _year,
    exportFinancialYear: _export,
    ...older
  } = base.options;
  return {
    ...older,
    ...(useFoodAndHousing !== undefined && { useFoodAndHousing }),
  };
}

describe('food and housing', () => {
  /** The bill of one first of the month, as its amount and its words. */
  function bills(
    options: (base: ICampaign) => ICampaignOptions,
    travels = false,
  ): readonly (readonly [number, string])[] {
    const base = taxedCampaign();
    const { campaign } = playDay(
      {
        ...base,
        options: options(base),
        ...(travels && { arrivesOn: '3025-02-10T00:00:00.000Z' }),
      },
      firstOf(2),
    );
    return campaign.finances.transactions
      .filter((tx) => tx.type === TransactionType.FoodAndHousing)
      .map((tx) => [tx.amount.amount, tx.description] as const);
  }
  const pays =
    (payForFood: boolean, payForHousing: boolean) => (base: ICampaign) => ({
      ...base.options,
      payForFood,
      payForHousing,
    });

  it('is not charged for pilots who left or died', () => {
    resetCampaignDays([
      makeRosterPilot('stays'),
      makeRosterPilot('retired', { status: CampaignPilotStatus.Retired }),
      makeRosterPilot('deserted', { status: CampaignPilotStatus.Deserted }),
      makeRosterPilot('left-in-an-old-save', { departureReason: 'retired' }),
      makeRosterPilot('dead', { status: CampaignPilotStatus.KIA }),
    ]);
    expect(bills(pays(true, true))).toEqual([
      [552, 'Monthly food and housing costs'],
    ]);
  });

  it('charges each of the two by its own switch, and a new campaign neither', () => {
    resetCampaignDays([makeRosterPilot('p1')]);
    expect(bills(pays(true, false))).toEqual([[240, 'Monthly food costs']]);
    expect(bills(pays(false, true))).toEqual([[312, 'Monthly housing costs']]);
    expect(bills((base) => base.options)).toEqual([]);
  });

  it('charges no housing during a journey', () => {
    resetCampaignDays([makeRosterPilot('p1')]);
    expect(bills(pays(true, true), true)).toEqual([
      [240, 'Monthly food costs'],
    ]);
    expect(bills(pays(false, true), true)).toEqual([]);
  });

  it('charges an older save as before, on a journey too', () => {
    resetCampaignDays([makeRosterPilot('p1')]);
    const whole = [[552, 'Monthly food and housing costs']];
    for (const travels of [false, true]) {
      expect(bills((base) => olderOptions(base, true), travels)).toEqual(whole);
      expect(bills((base) => olderOptions(base), travels)).toEqual(whole);
      expect(bills((base) => olderOptions(base, false), travels)).toEqual([]);
    }
  });
});

describe('financial year', () => {
  beforeEach(() => resetCampaignDays());

  const closed = (events: readonly IDayEvent[]) =>
    events
      .filter(({ type }) => type === 'financial_year_closed')
      .map(({ description }) => description);
  const withYear = (financialYear: ICampaignOptions['financialYear']) => {
    const base = taxedCampaign('annually');
    return { ...base, options: { ...base.options, financialYear } };
  };

  it('reports what the past year earned and spent, not the new day', () => {
    let campaign = move(
      { ...withYear('annual'), currentDate: new Date(firstOf(5)) },
      TransactionType.Income,
      500_000,
    );
    campaign = move(campaign, TransactionType.Expense, 200_000);
    campaign = move(campaign, TransactionType.LoanDisbursement, 70_000);
    campaign = move(
      { ...campaign, currentDate: new Date('3026-01-01T00:00:00Z') },
      TransactionType.Income,
      9_000,
    );
    const { events } = playDay(campaign, '3026-01-01T00:00:00Z');
    expect(closed(events)).toEqual([
      'The financial year 3025 ended with a profit of 300,000 C-bills: 500,000 C-bills earned and 200,000 C-bills spent, without loans.',
    ]);
  });

  it('reports a loss, and nothing in an older save or a year without end', () => {
    const losing = (campaign: ICampaign) =>
      closed(
        playDay(
          move(
            { ...campaign, currentDate: new Date(firstOf(5)) },
            TransactionType.Expense,
            200_000,
          ),
          '3026-01-01T00:00:00Z',
        ).events,
      );
    expect(losing(withYear('annual'))[0]).toContain(
      'a loss of 200,000 C-bills',
    );
    const base = taxedCampaign('annually');
    expect(losing({ ...base, options: olderOptions(base) })).toEqual([]);
    expect(losing(withYear('forever'))).toEqual([]);
  });

  it('reports no year that was over when the campaign began', () => {
    const begun = (start: string | undefined) => ({
      ...withYear('annual'),
      campaignStartDate: start ? new Date(start) : undefined,
    });
    const reported = (start: string | undefined, day: string) =>
      closed(playDay(begun(start), day).events).length;
    const NEW_YEAR = '3025-01-01T00:00:00Z';
    expect(reported(NEW_YEAR, NEW_YEAR)).toBe(0);
    expect(reported('3024-12-31T00:00:00Z', NEW_YEAR)).toBe(1);
    expect(reported(NEW_YEAR, '3026-01-01T00:00:00Z')).toBe(1);
    // An older save does not say when it began.
    expect(reported(undefined, NEW_YEAR)).toBe(1);
  });

  it('collects tax once a financial year, and in January in an older save', () => {
    const taxed = (campaign: ICampaign, days: readonly string[]) =>
      days.filter(
        (day) =>
          taxesPaid(
            playDay(move(campaign, TransactionType.Income, 100_000), day)
              .campaign,
          ).length > 0,
      );
    const DAYS = ['3025-07-01', '3026-01-01', '3030-01-01'].map(
      (day) => `${day}T00:00:00Z`,
    );
    expect(taxed(withYear('semiannual'), DAYS)).toEqual(DAYS);
    expect(taxed(withYear('annual'), DAYS)).toEqual(DAYS.slice(1));
    expect(taxed(withYear('decennial'), DAYS)).toEqual(DAYS.slice(2));
    expect(taxed(withYear('forever'), DAYS)).toEqual([]);
    const base = taxedCampaign('annually');
    expect(taxed({ ...base, options: olderOptions(base) }, DAYS)).toEqual(
      DAYS.slice(1),
    );
  });
});
