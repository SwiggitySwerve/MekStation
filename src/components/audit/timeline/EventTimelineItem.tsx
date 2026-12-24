/** One event of the audit timeline as a log line. */
import React from 'react';

import type { LogRow } from '@/components/ui/Log';

import {
  formatAuditEventType,
  formatAuditTime,
  formatAuditTimestamp,
} from '@/components/audit/auditEventFormatters';
import { payloadSummary } from '@/components/audit/timeline/payloadSummary';
import { CATEGORY_LABELS } from '@/components/campaign/campaignLogLine';
import { CampaignLogRow } from '@/components/campaign/CampaignLogRow';
import { Disclosure } from '@/components/ui/Disclosure';
import { LogSign } from '@/components/ui/Log';
import { KindLogRow, LOG_KINDS, type LogKind } from '@/components/ui/LogKind';
import { campaignDateOf } from '@/hooks/audit/useEventTimeline';
import {
  type ActivityLogCategory,
  ACTIVITY_LOG_CATEGORIES,
} from '@/types/campaign/ActivityLog';
import { EventCategory, type IBaseEvent, type ICausedBy } from '@/types/events';

interface EventTimelineItemProps {
  readonly event: IBaseEvent;
  /** The event that led to this one, if it is known. */
  readonly cause?: IBaseEvent;
  readonly onClick?: () => void;
  /** Opens what else was recorded, under the line. */
  readonly isSelected?: boolean;
}

const EVENT_CATEGORY_KIND: Readonly<Record<EventCategory, LogKind>> = {
  [EventCategory.Game]: 'battle',
  [EventCategory.Campaign]: 'campaign',
  [EventCategory.Pilot]: 'person',
  [EventCategory.Repair]: 'repair',
  [EventCategory.Award]: 'award',
  [EventCategory.Meta]: 'system',
};

const CAUSALITY_LABELS: Partial<Record<ICausedBy['relationship'], string>> = {
  triggered: 'Triggered by',
  derived: 'Derived from',
  undone: 'Undone by',
  superseded: 'Superseded by',
};

/** The campaign log's own category, for an entry that log wrote. */
function campaignCategory(type: string): ActivityLogCategory | undefined {
  return ACTIVITY_LOG_CATEGORIES.find(
    (category) => type === `campaign.${category}`,
  );
}

/** What the category filter calls events of this type. */
export function eventTypeLabel(type: string): string {
  const category = campaignCategory(type);
  return category ? CATEGORY_LABELS[category] : formatAuditEventType(type);
}

function EventLine({
  event,
  cause,
  ...rest
}: { readonly event: IBaseEvent; readonly cause?: string } & Pick<
  React.ComponentProps<typeof LogRow>,
  'current' | 'onSelect'
>): React.ReactElement {
  const category = campaignCategory(event.type);
  const date = campaignDateOf(event);
  const summary = payloadSummary(event.payload);
  if (category && summary)
    return (
      <CampaignLogRow
        // The day stands in the heading over the line.
        entry={{ category, message: summary.replace(`${date}: `, '') }}
        {...rest}
      />
    );
  const kind = EVENT_CATEGORY_KIND[event.category] ?? 'system';
  const name = formatAuditEventType(event.type);
  return (
    <KindLogRow
      kind={kind}
      word={name.includes(LOG_KINDS[kind].word) ? '' : undefined}
      text={
        <>
          <span className="font-semibold">{name}</span> {summary}
        </>
      }
      detail={
        cause && (
          <span className="text-text-theme-secondary" title={cause}>
            <LogSign icon="link" word={cause} />
          </span>
        )
      }
      result={
        !date && (
          <span className="text-text-theme-secondary text-xs">
            {formatAuditTime(event.timestamp)}
          </span>
        )
      }
      {...rest}
    />
  );
}

export function EventTimelineItem({
  event,
  cause,
  onClick,
  isSelected = false,
}: EventTimelineItemProps): React.ReactElement {
  const { causedBy } = event;
  const causeText =
    causedBy &&
    `${CAUSALITY_LABELS[causedBy.relationship] ?? 'Related to'}: ${
      cause ? formatAuditEventType(cause.type) : 'an earlier event'
    }`;
  return (
    <>
      <EventLine
        event={event}
        cause={causeText}
        current={isSelected}
        onSelect={onClick}
      />
      {isSelected && (
        <div
          className="text-text-theme-secondary space-y-2 py-2 pr-2 pl-8 text-xs"
          data-testid="event-details"
        >
          <p>Recorded {formatAuditTimestamp(event.timestamp)}</p>
          {causeText && <p>{causeText}</p>}
          <Disclosure title="Raw Data">
            <pre className="overflow-x-auto">
              <code>{JSON.stringify(event, null, 2)}</code>
            </pre>
          </Disclosure>
        </div>
      )}
    </>
  );
}
