/** The line that says where the game master went back to. */

import type { IGameEvent } from '@/types/gameplay';
import type { IWentBackTo } from '@/types/multiplayer/Protocol';

import { getPhaseRailLabel } from '@/components/gameplay/EventLogDisplay.helpers';

import type { IReplayLogRow } from './replayLogRows';

import { roundLabel } from './roundLabel';

/** "Round 2, Movement" */
export function battlePlace({
  turn,
  phase,
}: Pick<IWentBackTo, 'turn' | 'phase'>): string {
  return `${roundLabel(turn)}, ${getPhaseRailLabel(phase)}`;
}

export const wentBackSentence = (to: IWentBackTo): string =>
  `The game master went back to ${battlePlace(to)}.`;

/**
 * The rows with one more for the rewind: after what happened up to then, and
 * before what was played since.
 */
export function withRewindRow(
  rows: readonly IReplayLogRow[],
  events: readonly IGameEvent[],
  to: IWentBackTo,
): readonly IReplayLogRow[] {
  const since = events.findIndex(({ timestamp }) => timestamp > to.at);
  const next = since < 0 ? -1 : rows.findIndex((row) => row.first >= since);
  const at = next < 0 ? rows.length : next;
  const index = rows[at - 1]?.last ?? 0;
  const id = `rewind:${to.at}`;
  return rows.toSpliced(at, 0, {
    id,
    turn: to.turn,
    eventId: id,
    index,
    first: index,
    last: index,
    icon: 'status',
    sign: 'undo',
    text: `Back to ${battlePlace(to)} (GM)`,
    sentence: wentBackSentence(to),
  });
}
