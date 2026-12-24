/** One event of the audit timeline as a log line. */
import React, { useState } from 'react';

import {
  formatAuditEventType,
  formatAuditTime,
  formatAuditTimestamp,
} from '@/components/audit/auditEventFormatters';
import { eventChain } from '@/components/audit/timeline/eventChain';
import { EventLinks } from '@/components/audit/timeline/EventLinks';
import { payloadSummary } from '@/components/audit/timeline/payloadSummary';
import { CATEGORY_LABELS } from '@/components/campaign/campaignLogLine';
import { CampaignLogRow } from '@/components/campaign/CampaignLogRow';
import { Disclosure } from '@/components/ui/Disclosure';
import { LogHeading, type LogRow, LogSign } from '@/components/ui/Log';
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
  /** Every event there is, where the open one's chain is looked up. */
  readonly history?: readonly IBaseEvent[];
  readonly onClick?: () => void;
  /** Buttons for the open event. */
  readonly actions?: React.ReactNode;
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

/** When an event was recorded, and everything recorded with it. */
function EventRecord({
  event,
  children,
}: {
  readonly event: IBaseEvent;
  readonly children?: React.ReactNode;
}): React.ReactElement {
  return (
    <>
      <p>Recorded {formatAuditTimestamp(event.timestamp)}</p>
      {children}
      <Disclosure title="Raw Data">
        <pre className="overflow-x-auto">
          <code>{JSON.stringify(event, null, 2)}</code>
        </pre>
      </Disclosure>
    </>
  );
}

/** A step of a chain: its log line, which opens the event in place. */
function ChainStep({
  event,
  depth = 0,
}: {
  readonly event: IBaseEvent;
  readonly depth?: number;
}): React.ReactElement {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <div style={{ marginLeft: `${depth}rem` }}>
      <EventLine
        event={event}
        current={isOpen}
        onSelect={() => setIsOpen(!isOpen)}
      />
      {isOpen && (
        <div className="space-y-2 py-2 pl-8">
          <EventRecord event={event}>
            <EventLinks context={event.context} />
          </EventRecord>
        </div>
      )}
    </div>
  );
}

/** The steps back to the first cause of an event, and what followed it. */
function EventChain({
  event,
  history,
}: {
  readonly event: IBaseEvent;
  readonly history: readonly IBaseEvent[];
}): React.ReactElement {
  const { causes, startsEarlier, followers } = eventChain(event, history);
  return (
    <>
      {(startsEarlier || causes.length > 0) && (
        <section aria-label="What Led to This">
          <LogHeading>What Led to This</LogHeading>
          {startsEarlier && <p className="py-1">an earlier event</p>}
          {causes.map((cause) => (
            <ChainStep key={cause.id} event={cause} />
          ))}
        </section>
      )}
      {followers.length > 0 && (
        <section aria-label="What Followed">
          <LogHeading>What Followed</LogHeading>
          {followers.map((step) => (
            <ChainStep key={step.event.id} {...step} />
          ))}
        </section>
      )}
    </>
  );
}

export function EventTimelineItem({
  event,
  cause,
  history = [],
  actions,
  onClick,
  isSelected = false,
}: EventTimelineItemProps): React.ReactElement {
  const { causedBy } = event;
  const causeText =
    causedBy &&
    `${CAUSALITY_LABELS[causedBy.relationship] ?? 'Related to'}: ${
      cause ? eventTypeLabel(cause.type) : 'an earlier event'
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
          <EventRecord event={event}>
            <EventLinks context={event.context} />
            {actions}
            <EventChain key={event.id} event={event} history={history} />
          </EventRecord>
        </div>
      )}
    </>
  );
}
