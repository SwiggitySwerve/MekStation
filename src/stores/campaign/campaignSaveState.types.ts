/** Types of `campaignSaveState.ts`; its event table is in `campaignSaveState.RULES.md`. */
import type { ICampaignLaunchConflict } from '@/lib/campaign/encounter/requestLaunchAuthority';
import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  ICampaignSaveMetadata,
  ICampaignSourceReplayFence,
  SerializedCampaign,
  SerializedCampaignRosterState,
} from '@/types/campaign/SerializedCampaign';

export type CampaignFlushSkipReason = 'envelope-over-keepalive-cap';

/** A measured refusal to send an over-budget discard-time request. */
export interface ICampaignFlushSkip {
  readonly reason: CampaignFlushSkipReason;
  readonly campaignId: string;
  readonly byteLength: number;
  readonly capBytes: number;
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
  /** The live co-op session that holds the campaign, if that is why. */
  readonly matchId?: string;
}

/** What a server that did not hand over the campaign answered instead. */
export interface IFailedLoadAnswer {
  readonly status: number;
  /** The route's own name for the refusal, when it gives one. */
  readonly code?: string;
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
  /** A host rolls back the whole saved copy, including its separate roster. */
  lastPersistedRoster: SerializedCampaignRosterState | undefined;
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
  /** The last co-op rollback took unsaved changes back: `areChangesUndone`. */
  changesUndone: boolean;
}

/** What each save state may hold follows from the type. */
export type CampaignSavePosture =
  | {
      saveState: 'idle';
      errorMessage: null;
      conflictServerRecord: null;
      saveConflict: null;
      saveRefusal: null;
      retriesFailedSave: false;
    }
  | {
      saveState: 'saving';
      errorMessage: null;
      conflictServerRecord: null;
      saveConflict: null;
      saveRefusal: null;
      retriesFailedSave: false;
    }
  | {
      saveState: 'saved';
      dirty: false;
      recoveredPendingWrite: false;
      changesUndone: false;
      errorMessage: null;
      conflictServerRecord: null;
      saveConflict: null;
      saveRefusal: null;
      retriesFailedSave: false;
    }
  | {
      saveState: 'error';
      errorMessage: string;
      conflictServerRecord: null;
      saveConflict: null;
      saveRefusal: ICampaignSaveRefusal | null;
      /** The store is trying this failed save again by itself. */
      retriesFailedSave: boolean;
      /** The server's answer that failed a load. */
      failedLoad?: IFailedLoadAnswer;
    }
  | {
      saveState: 'conflict';
      errorMessage: null;
      conflictServerRecord: SerializedCampaign;
      saveConflict: ICampaignSaveConflict | null;
      saveRefusal: null;
      retriesFailedSave: false;
    };

export type CampaignSaveSnapshot = ICampaignSaveContext & CampaignSavePosture;

export type CampaignSaveState = CampaignSavePosture['saveState'];

export interface IRecordAdoption {
  readonly record: SerializedCampaign;
  readonly campaign: ICampaign;
}

export type CampaignSaveEvent =
  | { type: 'operation-started' }
  | ({ type: 'save-acknowledged'; savedEditSeq?: number } & IRecordAdoption)
  | { type: 'older-save-acknowledged' }
  | { type: 'opening-stopped'; before: CampaignSaveSnapshot }
  | {
      type: 'save-conflicted';
      record: SerializedCampaign;
      conflict: ICampaignSaveConflict | null;
    }
  | { type: 'save-refused'; refusal: ICampaignSaveRefusal }
  | { type: 'load-refused'; refusal: ICampaignSaveRefusal }
  | {
      type: 'operation-failed';
      message: string;
      /** The store arms a retry for this failure. */
      retries?: boolean;
      /** The server's answer that failed a load. */
      failedLoad?: IFailedLoadAnswer;
    }
  | {
      type: 'record-missing';
      campaignId: string;
      /** The page has the campaign's only copy. */
      adoptable: boolean;
    }
  | ({
      type: 'record-loaded';
      campaignId: string;
      /** A reloaded host edit or a local fold (2.3.61) is absent from this row. */
      keepsUnsaved?: boolean;
    } & IRecordAdoption)
  | ({ type: 'conflict-record-taken' } & IRecordAdoption)
  | {
      type: 'coop-rollback-record-installed';
      record: SerializedCampaign;
      campaign: ICampaign | null;
    }
  | {
      type: 'coop-rollback-settled';
      /** Unsaved changes were replaced by the saved copy. */
      undone: boolean;
    }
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
      ledgerDiverged?: boolean;
    }
  | { type: 'edited'; liveCampaignId: string | null }
  | { type: 'launch-conflict-reported'; conflict: ICampaignLaunchConflict }
  | { type: 'launch-conflict-cleared' }
  | { type: 'created-campaign-initialized'; campaignId: string }
  | { type: 'rollback-dirty-restored' }
  | { type: 'creation-cleanup-restored'; snapshot: CampaignSaveSnapshot }
  | { type: 'reset' };
