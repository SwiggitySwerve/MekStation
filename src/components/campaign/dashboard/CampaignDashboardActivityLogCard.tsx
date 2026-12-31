/**
 * Recent-activity card. Rows and status come from the activity feed,
 * never from `IDashboardSummary`. Feed status wins over the rows prop
 * so a 403 or rejoin answer cannot be painted as an empty log or as
 * leftover FIFO entries the caller forgot to drop. `viewerSeat` is
 * not read — the server already scoped the body.
 */

import Link from 'next/link';
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';

import type { ICampaignActivityDisplayRow } from '@/lib/campaign/activity/campaignActivityDisplay';
import type { CampaignActivityFeedState } from '@/lib/campaign/hooks/useCampaignActivityFeed';
import type { ActivityLogCategory } from '@/types/campaign/ActivityLog';

import { AppIcon } from '@/components/ui/AppIcon';
import { CONTROL_HEIGHT } from '@/components/ui/controlSize';
import { KindSign } from '@/components/ui/LogKind';
import { useTabKeyboardNavigation } from '@/hooks/useKeyboardNavigation';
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

/**
 * One row of kinds. Where it is wider than the card it scrolls sideways, and
 * an edge that hides more kinds fades. The shared `Tabs` scrolls its chosen
 * tab into view when it appears, which would move the page down to this card.
 */
function ActivityTabs({
  idBase,
  categories,
  active,
  onChange,
}: {
  readonly idBase: string;
  readonly categories: readonly ActivityLogCategory[];
  readonly active: ActivityLogCategory;
  readonly onChange: (category: ActivityLogCategory) => void;
}): React.ReactElement {
  const row = useRef<HTMLDivElement>(null);
  const [moreLeft, setMoreLeft] = useState(false);
  const [moreRight, setMoreRight] = useState(false);
  const measure = (): void => {
    if (!row.current) return;
    const { scrollLeft, scrollWidth, clientWidth } = row.current;
    setMoreLeft(scrollLeft > 1);
    setMoreRight(scrollLeft + clientWidth < scrollWidth - 1);
  };
  useEffect(() => {
    measure();
    // The tabs grow when the font arrives, the row with the window.
    const observer = new ResizeObserver(measure);
    for (const box of [row.current, ...(row.current?.children ?? [])])
      if (box) observer.observe(box);
    return () => observer.disconnect();
  }, [categories.length]);

  const choose = (category: ActivityLogCategory): void => {
    onChange(category);
    const tab = row.current?.children[categories.indexOf(category)];
    if (!(tab instanceof HTMLElement)) return;
    tab.focus({ preventScroll: true });
    tab.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  };
  const onKeyDown = useTabKeyboardNavigation(
    categories.map((id) => ({ id })),
    active,
    (id) => choose(id as ActivityLogCategory),
  );

  return (
    <div className="border-edge-box border-b">
      <div
        ref={row}
        role="tablist"
        aria-label="Kind of Activity"
        onKeyDown={onKeyDown}
        onScroll={measure}
        className={`flex scroll-px-12 overflow-x-auto ${moreLeft ? 'mask-l-from-[calc(100%-3rem)]' : ''} ${moreRight ? 'mask-r-from-[calc(100%-3rem)]' : ''}`}
      >
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            role="tab"
            id={`${idBase}-tab-${cat}`}
            data-testid={`activity-log-tab-${cat}`}
            aria-selected={cat === active}
            aria-controls={`${idBase}-panel`}
            tabIndex={cat === active ? 0 : -1}
            onClick={() => choose(cat)}
            className={`${CONTROL_HEIGHT} focus-visible:ring-accent shrink-0 rounded-none border-b-2 px-2 py-1 text-sm focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset ${
              cat === active
                ? 'border-sky-400 text-sky-200'
                : 'text-text-theme-secondary hover:text-text-theme-primary border-transparent'
            }`}
          >
            {CATEGORY_LABELS[cat]}
          </button>
        ))}
      </div>
    </div>
  );
}

export function ActivityLogCard({
  campaignId,
  rows,
  feed,
}: IActivityLogCardProps): React.ReactElement {
  const idBase = useId();
  const [chosen, setChosen] = useState<ActivityLogCategory>('battle');
  const categories = activityCategoriesFor(rows);
  // The game master's kind goes when its last row does.
  const activeCategory = categories.includes(chosen) ? chosen : 'battle';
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
          className="text-text-theme-secondary text-sm"
        >
          {notice.message}
        </p>
      )}
      {(!notice || notice.keepsEntries) && (
        <>
          <ActivityTabs
            idBase={idBase}
            categories={categories}
            active={activeCategory}
            onChange={setChosen}
          />
          <div
            role="tabpanel"
            id={`${idBase}-panel`}
            aria-labelledby={`${idBase}-tab-${activeCategory}`}
          >
            {filtered.length === 0 ? (
              <p
                data-testid="activity-log-empty"
                className="text-text-theme-secondary mt-3 text-sm"
              >
                No {CATEGORY_LABELS[activeCategory].toLowerCase()} entries yet.
              </p>
            ) : (
              // The rows start and end at the edges of the card's other lines
              // and are written in the size of the tabs above them.
              <div className="-mx-2 mt-2 *:border-l-0 *:text-sm *:leading-5">
                {filtered.map((entry) => (
                  <CampaignLogRow
                    key={entry.id}
                    entry={entry}
                    data-testid={`activity-log-entry-${entry.id}`}
                    result={
                      <>
                        <KindSign kind="date" />{' '}
                        {entry.date ?? entry.campaignDay}
                      </>
                    }
                  />
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </CampaignPanel>
  );
}
