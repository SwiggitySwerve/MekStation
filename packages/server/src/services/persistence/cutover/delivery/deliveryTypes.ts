/**
 * Report types for the read-only delivery verification over offline copies
 * (Phase 5). Every field is an id, a code, a count, a field name or a
 * SHA-256 digest. No event body, outcome, private payload, principal,
 * grant token or credential is copied: SQLite rows are named by the copy
 * owner's `{ store, table, key, rowHash }`, browser records by their
 * snapshot location, key, path and proof.
 *
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 * @spec openspec/specs/campaign-replication/spec.md
 */
import type Database from 'better-sqlite3';

import type { IBrowserStoreSnapshot } from '@/services/persistence/cutover/browser';

import type { ISqliteLinkTableDigest, ISqliteRecordRef } from '../links';
import type { IBrowserRecordRef } from '../reconcile';

export const COPIED_DELIVERY_FORMAT = 'mekstation.copied-delivery.v1';

export interface ICopiedDeliveryInput {
  /** Campaign store copy (`SQLiteService`). Read only. */
  readonly campaign?: Database.Database;
  /** Match store copy (`DurableMatchStore`). Read only. */
  readonly matches?: Database.Database;
  /** A captured browser snapshot; its proofs are verified again here. */
  readonly snapshot?: IBrowserStoreSnapshot;
}

export enum DeliveryIssueSeverity {
  /** Continuing would lose or re-apply a delivery. */
  Blocking = 'blocking',
  /** Listed for a decision; does not make the report unclean. */
  Review = 'review',
}

export enum DeliveryIssueCode {
  // Hosted publication outbox and command receipts (match store).
  /** A live publication row whose event is not in the live log. */
  OutboxEventMissing = 'outbox-event-missing',
  /** A live publication row whose frame differs from the logged event. */
  OutboxEventMismatch = 'outbox-event-mismatch',
  /** A live publication row no receipt of its command covers. */
  OutboxReceiptMismatch = 'outbox-receipt-mismatch',
  /** A receipt whose range and event count disagree. */
  ReceiptRangeInvalid = 'receipt-range-invalid',
  /** Two live receipts claim one revision. */
  ReceiptOverlap = 'receipt-overlap',
  /** A receipt revision with no live event. */
  ReceiptEventsMissing = 'receipt-events-missing',
  /** A receipt revision with no publication row, in a match that has them. */
  ReceiptOutboxMissing = 'receipt-outbox-missing',
  // Terminal outcomes and the campaign inbox.
  /** Published to a journal campaign that holds no inbox receipt for it. */
  OutcomePublishedUnreceived = 'outcome-published-unreceived',
  /** Published to a campaign whose journal is not in the copy. */
  OutcomeDeliveryUnverifiable = 'outcome-delivery-unverifiable',
  /** An inbox receipt whose consequence batch the journal lacks. */
  InboxBatchMissing = 'inbox-batch-missing',
  /** An inbox receipt naming another stream, digest or range. */
  InboxBatchMismatch = 'inbox-batch-mismatch',
  // Delivery epochs and participant cursors.
  /** A cursor past the highest sequence its epoch assigned. */
  CursorAheadOfDelivery = 'cursor-ahead-of-delivery',
  /** A cursor naming an epoch the copy does not hold. */
  CursorEpochMissing = 'cursor-epoch-missing',
  /** A cursor naming another participant's or stream's epoch. */
  CursorEpochForeign = 'cursor-epoch-foreign',
  /** An epoch's delivery sequences are not 1..n. */
  MappingGap = 'delivery-mapping-gap',
  /** Mappings for an epoch the copy does not hold. */
  MappingOrphan = 'delivery-mapping-orphan',
  /** An epoch minted at a generation the stream never reached. */
  GenerationBehind = 'delivery-generation-behind',
  // Private records and audit links.
  /** A granted access-audit row naming no private record. */
  PrivateAuditDangling = 'private-audit-dangling',
  /** A private record whose command id resolves in no store. */
  PrivateRecordCommandUnresolved = 'private-record-command-unresolved',
  /** An accepted or published audit row whose command resolves nowhere. */
  AuditCommandUnresolved = 'audit-command-unresolved',
  /** An audit row whose stream or range differs from its journal batch. */
  AuditRangeMismatch = 'audit-range-mismatch',
  // Browser outcome publications.
  /** The snapshot fails its format or proofs; nothing browser is checked. */
  BrowserSnapshotRefused = 'browser-snapshot-refused',
  /** A pending publication whose match log is gone: never redelivered. */
  BrowserPublicationLogMissing = 'browser-publication-log-missing',
  /** Acknowledged, yet no ledger of its existing campaign holds the match. */
  BrowserPublicationUnapplied = 'browser-publication-acknowledged-unapplied',
  /** The publication's campaign is in no store. */
  BrowserPublicationCampaignAbsent = 'browser-publication-campaign-absent',
}

