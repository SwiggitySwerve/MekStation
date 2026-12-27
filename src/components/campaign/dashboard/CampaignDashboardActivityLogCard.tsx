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
          className="inline-flex items-center text-xs text-sky-400 hover:text-sky-200 pointer-coarse:min-h-11"
        >
          View Full Log →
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
            className="border-border-theme -mb-px flex flex-wrap gap-1 border-b"
          >
            {activityCategoriesFor(rows).map((cat) => (
              <button
                key={cat}
                type="button"
                role="tab"
                data-testid={`activity-log-tab-${cat}`}
                aria-selected={cat === activeCategory}
                onClick={() => setActiveCategory(cat)}
                className={
                  cat === activeCategory
                    ? 'border-b-2 border-sky-400 px-2 py-1 text-xs text-sky-200 pointer-coarse:min-h-11 pointer-coarse:min-w-11'
                    : 'text-text-theme-secondary hover:text-text-theme-primary px-2 py-1 text-xs pointer-coarse:min-h-11 pointer-coarse:min-w-11'
                }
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
            <div className="mt-2">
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
