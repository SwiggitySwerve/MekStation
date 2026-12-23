/**
 * Report types for the read-only semantic link inventory of the campaign
 * and match SQLite stores. Every identifier is an id the stores already
 * use as a key. Content travels only as SHA-256 digests: no payload, save,
 * receipt, damage state, credential or key body is ever copied here.
 *
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import type Database from 'better-sqlite3';

export const SQLITE_LINK_INVENTORY_FORMAT = 'mekstation.sqlite-links.v1';

export enum SqliteLinkStore {
  Campaign = 'campaign',
  Matches = 'matches',
}

/** Explicit handles on isolated copies. Either may be absent. */
export interface ISqliteLinkHandles {
  readonly campaign?: Database.Database;
  readonly matches?: Database.Database;
}

/**
 * One row, addressed exactly as `inventorySqliteDatabase` addresses it:
 * `key` is the `encodeSqliteTuple` of the primary key (or rowid) and is a
 * line of that table's `inventory/<label>.keys.json`; `rowHash` is the
 * sha256 of the encoded visible cells, the per-row digest the owner sorts
 * into the table's `contentHash`.
 */
export interface ISqliteRecordRef {
  readonly store: SqliteLinkStore;
  readonly table: string;
  readonly key: string;
  readonly rowHash: string;
}

/** A table this inventory read in full. Compare with the raw inventory. */
export interface ISqliteLinkTableDigest {
  readonly store: SqliteLinkStore;
  readonly table: string;
  readonly rowCount: number;
  readonly contentHash: string;
}

export enum SqliteLinkKind {
  RowToCampaign = 'row-to-campaign',
  RosterUnitToConstruction = 'roster-unit-to-construction',
  RosterUnitToDesign = 'roster-unit-to-design',
  RosterUnitToPilot = 'roster-unit-to-roster-pilot',
  RosterPilotToVaultPilot = 'roster-pilot-to-vault-pilot',
  CombatStateToRosterUnit = 'combat-state-to-roster-unit',
  ForceToRosterUnit = 'force-to-roster-unit',
  ConstructionToDesignVersion = 'construction-to-design-version',
  InstanceToDesignVersion = 'instance-to-design-version',
  InstanceToPilotInstance = 'instance-to-pilot-instance',
  PilotInstanceToVaultPilot = 'pilot-instance-to-vault-pilot',
  ForceAssignmentToRosterUnit = 'force-assignment-to-roster-unit',
  CampaignBattleToMatch = 'campaign-battle-to-match',
  RosterMissionToEncounter = 'roster-mission-to-encounter',
  SoloBattleToEncounter = 'solo-battle-to-encounter',
  ReceiptToSoloBattle = 'receipt-to-solo-battle',
  EncounterSourceToMission = 'encounter-source-to-mission',
  EncounterToMatch = 'encounter-to-match',
  InboxToOutbox = 'inbox-to-outbox',
  SessionToCampaignSession = 'session-to-campaign-session',
  ForceClaimToForce = 'force-claim-to-force',
  ForceClaimToCreation = 'force-claim-to-creation',
  ForceClaimToMission = 'force-claim-to-mission',
  MatchToCampaign = 'match-to-campaign',
  MatchToCampaignSession = 'match-to-campaign-session',
  MatchToMission = 'match-to-mission',
  MatchToEncounter = 'match-to-encounter',
  PilotMissionToMatch = 'pilot-mission-to-match',
  OpeningToEncounter = 'opening-to-encounter',
  HostedLinkToEncounter = 'hosted-link-to-encounter',
  HostedLinkToMatch = 'hosted-link-to-match',
  HostedLinkToCampaignSession = 'hosted-link-to-campaign-session',
  HostedLinkToMission = 'hosted-link-to-mission',
  RuleReviewToParticipant = 'rule-review-to-participant',
}

export enum SqliteLinkStatus {
  Resolved = 'resolved',
  /** A required target is missing. */
  Dangling = 'dangling',
  /** The id names more than one candidate record. */
  Ambiguous = 'ambiguous',
  /** An optional target is missing, for example a pruned design. */
  Absent = 'absent',
  /** The target store was not supplied. */
  Unchecked = 'unchecked',
}

/** An id-only reference from one record to the records it names. */
export interface ISqliteLink {
  readonly kind: SqliteLinkKind;
  readonly from: ISqliteRecordRef;
  /** Where the id sits, for example `payload.body.forces[f1].unitIds`. */
  readonly field: string;
  readonly targetId: string;
  readonly targets: readonly ISqliteRecordRef[];
  readonly required: boolean;
  readonly status: SqliteLinkStatus;
}

