/**
 * Pure owner of campaign persistence transitions. Effects remain in
 * useCampaignPersistenceStore; see campaignSaveState.RULES.md for ordering.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { CURRENT_CAMPAIGN_SCHEMA_VERSION } from '@/lib/campaign/persistence/campaignMigration';
import { PENDING_WRITE_CONFLICT_REASON } from '@/lib/campaign/persistence/campaignPendingWrite';

import type {
  CampaignSaveEvent,
  CampaignSavePosture,
  CampaignSaveSnapshot,
  ICampaignSaveConflict,
  ICampaignSaveContext,
  ICampaignSaveRefusal,
  IFailedLoadAnswer,
  IRecordAdoption,
} from './campaignSaveState.types';

export {
  type CampaignSaveEvent,
  type CampaignSaveSnapshot,
  type CampaignSaveState,
  type ICampaignSaveConflict,
  type ICampaignSaveRefusal,
} from './campaignSaveState.types';

/** Pending reload edits must be held until the explicit take-server choice. */
export function isPendingWriteConflict(
  state: Pick<CampaignSaveSnapshot, 'saveState' | 'saveConflict'>,
): boolean {
  return (
    state.saveState === 'conflict' &&
    state.saveConflict?.reason === PENDING_WRITE_CONFLICT_REASON
  );
}

/**
 * The failed save on show took unsaved co-op changes back, and nothing has been
 * edited since. Restoring a failed day marks the campaign dirty and clean
 * again, so an edit only hides this; the next save or load forgets it.
 */
export function areChangesUndone(
  state: Pick<CampaignSaveSnapshot, 'saveState' | 'dirty' | 'changesUndone'>,
): boolean {
  return (
    state.changesUndone &&
    !state.dirty &&
    (state.saveState === 'error' || state.saveState === 'conflict')
  );
}

const NO_SAVE_FAILURE = {
  errorMessage: null,
  conflictServerRecord: null,
  saveConflict: null,
  saveRefusal: null,
  retriesFailedSave: false,
} as const;

function idlePosture(): Extract<CampaignSavePosture, { saveState: 'idle' }> {
  return {
    saveState: 'idle',
    ...NO_SAVE_FAILURE,
  };
}

function savingPosture(): Extract<
  CampaignSavePosture,
  { saveState: 'saving' }
> {
  return {
    saveState: 'saving',
    ...NO_SAVE_FAILURE,
  };
}

function savedPosture(): Extract<CampaignSavePosture, { saveState: 'saved' }> {
  return {
    saveState: 'saved',
    dirty: false,
    recoveredPendingWrite: false,
    changesUndone: false,
    ...NO_SAVE_FAILURE,
  };
}

/** The error message when the server does not have the campaign. */
export const CAMPAIGN_NOT_FOUND = 'campaign not found';

function errorPosture(
  errorMessage: string,
  saveRefusal: ICampaignSaveRefusal | null,
  retriesFailedSave = false,
  failedLoad?: IFailedLoadAnswer,
): Extract<CampaignSavePosture, { saveState: 'error' }> {
  return {
    saveState: 'error',
    errorMessage,
    conflictServerRecord: null,
    saveConflict: null,
    saveRefusal,
    retriesFailedSave,
    failedLoad,
  };
}

function conflictPosture(
  conflictServerRecord: SerializedCampaign,
  saveConflict: ICampaignSaveConflict | null,
): Extract<CampaignSavePosture, { saveState: 'conflict' }> {
  return {
    saveState: 'conflict',
    errorMessage: null,
    conflictServerRecord,
    saveConflict,
    saveRefusal: null,
    retriesFailedSave: false,
  };
}

/** What outlives a transition. Undone changes are of one failure only. */
function contextOf(state: CampaignSaveSnapshot): ICampaignSaveContext {
  return {
    campaignId: state.campaignId,
    dirty: state.dirty,
    editSeq: state.editSeq,
    metadata: state.metadata,
    baseVersion: state.baseVersion,
    launchConflict: state.launchConflict,
    lastPersistedCampaign: state.lastPersistedCampaign,
    lastPersistedRoster: state.lastPersistedRoster,
    legacyUnadopted: state.legacyUnadopted,
    flushSkip: state.flushSkip,
    sourceReplayFence: state.sourceReplayFence,
    recoveredPendingWrite: state.recoveredPendingWrite,
    changesUndone: false,
  };
}

