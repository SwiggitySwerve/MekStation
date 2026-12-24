/** One event of the audit timeline as a log line. */
import React from 'react';

import {
  formatAuditEventType,
  formatAuditTimestamp,
} from '@/components/audit/auditEventFormatters';
import { generatePayloadSummary } from '@/components/audit/timeline/payloadSummary';
import { LogSign } from '@/components/ui/Log';
import { KindLogRow, LOG_KINDS, type LogKind } from '@/components/ui/LogKind';
import { EventCategory, type IBaseEvent, type ICausedBy } from '@/types/events';

interface EventTimelineItemProps {
  readonly event: IBaseEvent;
  readonly onClick?: () => void;
  readonly isSelected?: boolean;
}

export const EVENT_CATEGORY_KIND: Readonly<Record<EventCategory, LogKind>> = {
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

export function EventTimelineItem({
  event,
  onClick,
  isSelected = false,
}: EventTimelineItemProps): React.ReactElement {
  const { causedBy } = event;
  const kind = EVENT_CATEGORY_KIND[event.category] ?? 'system';
  const cause =
    causedBy && (CAUSALITY_LABELS[causedBy.relationship] ?? 'Related to');
  return (
    <KindLogRow
      kind={kind}
      current={isSelected}
      onSelect={onClick}
      title={`${LOG_KINDS[kind].word} #${event.sequence}`}
      text={
        <>
          <span className="font-semibold">
            {formatAuditEventType(event.type)}
          </span>{' '}
          {generatePayloadSummary(event.payload)}
        </>
      }
      detail={
        causedBy && (
          <span className="text-text-theme-secondary" title={cause}>
            <LogSign icon="link" word={`${cause}`} />{' '}
            <code className="text-xs">{causedBy.eventId.slice(0, 8)}</code>
          </span>
        )
      }
      result={
        <span className="text-text-theme-secondary text-xs">
          {formatAuditTimestamp(event.timestamp, { includeSeconds: true })}
        </span>
      }
    />
  );
}
