/**
 * Public shape of the campaign conversion proof. It names tables, campaign
 * ids, counts and hashes only: no bodies, owners, credentials or commands.
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import type Database from 'better-sqlite3';

import type { IConvertedCampaign } from '../campaign/convertCampaignRules';

export enum CampaignConversionIssueCode {
  /** `integrity_check` is not `ok` on either handle. */
  Integrity = 'integrity',
  UserVersion = 'user-version',
  SchemaRemoved = 'schema-removed',
  SchemaChanged = 'schema-changed',
  /** A schema object the conversion path does not create. */
  SchemaUnexpected = 'schema-unexpected',
  TableRemoved = 'table-removed',
  /** A table outside the conversion's write set changed in any way. */
  TableChanged = 'table-changed',
  RowRemoved = 'row-removed',
  RowChanged = 'row-changed',
  /** A row added to a permitted table that no conversion step explains. */
  RowUnexpected = 'row-unexpected',
  ForeignKey = 'foreign-key',
  /** The converter result disagrees with the unconverted snapshot. */
  CampaignReport = 'campaign-report',
  CampaignMismatch = 'campaign-mismatch',
  DecisionMismatch = 'decision-mismatch',
  ReceiptMismatch = 'receipt-mismatch',
  JournalMismatch = 'journal-mismatch',
}

export interface ICampaignConversionIssue {
  readonly code: CampaignConversionIssueCode;
  /** Table or schema object name. */
  readonly table: string;
  readonly campaignId?: string;
}

export interface ICampaignConversionInput {
  /** Independently restored, unconverted snapshot of the same backup. */
  readonly before: Database.Database;
  /** The staged database after `prepareCampaignCutover().convert()`. */
  readonly after: Database.Database;
  /** The converter's own result for that `convert()` call. */
  readonly campaigns: readonly IConvertedCampaign[];
}

export interface ICampaignConversionCounts {
  readonly campaigns: number;
  readonly replicas: number;
  readonly envelopeMigrations: number;
  readonly pinned: number;
  readonly decisionsAdded: number;
  readonly receiptsAdded: number;
  readonly journalEventsAdded: number;
  readonly rowsAdded: number;
  readonly rowsChanged: number;
}

export interface ICampaignConversionDatabaseHashes {
  readonly contentHash: string;
  readonly schemaHash: string;
}

export interface ICampaignConversionProof {
  readonly clean: boolean;
  readonly issues: readonly ICampaignConversionIssue[];
  /** sha256 over both inventories, the converter result, counts and issues. */
  readonly proofHash: string;
  /** sha256 of the converter result as compared (ids, schemas, statuses, source hashes). */
  readonly campaignsHash: string;
  readonly counts: ICampaignConversionCounts;
  readonly before: ICampaignConversionDatabaseHashes;
  readonly after: ICampaignConversionDatabaseHashes;
  readonly tables: {
    readonly unchanged: number;
    /** Sorted names of tables whose content differs. */
    readonly changed: readonly string[];
    /** Sorted names of tables created by the conversion path. */
    readonly added: readonly string[];
  };
}