function withContextPatch(
  state: CampaignSaveSnapshot,
  patch: Partial<ICampaignSaveContext>,
): CampaignSaveSnapshot {
  const ctx: ICampaignSaveContext = {
    ...contextOf(state),
    changesUndone: state.changesUndone,
    ...patch,
  };
  switch (state.saveState) {
    case 'idle':
      return { ...ctx, ...idlePosture() };
    case 'saving':
      return { ...ctx, ...savingPosture() };
    case 'saved':
      return ctx.dirty
        ? { ...ctx, ...idlePosture() }
        : { ...ctx, ...savedPosture() };
    case 'error':
      return {
        ...ctx,
        ...errorPosture(
          state.errorMessage,
          state.saveRefusal,
          state.retriesFailedSave,
          state.failedLoad,
        ),
      };
    case 'conflict':
      return {
        ...ctx,
        ...conflictPosture(state.conflictServerRecord, state.saveConflict),
      };
    default: {
      const unreachable: never = state;
      throw new CampaignSaveTransitionError(
        `Unknown campaign save posture: ${String(unreachable)}`,
      );
    }
  }
}

export const INITIAL_CAMPAIGN_SAVE_STATE: CampaignSaveSnapshot = {
  campaignId: null,
  dirty: false,
  editSeq: 0,
  metadata: {
    lastSavedAt: null,
    schemaVersion: CURRENT_CAMPAIGN_SCHEMA_VERSION,
    originDeviceId: null,
    version: 0,
    // Never saved: neither the hosting instance nor its authority is known.
    instanceId: null,
    authority: null,
  },
  baseVersion: 0,
  launchConflict: null,
  lastPersistedCampaign: null,
  lastPersistedRoster: undefined,
  legacyUnadopted: false,
  flushSkip: null,
  sourceReplayFence: null,
  recoveredPendingWrite: false,
  changesUndone: false,
  ...idlePosture(),
};

/**
 * Unsaved edits exist. `saved` claims the server holds everything, so only a
 * clean copy may say it: it becomes `idle`, as `save-acknowledged` already
 * does for a dirty settle. `saving`, `error` and `conflict` stay as they are.
 */
function withPendingEdits(state: CampaignSaveSnapshot): CampaignSaveSnapshot {
  return withContextPatch(state, { dirty: true });
}

/** Evidence is adopted only from a returned record, never computed from a journal ACK. */
function recordEvidence(
  record: SerializedCampaign,
  campaign: ICampaign | null,
) {
  return {
    baseVersion: record.version,
    metadata: {
      lastSavedAt: record.savedAt,
      schemaVersion: record.schemaVersion,
      originDeviceId: record.originDeviceId,
      version: record.version,
      instanceId: record.instanceId,
      authority: record.authority,
    },
    lastPersistedCampaign: campaign,
    lastPersistedRoster: record.body.rosterProjection,
    sourceReplayFence: record.sourceReplayFence ?? null,
  };
}

function acknowledgedClean(
  state: CampaignSaveSnapshot,
  event: IRecordAdoption,
  extra: Partial<ICampaignSaveContext> = {},
): CampaignSaveSnapshot {
  return {
    ...contextFor(state, event.record.campaignId),
    ...recordEvidence(event.record, event.campaign),
    ...extra,
    ...savedPosture(),
  };
}

/**
 * What is known of `campaignId`, the campaign a load has just put on the page.
 * Nothing known of the one before it is about this one: not its version, its
 * refusals or its marks. The edit counter goes on, so no two edits share one.
 */
function contextFor(
  state: CampaignSaveSnapshot,
  campaignId: string,
): ICampaignSaveContext {
  const known = state.campaignId === null || state.campaignId === campaignId;
  return {
    ...contextOf(known ? state : INITIAL_CAMPAIGN_SAVE_STATE),
    campaignId,
    editSeq: state.editSeq,
  };
}

export class CampaignSaveTransitionError extends Error {}

