import type { ICampaign } from '@/types/campaign/Campaign';

import type { ICampaignDayStores } from '../campaignDayStores';

import { processDailyCosts } from '../dayAdvancement';
import {
  type IDayProcessor,
  type IDayProcessorResult,
  DayPhase,
  type IDayEvent,
} from '../dayPipeline';
import { asEventDataRecord } from '../utils/processorHelpers';

export function createDailyCostsProcessor(
  stores: ICampaignDayStores,
): IDayProcessor {
  return {
    id: 'dailyCosts',
    phase: DayPhase.FINANCES,
    displayName: 'Daily Costs',

    process(campaign: ICampaign): IDayProcessorResult {
      const result = processDailyCosts(
        campaign,
        stores.roster.getState().pilots,
      );

      if (result.costs.total.isZero() && result.loans.length === 0) {
        return { events: [], campaign };
      }

      const events: IDayEvent[] = [];

      if (result.costs.total.amount > 0) {
        events.push({
          type: 'daily_costs',
          description: `Daily costs: ${result.costs.total.format()} (${result.costs.personnelCount} personnel, ${result.costs.unitCount} units)`,
          severity: result.finances.balance.isNegative() ? 'warning' : 'info',
          data: asEventDataRecord(result.costs),
        });
      }

      // Spread the updated loan ledger alongside finances so loan
      // repayment (design D4 — `add-campaign-command-ui`) advances the
      // loan `remainingBalance` / `status` on the persisted campaign.
      const updatedCampaign: ICampaign = {
        ...campaign,
        finances: result.finances,
        loans: result.loans,
      } as ICampaign;

      return { events, campaign: updatedCampaign };
    },
  };
}