const REVIEW: ReadonlySet<DeliveryIssueCode> = new Set([
  DeliveryIssueCode.OutcomeDeliveryUnverifiable,
  DeliveryIssueCode.CursorEpochMissing,
  DeliveryIssueCode.PrivateRecordCommandUnresolved,
  DeliveryIssueCode.AuditCommandUnresolved,
  DeliveryIssueCode.BrowserPublicationCampaignAbsent,
]);

/** Severity is fixed per code. */
export function severityOf(code: DeliveryIssueCode): DeliveryIssueSeverity {
  return REVIEW.has(code)
    ? DeliveryIssueSeverity.Review
    : DeliveryIssueSeverity.Blocking;
}

export interface IDeliveryIssue {
  readonly code: DeliveryIssueCode;
  readonly severity: DeliveryIssueSeverity;
  /** The match, outcome, epoch or command id concerned, if any. */
  readonly id: string | null;
  readonly sqlite: readonly ISqliteRecordRef[];
  readonly browser: readonly IBrowserRecordRef[];
  /** Field names, sequences and counts only. */
  readonly detail: string;
}

export interface IHostedDeliveryCounts {
  readonly matches: number;
  readonly outboxPending: number;
  readonly outboxPublished: number;
  readonly outboxSuperseded: number;
  readonly receipts: number;
  readonly receiptsSuperseded: number;
  /** Matches with events but no publication rows or receipts at all. */
  readonly legacyMatches: number;
  readonly outcomesPending: number;
  readonly outcomesPublished: number;
  /** Received by the campaign, not yet marked published: retry is a no-op. */
  readonly outcomesReceivedAwaitingMark: number;
}

export interface ICopiedDeliveryCounts {
  readonly hosted: IHostedDeliveryCounts;
  readonly inbox: { readonly receipts: number };
  readonly delivery: {
    readonly epochs: number;
    readonly mappings: number;
    readonly cursors: number;
  };
  readonly privacy: {
    readonly records: number;
    readonly accessAudit: number;
    readonly actionAudit: number;
  };
  readonly browser: {
    readonly publicationsPending: number;
    readonly publicationsAcknowledged: number;
    /** Pending, but a ledger already applied it: redelivery deduplicates. */
    readonly pendingAlreadyApplied: number;
  };
  readonly issues: Readonly<Record<DeliveryIssueCode, number>>;
}

export interface ICopiedDeliveryVerification {
  readonly format: typeof COPIED_DELIVERY_FORMAT;
  /** True only without blocking issues. */
  readonly clean: boolean;
  /** Sorted by code, id and detail. */
  readonly issues: readonly IDeliveryIssue[];
  readonly counts: ICopiedDeliveryCounts;
  /** Digests of every SQLite table this verifier read in full. */
  readonly tables: readonly ISqliteLinkTableDigest[];
  /** `inventorySqliteLinks` hash for the same handles, when any. */
  readonly sqliteInventoryHash: string | null;
  readonly snapshotProof: string | null;
  /** sha256 of the canonical JSON of every field above. */
  readonly proofHash: string;
}
