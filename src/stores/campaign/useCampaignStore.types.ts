import type { StateCreator, StoreApi } from 'zustand';

import type { DayReport } from '@/lib/campaign/dayReportTypes';
import type { ICampaignCacheKey } from '@/lib/campaign/persistence/campaignCacheKey';
import type { IPendingWrite } from '@/lib/campaign/persistence/campaignPendingWrite';
import type { IStarmapTravelPreview } from '@/lib/starmap/starmapTravelTypes';
import type { IActivityLogEntry } from '@/types/campaign/ActivityLog';
import type { ICampaign, ICampaignOptions } from '@/types/campaign/Campaign';
import type { CampaignPreset } from '@/types/campaign/CampaignPreset';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { ICampaignAuthoritativeState } from '@/types/campaign/CampaignSync';
import type { CampaignType } from '@/types/campaign/CampaignType';
import type { ICoopSession } from '@/types/campaign/CoopSession';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';
import type { IGmTimeCascadeProjectedEffect } from '@/types/interventions';

import type { CampaignPendingOutcomeSource } from './campaignBattleOutcomeState';
import type { ICampaignSaveOptions } from './useCampaignPersistenceStore';
import type { ForcesStore } from './useForcesStore';
import type { MissionsStore } from './useMissionsStore';

export type MaybePromise<T> = T | Promise<T>;

export interface CampaignCommitResult {
  readonly committed: boolean;
  readonly reason?: string;
  /**
   * Not committed, but only because the server refused the write for want of
   * a credential it will accept (a typed live co-op refusal): the change was
   * kept, stays pending, and a later save can persist it. Every other
   * uncommitted result is a rejection the persistence layer has rolled back.
   */
  readonly recoverable?: boolean;
  /** The server's code for a typed refusal. */
  readonly refusalCode?: string;
  /** Another write was first; the server's record is live now. */
  readonly isConflict?: boolean;
}

/** What a new campaign is made with, apart from its in-game options. */
export interface ICreateCampaignSetup {
  /** The preset its options come from. */
  readonly preset?: CampaignPreset;
  /** Stamped on `campaign.coopSession` at creation time. */
  readonly coopSession?: ICoopSession;
  /** A mercenary company when absent. */
  readonly campaignType?: CampaignType;
  /** The first campaign day; 1 January 3025 when absent. */
  readonly startDate?: Date;
  /**
   * The open campaign this one takes the place of, keeping its id and what was
   * saved of it: a new campaign whose first save failed, made again.
   */
  readonly replacesId?: string;
}

/**
 * Minimal host snapshot the guest receives over CO1's session-lifecycle
 * protocol when joining a co-op campaign. The guest mirror is minted
 * with the host's id / name / faction so the guest's UI shows the same
 * campaign identity. Other guest-visible state arrives over the live
 * `CampaignSnapshotPublished` baseline event after the WebSocket opens.
 */
export interface IGuestMirrorSnapshot {
  readonly campaignId: string;
  readonly campaignName: string;
  readonly factionId: string;
  /** Room code the guest typed to join; surfaced on the navigation badge. */
  readonly roomCode: string;
  /**
   * Authoritative host baseline received before the guest shell is minted.
   * Optional for older invite-only joins; live co-op joins SHOULD provide it.
   */
  readonly authoritativeState?: ICampaignAuthoritativeState;
}

export interface CampaignState {
  campaign: ICampaign | null;
  /**
   * Id of the campaign that entered this store via storage rehydration (a
   * browser cache of unknown freshness), or null when the current campaign
   * was created/loaded in-session. Per campaign-authority ("Client storage
   * is a cache, never a source"), the route loader head-validates exactly
   * the rehydrated copy against the server before trusting it.
   */
  rehydratedCampaignId: string | null;
  /**
   * What the persisted copy claims to be: the D2 hosting instance that
   * wrote it and the revision it was taken from (task 1.3). Null for a
   * copy written before caches carried an identity, and for a campaign
   * that has never been saved - both of which are UNKEYED rather than
   * current, and are replaced rather than trusted.
   */
  cachedCampaignKey: ICampaignCacheKey | null;
  /** Records the identity of the copy this client now holds. */
  setCachedCampaignKey: (key: ICampaignCacheKey | null) => void;
  /**
   * The unsaved-edit claim the persisted copy carries (`campaignPendingWrite`).
   * Written by the persistence store in the same task as `markDirty` and
   * persisted WITH the copy, so a reload can tell a copy that is newer than the
   * server's from one that merely looks current. Null when nothing is owed.
   */
  pendingWrite: IPendingWrite | null;
  setPendingWrite: (marker: IPendingWrite | null) => void;
  pendingBattleOutcomes: ICombatOutcome[];
  processedBattleIds: string[];
  reviewedBattleIds: Record<string, number>;
  outcomeApplyErrors: Record<string, string>;
  /**
   * True while a day advance, multi-day advance or travel is in flight. Only
   * one of them runs at a time; a second call returns without changing
   * anything. Transient: the explicit `partialize` never persists it, so a
   * reload starts clear. Controls that move the clock read it to disable.
   */
  dayAdvanceInFlight: boolean;
  forcesStore: StoreApi<ForcesStore> | null;
  missionsStore: StoreApi<MissionsStore> | null;
  /**
   * Activity log — 200-entry rolling FIFO buffer
   * (`add-campaign-command-center` Wave 6.1.B). Day-advance writes
   * append via `appendActivityLogEntry`. Surfaced by the dashboard's
   * `<ActivityLogCard>` and the full-log page at
   * `/gameplay/campaigns/[id]/log`. Bounded retention keeps the
   * persisted log from growing without bound.
   */
  activityLog: IActivityLogEntry[];
}

