/**
 * Contracts for the semantic browser inventory (Phase 5).
 *
 * The inventory reads a verified browser snapshot and says what each
 * captured record is, which campaign it belongs to, what it references and
 * whether this build's owners can read it. It never copies a record body:
 * every item points back at the exact captured value through its location,
 * key and proof, so the snapshot stays the only copy of the raw bytes.
 *
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 * @spec openspec/specs/campaign-persistence/spec.md
 */

import type { IBrowserRefusal } from './browserStoreTypes';

export const BROWSER_INVENTORY_FORMAT = 'mekstation-browser-inventory';
export const BROWSER_INVENTORY_FORMAT_VERSION = 1;

export enum BrowserInventoryKind {
  CustomUnitDesign = 'custom-unit-design',
  UnitMetadata = 'unit-metadata',
  Formula = 'formula',
  VaultPilot = 'vault-pilot',
  CampaignUnitInstance = 'campaign-unit-instance',
  CampaignPilotInstance = 'campaign-pilot-instance',
  QuarantineSet = 'quarantine-set',
  QuarantineRecord = 'quarantine-record',
  Match = 'match',
  MatchEvent = 'match-event',
  OutcomePublication = 'outcome-publication',
  ActiveCampaignCopy = 'active-campaign-copy',
  CampaignRecord = 'campaign-record',
  CampaignMissions = 'campaign-missions',
  CampaignForces = 'campaign-forces',
  LifecycleSlot = 'lifecycle-slot',
  PendingWrite = 'pending-write',
  PendingOutcome = 'pending-outcome',
  ProcessedOutcome = 'processed-outcome',
  Roster = 'roster',
  RosterPilot = 'roster-pilot',
  RosterUnit = 'roster-unit',
  Awards = 'awards',
  UnitDraft = 'unit-draft',
  EditorTabs = 'editor-tabs',
  QuickGame = 'quick-game',
  Unrecognized = 'unrecognized',
}

/** Worst first; an item takes the status of its worst issue. */
export enum BrowserInventoryStatus {
  Invalid = 'invalid',
  Ambiguous = 'ambiguous',
  Unsupported = 'unsupported',
  Unresolved = 'unresolved',
  Verified = 'verified',
}

export enum BrowserInventoryIssueCode {
  /** Not JSON, not an object, or an IndexedDB value the codec cannot decode. */
  Unreadable = 'unreadable',
  /** A required field is missing or has the wrong type. */
  MissingField = 'missing_field',
  /** The record's own id disagrees with the key it is stored under. */
  IdKeyMismatch = 'id_key_mismatch',
  /** A nested envelope fails its owner's validator. */
  InvalidNestedEnvelope = 'invalid_nested_envelope',
  /** Declared version is newer than this build's owner writes. */
  UnsupportedVersion = 'unsupported_version',
  /** Declared version is older; the owner's migration would rewrite it. */
  RequiresMigration = 'requires_migration',
  /** No live reader or writer in this build owns the record. */
  NoLiveOwner = 'no_live_owner',
  /** The key matches no owner in this build. */
  UnrecognizedKey = 'unrecognized_key',
  /** A reference provably names nothing in the snapshot. */
  DanglingReference = 'dangling_reference',
  /** The owner's migration would discard content that is present. */
  ContentDroppedByMigration = 'content_dropped_by_migration',
  /** The same match is both pending and processed for one campaign. */
  OutcomeBothPendingAndProcessed = 'outcome_both_pending_and_processed',
  /** Two local copies of one campaign hold different content. */
  DivergentCampaignCopies = 'divergent_campaign_copies',
  /** The lifecycle owner reads a different value than the stored key. */
  LifecycleSlotSupersedes = 'lifecycle_slot_supersedes',
  /** A kept slot the lifecycle owner no longer reads. */
  LifecycleSlotIgnored = 'lifecycle_slot_ignored',
  /** An outdated tab wrote over a slot-protected key. */
  OutdatedTabWrite = 'outdated_tab_write',
}

