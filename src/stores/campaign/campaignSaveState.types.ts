/**
 * Types, discriminated posture union, and canonical transition table for
 * `campaignSaveState.ts`. Re-exported verbatim from `campaignSaveState.ts`.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  ICampaignSaveMetadata,
  ICampaignSourceReplayFence,
  SerializedCampaign,
} from '@/types/campaign/SerializedCampaign';

export type CampaignFlushSkipReason = 'envelope-over-keepalive-cap';

/** A measured refusal to send an over-budget discard-time request. */
export interface ICampaignFlushSkip {
  readonly reason: CampaignFlushSkipReason;
  readonly campaignId: string;
  readonly byteLength: number;
  readonly capBytes: number;
}

/** Launch heads and save row versions are distinct evidence, never interchangeable. */
export interface ICampaignLaunchConflict {
  readonly code: string;
  readonly reason: string;
  readonly activeHead: {
    readonly branchId: string;
    readonly revision: number;
    readonly effectiveGeneration: number;
  };
  readonly resyncAction: string;
}

/** Typed evidence accompanying a stale whole-envelope write's 409. */
export interface ICampaignSaveConflict {
  readonly reason: string;
  readonly recoveryAction: string;
  readonly conflictingFields: readonly string[];
  /** Campaign row write counter, not a journal revision. */
  readonly currentVersion: number;
  /**
   * Only for `local-edits-predate-server`: the row version the preserved local
   * edits were built on, so the card can say which state it is holding.
   */
  readonly localBaseVersion?: number;
}

/** A typed 401/403 live-host refusal keeps pending changes; it is not a conflict. */
export interface ICampaignSaveRefusal {
  readonly code: string;
  readonly reason: string;
  readonly message: string;
}

export interface ICampaignSaveContext {
  campaignId: string | null;
  dirty: boolean;
  /** Save acknowledgments only cover their captured mutation sequence. */
  editSeq: number;
  metadata: ICampaignSaveMetadata;
  baseVersion: number;
  launchConflict: ICampaignLaunchConflict | null;
  lastPersistedCampaign: ICampaign | null;
  /** A storage-rehydrated copy awaiting explicit adoption must not auto-save. */
  legacyUnadopted: boolean;
  /** A skipped-flush diagnostic survives subsequent saves until reset. */
  flushSkip: ICampaignFlushSkip | null;
  /** Echo only the last watermark read; the client never mints or advances it. */
  sourceReplayFence: ICampaignSourceReplayFence | null;
  /**
   * True from a reload that found unsaved edits from an earlier document
   * (`pending-write-adopted`) until a save acknowledges them. Display only.
   */
  recoveredPendingWrite: boolean;
}

/**
 * Discriminated posture making mutually exclusive persistence states
 * (clean saved vs dirty, error/refusal vs conflict, missing evidence)
 * unrepresentable at compile time while keeping flat store-selector access.
 */
export type CampaignSavePosture =
  | {
      saveState: 'idle';
      errorMessage: null;
      conflictServerRecord: null;
      saveConflict: null;
      saveRefusal: null;
    }
  | {
      saveState: 'saving';
      errorMessage: null;
      conflictServerRecord: null;
      saveConflict: null;
      saveRefusal: null;
    }
  | {
      saveState: 'saved';
      dirty: false;
      recoveredPendingWrite: false;
      errorMessage: null;
      conflictServerRecord: null;
      saveConflict: null;
      saveRefusal: null;
    }
  | {
      saveState: 'error';
      errorMessage: string;
      conflictServerRecord: null;
      saveConflict: null;
      saveRefusal: ICampaignSaveRefusal | null;
    }
  | {
      saveState: 'conflict';
      errorMessage: null;
      conflictServerRecord: SerializedCampaign;
      saveConflict: ICampaignSaveConflict | null;
      saveRefusal: null;
    };

export type CampaignSaveSnapshot = ICampaignSaveContext & CampaignSavePosture;

export type CampaignSaveState = CampaignSavePosture['saveState'];

/**
 * Canonical posture transition table. Operations may start, settle, fail,
 * conflict, or reset from any posture because loads, queued saves, retries,
 * and resets can legitimately interleave.
 */
export const CAMPAIGN_SAVE_TRANSITIONS: Readonly<
  Record<CampaignSaveState, readonly CampaignSaveState[]>
> = Object.freeze({
  idle: Object.freeze([
    'idle',
    'saving',
    'saved',
    'error',
    'conflict',
  ] as const),
  saving: Object.freeze([
    'idle',
    'saving',
    'saved',
    'error',
    'conflict',
  ] as const),
  saved: Object.freeze([
    'idle',
    'saving',
    'saved',
    'error',
    'conflict',
  ] as const),
  error: Object.freeze([
    'idle',
    'saving',
    'saved',
    'error',
    'conflict',
  ] as const),
  conflict: Object.freeze([
    'idle',
    'saving',
    'saved',
    'error',
    'conflict',
  ] as const),
});

export function canTransitionCampaignSaveState(
  from: CampaignSaveState,
  to: CampaignSaveState,
): boolean {
  return CAMPAIGN_SAVE_TRANSITIONS[from].includes(to);
}

export type CampaignSaveOperation = 'save' | 'load' | 'adopt';

export interface IRecordAdoption {
  readonly record: SerializedCampaign;
  readonly campaign: ICampaign;
}

export type CampaignSaveEvent =
  | { type: 'operation-started'; operation: CampaignSaveOperation }
  | ({ type: 'save-acknowledged'; savedEditSeq?: number } & IRecordAdoption)
  | { type: 'older-save-acknowledged' }
  | {
      type: 'save-conflicted';
      record: SerializedCampaign;
      conflict: ICampaignSaveConflict | null;
    }
  | { type: 'save-refused'; refusal: ICampaignSaveRefusal }
  | {
      type: 'operation-failed';
      operation: CampaignSaveOperation;
      message: string;
    }
  | { type: 'record-missing'; adoptable: boolean }
  | ({ type: 'record-loaded'; campaignId: string } & IRecordAdoption)
  | ({ type: 'conflict-record-taken' } & IRecordAdoption)
  | {
      type: 'coop-rollback-record-installed';
      record: SerializedCampaign;
      campaign: ICampaign | null;
    }
  | { type: 'coop-rollback-settled' }
  | { type: 'legacy-adopted' }
  | { type: 'flush-skipped'; diagnostic: ICampaignFlushSkip }
  | { type: 'flush-acknowledgement-owed' }
  | ({
      type: 'pending-write-adopted';
      campaignId: string;
      /** The marker's edit counter, continued rather than restarted at 0. */
      editSeq: number;
    } & IRecordAdoption)
  | {
      type: 'pending-write-conflicted';
      record: SerializedCampaign;
      localBaseVersion: number;
    }
  | { type: 'edited'; liveCampaignId: string | null }
  | { type: 'error-cleared' }
  | { type: 'launch-conflict-reported'; conflict: ICampaignLaunchConflict }
  | { type: 'launch-conflict-cleared' }
  | { type: 'created-campaign-initialized'; campaignId: string }
  | { type: 'rollback-dirty-restored' }
  | { type: 'creation-cleanup-restored'; snapshot: CampaignSaveSnapshot }
  | { type: 'reset' };
