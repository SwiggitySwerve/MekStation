/**
 * Downloads the ledger of each financial year that ended, where the campaign
 * asks for it (MekHQ e7adc2c6f Finances.java:321-331).
 */
import type { IDayEvent } from '@/lib/campaign/dayPipeline';
import type { ICampaign } from '@/types/campaign/Campaign';

import { financeLedgerCsv } from '@/lib/campaign/finances/financeCsv';
import {
  isInFinancePeriod,
  summarizeFinancePeriod,
} from '@/lib/campaign/finances/financePeriodSummary';
import { closedFinancialYear } from '@/lib/campaign/processors/financialYearProcessor';
import { downloadTextFile } from '@/utils/downloadTextFile';

/** `campaign` is the one the days of `events` left, saved. */
export function exportFinancialYears(
  campaign: ICampaign | null,
  events: readonly IDayEvent[],
): void {
  if (!campaign?.options.exportFinancialYear) return;
  for (const event of events) {
    const year = closedFinancialYear(event);
    if (!year) continue;
    const { finances, name } = campaign;
    downloadTextFile({
      content: financeLedgerCsv(
        summarizeFinancePeriod(finances, year).closingBalance,
        finances.transactions.filter(({ date }) =>
          isInFinancePeriod(date, year),
        ),
      ),
      filename: `${name} Finances for ${year.name}.csv`,
      mimeType: 'text/csv;charset=utf-8',
    });
  }
}
