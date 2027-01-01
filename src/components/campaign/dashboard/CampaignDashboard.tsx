/**
 * What waits for the commander, the contract that runs, the money, the
 * company's reputation and the recent log.
 * Moving the clock belongs to the page header alone.
 */

import React from 'react';
import { useStore } from 'zustand';

import { displayRowsFromCampaignActivityFeed } from '@/lib/campaign/activity/campaignActivityDisplay';
import { useCampaignActivityFeed } from '@/lib/campaign/hooks/useCampaignActivityFeed';
import { useCampaignDashboardSummary } from '@/lib/campaign/hooks/useCampaignDashboardSummary';
import { useCampaignDamageStore } from '@/stores/campaign/campaignRepair';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

import {
  ActiveContractCard,
  ActivityLogCard,
  FinancesCard,
  OperationsQueueCard,
  ReputationCard,
} from './CampaignDashboardCards';

export function CampaignDashboard({
  readOnly = false,
  pendingInBanner = false,
}: {
  readonly readOnly?: boolean;
  readonly pendingInBanner?: boolean;
} = {}): React.ReactElement | null {
  const summary = useCampaignDashboardSummary();
  // Feed is the activity contract. The summary no longer carries the
  // browser FIFO, so a seated pair cannot compile local leftovers into
  // the card even by accident.
  const startDate = useStore(
    useCampaignStore(),
    ({ campaign }) => campaign?.campaignStartDate,
  );
  const guest = useStore(
    useCampaignStore(),
    ({ campaign }) => campaign?.coopSession?.mode === 'guest',
  );
  // A damaged campaign takes no contract from its host either.
  const isDamaged = useCampaignDamageStore(
    ({ damaged }) => !!summary && !!damaged[summary.campaignId],
  );
  const feed = useCampaignActivityFeed(summary?.campaignId ?? '');
  const activityRows = displayRowsFromCampaignActivityFeed(feed, startDate);

  if (!summary) {
    return null;
  }

  return (
    <section
      data-testid="campaign-dashboard"
      className="my-6 grid grid-cols-1 gap-4 lg:grid-cols-2"
    >
      <OperationsQueueCard
        summary={summary.operations}
        readOnly={readOnly}
        waitsForHost={guest && !isDamaged}
        pendingInBanner={pendingInBanner}
      />
      <ActiveContractCard
        campaignId={summary.campaignId}
        summary={summary.activeContract}
      />
      <FinancesCard
        campaignId={summary.campaignId}
        summary={summary.finances}
      />
      <ReputationCard />
      <div className="min-w-0 lg:col-span-2">
        <ActivityLogCard
          campaignId={summary.campaignId}
          rows={activityRows}
          feed={feed}
        />
      </div>
    </section>
  );
}
