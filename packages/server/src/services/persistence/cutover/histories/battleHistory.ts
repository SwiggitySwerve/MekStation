/**
 * Shared verdicts over a recorded battle opening. Both delegate to the
 * opening owner; neither restates its rules.
 * @spec openspec/specs/game-session-management/spec.md
 */
import type { IGameCreatedPayload, IGameEvent } from '@/types/gameplay';

import { GameStatus } from '@/types/gameplay';
import { battleContinuationRules } from '@/utils/gameplay/battleOpening';

import {
  SqliteHistoryProvenance,
  SqliteHistoryState,
} from './sqliteHistoryTypes';

/**
 * Recorded only when the opening owner can name the rules a continuation
 * uses without trusted archive provenance. A history without them stays
 * reviewable and is never offered as resumable.
 */
export function openingProvenance(
  events: readonly IGameEvent[],
): SqliteHistoryProvenance {
  try {
    battleContinuationRules(events[0].payload as IGameCreatedPayload);
    return SqliteHistoryProvenance.Recorded;
  } catch {
    return SqliteHistoryProvenance.Missing;
  }
}

/** The engine fold decides completion, never a stored status. */
export function foldedState(status: GameStatus): SqliteHistoryState {
  return status === GameStatus.Completed
    ? SqliteHistoryState.Completed
    : SqliteHistoryState.Suspended;
}
