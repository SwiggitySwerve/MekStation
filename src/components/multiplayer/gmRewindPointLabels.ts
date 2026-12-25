/** How a point a battle can go back to is named in the GM's list. */

import type { IGmRewindPoint } from '@/lib/multiplayer/server/history/GmCombatRewindResult';
import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

import {
  replayEventLine,
  replayUnitNames,
} from '@/components/gameplay/battleLog/replayEventLines';
import { turnLabel } from '@/components/gameplay/battleLog/replayLogRows';
import { getPhaseRailLabel } from '@/components/gameplay/EventLogDisplay.helpers';

/** "Turn 2, Movement" */
export function rewindPointPlace(point: IGmRewindPoint): string {
  return `${turnLabel(point.turn)}, ${getPhaseRailLabel(point.phase)}`;
}

export interface IRewindPointTurn {
  readonly label: string;
  readonly points: readonly {
    readonly revision: number;
    readonly label: string;
  }[];
}

/**
 * The points by turn, newest first. Each is named by its phase and by the
 * order that ends there, in the battle log's words. The host's own copy of
 * the battle supplies the words; an order it does not hold yet is named by
 * its phase alone.
 */
export function rewindPointTurns(
  points: readonly IGmRewindPoint[],
  events: readonly IGameEvent[],
): readonly IRewindPointTurn[] {
  const names = replayUnitNames(events);
  // The journal counts from 1 and the battle's own events from 0.
  const indexByRevision = new Map(
    events.map((event, index) => [event.sequence + 1, index]),
  );
  const turns = new Map<number, IRewindPointTurn['points'][number][]>();
  for (const point of [...points].reverse()) {
    const phase = getPhaseRailLabel(point.phase);
    const index = indexByRevision.get(point.orderFirstRevision);
    const line =
      index === undefined ? undefined : replayEventLine(events, index, names);
    const order = line && [line.actor, line.text].filter(Boolean).join(': ');
    const entry = {
      revision: point.revision,
      label: order ? `${phase}, after ${order}` : phase,
    };
    turns.set(point.turn, [...(turns.get(point.turn) ?? []), entry]);
  }
  return [...turns].map(([turn, entries]) => ({
    label: turnLabel(turn),
    points: entries,
  }));
}
