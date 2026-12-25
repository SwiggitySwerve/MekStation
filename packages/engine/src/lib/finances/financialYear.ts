/**
 * When a campaign closes its books (MekHQ e7adc2c6f
 * finances/enums/FinancialYearDuration.java:100-151). The ledger is never
 * cleared here, so a closed year only matters to the report, the exported file
 * and tax that is collected once a financial year.
 */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';

/** The years a term lasts; half a year and never are handled apart. */
const YEARS = {
  calendar: 1,
  annual: 1,
  biennial: 2,
  quinquennial: 5,
  decennial: 10,
} as const;

export interface IFinancialYear {
  /** As a file name and a report can say it: `3025`, `3025 Jan - Jun`. */
  readonly name: string;
  /** Its first and last campaign day. */
  readonly from: Date;
  readonly to: Date;
}

/** Date.UTC reads years 0-99 as 1900-1999; setUTCFullYear does not. */
function utcDay(year: number, month: number, day: number): Date {
  const date = new Date(0);
  date.setUTCFullYear(year, month, day);
  return date;
}

/** The financial year that ended the day before `date`, if one did. */
export function financialYearEndedBefore(
  options: Pick<ICampaignOptions, 'financialYear'>,
  date: Date,
): IFinancialYear | undefined {
  const length = options.financialYear ?? 'calendar';
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  if (length === 'forever' || date.getUTCDate() !== 1) return undefined;
  if (length === 'semiannual' && month === 6)
    return {
      name: `${year} Jan - Jun`,
      from: utcDay(year, 0, 1),
      to: utcDay(year, 5, 30),
    };
  if (month !== 0) return undefined;
  const to = utcDay(year - 1, 11, 31);
  if (length === 'semiannual')
    return {
      name: `${year - 1} Jul - Dec`,
      from: utcDay(year - 1, 6, 1),
      to,
    };
  const years = YEARS[length];
  if (year % years !== 0) return undefined;
  const first = year - years;
  return {
    name: years === 1 ? `${first}` : `${first} - ${year - 1}`,
    from: utcDay(first, 0, 1),
    to,
  };
}
