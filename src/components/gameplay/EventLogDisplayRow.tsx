import React from 'react';

import type { IReplayLogRow } from '@/components/gameplay/battleLog/replayLogRows';

import { roundLabel } from '@/components/gameplay/battleLog/roundLabel';
import {
  GameEventType,
  GameSide,
  type IGameEvent,
  type IInitiativeOrderSetPayload,
} from '@/types/gameplay';
import { plural } from '@/utils/formatting/plural';

import { BattleLogRow } from './battleLog/BattleLogRow';
import { openingSign, initiativeSideText } from './battleLog/BattleLogWords';
import { turnSideLabel } from './turnSequence/turnPresentation';

interface EventRowProps {
  readonly row: IReplayLogRow;
  /** Lower-case search text to mark. */
  readonly highlight?: string;
  /** Shows the acting unit on the map. */
  readonly onRowFocus?: (eventId: string, unitId?: string) => void;
  /** False when the map cannot show this row's unit: no button then. */
  readonly located?: boolean;
}

/** Label only the values already shown in the drawer. The two rolls need
 * sides, never a winner inferred from scores with potentially hidden modifiers.
 * The movement icon keeps its precise mode beside a short caption. */
export function drawerRow(
  row: IReplayLogRow,
  event: IGameEvent | undefined,
): IReplayLogRow {
  if (event?.type === GameEventType.PlayerDeviceChanged) {
    return { ...row, sentence: `${row.sentence}. Their seat moved with them` };
  }
  if (row.icon === 'movement' && row.text === 'Stood still' && !row.result) {
    return { ...row, text: 'held position' };
  }
  if (row.icon === 'movement' && row.result?.endsWith(' MP')) {
    const points = Number(row.result.slice(0, -3));
    if (!Number.isFinite(points)) return row;
    return {
      ...row,
      text:
        openingSign(row.text)?.rest === '' ? `${row.text} · spent` : row.text,
      result: plural(points, 'movement point'),
    };
  }
  if (row.icon !== 'status' || row.actor) return row;
  const text = row.text.replace(
    /^Initiative ([-+−=\d ]+) vs (?=-?\d)/,
    'Initiative: Player $1 vs Opponent ',
  );
  if (text === row.text) return row;
  // An order is folded into its roll. Until it arrives, the winner may
  // still be deciding who goes first.
  if (event?.type !== GameEventType.InitiativeOrderSet) return { ...row, text };
  const { winner, firstMover } = event.payload as IInitiativeOrderSetPayload;
  const side = (value: GameSide) =>
    value === GameSide.Player || value === GameSide.Opponent;
  const result = [
    side(winner) && `${turnSideLabel(winner)} wins`,
    side(firstMover) && `${turnSideLabel(firstMover)} goes first`,
  ]
    .filter(Boolean)
    .join(' · ');
  return { ...row, text, result };
}

// Translate only generated initiative lines. Player names and unit names
// elsewhere in the log can contain the same words.
export function initiativeForViewer(
  row: IReplayLogRow,
  event: IGameEvent | undefined,
  viewer: GameSide | null,
): IReplayLogRow {
  if (
    !viewer ||
    (event?.type !== GameEventType.InitiativeRolled &&
      event?.type !== GameEventType.InitiativeOrderSet)
  )
    return row;
  return {
    ...row,
    text: initiativeSideText(row.text, viewer),
    sentence: initiativeSideText(row.sentence, viewer),
    result:
      row.text.startsWith('Initiative: ') && row.result
        ? initiativeSideText(row.result, viewer)
        : row.result,
  };
}

/** What a search reads: the round, the line as shown, then the full sentence. */
export function eventRowSearchText(row: IReplayLogRow): string {
  return [
    roundLabel(row.turn),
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
