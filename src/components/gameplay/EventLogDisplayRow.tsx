import React from 'react';

import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';

import {
  getIconColor,
  getPhaseLabel,
  type IFormattedEventWithGrouping,
} from './EventLogDisplay.helpers';

interface EventRowProps {
  readonly event: IFormattedEventWithGrouping;
  readonly actorLookup?: Record<string, string>;
  readonly highlight?: string;
  /**
   * Called when the user clicks this row to focus the map on the
   * relevant unit or hex.
   */
  readonly onRowFocus?: (eventId: string, unitId?: string) => void;
  /** False when the map cannot show this row's unit: no button then. */
  readonly located?: boolean;
}

export const EVENT_ICON_NAMES: Readonly<
  Record<IFormattedEventWithGrouping['icon'], AppIconName>
> = {
  movement: 'arrow-right',
  attack: 'swords',
  miss: 'swords',
  destroyed: 'close',
  damage: 'impact',
  heat: 'flame',
  critical: 'warning',
  phase: 'encounter',
  status: 'info',
};

function eventRowInteractionProps(
  event: IFormattedEventWithGrouping,
  onRowFocus: EventRowProps['onRowFocus'],
  located: boolean,
): Pick<
  React.HTMLAttributes<HTMLDivElement>,
  'onClick' | 'onKeyDown' | 'role' | 'tabIndex' | 'title'
> {
  if (!onRowFocus) {
    return {};
  }
  // The arrow keys still step through it to the next button.
  if (!located) return { tabIndex: -1 };

  return {
    onClick: () => onRowFocus(event.id, event.unitId),
    role: 'button',
    title: 'Show on the Map',
    tabIndex: 0,
    onKeyDown: (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') {
        return;
      }
      e.preventDefault();
      onRowFocus(event.id, event.unitId);
    },
  };
}

/** The actor label a row shows: the looked-up designation, else the raw unit id. */
export function rowActor({
  event,
  actorLookup,
}: Pick<EventRowProps, 'event' | 'actorLookup'>): string | undefined {
  return event.unitId
    ? (actorLookup?.[event.unitId] ?? event.unitId)
    : undefined;
}

// Keep the search index in the same reading order as the rendered fields.
function eventRowFields(
  event: IFormattedEventWithGrouping,
  actorLookup?: Record<string, string>,
): readonly string[] {
  return [
    `T${event.turn}`,
    getPhaseLabel(event.phase),
    rowActor({ event, actorLookup }) ?? '',
    event.transferPrefix ?? '',
    event.text,
  ];
}

function rowText(fields: readonly string[]): string {
  return fields.filter(Boolean).join(' ');
}

export function eventRowSearchText(
  event: IFormattedEventWithGrouping,
  actorLookup?: Record<string, string>,
): string {
  return rowText(eventRowFields(event, actorLookup));
}

/** Mark literal matches, including phrases that span a label and the summary.
 * Only rows in the visible window need markup. Preserve the original text. */
function markMatches(
  fields: readonly string[],
  needle: string,
): readonly React.ReactNode[] {
  const text = rowText(fields).toLowerCase();
  let hit = text.indexOf(needle);
  if (hit < 0) return fields;
  let offset = 0;
  return fields.map((field) => {
    if (!field) return field;
    const start = offset;
    const end = start + field.length;
    offset = end + 1;
    if (hit < 0 || hit >= end) return field;
    const parts: React.ReactNode[] = [];
    let cursor = 0;
    while (hit >= 0 && hit < end) {
      const a = Math.max(0, hit - start);
      const b = Math.min(field.length, hit + needle.length - start);
      if (b > a) {
        parts.push(
          field.slice(cursor, a),
          <mark key={a}>{field.slice(a, b)}</mark>,
        );
        cursor = b;
      }
      if (hit + needle.length > end) break;
      hit = text.indexOf(needle, hit + needle.length);
    }
    parts.push(field.slice(cursor));
    return parts;
  });
}

function sameRowEvent(
  prev: IFormattedEventWithGrouping,
  next: IFormattedEventWithGrouping,
): boolean {
  const keys = Object.keys(prev) as (keyof IFormattedEventWithGrouping)[];
  return (
    keys.length === Object.keys(next).length &&
    keys.every((key) => Object.is(prev[key], next[key]))
  );
}

/**
 * A row re-renders only when what it draws changes: the formatted event's
 * fields, its resolved actor label, or the focus handler. Re-formatting the
 * log on an appended event builds new row objects with equal fields, so an
 * append renders just the new row (perf P2).
 */
function sameRow(prev: EventRowProps, next: EventRowProps): boolean {
  return (
    prev.highlight === next.highlight &&
    prev.onRowFocus === next.onRowFocus &&
    prev.located === next.located &&
    rowActor(prev) === rowActor(next) &&
    sameRowEvent(prev.event, next.event)
  );
}

export const EventRow = React.memo(function EventRow({
  event,
  actorLookup,
  highlight,
  onRowFocus,
  located = true,
}: EventRowProps): React.ReactElement {
  const iconColor = getIconColor(event.icon);
  const fields = eventRowFields(event, actorLookup);
  const [turn, phase, actor, prefix, summary] = highlight
    ? markMatches(fields, highlight)
    : fields;
  const isNested = event.indentLevel === 1;

  return (
    <div
      className={`hover:bg-surface-base flex items-start gap-2 px-2 py-1 text-sm ${
        isNested ? 'text-text-theme-muted pl-8 italic' : ''
      } ${onRowFocus && located ? 'cursor-pointer' : ''}`}
      data-testid="event-row"
      data-event-id={event.id}
      data-indent-level={event.indentLevel ?? 0}
      {...eventRowInteractionProps(event, onRowFocus, located)}
    >
      <span
        className={`${iconColor} w-4 font-bold`}
        data-testid="event-icon"
        data-icon-type={event.icon}
      >
        {event.icon === 'destroyed' && (
          <span className="sr-only">Unit destroyed</span>
        )}
        <AppIcon
          name={EVENT_ICON_NAMES[event.icon]}
          size="inline"
          aria-hidden="true"
        />
      </span>
      <span
        className="text-text-theme-muted w-8 text-xs"
        data-testid="event-turn"
      >
        {turn}
      </span>
      <span
        className="bg-surface-base text-text-theme-muted w-12 rounded px-1 text-center text-[10px] font-semibold tracking-wide uppercase"
        data-testid="event-phase"
        data-phase={event.phase}
      >
        {phase}
      </span>
      {actor && (
        <span
          className="text-text-theme-primary w-20 truncate text-xs font-medium"
          data-testid="event-actor"
          data-unit-id={event.unitId}
          title={fields[2]}
        >
          {actor}
        </span>
      )}
      <span
        className={
          event.icon === 'destroyed'
            ? 'text-tactical-danger flex-1 font-semibold'
            : 'flex-1'
        }
        data-testid="event-text"
      >
        {event.transferPrefix && (
          <span
            className="text-text-theme-muted mr-1"
            data-testid="event-transfer-prefix"
          >
            {prefix}
          </span>
        )}
        {summary}
      </span>
    </div>
  );
}, sameRow);
