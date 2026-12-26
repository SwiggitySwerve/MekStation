/**
 * The durable cutover marker a campaign carries while its authority moves
 * from the saved snapshot to the event journal. Types only: the
 * transitions live in the server's campaignAuthorityMigration.
 */

export type CampaignAuthorityMigrationState =
  | 'legacy'
  | 'shadowing'
  | 'journal'
  | 'blocked';

export interface IImportedCampaignBaseline {
  /** Server-store `version` of the snapshot at import time. */
  readonly sourceSnapshotRevision: number;
  /** Digest of the imported authoritative state (no fabricated history). */
  readonly sourceSnapshotDigest: string;
  /** The baseline event's campaign sequence (always 0). */
  readonly baselineSequence: number;
  /** The journal command that committed the baseline. */
  readonly baselineCommandId: string;
  readonly importedAt: string;
  /**
   * The GM decision that settled an ownership the durable claims left
   * ambiguous. Absent when the claims settled it on
   * their own - which is what lets a later reader tell a mapping that was
   * READ from the records apart from one a person DECIDED.
   */
  readonly ownershipRemapping?: {
    readonly decidedByParticipantId: string;
    readonly decidedAt: string;
  };
}

/**
 * The origin of a repaired journal. The marker and pilot credits survive
 * deleting its playable row. They let a second repair recognise experience
 * already paid without touching the damaged campaign.
 */
export interface ICampaignRepairOrigin {
  readonly campaignId: string;
  readonly version: number;
  /** Results inherited from the source, including pending ones in a backup. */
  readonly waiting?: readonly string[];
  /** Waiting results whose salvage is in the new journal's first snapshot. */
  readonly salvage?: readonly string[];
  /** Credit already paid above the starting roster, before the first recount. */
  readonly prepaid?: Readonly<Record<string, number>>;
  /** Inherited credit spent on training, even if a correction removes the award. */
  readonly spent?: Readonly<Record<string, number>>;
  /** Latest roster total after the inherited results counted, before new play. */
  readonly earned?: Readonly<Record<string, number>>;
}

/** Consecutive campaign points occupy [from, to) in the campaign tally
 * and start at lifetime in the shared pilot's earnings. */
export interface ICampaignXpPayment {
  readonly from: number;
  readonly to: number;
  readonly lifetime: number;
  /** Last XP reversal on the pilot stream when these points were earned. */
  readonly reversal?: number;
}

export interface ICampaignCutoverMarker {
  /** Credit protected by a purchase when a battle was corrected before
   * this campaign ever needed a repair. Only its own results can use it. */
  readonly correctedPilotSpending?: {
    readonly waiting: readonly string[];
    readonly spent: Readonly<Record<string, number>>;
  };
  readonly pilotXpPayments?: Readonly<
    Record<string, readonly ICampaignXpPayment[]>
  >;
  readonly repairOf?: ICampaignRepairOrigin;
  readonly campaignId: string;
  readonly state: CampaignAuthorityMigrationState;
  readonly projectorVersion: number;
  readonly schemaPipelineFingerprint: string;
  /** Null for a journal-native campaign created after cutover. */
  readonly importedBaseline: IImportedCampaignBaseline | null;
  readonly firstJournalAuthorityCommandId: string | null;
  /** Populated only in `blocked`; both evidence digests are preserved. */
  readonly blocked: {
    readonly reason: string;
    readonly journalDigest: string;
    readonly snapshotDigest: string;
  } | null;
}
