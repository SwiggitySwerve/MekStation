import React, { useMemo, useState } from 'react';
/**
 * Campaign Activity Log Page
 *
 * Full activity list for one campaign. Both this log and the
 * dashboard card call `useCampaignActivityFeed` so they cannot drift
 * by one surface still reading the browser FIFO.
 */

import type { ICampaignActivityDisplayRow } from '@/lib/campaign/activity/campaignActivityDisplay';
import type { ActivityLogCategory } from '@/types/campaign/ActivityLog';

import { CampaignAvailabilityFooter } from '@/components/campaign/CampaignAvailabilityFooter';
import { CATEGORY_LABELS } from '@/components/campaign/campaignLogLine';
import { CampaignLogRow } from '@/components/campaign/CampaignLogRow';
import { CampaignNavigation } from '@/components/campaign/CampaignNavigation';
import { CoopAccessEndedNotice } from '@/components/campaign/coop/CoopAccessEndedNotice';
import { PageLayout, SearchField, Select } from '@/components/ui';
import { LogHeading } from '@/components/ui/Log';
import { KindSign } from '@/components/ui/LogKind';
import {
  activityCategoriesFor,
  campaignActivityFeedNotice,
  displayRowsFromCampaignActivityFeed,
} from '@/lib/campaign/activity/campaignActivityDisplay';
import { useCampaignActivityFeed } from '@/lib/campaign/hooks/useCampaignActivityFeed';
import { useCampaignHostConnection } from '@/lib/campaign/hooks/useHostConnection';
import {
  getLoadedCampaign,
  renderPendingCampaignPage,
  useCampaignPageShell,
} from '@/pages-modules/gameplay/campaigns/campaignPageShell';
import { plural } from '@/utils/formatting/plural';

/** The day a row stands under: its date, or its number where that is all. */
const dayOf = (
  row?: ICampaignActivityDisplayRow,
): string | number | undefined => row?.date ?? row?.campaignDay;

export default function CampaignActivityLogPage(): React.ReactElement {
  const shell = useCampaignPageShell('Activity Log');
  useCampaignHostConnection(shell.campaign);
  const campaignId =
    shell.routeCampaignId ?? (typeof shell.id === 'string' ? shell.id : '');
  const feed = useCampaignActivityFeed(campaignId);
  const rows = displayRowsFromCampaignActivityFeed(
    feed,
    shell.campaign?.campaignStartDate,
  );
  const notice = campaignActivityFeedNotice(feed);
  const sourceLabel = feed.source === 'local' ? feed.sourceLabel : undefined;
  const [category, setCategory] = useState<ActivityLogCategory | 'all'>('all');
  const [search, setSearch] = useState('');

  const filtered = useMemo<readonly ICampaignActivityDisplayRow[]>(() => {
    if (notice && !notice.keepsEntries) return [];
    const lowerSearch = search.trim().toLowerCase();
    return rows.filter((entry) => {
      if (category !== 'all' && entry.category !== category) return false;
      if (lowerSearch === '') return true;
      return entry.message.toLowerCase().includes(lowerSearch);
    });
  }, [rows, notice, category, search]);

  const pending = renderPendingCampaignPage(shell, {
    title: 'Activity Log',
    subtitle: 'Loading activity log...',
  });
  if (pending) return pending;

  const campaign = getLoadedCampaign(shell);

  return (
    <PageLayout
      title="Activity Log"
      subtitle={`${campaign.name} — ${plural(rows.length, 'entry', 'entries')}`}
      maxWidth="wide"
      breadcrumbs={shell.breadcrumbs}
      hideBreadcrumbsOnPhone
    >
      <CampaignNavigation
        campaignId={campaign.id}
        currentPage="dashboard"
        belowCurrentPage
        coopSession={campaign.coopSession}
      />
      <CoopAccessEndedNotice coopSession={campaign.coopSession} />

      {sourceLabel ? (
        <p
          data-testid="activity-log-source-label"
          className="text-text-theme-secondary mt-4 text-xs"
        >
          {sourceLabel}
        </p>
      ) : null}

      {notice && (
        <p
          data-testid={notice.testid}
          className="text-text-theme-secondary mt-4 text-sm"
        >
          {notice.message}
        </p>
      )}
      {(!notice || notice.keepsEntries) && (
        <>
          <div className="my-4 flex flex-wrap items-center gap-2">
            <div className="w-48">
              <Select
                aria-label="Category"
                data-testid="activity-log-category-filter"
                value={category}
                onChange={(e) =>
                  setCategory(e.target.value as ActivityLogCategory | 'all')
                }
                options={[
                  { value: 'all', label: 'All Categories' },
                  ...activityCategoriesFor(rows).map((value) => ({
                    value,
                    label: CATEGORY_LABELS[value],
                  })),
                ]}
              />
            </div>
            <div className="min-w-48 flex-1 sm:max-w-xs">
              <SearchField
                label="Search log"
                data-testid="activity-log-search"
                value={search}
                onChange={setSearch}
              />
            </div>
          </div>

          <div data-testid="activity-log-table">
            {filtered.length === 0 ? (
              <p
                data-testid="activity-log-empty"
                className="text-text-theme-muted py-6 text-center text-xs"
              >
                No matching entries.
              </p>
            ) : (
              filtered.map((entry, index) => (
                <React.Fragment key={entry.id}>
                  {dayOf(entry) !== dayOf(filtered[index - 1]) && (
                    <LogHeading>
                      <KindSign kind="date" /> {dayOf(entry)}
                    </LogHeading>
                  )}
                  <CampaignLogRow
                    entry={entry}
                    data-testid={`activity-log-row-${entry.id}`}
                  />
                </React.Fragment>
              ))
            )}
          </div>
        </>
      )}
      <CampaignAvailabilityFooter
        campaignId={campaign.id}
        coopSession={campaign.coopSession}
      />
    </PageLayout>
  );
}
