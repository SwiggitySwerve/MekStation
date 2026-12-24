/**
 * Per-authority-scope replay quarantine (replay-safety PR 17, per
 * design D7).
 *
 * Unsupported history quarantines EXACTLY ONE authority scope: the
 * registry records a typed reason (unsupported type/version, invalid
 * payload, failed upcast, missing provenance, broken fixed-root
 * continuity, canonicalizer mismatch, digest mismatch) with evidence,
 * and from that moment the scope refuses commands and publication with
 * a typed blocked result while every OTHER scope keeps operating - a
 * healthy control scope is part of every corruption test.
 *
 * Release is explicit and records the recovery action taken, so the
 * registry doubles as the D7 session record of quarantine reason +
 * recovery action.
 *
 * BRANCH-ERA DEFERRAL (task 17.3) - SPENT. The condition this header
 * named has been met: `add-authoritative-history-branches` landed its
 * immutable branch records, activation CAS and correction leases, so
 * lineage validation is no longer deferred. Umbrella task 15.4 adds
 * the recovery-time corruption classes to the vocabulary below -
 * `sequence-gap`, `broken-lineage`, `duplicate-receipt` and
 * `missing-digest` - detected by `AuthorityQuarantine` and quarantined
 * through this same registry, per session, with no second registry and
 * no durable table. `broken-root-continuity` keeps its existing
 * meaning for the fixed-root identity checks.
 */

import type { ReplaySchemaRegistry } from './ReplaySchemaRegistry';

import { UnsupportedReplayHistoryError } from './ReplaySchemaRegistry';

export type ReplayQuarantineReason =
  | 'broken-lineage'
  | 'broken-root-continuity'
  | 'duplicate-receipt'
  | 'missing-digest'
  | 'sequence-gap'
  | 'canonicalizer-mismatch'
  | 'digest-mismatch'
  | 'invalid-payload'
  | 'missing-provenance'
  | 'unsupported-event-type'
  | 'unsupported-schema-version'
  | 'upcast-failed';

/** One authority scope - the unit of isolation. */
export interface IReplayAuthorityScope {
  readonly authorityType: string;
  readonly authorityId: string;
}

export interface IReplayQuarantineRecord {
  readonly scope: IReplayAuthorityScope;
  readonly reason: ReplayQuarantineReason;
  readonly evidence: readonly string[];
  readonly message: string;
}

export interface IReplayQuarantineRelease {
  readonly scope: IReplayAuthorityScope;
  readonly recoveryAction: string;
}

export class ReplayScopeQuarantinedError extends Error {
  public override readonly name = 'ReplayScopeQuarantinedError';
  public constructor(public readonly record: IReplayQuarantineRecord) {
    super(
      `Authority scope ${record.scope.authorityType}/${record.scope.authorityId} is quarantined: ${record.reason}`,
    );
  }
}

/**
 * Maps a typed replay failure to its quarantine reason. Only failures
 * replay itself classifies arrive here; storage/recovery callers pass
 * their reason explicitly (their error types carry coarser codes).
 */
const FAILURE_CLASSIFICATION = {
  'invalid-payload': 'invalid-payload',
  'missing-required-input': 'missing-provenance',
  'missing-transition': 'unsupported-schema-version',
  'unknown-event-type': 'unsupported-event-type',
  'unsupported-schema-version': 'unsupported-schema-version',
  'upcast-failed': 'upcast-failed',
} as const satisfies Record<
  UnsupportedReplayHistoryError['code'],
  ReplayQuarantineReason
>;

export function classifyReplayFailure(
  error: UnsupportedReplayHistoryError,
): ReplayQuarantineReason {
  return FAILURE_CLASSIFICATION[error.code];
}

// JSON-array encoding: unambiguous for ANY authorityType/authorityId
// content (user-influenced ids cannot craft a colliding key).
const scopeKey = (scope: IReplayAuthorityScope): string =>
  JSON.stringify([scope.authorityType, scope.authorityId]);

/** In-memory per-scope quarantine ledger. */
export class ReplayQuarantineRegistry {
  private readonly records = new Map<string, IReplayQuarantineRecord>();
  private readonly releases: IReplayQuarantineRelease[] = [];

  public quarantine(record: IReplayQuarantineRecord): IReplayQuarantineRecord {
    const key = scopeKey(record.scope);
    const existing = this.records.get(key);
    // First quarantine wins: the original evidence is the diagnosis.
    if (existing) return existing;
    const frozen = Object.freeze({
      scope: Object.freeze({ ...record.scope }),
      reason: record.reason,
      evidence: Object.freeze([...record.evidence]),
      message: record.message,
    });
    this.records.set(key, frozen);
    return frozen;
  }

  public recordFor(
    scope: IReplayAuthorityScope,
  ): IReplayQuarantineRecord | undefined {
    return this.records.get(scopeKey(scope));
  }

  public isQuarantined(scope: IReplayAuthorityScope): boolean {
    return this.records.has(scopeKey(scope));
  }

  /**
   * The command/publication gate: a quarantined scope fails typed; a
   * healthy scope passes untouched. Isolation is per scope key - no
   * global flag exists to trip.
   */
  public assertScopeOperational(scope: IReplayAuthorityScope): void {
    const record = this.records.get(scopeKey(scope));
    if (record) throw new ReplayScopeQuarantinedError(record);
  }

  /** Explicit release recording the recovery action taken. */
  public release(scope: IReplayAuthorityScope, recoveryAction: string): void {
    const key = scopeKey(scope);
    if (!this.records.has(key)) return;
    this.records.delete(key);
    this.releases.push(
      Object.freeze({ scope: Object.freeze({ ...scope }), recoveryAction }),
    );
  }

  public releaseHistory(): readonly IReplayQuarantineRelease[] {
    return Object.freeze([...this.releases]);
  }
}
