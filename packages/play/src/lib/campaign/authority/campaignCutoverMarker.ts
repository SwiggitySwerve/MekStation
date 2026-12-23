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
   * ambiguous (umbrella task 8.2). Absent when the claims settled it on
   * their own - which is what lets a later reader tell a mapping that was
   * READ from the records apart from one a person DECIDED.
   */
  readonly ownershipRemapping?: {
    readonly decidedByParticipantId: string;
    readonly decidedAt: string;
  };
}

export interface ICampaignCutoverMarker {
  readonly campaignId: string;
  readonly state: CampaignAuthorityMigrationState;
  readonly projectorVersion: number;
  readonly schemaPipelineFingerprint: string;
  /** Null for a journal-native campaign created after cutover (task 5.7). */
  readonly importedBaseline: IImportedCampaignBaseline | null;
  readonly firstJournalAuthorityCommandId: string | null;
  /** Populated only in `blocked`; both evidence digests are preserved. */
  readonly blocked: {
    readonly reason: string;
    readonly journalDigest: string;
    readonly snapshotDigest: string;
  } | null;
}
