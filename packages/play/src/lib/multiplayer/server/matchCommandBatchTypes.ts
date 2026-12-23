/**
 * The shapes of an atomic match command batch, its receipt and the append
 * result. The rules that hold over them are in the server's
 * matchCommandBatch.
 */

import type { IMatchJournalAuthorityStarted } from '@/lib/multiplayer/server/matchJournalAuthority';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';
import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

/**
 * The one terminal outcome a combat match can offer to its authoritative
 * command transaction. The store mints `createdAt` only when the batch commits.
 */
export interface IMatchCombatOutcomeOutboxInput {
  readonly outcomeId: string;
  readonly outcomeVersion: number;
  readonly outcome: ICombatOutcome;
}

/** Server-only receipt metadata. Neither field enters the event log or its digests. */
export interface IMatchRequestIdentity {
  /** Canonical client request, absent for generated commands and old receipts. */
  readonly intentFingerprint?: string;
  /** The activated branch this host served when a command committed.
   * Absence cannot authorize extending a replacement after a crash. */
  readonly servedBranchId?: string;
}

/** One command's worth of events, offered as a single unit. */
export interface IMatchCommandBatch extends IMatchRequestIdentity {
  /** Stable identity — the same command retried carries the same id. */
  readonly commandId: string;
  /** Who issued it. Part of the identity fingerprint. */
  readonly actorId: string;
  /** The revision the caller believes the stream is at. */
  readonly expectedRevision: number;
  /** Ordered, contiguous from `expectedRevision`. */
  readonly events: readonly IGameEvent[];
  /**
   * Digest of the state the caller derived for AFTER this batch. Stored
   * with the receipt so a later apply can be checked against what the
   * author intended, rather than confirming itself.
   */
  readonly expectedPostStateDigest?: string | null;
  /** The journal-authority host path requires mirror failures to fail closed. */
  readonly journalAuthorityCommand?: true;
  /** First journal-authority command only; a second write fails. */
  readonly journalAuthorityStarted?: IMatchJournalAuthorityStarted;
  /** Terminal journal-authority command only; a second write fails. */
  readonly combatOutcome?: IMatchCombatOutcomeOutboxInput;
}

/** What the store recorded about a committed command. */
export interface IMatchCommandReceipt extends IMatchRequestIdentity {
  readonly commandId: string;
  readonly actorId: string;
  readonly matchId: string;
  /** First event's revision. */
  readonly firstRevision: number;
  /** Last event's revision — the head after this batch. */
  readonly lastRevision: number;
  readonly eventCount: number;
  readonly fingerprint: string;
  readonly expectedPostStateDigest: string | null;
  readonly committedAt: string;
}

export type MatchBatchAppendResult =
  | { readonly kind: 'committed'; readonly receipt: IMatchCommandReceipt }
  | {
      /** Someone else moved the stream. Nothing was written. */
      readonly kind: 'revision-conflict';
      readonly expectedRevision: number;
      readonly actualRevision: number;
    }
  | {
      /** This exact command already committed. NOT an error. */
      readonly kind: 'duplicate-command';
      readonly receipt: IMatchCommandReceipt;
    }
  | {
      /** Same identity, different work. Never a silent overwrite. */
      readonly kind: 'integrity-conflict';
      readonly commandId: string;
      /**
       * Set when the id belongs to a command a rewind archived. The
       * command's history no longer exists, so a retry can never succeed.
       */
      readonly superseded?: true;
      /** The shared journal id is occupied outside the live match receipt. */
      readonly journalIdTaken?: true;
    }
  | {
      /** The offered events skip or repeat a revision. */
      readonly kind: 'non-contiguous';
      readonly expectedRevision: number;
      readonly offendingSequence: number;
    }
  | { readonly kind: 'empty-batch' };
