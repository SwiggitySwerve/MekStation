/**
 * Report shapes for the copied shared-campaign access proof. Issues carry
 * a fixed code, the store and table, and a sha256 of the row key, never a
 * row value, id, key, credential or timestamp.
 *
 * @spec openspec/planning/CAMPAIGN-HOUSE-RULES.md (Phase 5)
 * @spec openspec/specs/campaign-authority/spec.md
 */
import type Database from 'better-sqlite3';

import { SqliteLinkStore } from '../links/sqliteLinkTypes';

export const COPIED_ACCESS_REPORT_FORMAT = 'mekstation.copied-access.v1';

export enum AccessIssueCode {
  /** A grant, membership or seat-generation guard is absent from the copy. */
  AccessGuardMissing = 'access-guard-missing',
  /** The name survived, but the guard no longer matches the owner's schema. */
  AccessGuardChanged = 'access-guard-changed',
  /** `SQLiteCampaignGrantStore` refuses the stored grant row. */
  GrantUnreadable = 'grant-unreadable',
  /** The grant names a campaign the copy does not hold. */
  GrantCampaignMissing = 'grant-campaign-missing',
  /** The grant's campaign is not a readable source on this host. */
  GrantCampaignNotSource = 'grant-campaign-not-source',
  /** A seat names a campaign the copy does not hold. */
  ParticipantCampaignMissing = 'participant-campaign-missing',
  /** A seat's binding or revocation time is unreadable or out of order. */
  ParticipantTimesInvalid = 'participant-times-invalid',
  /** More than one active GM seat in one session. */
  SessionGmDuplicate = 'session-gm-duplicate',
  /** More active tactical seats than the program admits. */
  SessionSeatsOverLimit = 'session-seats-over-limit',
  /** Campaigns exist but the durable host identity does not. */
  HostInstanceMissing = 'host-instance-missing',
  /** `hydrateCampaignRecord` refuses the stored authority. */
  CampaignAuthorityUnreadable = 'campaign-authority-unreadable',
  /** A source campaign is stored under another host's identity. */
  SourceInstanceMismatch = 'source-instance-mismatch',
  /** A replica names this host as its own source. */
  ReplicaSelfSourced = 'replica-self-sourced',
  /** A delivery cursor names no stored grant. */
  CursorGrantMissing = 'cursor-grant-missing',
  /** A delivery cursor's campaign or participant differs from its grant. */
  CursorGrantMismatch = 'cursor-grant-mismatch',
  /** A seat credential's current generation has no matching operation. */
  SeatGenerationUnrecorded = 'seat-generation-unrecorded',
  /** An operation records a later generation than the seat holds. */
  SeatGenerationRegressed = 'seat-generation-regressed',
  /** Two seats hold one public key, so they derive one player id. */
  SeatKeyShared = 'seat-key-shared',
  /** A seat's session is hosted for a different campaign. */
  SessionCampaignMismatch = 'session-campaign-mismatch',
  /** The session's host is not its active GM seat. */
  HostGmMismatch = 'host-gm-mismatch',
}

export interface IAccessIssue {
  readonly code: AccessIssueCode;
  readonly store: SqliteLinkStore;
  readonly table: string;
  /** sha256 of the row's canonical key tuple, or of the table name. */
  readonly ref: string;
}

export interface ICopiedAccessCounts {
  readonly campaigns: { readonly source: number; readonly replica: number };
  readonly grants: {
    readonly total: number;
    readonly active: number;
    readonly revoked: number;
    /** Unrevoked and expired at `asOf`; null when no `asOf` was given. */
    readonly expired: number | null;
  };
  readonly participants: {
    readonly total: number;
    readonly active: number;
    readonly revoked: number;
    readonly activeGms: number;
  };
  readonly cursors: number;
  readonly seats: {
    readonly provisioned: number;
    readonly active: number;
    readonly revoked: number;
    readonly operations: number;
  };
  /** Null when no match handle was given. */
  readonly sessions: {
    readonly hosted: number;
    readonly withoutMatch: number;
  } | null;
}

export interface ICopiedAccessHandles {
  /** Campaign database (`SQLiteService`) on an isolated copy. */
  readonly campaign: Database.Database;
  /** Match database (`DurableMatchStore`) on an isolated copy. */
  readonly matches?: Database.Database;
  /** ISO time for the expired-grant count. The verifier reads no clock. */
  readonly asOf?: string;
}

export interface ICopiedAccessReport {
  readonly format: typeof COPIED_ACCESS_REPORT_FORMAT;
  readonly clean: boolean;
  readonly issues: readonly IAccessIssue[];
  readonly counts: ICopiedAccessCounts;
  /** Access tables the copy does not have, sorted. */
  readonly absentTables: readonly string[];
  readonly proofHash: string;
}
