/**
 * Downloads the ledger of the financial years that ended, where the campaign
 * asks for it (MekHQ e7adc2c6f Finances.java:321-331).
 */
import type { IDayEvent } from '@/lib/campaign/dayPipeline';
import type { ICampaign } from '@/types/campaign/Campaign';

import { toast } from '@/components/shared/Toast';
import { financeLedgerCsv } from '@/lib/campaign/finances/financeCsv';
import {
  isInFinancePeriod,
  summarizeFinancePeriod,
} from '@/lib/campaign/finances/financePeriodSummary';
import { closedFinancialYear } from '@/lib/campaign/processors/financialYearProcessor';
import { downloadTextFile } from '@/utils/downloadTextFile';

/**
 * One file for all years that ended in `events`, because a browser stops a
 * page that starts several downloads at once. `campaign` is the one those days
 * left, saved. A file that cannot be made is told and does not touch the day.
 */
export function exportFinancialYears(
  campaign: ICampaign | null,
  events: readonly IDayEvent[],
): void {
  if (!campaign?.options.exportFinancialYear) return;
  const years = events.flatMap((event) => closedFinancialYear(event) ?? []);
  const last = years.at(-1);
  if (!last) return;
  const [first] = years;
  const period = { from: first.from, to: last.to };
  const { finances, name } = campaign;
  const label = first === last ? last.name : `${first.name} to ${last.name}`;
  try {
    downloadTextFile({
      content: financeLedgerCsv(
        summarizeFinancePeriod(finances, period).closingBalance,
        finances.transactions.filter(({ date }) =>
          isInFinancePeriod(date, period),
        ),
      ),
      filename: `${name} Finances for ${label}.csv`,
      mimeType: 'text/csv;charset=utf-8',
    });
  } catch {
    toast({
      message: `The finances for ${label} could not be downloaded. They are still in the campaign: export them from the Finances page.`,
      variant: 'error',
    });
  }
}
