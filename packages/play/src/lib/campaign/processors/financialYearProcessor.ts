/**
 * Reports a financial year on the day after it ended (MekHQ e7adc2c6f
 * Finances.java:357-366). A campaign from before the option reports none.
 */
import {
  financialYearEndedBefore,
  type IFinancialYear,
} from '@/lib/finances/financialYear';

import { type IDayEvent, type IDayProcessor, DayPhase } from '../dayPipeline';
import { summarizeFinancePeriod } from '../finances/financePeriodSummary';

const FINANCIAL_YEAR_CLOSED = 'financial_year_closed';

/** The financial year an event says has ended. */
export const closedFinancialYear = ({
  type,
  data,
}: IDayEvent): IFinancialYear | undefined =>
  type === FINANCIAL_YEAR_CLOSED
    ? (data as unknown as IFinancialYear)
    : undefined;

export const financialYearProcessor: IDayProcessor = {
  id: 'financialYear',
  phase: DayPhase.FINANCES,
  displayName: 'Financial Year',

  process(campaign, date) {
    const { options, finances } = campaign;
    const reports = (options.financialYear ?? 'calendar') !== 'calendar';
    const year = reports && financialYearEndedBefore(options, date);
    if (!year) return { events: [], campaign };
    const { income, costs } = summarizeFinancePeriod(finances, year);
    const profit = income.subtract(costs);
    const result = profit.isNegative()
      ? `a loss of ${costs.subtract(income).format()}`
      : `a profit of ${profit.format()}`;
    return {
      events: [
        {
          type: FINANCIAL_YEAR_CLOSED,
          description: `The financial year ${year.name} ended with ${result}: ${income.format()} earned and ${costs.format()} spent, without loans.`,
          severity: 'info',
          data: { ...year },
        },
      ],
      campaign,
    };
  },
};