/** The event switch is the guard; supported stale no-ops are named in the rules. */
export function reduceCampaignSaveState(
  state: CampaignSaveSnapshot,
  event: CampaignSaveEvent,
): CampaignSaveSnapshot {
  switch (event.type) {
    case 'operation-started':
      return {
        ...contextOf(state),
        ...savingPosture(),
      };
    case 'save-acknowledged': {
      const dirty =
        event.savedEditSeq !== undefined &&
        state.editSeq !== event.savedEditSeq;
      if (dirty) {
        return {
          ...contextOf(state),
          ...recordEvidence(event.record, event.campaign),
          campaignId: event.record.campaignId,
          dirty: true,
          recoveredPendingWrite: false,
          ...idlePosture(),
        };
      }
      return acknowledgedClean(state, event);
    }
    case 'older-save-acknowledged':
      return state.dirty
        ? { ...contextOf(state), ...idlePosture() }
        : { ...contextOf(state), ...savedPosture() };
    // The open campaign stays: what was last known of its saving is true again.
    case 'opening-stopped':
      return withContextPatch(event.before, {
        ...contextOf(state),
        changesUndone: event.before.changesUndone,
      });
    case 'save-conflicted':
      return {
        ...contextOf(state),
        ...conflictPosture(event.record, event.conflict),
      };
    case 'save-refused':
    // A refused load or adoption (S1b reader gate) ends in the same state: the
    // server's sentence is shown, and nothing local changes.
    case 'load-refused':
      return {
        ...contextOf(state),
        ...errorPosture(event.refusal.message, event.refusal),
      };
    case 'operation-failed':
      return {
        ...contextOf(state),
        // The rollback of a co-op save settles just before its failure.
        changesUndone: state.changesUndone,
        ...errorPosture(event.message, null, event.retries, event.failedLoad),
      };
    case 'record-missing':
      return event.adoptable
        ? {
            ...contextFor(state, event.campaignId),
            legacyUnadopted: true,
            ...idlePosture(),
          }
        : {
            ...contextOf(state),
            ...errorPosture(CAMPAIGN_NOT_FOUND, null),
          };
    case 'record-loaded': {
      const loaded = acknowledgedClean(state, event, {
        campaignId: event.campaignId,
        legacyUnadopted: false,
      });
      // The row is the one already held, so what it lacks stays unsaved.
      return event.keepsUnsaved ? withPendingEdits(loaded) : loaded;
    }
    case 'conflict-record-taken':
      return acknowledgedClean(state, event);
    case 'coop-rollback-record-installed':
      return withContextPatch(
        state,
        recordEvidence(event.record, event.campaign),
      );
    case 'coop-rollback-settled':
      if (isPendingWriteConflict(state)) {
        return state;
      }
      return withContextPatch(state, {
        dirty: false,
        changesUndone: event.undone,
      });
    case 'rollback-dirty-restored':
      if (isPendingWriteConflict(state)) {
        return state;
      }
      return withContextPatch(state, { dirty: false });
    case 'legacy-adopted':
      return withContextPatch(state, { legacyUnadopted: false });
    case 'flush-skipped':
      return withContextPatch(state, { flushSkip: event.diagnostic });
    case 'flush-acknowledgement-owed':
      return withPendingEdits(state);
    case 'pending-write-adopted':
      // The local copy is kept and is newer than the row it was built on; the
      // row's evidence is adopted so the ordinary save carries the right token.
      return {
        ...contextFor(state, event.campaignId),
        ...recordEvidence(event.record, event.campaign),
        dirty: true,
        editSeq: Math.max(state.editSeq, event.editSeq),
        recoveredPendingWrite: true,
        ...idlePosture(),
      };
    case 'pending-write-conflicted':
      // No push, no replace: the local copy stays dirty and visible. The token
      // is deliberately NOT adopted, so a stray save cannot match the row.
      return {
        ...contextFor(state, event.record.campaignId),
        dirty: true,
        ...conflictPosture(event.record, {
          reason: PENDING_WRITE_CONFLICT_REASON,
          recoveryAction: 'resync-to-active-head',
          conflictingFields: event.ledgerDiverged
            ? ['finances.transactions']
            : [],
          currentVersion: event.record.version,
          localBaseVersion: event.localBaseVersion,
        }),
      };
    case 'edited':
      return withContextPatch(state, {
        dirty: true,
        editSeq: state.editSeq + 1,
        campaignId: state.campaignId ?? event.liveCampaignId,
      });
    case 'launch-conflict-reported':
      return withContextPatch(state, { launchConflict: event.conflict });
    case 'launch-conflict-cleared':
      return withContextPatch(state, { launchConflict: null });
    case 'created-campaign-initialized':
      return withContextPatch(state, { campaignId: event.campaignId });
    case 'creation-cleanup-restored':
      return { ...event.snapshot, changesUndone: false };
    case 'reset':
      return INITIAL_CAMPAIGN_SAVE_STATE;
    default: {
      const unhandled: never = event;
      throw new CampaignSaveTransitionError(
        `Unknown campaign save event: ${String(unhandled)}`,
      );
    }
  }
}
