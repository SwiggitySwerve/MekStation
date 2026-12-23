/**
 * Admission shared by the GM preview and commit, after authority checks.
 * @spec openspec/changes/harden-gm-two-player-campaign-sessions/specs/gm-combat-interventions/spec.md
 */
import type Database from 'better-sqlite3';

import type { IMatchStore } from '@/lib/multiplayer/server/IMatchStore';

import { campaignHasTakenDelivery } from './CombatOutcomeDelivery';

/** Match facts live in a separate database from the campaign and journal. */
export interface IRewindMatchReaders {
  readonly readOutcomeId: (matchId: string) => Promise<string | null>;
  readonly isMatchCompleted: (matchId: string) => Promise<boolean>;
}

export function rewindMatchReaders(store: IMatchStore): IRewindMatchReaders {
  return {
    readOutcomeId: async (id) =>
      (await store.getCombatOutcomeOutbox?.(id))?.outcomeId ?? null,
    isMatchCompleted: async (id) =>
      (await store.getMatchMeta(id)).status === 'completed',
  };
}

interface IRewindBoundary {
  readonly outcomeId: string;
  readonly completed: boolean;
}

export async function readRewindBoundary(
  readers: IRewindMatchReaders,
  matchId: string,
): Promise<IRewindBoundary> {
  // Legacy campaigns receive by match id without a match outbox row.
  const outcomeId = (await readers.readOutcomeId(matchId)) ?? matchId;
  return { outcomeId, completed: await readers.isMatchCompleted(matchId) };
}

export interface IRewindBoundaryRefusal {
  readonly kind: 'refused';
  readonly reason: 'campaign-receipt-delivered' | 'match-completed';
  readonly detail: string;
}

/** Keep the inbox read synchronous so it can share the activation transaction. */
export function rewindBoundaryRefusal(
  db: Database.Database,
  boundary: IRewindBoundary,
): IRewindBoundaryRefusal | null {
  if (campaignHasTakenDelivery(db, boundary.outcomeId)) {
    return {
      kind: 'refused',
      reason: 'campaign-receipt-delivered',
      detail: `A campaign has taken delivery of outcome '${boundary.outcomeId}'. A combat-only rewind cannot undo it.`,
    };
  }
  if (boundary.completed) {
    return {
      kind: 'refused',
      reason: 'match-completed',
      detail: 'The match is complete and cannot reopen on a different history.',
    };
  }
  return null;
}
