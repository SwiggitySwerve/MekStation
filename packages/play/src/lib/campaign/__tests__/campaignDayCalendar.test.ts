/**
 * A campaign date is the UTC date of its instant, whatever time zone the
 * player is in (#1340).
 *
 * Local date arithmetic passes these under UTC, which is what CI runs. To see
 * them catch it, set the zone on the process: TZ=America/Denver npx jest <file>.
 */

import { createLoan, makePayment } from '@/lib/finances/loanService';
import { Money } from '@/types/campaign/Money';

import {
  addCampaignDays,
  addCampaignMonths,
  campaignDaysBetween,
  formatCampaignDate,
} from '../campaignCalendar';
import { advanceDay } from '../dayAdvancement';
import { calculateAge, isBirthday } from '../events/eventProbability';
import { buildPopulatedCampaign } from '../persistence/__tests__/campaignFixture';
import { campaignDayStores } from './campaignDayStores.test-helpers';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe('campaign dates', () => {
  it('moves one date per advance across both clock changes of a year', () => {
    // US clocks change on 1 November 2026 and 14 March 2027.
    const start = day('2026-08-24');
    let campaign = { ...buildPopulatedCampaign(), currentDate: start };

    for (let count = 0; count < 100; count += 1) {
      campaign = advanceDay(campaign, campaignDayStores).campaign;
    }

    expect(campaign.currentDate.toISOString()).toBe('2026-12-02T00:00:00.000Z');
    expect(addCampaignDays(start, 240).toISOString()).toBe(
      '2027-04-21T00:00:00.000Z',
    );
  });

  it('keeps the day of the month, or the last day of a shorter month', () => {
    expect(addCampaignMonths(day('2026-10-15'), 1)).toEqual(day('2026-11-15'));
    expect(addCampaignMonths(day('2026-01-31'), 1)).toEqual(day('2026-02-28'));
    expect(addCampaignMonths(day('2026-11-01'), 3)).toEqual(day('2027-02-01'));
  });

  it('counts the dates crossed, not the hours', () => {
    const late = new Date('2026-10-31T23:30:00.000Z');
    const early = new Date('2026-11-02T00:10:00.000Z');
    expect(campaignDaysBetween(late, early)).toBe(2);
    expect(campaignDaysBetween(early, late)).toBe(0);
    expect(
      campaignDaysBetween(
        day('2026-11-01'),
        new Date('2026-11-01T23:59:00.000Z'),
      ),
    ).toBe(0);
  });

  it('shows the date the campaign is on', () => {
    const shown = new Intl.DateTimeFormat(undefined, { timeZone: 'UTC' });
    expect(formatCampaignDate(day('3025-06-15'))).toBe(
      shown.format(day('3025-06-15')),
    );
    expect(formatCampaignDate(day('3025-06-15'))).toContain('15');
  });

  it('keeps a loan payment on its date across a clock change', () => {
    const loan = createLoan(new Money(12_000), 0.05, 12, day('2026-10-15'));
    expect(loan.nextPaymentDate).toEqual(day('2026-11-15'));
    expect(makePayment(loan).updatedLoan.nextPaymentDate).toEqual(
      day('2026-12-15'),
    );
  });

  it('reads a birthday stored with a time of day on its own date', () => {
    expect(isBirthday('2000-06-15', '3025-06-15T23:00:00.000Z')).toBe(true);
    expect(calculateAge('3000-06-15', '3025-06-15T23:00:00.000Z')).toBe(25);
    expect(calculateAge('3000-06-15T23:00:00.000Z', '3025-06-15')).toBe(25);
  });
});
