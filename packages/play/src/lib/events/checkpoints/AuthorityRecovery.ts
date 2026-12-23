/**
 * The authority recovery port (umbrella task 15.3).
 *
 * Every authority in this codebase rebuilds state the same way - read the
 * whole log, fold it - and each one does it at its own call site, with its
 * own idea of what a failure means. `CampaignEventLog.reconstructState`
 * folds and returns; `MatchRecovery` folds inside a try/catch and pushes
 * the id onto a `failed` array with a `console.warn`. Neither can say
 * "this authority is not recoverable, and here is why", and neither can
 * resume from a checkpoint even though the cache to do it now exists.
 *
 * This is the one seam both go through. It answers with a VERDICT:
 *
 * - `recovered` - the state, and which path produced it. Both paths end
 *   at the same state; `appliedRevisions` is the only difference, and
 *   that difference is the entire benefit of a checkpoint.
 * - `blocked` - a typed reason and evidence, and NOTHING ELSE. There is
 *   no state field to read, no digest, no "partial" anything: the
 *   variant simply does not carry one, so a caller cannot publish a
 *   half-rebuilt authority even by mistake.
 *
 * `referenceRecoveryPort` is the DEFAULT and is deliberately inert: read
 * everything, fold it, report `full-replay`. Adopting it at a call site
 * that used to do exactly that changes nothing observable, which is what
 * makes the adoption safe to land before any authority has a checkpoint
 * producer wired.
 *
 * `checkpointRecoveryPort` (server) adds acceleration on top of this port.
 *
 * @spec openspec/changes/harden-gm-two-player-campaign-sessions/specs/event-store/spec.md
 */

import type { IAuthorityEventIntegrity } from '@/lib/events/checkpoints/AuthorityQuarantine';

import { detectAuthorityCorruption } from '@/lib/events/checkpoints/AuthorityQuarantine';

/**
 * The exclusive lower bound that means "from the beginning". Below every
 * authority's first revision, so `read` needs no inclusive variant and no
 * call site needs a zero special case.
 */
export const AUTHORITY_HISTORY_START = -1;

export type AuthorityRecoveryBlockedReason =
  /** An authority that must hold events holds none. */
  | 'empty-history'
  /**
   * The four corruption classes (task 15.4). Each names authority data
   * that is WRONG, not merely absent, and each quarantines the session
   * it came from - see `AuthorityQuarantine`.
   */
  | 'sequence-gap'
  | 'broken-lineage'
  | 'duplicate-receipt'
  | 'missing-digest'
  /** A trusted base, then a tail that does not continue it. */
  | 'partial-history'
  /** The reference fold itself threw. */
  | 'replay-failed';

export type AuthorityRecoveryVerdict<TState> =
  | {
      readonly kind: 'recovered';
      readonly path: 'checkpoint-plus-tail' | 'full-replay';
      readonly state: TState;
      readonly appliedRevisions: number;
    }
  | {
      readonly kind: 'blocked';
      readonly reason: AuthorityRecoveryBlockedReason;
      readonly evidence: readonly string[];
    };

/**
 * Thrown by a call site whose contract is a state rather than a verdict.
 *
 * It carries the verdict rather than flattening it to a string, so a
 * caller that wants to branch on the reason can, and a caller that just
 * lets it propagate still refuses truthfully.
 */
export class AuthorityRecoveryBlockedError extends Error {
  public override readonly name = 'AuthorityRecoveryBlockedError';
  public constructor(
    public readonly verdict: Extract<
      AuthorityRecoveryVerdict<never>,
      { kind: 'blocked' }
    >,
  ) {
    super(
      `Authority recovery blocked (${verdict.reason}): ${verdict.evidence.join('; ')}`,
    );
  }
}

/** What the port needs from one authority to rebuild it. */
export interface IAuthorityRecoverySource<TEvent, TState> {
  readonly authorityId: string;
  /**
   * What an empty history MEANS here. A fresh campaign legitimately has
   * no events and folds to the empty state; an ACTIVE match with none is
   * malformed. Stated per call site rather than defaulted, because a
   * default would silently change one of them.
   */
  readonly emptyHistory: 'empty-state' | 'corrupt';
  /**
   * Ascending events with revision STRICTLY GREATER than
   * `fromExclusive`. `AUTHORITY_HISTORY_START` reads the whole log -
   * exclusive rather than inclusive because a checkpoint names the last
   * revision it COVERS, and because an authority whose first revision is
   * 0 (the campaign log's genesis) would otherwise lose it.
   */
  read(fromExclusive: number): Promise<readonly TEvent[]>;
  /** This authority's revision for one event. */
  revisionOf(event: TEvent): number;
  /**
   * The integrity facts this authority carries per event. When absent,
   * recovery validates nothing beyond what the checkpoint contract
   * already checks - so an authority opts IN to corruption detection by
   * being able to describe itself, and none is silently assumed.
   */
  integrityOf?(event: TEvent): IAuthorityEventIntegrity;
  /** The ONE reducer. `base` absent means fold from the beginning. */
  fold(events: readonly TEvent[], base?: TState): TState;
}

export type AuthorityRecoveryPort<TEvent, TState> = (
  source: IAuthorityRecoverySource<TEvent, TState>,
) => Promise<AuthorityRecoveryVerdict<TState>>;

/** A refusal to publish a state, with its evidence. */
export function blockedRecovery<TState>(
  reason: AuthorityRecoveryBlockedReason,
  evidence: readonly string[],
): AuthorityRecoveryVerdict<TState> {
  return Object.freeze({
    kind: 'blocked' as const,
    reason,
    evidence: Object.freeze([...evidence]),
  });
}

/**
 * The reference path, and the default everywhere.
 *
 * Read from the beginning, fold, report. This is a restatement of what
 * every adopting call site already did, which is the point: swapping it in
 * is provably a no-op, so the port can land before any authority produces
 * a checkpoint.
 */
export function referenceRecoveryPort<TEvent, TState>(): AuthorityRecoveryPort<
  TEvent,
  TState
> {
  return async (source) => {
    const events = await source.read(AUTHORITY_HISTORY_START);
    if (events.length === 0 && source.emptyHistory === 'corrupt') {
      return blockedRecovery('empty-history', [source.authorityId]);
    }
    // Validate BEFORE folding: a corrupt history must never reach the
    // reducer, because a state folded from it is exactly the partial
    // recovery this must not publish.
    const integrityOf = source.integrityOf;
    if (integrityOf !== undefined) {
      const corruption = detectAuthorityCorruption(
        events.map((event) => integrityOf(event)),
      );
      if (corruption !== null) {
        return blockedRecovery(corruption.reason, corruption.evidence);
      }
    }
    try {
      return Object.freeze({
        kind: 'recovered' as const,
        path: 'full-replay' as const,
        state: source.fold(events),
        appliedRevisions: events.length,
      });
    } catch (error) {
      return blockedRecovery('replay-failed', [
        error instanceof Error ? error.message : String(error),
      ]);
    }
  };
}