interface IRosterPeople {
  readonly units: readonly IRosterUnitProjection[];
  readonly pilots: readonly ICampaignRosterEntry[];
}

export interface CampaignActions {
  createCampaign: (
    name: string,
    factionId: string,
    options?: Partial<ICampaignOptions>,
    setup?: ICreateCampaignSetup,
  ) => string;
  /**
   * Mint a guest-mode mirror campaign from a host snapshot — fired when
   * the user joins a co-op campaign via room code (Wave 6.1, task 1.4).
   * The freshly minted campaign carries `coopSession.mode = 'guest'`
   * and the host's `hostMatchId`. Returns the local mirror campaign id.
   */
  createGuestMirrorCampaign: (
    hostMatchId: string,
    snapshot: IGuestMirrorSnapshot,
  ) => string;
  switchCampaign: (
    campaign: ICampaign,
    pendingSource?: CampaignPendingOutcomeSource,
  ) => void;
  saveCampaign: (
    options?: ICampaignSaveOptions,
  ) => MaybePromise<CampaignCommitResult>;
  /**
   * Days need the pilots' records. When these cannot be loaded nothing changes,
   * unless the player chose `withoutPilotRecords` (useDayWarningGate asks).
   */
  advanceDay: (withoutPilotRecords?: boolean) => MaybePromise<DayReport | null>;
  advanceDays: (
    count: number,
    withoutPilotRecords?: boolean,
  ) => MaybePromise<DayReport[] | null>;
  /**
   * Play the time jump a game master accepted, as one commit of ordinary
   * days. Null once it stands, else why it was refused.
   */
  jumpTime: (
    effect: IGmTimeCascadeProjectedEffect,
  ) => MaybePromise<string | null>;
  getCampaign: () => ICampaign | null;
  /** A co-op campaign saves at once; a refused save is rolled back. */
  updateCampaign: (
    updates: Partial<ICampaign>,
  ) => MaybePromise<CampaignCommitResult | void>;
  /**
   * Commit a roster change with the campaign changes that belong to it,
   * rolling back a refused save. `change` gives no roster to refuse.
   */
  commitRosterChange: (
    expectedCampaign: ICampaign,
    change: (roster: IRosterPeople) => IRosterPeople | undefined,
    updates: Partial<ICampaign>,
  ) => Promise<CampaignCommitResult>;
  /** Commit one new roster unit with its force and damage. */
  commitRosterEnrollment: (
    expectedCampaign: ICampaign,
    unit: IRosterUnitProjection,
    updates: Partial<ICampaign>,
  ) => Promise<CampaignCommitResult>;
  getForcesStore: () => StoreApi<ForcesStore> | null;
  getMissionsStore: () => StoreApi<MissionsStore> | null;
  enqueueOutcome: (outcome: ICombatOutcome) => void;
  getPendingOutcomes: () => readonly ICombatOutcome[];
  reviewReady: (matchId: string) => boolean;
  getPendingOutcomeCount: () => number;
  getProcessedBattleIds: () => readonly string[];
  markBattleReviewed: (matchId: string) => void;
  getOutcomeApplyErrors: () => Readonly<Record<string, string>>;
  retryOutcomeApplication: (matchId: string) => MaybePromise<boolean>;
  /**
   * Append activity log entries in order and in one store write, which puts
   * the whole campaign into browser storage. Evicts the oldest entry when the
   * cap (`ACTIVITY_LOG_MAX_ENTRIES`) would be exceeded. FIFO,
   * last-write-wins on id collisions
   * (`add-campaign-command-center` Wave 6.1.B, task 1.2).
   */
  appendActivityLogEntry: (...entries: IActivityLogEntry[]) => void;
  /**
   * Preview campaign travel to a different star system.
   *
   * The preview is an estimate and writes nothing: route legality, jump
   * legs, fees, elapsed days, deadline warnings and projected costs. It
   * needs the star map (loadStarMap); `travelToSystem` fetches it itself.
   */
  previewTravelToSystem: (systemId: string) => IStarmapTravelPreview | null;
  /**
   * Approve and commit the current travel preview.
   *
   * Pays the fee, then runs every travel day through the day pipeline as
   * Advance Day does, and saves the whole journey once. Returns `false` on
   * blocked/no-op/invalid previews and when the journey was not saved.
   */
  travelToSystem: (
    systemId: string,
    withoutPilotRecords?: boolean,
  ) => MaybePromise<boolean>;
}

export type CampaignStore = CampaignState & CampaignActions;

/** The campaign store's own `set` and `get`, as its actions take them. */
export type CampaignSet = Parameters<StateCreator<CampaignStore>>[0];
export type CampaignGet = Parameters<StateCreator<CampaignStore>>[1];
