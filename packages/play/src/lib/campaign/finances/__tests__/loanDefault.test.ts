import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { ICampaignLoan } from '@/types/campaign/CampaignLoan';

import { createCampaign } from '@/types/campaign/Campaign';
import { Money } from '@/types/campaign/Money';

import {
  campaignAfterDefault,
  handOverRefusal,
  loanDefaultRefusal,
  type IPledge,
} from '../loanDefault';

const loan = (own: Partial<ICampaignLoan> = {}) =>
  ({
    id: 'loan-1',
    status: 'active',
    overdue: true,
    principal: 1_000_000,
    remainingBalance: 400_000,
    dailyRepayment: 11_000,
    collateral: 600_000,
    ...own,
  }) as ICampaignLoan;

/** Two units of 500,000 C-bills each; what a unit is worth new is halved. */
const company = (
  loans: readonly ICampaignLoan[] = [loan()],
  own: Partial<ICampaignWithCommand> = {},
): ICampaignWithCommand => ({
  ...createCampaign('Lancers', 'mercenary'),
  currentDate: new Date('3027-06-15T00:00:00.000Z'),
  loans,
  unitMaxStates: Object.fromEntries(
    ['a', 'b'].map((unitId) => [
      unitId,
      { unitId, newPrice: { cBills: 1_000_000 } },
    ]),
  ) as never,
  ...own,
});
const pledge = (blocked?: string, others: IPledge['units'] = []): IPledge => ({
  units: [
    { unitId: 'a', unitName: 'Atlas', value: 500_000 },
    {
      unitId: 'b',
      unitName: 'Bug',
      value: 500_000,
      ...(blocked && { blocked }),
    },
    ...others,
  ],
  parts: [],
});
const refusal = (
  unitIds: readonly string[],
  collateral: number | undefined,
  from = pledge(),
) => handOverRefusal(company(), { collateral }, from, { unitIds, parts: [] });

describe('defaulting on a loan', () => {
  it('is for an overdue loan that is still open, and for the host', () => {
    const why = (own: Partial<ICampaignLoan>, campaign = {}) =>
      loanDefaultRefusal(company([loan(own)], campaign), 'loan-1', false);
    expect(why({})).toBeUndefined();
    expect(why({ overdue: undefined })).toMatch('Only an overdue loan');
    expect(why({ status: 'defaulted' })).toBe('This loan is already closed.');
    expect(why({}, { coopSession: { mode: 'guest' } })).toBeDefined();
    expect(loanDefaultRefusal(company(), 'other', false)).toBeDefined();
    expect(loanDefaultRefusal(company(), 'loan-1', true)).toMatch('clock');
  });

  it('is not for a company that has the money for the payment', () => {
    const why = (balance: number, own: Partial<ICampaignLoan> = {}) =>
      loanDefaultRefusal(
        company([loan(own)], {
          finances: { transactions: [], balance: new Money(balance) },
        }),
        'loan-1',
        false,
      );
    expect(why(10_999)).toBeUndefined();
    expect(why(11_000)).toMatch('money for the missed payment');
    // The last payment is only what is left.
    expect(why(10_999, { remainingBalance: 5_000 })).toMatch('money for');
  });

  it('asks for the worth of the collateral', () => {
    expect(refusal(['a'], 500_000)).toBeUndefined();
    expect(refusal(['a'], 500_001)).toMatch('less than the collateral');
    expect(refusal(['a', 'b'], 600_000)).toBeUndefined();
    expect(refusal(['a', 'a'], 600_000)).toMatch('twice');
    expect(refusal(['gone'], 1)).toMatch('no longer on the roster');
    expect(refusal(['a'], undefined)).toMatch('pledges nothing');
  });

  it('takes everything for more than the company owns, and nothing less', () => {
    expect(refusal(['a', 'b'], 9_000_000)).toBeUndefined();
    expect(refusal(['a'], 9_000_000)).toMatch('everything you have');
    expect(refusal([], 9_000_000)).toBeDefined();
    expect(refusal([], 9_000_000, { units: [], parts: [] })).toBe(
      'The company has nothing to hand over.',
    );
    // A unit whose price nobody knows cannot be kept back either.
    const unpriced = pledge(undefined, [
      { unitId: 'c', unitName: 'Cat', value: 0 },
    ]);
    expect(refusal(['a', 'b'], 9_000_000, unpriced)).toMatch('everything');
    expect(refusal(['a', 'b', 'c'], 9_000_000, unpriced)).toBeUndefined();
  });

  it('does not take a unit that cannot leave, nor all the others instead', () => {
    const away = pledge('This unit is on a mission.');
    expect(refusal(['b'], 100, away)).toBe('Bug: This unit is on a mission.');
    expect(refusal(['a'], 9_000_000, away)).toMatch('come too: Bug');
    expect(refusal(['a'], 500_000, away)).toBeUndefined();
  });

  it('takes no more of a part than no repair needs', () => {
    const from = {
      units: [],
      parts: [{ partId: 'p', partName: 'Laser', inStores: 5, forSale: 2 }],
    };
    const take = (quantity: number) =>
      handOverRefusal(company(), loan(), from, {
        unitIds: [],
        parts: [{ partId: 'p', quantity }],
      });
    expect(take(3)).toBe('Laser: 2 can be handed over.');
    expect(take(0.5)).toBe('Laser: 2 can be handed over.');
    expect(take(1)).toMatch('everything');
    expect(take(2)).toBeUndefined();
  });

  it('closes the loan and leaves the others as they are', () => {
    const other = loan({ id: 'loan-2' });
    const before = company([loan(), other]);
    const [closed, kept] = campaignAfterDefault(before, 'loan-1').loans!;
    expect(closed).toMatchObject({
      status: 'defaulted',
      remainingBalance: 0,
      defaultedOn: '3027-06-15T00:00:00.000Z',
      collateralRefused: true,
    });
    expect(closed).not.toHaveProperty('overdue');
    expect(kept).toBe(other);
    const [paid] = campaignAfterDefault(before, 'loan-1', {
      unitIds: ['a'],
      parts: [],
    }).loans!;
    expect(paid.status).toBe('defaulted');
    expect(paid).not.toHaveProperty('collateralRefused');
  });
});
