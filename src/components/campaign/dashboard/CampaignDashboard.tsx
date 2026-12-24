/**
 * What waits for the commander, the contract that runs, the money and the
 * recent log, from one `IDashboardSummary` snapshot and the activity feed.
 * Moving the clock belongs to the page header alone.
 */

import React from 'react';

import { displayRowsFromCampaignActivityFeed } from '@/lib/campaign/activity/campaignActivityDisplay';
import { useCampaignActivityFeed } from '@/lib/campaign/hooks/useCampaignActivityFeed';
import { useCampaignDashboardSummary } from '@/lib/campaign/hooks/useCampaignDashboardSummary';

import {
  ActiveContractCard,
  ActivityLogCard,
  FinancesCard,
  OperationsQueueCard,
} from './CampaignDashboardCards';

export function CampaignDashboard(): React.ReactElement | null {
  const summary = useCampaignDashboardSummary();
  // Feed is the activity contract. The summary no longer carries the
  // browser FIFO, so a seated pair cannot compile local leftovers into
  // the card even by accident.
  const feed = useCampaignActivityFeed(summary?.campaignId ?? '');
  const activityRows = displayRowsFromCampaignActivityFeed(feed);

  if (!summary) {
    return null;
  }

  return (
    <section
      data-testid="campaign-dashboard"
      className="my-6 grid grid-cols-1 gap-4 lg:grid-cols-2"
    >
      <OperationsQueueCard summary={summary.operations} />
      <ActiveContractCard
        campaignId={summary.campaignId}
        summary={summary.activeContract}
      />
      <FinancesCard
        campaignId={summary.campaignId}
        summary={summary.finances}
      />
      <ActivityLogCard
        campaignId={summary.campaignId}
        rows={activityRows}
        feed={feed}
      />
    </section>
  );
}