export enum SqliteLinkSeverity {
  Conflict = 'conflict',
  Dangling = 'dangling',
  Ambiguous = 'ambiguous',
  Unsupported = 'unsupported',
}

export enum SqliteLinkFindingCode {
  DanglingReference = 'dangling-reference',
  AmbiguousReference = 'ambiguous-reference',
  IdentityMismatch = 'identity-mismatch',
  DuplicateIdentity = 'duplicate-identity',
  DesignVersionGap = 'design-version-gap',
  ConstructionUnverified = 'construction-unverified',
  ConstructionDiffersFromLibrary = 'construction-differs-from-library',
  AssignmentNotReciprocal = 'assignment-not-reciprocal',
  PilotAssignedTwice = 'pilot-assigned-twice',
  OutcomePendingAndProcessed = 'outcome-pending-and-processed',
  ReceiptDisagreesWithCampaign = 'receipt-disagrees-with-campaign',
  ReceiptDigestMismatch = 'receipt-digest-mismatch',
  OutcomeVersionConflict = 'outcome-version-conflict',
  BattleClaimedByCampaigns = 'battle-claimed-by-campaigns',
  UnparseableRecord = 'unparseable-record',
  UnsupportedSchemaVersion = 'unsupported-schema-version',
  UnsupportedValue = 'unsupported-value',
  /** A stored link digest does not cover the record or the match request. */
  LinkDigestMismatch = 'link-digest-mismatch',
  /** An encounter is complete while the match it names is not. */
  TerminalStateConflict = 'terminal-state-conflict',
  /**
   * A rule decision, rule receipt or encounter opening whose rules its
   * owner's read refuses.
   */
  RuleRecordInconsistent = 'rule-record-inconsistent',
}

/** `detail` names ids and fields only, never record content. */
export interface ISqliteLinkFinding {
  readonly code: SqliteLinkFindingCode;
  readonly severity: SqliteLinkSeverity;
  readonly refs: readonly ISqliteRecordRef[];
  readonly detail: string;
}

export interface IDesignVersionIdentity {
  readonly version: number;
  readonly ref: ISqliteRecordRef;
  /** sha256 of the stored `unit_versions.data` text. */
  readonly dataSha256: string;
}

export interface IDesignIdentity {
  readonly designId: string;
  readonly ref: ISqliteRecordRef;
  readonly currentVersion: number;
  readonly versions: readonly IDesignVersionIdentity[];
}

export enum ConstructionLibraryState {
  /** The library revision rebuilds the frozen bytes exactly. */
  SameBytes = 'same-bytes',
  Differs = 'differs',
  /** The pinned revision is no longer in the library. Allowed. */
  RevisionAbsent = 'revision-absent',
  /** Canonical designs come from the catalog, outside SQLite. */
  CatalogNotChecked = 'catalog-not-checked',
}

export interface IConstructionIdentity {
  readonly campaignId: string;
  readonly unitId: string;
  readonly unitRef: string;
  readonly unitSource: string;
  readonly sourceVersion: number | null;
  readonly ref: ISqliteRecordRef;
  readonly assignmentRef: ISqliteRecordRef | null;
  /** The owner's stored digest over identity, version and bytes. */
  readonly digest: string;
  /** True only when the owner's verified read accepts the pair. */
  readonly verified: boolean;
  readonly dataSha256: string;
  readonly library: ConstructionLibraryState;
}

export interface ICampaignRosterUnitIdentity {
  readonly unitId: string;
  readonly unitRef: string | null;
  readonly unitSource: string | null;
  readonly sourceVersion: number | null;
  readonly pilotId: string | null;
  /** sha256 of the canonical JSON of this unit's combat state, if any. */
  readonly combatStateSha256: string | null;
}

export interface ICampaignIdentity {
  readonly campaignId: string;
  readonly ref: ISqliteRecordRef;
  /** The write counter (`campaigns.version`), kept apart from the schema. */
  readonly writeVersion: number;
  readonly schemaVersion: number | null;
  readonly needsMigration: boolean;
  readonly payloadSha256: string;
  readonly parsed: boolean;
  readonly roster: readonly ICampaignRosterUnitIdentity[];
  readonly rosterPilotIds: readonly string[];
  readonly forceIds: readonly string[];
  readonly missionIds: readonly string[];
  readonly pendingOutcomeMatchIds: readonly string[];
  readonly processedBattleIds: readonly string[];
  readonly coopSession: {
    readonly mode: string | null;
    readonly matchId: string | null;
    readonly hostMatchId: string | null;
  } | null;
}

