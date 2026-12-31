/**
 * Recent-activity card. Rows and status come from the activity feed,
 * never from `IDashboardSummary`. Feed status wins over the rows prop
 * so a 403 or rejoin answer cannot be painted as an empty log or as
 * leftover FIFO entries the caller forgot to drop. `viewerSeat` is
 * not read — the server already scoped the body.
 */

import Link from 'next/link';
import React, { useMemo, useState } from 'react';

import type { ICampaignActivityDisplayRow } from '@/lib/campaign/activity/campaignActivityDisplay';
import type { CampaignActivityFeedState } from '@/lib/campaign/hooks/useCampaignActivityFeed';
import type { ActivityLogCategory } from '@/types/campaign/ActivityLog';

import { AppIcon } from '@/components/ui/AppIcon';
import { KindSign } from '@/components/ui/LogKind';
import {
  activityCategoriesFor,
  campaignActivityFeedNotice,
} from '@/lib/campaign/activity/campaignActivityDisplay';

import { CATEGORY_LABELS } from '../campaignLogLine';
import { CampaignLogRow } from '../CampaignLogRow';
import { CampaignPanel } from '../CampaignPanel';

export interface IActivityLogCardProps {
  readonly campaignId: string;
  readonly rows: readonly ICampaignActivityDisplayRow[];
  readonly feed: CampaignActivityFeedState;
}

export function ActivityLogCard({
  campaignId,
  rows,
  feed,
}: IActivityLogCardProps): React.ReactElement {
  const [activeCategory, setActiveCategory] =
    useState<ActivityLogCategory>('battle');
  const notice = campaignActivityFeedNotice(feed);
  const sourceLabel = feed.source === 'local' ? feed.sourceLabel : undefined;
  const filtered = useMemo(
    () => rows.filter((entry) => entry.category === activeCategory).slice(-10),
    [rows, activeCategory],
  );

  return (
    <CampaignPanel
      level={3}
      title="Recent Activity"
      data-testid="dashboard-card-activity-log"
      // Honest origin text: solo FIFO is not the shared log.
      note={
        sourceLabel && (
          <span data-testid="activity-log-source-label">{sourceLabel}</span>
        )
      }
      footer={
        <Link
          prefetch={false}
          href={`/gameplay/campaigns/${campaignId}/log`}
          className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-200 pointer-coarse:min-h-11"
        >
          View Full Log <AppIcon name="arrow-right" size="inline" />
        </Link>
      }
    >
      {notice && (
        <p
          data-testid={notice.testid}
          className="text-text-theme-secondary text-xs"
        >
          {notice.message}
        </p>
      )}
      {(!notice || notice.keepsEntries) && (
        <>
          <nav
            role="tablist"
            className="border-edge-box flex gap-1 overflow-x-auto border-b"
          >
            {activityCategoriesFor(rows).map((cat) => (
              <button
                key={cat}
                type="button"
                role="tab"
                data-testid={`activity-log-tab-${cat}`}
                aria-selected={cat === activeCategory}
                onClick={() => setActiveCategory(cat)}
                className={`focus-visible:ring-accent shrink-0 rounded-none border-b-2 px-2 py-1 text-xs focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset pointer-coarse:min-h-11 pointer-coarse:min-w-11 ${
                  cat === activeCategory
                    ? 'border-sky-400 text-sky-200'
                    : 'text-text-theme-secondary hover:text-text-theme-primary border-transparent'
                }`}
              >
                {CATEGORY_LABELS[cat]}
              </button>
            ))}
          </nav>
          {filtered.length === 0 ? (
            <p
              data-testid="activity-log-empty"
              className="text-text-theme-muted mt-3 text-xs"
            >
              No {CATEGORY_LABELS[activeCategory].toLowerCase()} entries yet.
            </p>
          ) : (
            // The rows start and end at the edges of the card's other lines.
            <div className="-mx-2 mt-2 *:border-l-0">
              {filtered.map((entry) => (
                <CampaignLogRow
                  key={entry.id}
                  entry={entry}
                  data-testid={`activity-log-entry-${entry.id}`}
                  result={
                    <>
                      <KindSign kind="date" /> {entry.date ?? entry.campaignDay}
                    </>
                  }
                />
              ))}
            </div>
          )}
        </>
      )}
    </CampaignPanel>
  );
}
