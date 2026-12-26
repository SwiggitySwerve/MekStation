/**
 * Admission shared by the GM preview and commit, after authority checks.
 */
import type Database from 'better-sqlite3';

import type {
  IMatchMeta,
  IMatchStore,
} from '@/lib/multiplayer/server/IMatchStore';

import { leadsFoggedMatch } from '../fogFrames';
import { campaignHasTakenDelivery } from './CombatOutcomeDelivery';

/** Match facts live in a separate database from the campaign and journal. */
export interface IRewindMatchReaders {
  readonly readOutcomeId: (matchId: string) => Promise<string | null>;
  readonly isMatchCompleted: (matchId: string) => Promise<boolean>;
  /** Why `actor` may not take this match back now, or null. */
  readonly hostRefusal: (
    matchId: string,
    actor: string,
  ) => Promise<IRewindBoundaryRefusal | null>;
}

/**
 * Why `actor` may not take the match back, or null. Only the host may, and with
 * hidden information only while they hold no side: the points to go back to and
 * the preview name what the sides hide from each other.
 */
export function rewindHostRefusal(
  meta: IMatchMeta,
  actor: string,
): IRewindBoundaryRefusal | null {
  if (meta.hostPlayerId !== actor)
    return {
      kind: 'refused',
      reason: 'gm-role-required',
      detail: 'Only the current host of the match can take it back.',
    };
  if (meta.config.fogOfWar === true && !leadsFoggedMatch(meta, actor))
    return {
      kind: 'refused',
      reason: 'fog-preview-unsupported',
      detail:
        'This match hides information, and its host plays on a side of it.',
    };
  return null;
}

export function rewindMatchReaders(store: IMatchStore): IRewindMatchReaders {
  return {
    readOutcomeId: async (id) =>
      (await store.getCombatOutcomeOutbox?.(id))?.outcomeId ?? null,
    isMatchCompleted: async (id) =>
      (await store.getMatchMeta(id)).status === 'completed',
    hostRefusal: async (id, actor) =>
      rewindHostRefusal(await store.getMatchMeta(id), actor),
  };
}

interface IRewindBoundary {
  readonly outcomeId: string;
  readonly completed: boolean;
  readonly host: IRewindBoundaryRefusal | null;
}

export async function readRewindBoundary(
  readers: IRewindMatchReaders,
  matchId: string,
  actor: string,
): Promise<IRewindBoundary> {
  // Legacy campaigns receive by match id without a match outbox row.
  const outcomeId = (await readers.readOutcomeId(matchId)) ?? matchId;
  return {
    outcomeId,
    completed: await readers.isMatchCompleted(matchId),
    host: await readers.hostRefusal(matchId, actor),
  };
}

export interface IRewindBoundaryRefusal {
  readonly kind: 'refused';
  readonly reason:
    | 'campaign-receipt-delivered'
    | 'match-completed'
    | 'gm-role-required'
    | 'fog-preview-unsupported';
  readonly detail: string;
}

/** Keep the inbox read synchronous so it can share the activation transaction. */
export function rewindBoundaryRefusal(
  db: Database.Database,
  boundary: IRewindBoundary,
): IRewindBoundaryRefusal | null {
  if (boundary.host) return boundary.host;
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
