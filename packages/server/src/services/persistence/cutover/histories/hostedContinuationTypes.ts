/**
 * Report types for the read-only proof that active hosted matches on a
 * copy can continue. A check carries a match id and a fixed refusal code,
 * never an event, opening, seed, unit construction or owner message.
 *
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 * @spec openspec/specs/game-session-management/spec.md
 */
import type Database from 'better-sqlite3';

import type { ISqliteHistoryReport } from './sqliteHistoryTypes';

export const HOSTED_CONTINUATION_REPORT_FORMAT =
  'mekstation.hosted-continuations.v1';

/**
 * Explicit handles on isolated copies with current migrations. The match
 * store is required. The campaign store holds the match streams' branch
 * heads and the assigned unit copies, so without it no active match can
 * be proved and each is refused.
 */
export interface IHostedContinuationHandles {
  readonly campaign?: Database.Database;
  readonly matches: Database.Database;
}

/** Why an active hosted match cannot be continued from the copy. */
export enum HostedContinuationRefusal {
  /** No campaign handle: heads, rewinds and assigned copies are unreadable. */
  CampaignStoreMissing = 'campaign-store-missing',
  /** `inspectSqliteHistories` found a blocking issue in this history. */
  HistoryBlocked = 'history-blocked',
  /**
   * Superseded rows on the live path, a rewind the inspection did not prove,
   * or a live receipt past a rewound head.
   */
  RewindUnresolved = 'rewind-unresolved',
  /** The opening records no continuation rules. */
  ProvenanceMissing = 'provenance-missing',
  /** The engine fold ends the game, so there is nothing to continue. */
  NotSuspended = 'not-suspended',
  /** A listed built-in's assigned copy is missing, changed or malformed. */
  AssignedConstructionRefused = 'assigned-construction-refused',
  /** A unit resolves from neither the catalog nor a recorded construction. */
  UnitUnresolved = 'unit-unresolved',
  /** The recovery owner refused the session (settings, units, opening). */
  RecoveryRefused = 'recovery-refused',
  /** Recovery drew a die: continuation dice would not be private. */
  RecoveryRolled = 'recovery-rolled',
  /** Prefix of `journal-authority:<rollback reader refusal reason>`. */
  JournalAuthority = 'journal-authority',
  /** A started marker names another stream or a receipt the log lacks. */
  JournalMarkerMismatch = 'journal-marker-mismatch',
}

export interface IHostedContinuationCheck {
  readonly matchId: string;
  readonly verified: boolean;
  /** A `HostedContinuationRefusal`, with the owner's reason code after a colon. */
  readonly reason?: string;
}

export interface IHostedContinuationReport {
  /** Every active hosted match verified. Vacuously true with none active. */
  readonly clean: boolean;
  /** One per `active` match row, sorted by match id. */
  readonly checks: readonly IHostedContinuationCheck[];
  /**
   * sha256 of the canonical JSON of the format, the checks, `clean` and the
   * history inspection's `reportHash` for the same snapshot.
   */
  readonly proofHash: string;
}

/** One inspection of the copies and the continuation proof built on it. */
export interface IHostedHistoryProof {
  /** Exactly what `inspectSqliteHistories` returns for the same handles. */
  readonly inspection: ISqliteHistoryReport;
  /** Exactly what `verifyHostedContinuations` returns for the same handles. */
  readonly continuations: IHostedContinuationReport;
}