export interface IUnitInstanceIdentity {
  readonly instanceId: string;
  readonly campaignId: string;
  readonly ref: ISqliteRecordRef;
  readonly designId: string;
  readonly designVersion: number;
  readonly assignedPilotInstanceId: string | null;
  readonly forceId: string | null;
  /** sha256 of the stored `damage_state` text. */
  readonly damageStateSha256: string;
}

export interface IPilotInstanceIdentity {
  readonly pilotInstanceId: string;
  readonly campaignId: string;
  readonly ref: ISqliteRecordRef;
  readonly vaultPilotId: string | null;
  readonly assignedUnitInstanceId: string | null;
}

/** How an encounter row stands toward a launch record that names it. */
export enum EncounterLinkState {
  /** The encounter names this match and is launched or completed. */
  Current = 'current',
  /** The encounter now names another session or none. */
  Superseded = 'superseded',
  /** The encounter row is gone, as after deleting a completed encounter. */
  EncounterAbsent = 'encounter-absent',
}

/** An ordinary launch receipt (`encounter_battle_openings`). */
export interface IEncounterOpeningRecord {
  readonly ref: ISqliteRecordRef;
  readonly encounterId: string;
  readonly campaignId: string;
  /** True when the stored digest is the hash of the stored opening. */
  readonly digestVerified: boolean;
  /**
   * The stored digest, the canonical SHA-256 of the opening event
   * (`hashState`), only when the receipt owner accepts the whole opening:
   * digest, identity, recorded rules and campaign binding. Otherwise null.
   */
  readonly openingDigest: string | null;
  readonly encounterState: EncounterLinkState;
  /** Only a current encounter can attest to this launch's terminal status. */
  readonly encounterCompleted: boolean | null;
}

/** A hosted co-op link (`hosted_encounter_links`). */
export interface IHostedEncounterLinkRecord {
  readonly ref: ISqliteRecordRef;
  readonly encounterId: string;
  readonly campaignId: string;
  readonly sessionId: string;
  readonly missionId: string;
  /**
   * True when the stored digest binds the link to the hosted match's own
   * request fingerprint; null when the match was not read or was pruned.
   */
  readonly digestVerified: boolean | null;
  readonly encounterState: EncounterLinkState;
  readonly encounterCompleted: boolean | null;
}

/** Everything any record says about one match or battle id. */
export interface IBattleIdentity {
  readonly matchId: string;
  readonly hostedMatch: ISqliteRecordRef | null;
  readonly hostedStatus: string | null;
  readonly hostedCampaignId: string | null;
  readonly hostedSessionId: string | null;
  readonly outbox: {
    readonly ref: ISqliteRecordRef;
    readonly outcomeId: string;
    readonly outcomeVersion: number;
    readonly published: boolean;
    readonly outcomeSha256: string;
  } | null;
  readonly inbox: readonly {
    readonly ref: ISqliteRecordRef;
    readonly campaignId: string;
    readonly outcomeVersion: number;
  }[];
  readonly matchLog: ISqliteRecordRef | null;
  readonly soloBattle: {
    readonly ref: ISqliteRecordRef;
    readonly campaignId: string;
    readonly encounterId: string;
    readonly saveDigest: string | null;
  } | null;
  readonly receipt: ISqliteRecordRef | null;
  readonly encounterOpening: IEncounterOpeningRecord | null;
  readonly hostedEncounterLink: IHostedEncounterLinkRecord | null;
  readonly pendingIn: readonly string[];
  readonly processedIn: readonly string[];
  readonly manifestIn: readonly string[];
  readonly encounterIds: readonly string[];
  /** Every campaign that claims this battle, sorted. */
  readonly campaignIds: readonly string[];
}

export interface ISqliteLinkInventory {
  readonly format: typeof SQLITE_LINK_INVENTORY_FORMAT;
  readonly stores: readonly SqliteLinkStore[];
  readonly tables: readonly ISqliteLinkTableDigest[];
  /** Known tables this build reads that the store does not have. */
  readonly absentTables: readonly { store: SqliteLinkStore; table: string }[];
  readonly designs: readonly IDesignIdentity[];
  readonly constructions: readonly IConstructionIdentity[];
  readonly campaigns: readonly ICampaignIdentity[];
  readonly unitInstances: readonly IUnitInstanceIdentity[];
  readonly pilotInstances: readonly IPilotInstanceIdentity[];
  readonly battles: readonly IBattleIdentity[];
  readonly links: readonly ISqliteLink[];
  readonly findings: readonly ISqliteLinkFinding[];
  readonly counts: {
    readonly links: Readonly<Record<SqliteLinkStatus, number>>;
    readonly findings: Readonly<Record<SqliteLinkSeverity, number>>;
  };
  /** sha256 of the canonical JSON of every field above. */
  readonly inventoryHash: string;
}