export enum BrowserInventoryLinkKind {
  Campaign = 'campaign',
  CustomDesign = 'custom-design',
  CanonicalUnit = 'canonical-unit',
  Match = 'match',
  MatchEvent = 'match-event',
  RosterPilot = 'roster-pilot',
  StorageKey = 'storage-key',
}

/**
 * - `resolved`: the target is in this snapshot.
 * - `dangling`: the target provably should be in this snapshot and is not.
 * - `external`: the target may live elsewhere (server, catalog); the
 *   offline coordinator must resolve it, e.g. against SQLite.
 */
export type BrowserInventoryLinkState = 'resolved' | 'dangling' | 'external';

export interface IBrowserInventoryLink {
  readonly kind: BrowserInventoryLinkKind;
  readonly id: string;
  /** Pinned design version, for a custom-design link. */
  readonly version?: number;
  readonly state: BrowserInventoryLinkState;
}

export interface IBrowserInventoryIssue {
  readonly code: BrowserInventoryIssueCode;
  /** Field names and counts only; never a stored value. */
  readonly detail: string;
}

/** Where the exact captured value lives in the snapshot. */
export interface IBrowserInventorySource {
  /** `localStorage` or `<database>/<store>`. */
  readonly location: string;
  /** The localStorage key, or the codec-encoded IndexedDB key. */
  readonly key: string;
  /** The captured value's proof (SHA-256 of the captured string). */
  readonly proof: string;
  /** JSON path inside the value, for an item nested in a record. */
  readonly path: string;
}

export interface IBrowserInventoryVersions {
  readonly database: number | null;
  /** Zustand persist envelope `version`. */
  readonly envelope: number | null;
  /** Declared `schemaVersion` of the value, when it has one. */
  readonly schema: number | null;
}

/** A server table the offline coordinator joins the item against. */
export enum BrowserInventoryJoinFamily {
  CustomUnit = 'custom-unit',
  Campaign = 'campaign',
  Pilot = 'pilot',
  Match = 'match',
}

export interface IBrowserInventoryJoinKey {
  readonly family: BrowserInventoryJoinFamily;
  readonly id: string;
}

export interface IBrowserInventoryItem {
  readonly kind: BrowserInventoryKind;
  readonly status: BrowserInventoryStatus;
  readonly source: IBrowserInventorySource;
  /** The record's own id (unit, campaign, pilot, match, event, ...). */
  readonly id: string | null;
  readonly campaignId: string | null;
  readonly versions: IBrowserInventoryVersions;
  /** Ids that may collide with server rows of the same family. */
  readonly joinKey: IBrowserInventoryJoinKey | null;
  /** Custom designs only: see `computeDesignContentHash`. */
  readonly designContentHash: string | null;
  /** No server copy is written by this record's owner. */
  readonly localOnly: boolean;
  readonly links: readonly IBrowserInventoryLink[];
  readonly issues: readonly IBrowserInventoryIssue[];
}

export interface IBrowserInventoryDatabase {
  readonly name: string;
  readonly present: boolean;
  readonly version: number | null;
}

export interface IBrowserInventoryCampaign {
  readonly campaignId: string;
  /** Indexes into `items` of every item linked to this campaign. */
  readonly items: readonly number[];
}

export interface IBrowserInventoryCount {
  readonly kind: BrowserInventoryKind;
  readonly status: BrowserInventoryStatus;
  readonly count: number;
}

export interface IBrowserInventory {
  readonly format: typeof BROWSER_INVENTORY_FORMAT;
  readonly formatVersion: typeof BROWSER_INVENTORY_FORMAT_VERSION;
  readonly snapshotProof: string;
  readonly databases: readonly IBrowserInventoryDatabase[];
  /** Every captured record is the source of at least one item. */
  readonly items: readonly IBrowserInventoryItem[];
  readonly campaigns: readonly IBrowserInventoryCampaign[];
  readonly counts: readonly IBrowserInventoryCount[];
  /** True only when every item is `verified`. */
  readonly complete: boolean;
}

export type BrowserInventoryResult =
  | { readonly ok: true; readonly inventory: IBrowserInventory }
  | { readonly ok: false; readonly refusals: readonly IBrowserRefusal[] };
