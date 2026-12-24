import React from 'react';

import {
  type IReplayLogRow,
  turnLabel,
} from '@/components/gameplay/battleLog/replayLogRows';

import { BattleLogRow } from './battleLog/BattleLogRow';

interface EventRowProps {
  readonly row: IReplayLogRow;
  /** Lower-case search text to mark. */
  readonly highlight?: string;
  /** Shows the acting unit on the map. */
  readonly onRowFocus?: (eventId: string, unitId?: string) => void;
  /** False when the map cannot show this row's unit: no button then. */
  readonly located?: boolean;
}

/** What a search reads: the turn, the line as shown, then the full sentence. */
export function eventRowSearchText(row: IReplayLogRow): string {
  return [
    turnLabel(row.turn),
    row.actor?.name,
    row.text,
    row.spotted && 'spotted by',
    row.target?.name,
    row.roll,
    row.result,
    row.sentence,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

const sameValue = (a: unknown, b: unknown): boolean =>
  Object.is(a, b) || JSON.stringify(a) === JSON.stringify(b);

/** An appended event builds new row objects; only rows that read differently redraw. */
function sameRow(prev: EventRowProps, next: EventRowProps): boolean {
  return (
    prev.highlight === next.highlight &&
    prev.onRowFocus === next.onRowFocus &&
    prev.located === next.located &&
    sameValue(prev.row, next.row)
  );
}

export const EventRow = React.memo(function EventRow({
  row,
  highlight,
  onRowFocus,
  located = true,
}: EventRowProps): React.ReactElement {
  const action = onRowFocus && located;
  return (
    <BattleLogRow
      row={row}
      showRoll
      highlight={highlight}
      data-testid="event-row"
      data-event-id={row.eventId}
      data-event-icon={row.icon}
      data-event-text={row.text}
      data-unit-id={row.actor?.id}
      title={action ? `${row.sentence}\nShow on the Map` : row.sentence}
      onSelect={
        action ? () => onRowFocus(row.eventId, row.actor?.id) : undefined
      }
      // The arrow keys step through a plain row to the next button.
      tabIndex={onRowFocus ? (located ? 0 : -1) : undefined}
    />
  );
}, sameRow);
