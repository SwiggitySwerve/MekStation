/**
 * Campaign Persistence Store
 *
 * Owns the server-side save/load lifecycle for a campaign: dirty
 * tracking, debounced auto-save, manual save, load/restore, and a
 * save-state machine. Campaign content stays in `useCampaignStore`.
 */

import { create, type StateCreator } from 'zustand';

import type { ICampaignLaunchConflict } from '@/lib/campaign/encounter/requestLaunchAuthority';
import type { IDayPilotRecords } from '@/lib/campaign/personnel/dayPilotRecords';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type {
  ICampaignSourceReplayFence,
  SerializedCampaign,
  SerializedCampaignBody,
  SerializedCampaignRosterState,
} from '@/types/campaign/SerializedCampaign';

import { isElectron } from '@/components/settings/useElectron';
import { toast } from '@/components/shared/Toast';
import { evaluateCampaignAdoptionOffer } from '@/lib/campaign/authority/campaignAdoptionOffer';
import {
  battlesOnlyHere,
  withBattlesOnlyHere,
} from '@/lib/campaign/battle/battlesOnlyHere';
import {
  heldCampaignHostFoldRevision,
  heldCampaignHostFunds,
  keepCampaignHostApart,
  heldCampaignHostState,
  noteCampaignHostRow,
  noteCampaignLogHead,
  replaceCampaignHostCopy,
  showsOrdersBeforeHostRow,
} from '@/lib/campaign/coop/campaignHostFoldStore';
import { campaignDateFrom } from '@/lib/campaign/coop/campaignMirrorProjection';
import { readCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import {
  endedRoomRefusal,
  sameHostedRoom,
} from '@/lib/campaign/coop/coopParticipants';
import { getCoopMatchId } from '@/lib/campaign/coop/coopRuntimeSession';
import { preservesSavedLedger } from '@/lib/campaign/finances/savedLedger';
import {
  buildSerializedCampaign,
  deserializeCampaignBody,
  getDeviceId,
  migrateSerializedCampaign,
  withoutCampaignHouseRules,
} from '@/lib/campaign/persistence';
import {
  campaignCacheKeyOf,
  evaluateCampaignCache,
} from '@/lib/campaign/persistence/campaignCacheKey';
import {
  CAMPAIGN_LOG_HEAD_HEADER,
  CAMPAIGN_WRITE_DIGEST_HEADER,
  CAMPAIGN_WRITE_ID_HEADER,
  campaignWriteDigest,
} from '@/lib/campaign/persistence/campaignDelivery';
import {
  decidePendingWrite,
  derivePendingWrite,
  lastEditSeq,
  pendingWritesEqual,
  type IPendingWrite,
  type ISentWrite,
  withWriteEvidence,
} from '@/lib/campaign/persistence/campaignPendingWrite';
import {
  lifecycleRefusalMessageFor,
  lifecycleRulesRequestHeaders,
} from '@/lib/campaign/persistence/lifecycleReaderGate';
import { deserializeRosterEntry } from '@/lib/campaign/persistence/rosterEntry';
import { canLoadCampaignRecord } from '@/lib/campaign/persistence/serializeCampaign';
import { withReadableLogs } from '@/lib/campaign/persistence/waitingLogs';
import { normalizeRosterPilotDeparture } from '@/lib/campaign/personnel/statusRules';
import { backfillLegacyRosterUnitRefs } from '@/lib/campaign/wizard/legacyRosterUnitBackfill';
import {
  clientSafeStorage,
  writeIfRoom,
} from '@/stores/utils/clientSafeStorage';
import { APART_FROM_LOG_HEADER } from '@/types/campaign/CampaignBackup';
import { CAMPAIGN_DAMAGED_HEADER } from '@/types/campaign/CampaignRepair';
import { Money } from '@/types/campaign/Money';
import { sha256Sync, toCanonicalJson } from '@/utils/events/hashUtils';
import { logger } from '@/utils/logger';

import type { CampaignPendingOutcomeSource } from './campaignBattleOutcomeState';
import type { CampaignRosterState } from './campaignRosterStore.types';
import type {
  CampaignSaveEvent,
  CampaignSaveSnapshot,
  ICampaignSaveConflict,
  ICampaignSaveRefusal,
} from './campaignSaveState';
import type { IFailedLoadAnswer } from './campaignSaveState.types';

import { mergeBattleOutcomeState } from './campaignBattleOutcomeState';
import {
  noteCampaignChangesSupport,
  offersCampaignChanges,
} from './campaignChanges';
import {
  type IClosingSave,
  isClosingSaveSent,
  noteClosingSave,
  unsettledClosingSave,
} from './campaignClosingSave';
import { ensureCampaignCombatStateMigration } from './campaignCombatStateMigration';
import { matchesFlushedCopy } from './campaignFlushedCopy';
import {
  noteCampaignBlocked,
  noteCampaignDamage,
  useCampaignDamageStore,
} from './campaignRepair';
import {
  emptyRoster,
  snapshotCampaignRoster,
} from './campaignRosterStore.helpers';
import { announceCampaignSave } from './campaignSaveAnnouncements';
import {
  campaignSaveAnswer,
  type ISentCampaignSave,
  sameChange,
} from './campaignSaveAnswer';
import {
  releaseOnAbort,
  replaceWaitingSave,
  sendWaitingSavesNow,
} from './campaignSaveRequest';
import { registerCampaignSaveSource } from './campaignSaveSource';
import {
  INITIAL_CAMPAIGN_SAVE_STATE as INITIAL_STATE,
  isPendingWriteConflict,
  reduceCampaignSaveState,
} from './campaignSaveState';
import { updateSeatTrades } from './campaignSeatTrades';
import { addMissingSharedLog } from './campaignSharedLog';
import {
  getCampaignStoreForRoster,
  installProjectedServerCampaign,
  installServerCampaign,
  installWaitingResults,
  rehydrateStoredCampaign,
} from './campaignStoreAccessor';
import {
  beginTradeConfirmation,
  carriedTrades,
  confirmingTrade,
  releaseUnsavedTrades,
  tradeBeforeSave,
  type ITradeConfirmation,
} from './campaignTradeConfirmation';
import {
  ensureCampaignUnitMaxStates,
  prepareCampaignUnitMaxStates,
} from './campaignUnitMaxStates';
import {
  CAMPAIGN_LEFT,
  isOpeningAnother,
  isReading,
  noteAskedFor,
  noteWanted,
  whileOpen,
} from './campaignVisit';
import {
  copyAtSave,
  dropCopyUnderStoredTrade,
  bringsBackOtherWindow,
  forgetHostTrade,
  forgetRefusedSave,
  forgetSentSave,
  type ICopyAtSave,
  type IHostSaveProof,
  hasLeftCopy,
  isDayFollowedByEdits,
  isDayOnPage,
  isDayRosterOnPage,
  noteEditsRefused,
  noteEditsSaved,
  noteSentSave,
  reopenedHostTrade,
  keepUnsavedCopiesBefore,
  restoreUnsavedCopy,
  followsSave,
  sentSaveOf,
  startedWithForeignRoster,
} from './campaignWindowCopies';
import {
  askCampaignWrites,
  campaignWriteEvidence,
  campaignWriteFor,
  checkCampaignWrite,
  isSettlingWrites,
  matchesCampaignWriteSource,
  noteTradeCarrier,
  putCampaignWithReceipt,
} from './campaignWriteReceipt';
import {
  changedOnlyRoster,
  isSameRoster,
  withReadinessOf,
  withSavedRecruits,
} from './hostRosterEdits';
import {
  noteTrainingSaved,
  recoverPilotTraining,
} from './pendingPilotTraining';
import { hostEditsAfter } from './storedCampaignCopy';
import {
  noteCampaignOnServer,
  noteServerRoster,
  rosterCopyLag,
} from './storedRosterCopy';
import { dropUnreadCopies } from './unreadCampaignCopies';
import { useCampaignRosterStore } from './useCampaignRosterStore';

export const AUTO_SAVE_DEBOUNCE_MS = 2000;

/** Waits before a failed save is tried again; the last one repeats. */
const SAVE_RETRY_WAITS_MS = [2000, 5000, 15_000, 60_000] as const;

/**
 * The body budget a browser allows a `keepalive` request to carry (64 KiB,
 * summed across in-flight keepalive bytes). A body over it fails as a
 * network error - and since the discard-time flush never reads its
 * response, that failure would be silent. So the flush measures first and
 * refuses to fire a request it knows will be rejected.
 */
export const KEEPALIVE_FLUSH_BODY_CAP_BYTES = 64 * 1024;

/**
 * The committed body `/api/campaigns/[id]/commands` answers a source
 * command with (`kind: 'committed'`).
 * Only the fields this bridge reads are declared.
 */
export interface ICampaignCommittedCommandAck {
  readonly kind: 'committed';
  /** Projected after the commit; its `campaignId` names the campaign. */
  readonly state: { readonly campaignId: string };
}

/**
 * The binding a guarded refresh serves (P2CF2): the mounted receipt
 * consumer that awaits it. Once `isCurrent()` is false the refresh writes
 * nothing more and re-arms nothing.
 */
export interface ICampaignRefreshContext {
  readonly isCurrent: () => boolean;
  readonly signal?: AbortSignal;
  /** A late save can replace only the copy the server already has. */
  readonly savedCopy?: SerializedCampaign;
  /** A change notice authorizes a read, never an earlier or unrelated row. */
  readonly expected?: {
    readonly instanceId: string;
    readonly minimumVersion: number;
  };
}

export type CampaignPersistenceSaveResult =
  | {
      readonly status: 'saved';
      readonly record: SerializedCampaign;
    }
  | { readonly status: 'skipped' }
  | {
      readonly status: 'conflict';
      readonly conflictServerRecord: SerializedCampaign;
      readonly conflict: ICampaignSaveConflict | null;
    }
  | {
      readonly status: 'error';
      readonly errorMessage: string;
      /**
       * Present when the server refused a live co-op write with a typed
       * refusal: the changes were NOT rolled back and stay pending, so a
       * later save can still persist them. Absent for every other error.
       */
      readonly refusal?: ICampaignSaveRefusal;
      /**
       * A later save can get past this error, and stores the change at most
       * once. `unanswered`: the server may have stored the save. `busy`: it
       * answered, but not for good. An unconfirmed room attachment after a
       * switch also reports 'unanswered' so the host can check that room.
       */
      readonly temporary?: 'unanswered' | 'busy';
    };

export interface ICampaignSaveOptions {
  /** The caller reports the status of this save. */
  readonly quiet?: boolean;
  /** A retry may confirm the trade only while the same local copy survives. */
  readonly confirmTrade?: ITradeConfirmation;
  /** What the day in this save gave its pilots; stored with it or not at all. */
  readonly pilotRecords?: readonly IDayPilotRecords[];
  /**
   * Takes back the day in this save, and edits made since, down to the campaign
   * it was computed on. For a save that got no answer.
   */
  readonly undoDay?: () => void;
  /**
   * Takes back the day in this save when the server refused it with `code`.
   * True when edits made since went with it.
   */
  readonly undoRefusedDay?: (code: string) => boolean;
  /** The host's sign-in, for a session the campaign does not name yet. */
  readonly hostToken?: string;
}

interface CampaignPersistenceActions {
  /** An aborted `signal` ends the read of the record as a failed load. */
  loadCampaign: (id: string, signal?: AbortSignal) => Promise<boolean>;
  adoptLegacyCampaign: () => Promise<boolean>;
  saveCampaign: (
    options?: ICampaignSaveOptions,
  ) => Promise<CampaignPersistenceSaveResult>;
  /** Run a waiting retry of a failed save now; nothing when none waits. */
  retryFailedSaveNow: () => void;
  markDirty: () => void;
  /** Bind a new id after the caller's reset, retaining the separate notification. */
  initializeCreatedCampaign: (campaignId: string) => void;
  /** Clear only dirtiness introduced by rollback's campaign restoration. */
  restoreDirtyAfterRollback: (wasDirty: boolean) => void;
  /** Restore captured state after the caller resets and reinstalls its campaign. */
  restoreAfterFailedCreation: (snapshot: CampaignSaveSnapshot) => void;
  /**
   * Best-effort durable write of the pending envelope, for a document
   * that is about to be discarded. Exposed as an action so the behaviour
   * is exercisable without a DOM event; the listeners that call it live
   * in `campaignPersistenceWiring`.
   */
  flushPendingMutations: () => void;
  /**
   * Re-arm the ordinary save after a discard-time flush the document
   * turned out to survive (an ordinary tab switch, not a close). Called
   * by the wiring's visible-transition listener. Reads the record back
   * first, so a flush that provably landed hands the re-armed save the
   * revision it earned instead of a token the server has moved past.
   */
  reconcileAfterDiscardFlush: () => void;
  /**
   * Read the record again after an acknowledged command that may have written
   * it: only the row tells its version. Waits for any save in flight. `true`: a
   * record was read and adopted; `false`: the acknowledgement was not this
   * campaign's or the read did not answer. With a `context` the refresh is
   * guarded: it stages missing maxima instead of saving them, and a stale
   * context, a later load or a reset stops it before any further write.
   */
  refreshAfterCommittedCommand: (
    ack: ICampaignCommittedCommandAck,
    context?: ICampaignRefreshContext,
  ) => Promise<boolean>;
  /**
   * Adopt the server's record and continue from there. There is no keep-local
   * choice: nobody knows which fields this copy changed. Battle results only
   * this browser has wait for review again on the record, and are saved.
   */
  resolveConflictTakeServer: () => Promise<boolean>;
  /**
   * Bring this campaign to the server's copy, with or without a save
   * conflict. A pending local copy needs an explicit take-server decision.
   * Other conflicts take the server record. Otherwise unsaved edits are saved
   * first and the record is then read through `loadCampaign`. Resolves
   * `false`, loading nothing, when there is no campaign id or the edits
   * are still unsaved.
   */
  resyncToServer: () => Promise<boolean>;
  reportLaunchConflict: (conflict: ICampaignLaunchConflict) => void;
  clearLaunchConflict: () => void;
  reset: () => void;
}

export type CampaignPersistenceStore = CampaignSaveSnapshot &
  CampaignPersistenceActions;

let autoSaveTimer: ReturnType<typeof setTimeout> | null = null;

/** Set while the armed `autoSaveTimer` is the retry of a failed save. */
let waitingRetry: (() => void) | null = null;

/**
 * Counts, in one order, every autosave that is armed and every copy of the
 * campaign a save takes. A save that worked has sent all that an autosave armed
 * before its copy could send.
 */
let saveOrder = 0;

/** The place in that order of the last autosave armed. */
let autoSaveArmedAt = 0;

/** The latest copy the server has stored. */
let storedCopyAt = 0;

/** Retries armed since the last edit, manual save, load, success or reset. */
let retryCount = 0;

/** The campaign whose failing save was announced; a save that works clears it. */
let announcedFailureFor: string | null = null;

/**
 * Save Now and creation can start with a clean copy. Remember what was sent
 * for this visit, without marking the campaign dirty or writing to storage.
 * The first subsequent edit needs the proof if the answer is late or lost.
 */
let cleanSave: {
  readonly campaignId: string;
  readonly baseVersion: number;
  readonly isOpen: () => boolean;
  readonly evidence: () => IPendingWrite;
} | null = null;

/**
 * The load currently in flight, if any. `baseVersion` is the compare-and-swap
 * token for the next write, and a load replaces it with the server's current
 * version. A save that reads the token while a load is running would send a
 * version the server has already moved past, so every write waits here first.
 */
let inFlightLoad: Promise<boolean> | null = null;

/** The edit counter of the last edit made on this page in each campaign. */
const lastEdits = new Map<string, number>();

/** Bumped by every load and reset; a guarded refresh started under an older one is stale. */
let loadGeneration = 0;

/** The last campaign asked for wins; an answer for the one still open does not count. */
let openRequest = 0;

/** The save status from before the reads that are under way. */
let beforeOpening: CampaignSaveSnapshot = INITIAL_STATE;

/**
 * Tail of the serialized write chain. Two overlapping writes would both read
 * the same `baseVersion`, so the later one is guaranteed to lose the
 * compare-and-swap; queueing makes the second read the version the first
 * produced.
 */
interface ICampaignSaveQueue {
  tail: Promise<unknown>;
  /** A write can answer later requests on this queue that its copy included. */
  storedCopy?: {
    readonly at: number;
    readonly takenBack: number;
    readonly record: SerializedCampaign;
  };
}

// A reset starts a separate queue. A late answer can still confirm work for
// its original callers, even after the player has opened a different campaign.
let saveQueue: ICampaignSaveQueue = { tail: Promise.resolve() };

/** Editing the campaign keeps its trades. Installing another copy may discard them. */
let installedCopy = 0;

/** Counts the failed days taken back here. Unlike another copy, that keeps trades. */
let undoneDays = 0;

/** Changes when what a queued save was asked for is no longer on the page. */
const editsTakenBack = (): number => installedCopy + undoneDays;

/**
 * Stay on the copy that is open now, with every edit made on it. It ends when
 * another copy of the campaign is installed or its visit ends (`whileOpen`).
 */
export function whileThisCopy(): () => boolean {
  const copy = installedCopy;
  const isOpen = whileOpen();
  return () => copy === installedCopy && isOpen();
}

export function tradeConfirmation(
  isOpen: () => boolean,
  unchangedSince: () => boolean,
): ITradeConfirmation {
  const copy = installedCopy;
  return beginTradeConfirmation(
    isOpen,
    unchangedSince,
    () => isCoopCampaign(readLiveCampaign()),
    (sent) => {
      if (copy === installedCopy) return true;
      // A read after a lost reply can put the same trade back on the page.
      const live = readLiveCampaign();
      return (
        !!sent &&
        live?.id === sent.id &&
        matchesFlushedCopy(live, readLiveRosterSnapshot(live.id), sent)
      );
    },
  );
}

/** Read-only creation guard; dirty includes edits newer than the last save ACK. */
export function hasUnsettledCampaignPersistence(): boolean {
  const state = useCampaignPersistenceStore.getState();
  // Legacy copies and guest mirrors have no ordinary save for their dirty edits.
  const canSaveDirtyCampaign =
    !state.legacyUnadopted && readLiveCampaign()?.coopSession?.mode !== 'guest';
  return (
    (state.dirty && canSaveDirtyCampaign) ||
    state.saveState === 'saving' ||
    autoSaveTimer !== null ||
    unsettledClosingSave() !== null ||
    inFlightLoad !== null
  );
}

/**
 * Test seam: drop the module-level load/save coordination between cases.
 * Production code never calls this - the guards live for the page's lifetime.
 */
export function __resetCampaignPersistenceCoordinationForTests(): void {
  confirmingTrade()?.finish();
  releaseUnsavedTrades();
  noteAskedFor(null);
  rosterWithoutRow = undefined;
  inFlightLoad = null;
  saveQueue = { tail: Promise.resolve() };
  noteClosingSave({ type: 'reset' });
  cleanSave = null;
  retryCount = 0;
  announcedFailureFor = null;
}

/**
 * The saved timestamp and origin device identify a particular write even when
 * another writer saves identical content. Pending markers saved by older
 * browsers need the same text, and the journal encoder would throw on
 * `undefined`, so the digest stays over `toCanonicalJson`.
 */
function sentEnvelopeDigest(envelope: SerializedCampaign): string {
  return sha256Sync(
    toCanonicalJson({
      schemaVersion: envelope.schemaVersion,
      campaignId: envelope.campaignId,
      savedAt: envelope.savedAt,
      originDeviceId: envelope.originDeviceId,
      body: envelope.body,
    }),
  );
}

/**
 * Compare the read-back record as written by the client. An ordinary PUT
 * retains the server's house rules, which are absent from the browser PUT.
 */
function storedEnvelopeDigest(record: SerializedCampaign): string {
  return sentEnvelopeDigest({
    ...record,
    body: withoutCampaignHouseRules(record.body),
  });
}

/** An in-memory attempt can reuse its time. Old markers stay the same size. */
const sentAt = new WeakMap<ISentWrite, string>();

/**
 * A save that would differ from the marker's last one only in its time takes
 * that time, so the digest stored for that one names this one too. A full
 * browser storage may have no room for another.
 */
function asLastSave(
  envelope: SerializedCampaign,
  baseVersion: number,
): SerializedCampaign {
  const last = readPendingWrite()?.save;
  if (last?.baseVersion !== baseVersion) return envelope;
  const savedAt = sentAt.get(last);
  if (!savedAt) return envelope;
  const again = { ...envelope, savedAt };
  return sentEnvelopeDigest(again) === last.digest ? again : envelope;
}

type PersistenceSet = Parameters<StateCreator<CampaignPersistenceStore>>[0];
type PersistenceGet = Parameters<StateCreator<CampaignPersistenceStore>>[1];

function dispatchSaveEvent(
  set: PersistenceSet,
  event: CampaignSaveEvent,
): void {
  // A fresh shallow result preserves Zustand notifications even for field no-ops.
  set((state) => ({ ...reduceCampaignSaveState(state, event) }));
}

function clearAutoSaveTimer(): void {
  if (autoSaveTimer !== null) {
    clearTimeout(autoSaveTimer);
    autoSaveTimer = null;
  }
  waitingRetry = null;
}

/** Drop a waiting retry and start the waits over; a debounced save stays. */
function restartSaveRetries(): void {
  if (waitingRetry !== null) clearAutoSaveTimer();
  retryCount = 0;
}

/** The server stored this copy: an autosave armed before it has nothing left. */
function noteStoredCopy(copiedAt: number): void {
  storedCopyAt = Math.max(storedCopyAt, copiedAt);
  if (autoSaveArmedAt < copiedAt) clearAutoSaveTimer();
}

/**
 * Try a failed or cancelled save again after the next wait, through the ordinary
 * save path and its version token. It sends nothing unless the same campaign
 * is still open with unsaved edits and no conflict. `command` is the save it
 * repeats.
 */
function armSaveRetry(
  set: PersistenceSet,
  get: PersistenceGet,
  campaignId: string,
  command?: object,
): void {
  // An edit made while the save was in flight has armed its own save.
  if (autoSaveTimer !== null && waitingRetry === null) return;
  clearAutoSaveTimer();
  const step = Math.min(retryCount, SAVE_RETRY_WAITS_MS.length - 1);
  retryCount += 1;
  const retry = (): void => {
    clearAutoSaveTimer();
    const { dirty, saveState, campaignId: bound } = get();
    const liveId = readLiveCampaign()?.id;
    if (!dirty || saveState === 'conflict') return;
    if (liveId !== campaignId || (bound ?? liveId) !== campaignId) return;
    void performSave(set, get, undefined, Infinity, command);
  };
  waitingRetry = retry;
  autoSaveTimer = setTimeout(retry, SAVE_RETRY_WAITS_MS[step]);
}

function isCampaignBlocked(id: string | null | undefined): boolean {
  return !!id && !!useCampaignDamageStore.getState().damaged[id];
}

function readLiveCampaign(): ICampaign | null {
  const store = getCampaignStoreForRoster();
  return store ? store.getState().campaign : null;
}

/**
 * The campaign store's own report of whether the campaign it holds came
 * from storage. This is a fact about the browser, never a claim about the
 * server, which is what makes it safe to base the adoption offer on.
 */
function readRehydratedCampaignId(): string | null {
  const store = getCampaignStoreForRoster();
  return store?.getState().rehydratedCampaignId ?? null;
}

/** The identity the browser's persisted copy currently claims. */
function readCachedCampaignKey(): ReturnType<typeof campaignCacheKeyOf> | null {
  const store = getCampaignStoreForRoster();
  return store?.getState().cachedCampaignKey ?? null;
}

/**
 * Stamps the identity of the record this client now holds. Called on
 * every authoritative read and write, so the cache's claim about itself
 * is only ever set from a record the server actually returned. With
 * `keepsCopy` the page goes on with its own copy, not with this record.
 */
function writeCachedCampaignKey(
  record: SerializedCampaign,
  keepsCopy = false,
): void {
  noteCampaignOnServer();
  const live = readLiveCampaign();
  if (live?.id === record.campaignId)
    noteCampaignHostRow(live.coopSession, record, keepsCopy);
  const store = getCampaignStoreForRoster();
  store?.getState().setCachedCampaignKey?.(campaignCacheKeyOf(record));
}

/** The unsaved-edit marker the persisted copy carries, or `null`. */
function readPendingWrite(): IPendingWrite | null {
  const store = getCampaignStoreForRoster();
  return store?.getState().pendingWrite ?? null;
}

/**
 * Keeps the marker in step with the persistence state. Runs synchronously
 * inside the dispatch that changed the state, which is inside the task that
 * made the edit: a document cannot unload between the campaign write and the
 * marker write. See `derivePendingWrite` for what each outcome means.
 */
function syncPendingWrite(
  state: CampaignSaveSnapshot,
  sent?: Pick<IPendingWrite, 'flush' | 'save'>,
): void {
  const store = getCampaignStoreForRoster();
  if (!store) return;
  const live = readLiveCampaign();
  const previous = readPendingWrite();
  let history = previous;
  if (state.dirty && cleanSave) {
    const clean = cleanSave;
    cleanSave = null;
    if (
      clean.isOpen() &&
      clean.campaignId === live?.id &&
      clean.baseVersion === state.baseVersion
    )
      history = clean.evidence();
  }
  const next = derivePendingWrite(
    {
      dirty: state.dirty,
      campaignId: state.campaignId,
      baseVersion: state.baseVersion,
      cachedBaseVersion: readCachedCampaignKey()?.revision,
      editSeq: state.editSeq,
      legacyUnadopted: state.legacyUnadopted,
      liveCampaignId: live?.id ?? null,
      liveIsCoop: isCoopCampaign(live),
    },
    history,
    sent,
  );
  if (next === undefined || pendingWritesEqual(previous, next)) return;
  store.getState().setPendingWrite?.(next);
}

/** The same for a host's copy. See `hostEditsAfter` for the transitions. */
function syncHostEdits(state: CampaignSaveSnapshot): void {
  const store = getCampaignStoreForRoster();
  if (!store) return;
  const { hostEdits = null, setHostEdits } = store.getState();
  const next = hostEditsAfter(state, readLiveCampaign(), hostEdits);
  if (next !== hostEdits) setHostEdits?.(next);
}

/** Installs `record`; a guest's page stays a guest's, whoever saved the record. */
function writeLiveCampaign(
  record: ICampaign,
  pendingSource?: CampaignPendingOutcomeSource,
  /** All edits stay on top, so a save that waits still has what it was for. */
  keepsEdits = false,
): void {
  const campaign = preserveGuestCoopSession(record, readLiveCampaign());
  if (!keepsEdits) {
    forgetHostTrade(campaign.id);
    installedCopy += 1;
  }
  replaceCampaignHostCopy(campaign);
  if (pendingSource === 'server' || pendingSource === 'server-only') {
    installServerCampaign(campaign, pendingSource);
    return;
  }
  const store = getCampaignStoreForRoster();
  store?.getState().switchCampaign(campaign, pendingSource);
}

interface IHostCopyReplaced {
  /** Battle results of the copy wait on the new campaign, not saved yet. */
  readonly waiting: boolean;
  /** It had results that the new campaign cannot take. */
  readonly lost: boolean;
}

/**
 * The one way another campaign takes the place of the open copy: the server's
 * row, or the last saved campaign after a refused save (without a `source`).
 * Nothing of a host's unsaved copy is merged into it but the battle results it
 * has neither waiting nor counted. Those wait for review on it, for the host to
 * save. A day on the copy puts back what it counted itself, so only the results
 * that still wait stay. Null when this is not a host's unsaved copy, or when a
 * row takes the place of a day that nothing was changed on since.
 */
function replaceLiveCampaign(
  campaign: ICampaign,
  source?: 'server',
): IHostCopyReplaced | null {
  const state = getCampaignStoreForRoster()?.getState();
  const here = openCampaignWithBattles();
  if (here?.id !== campaign.id || state?.hostEdits !== campaign.id) {
    writeLiveCampaign(campaign, source);
    return null;
  }
  if (isDayOnPage()) {
    const { pendingBattleOutcomes } = state;
    const queued = { ...campaign, pendingBattleOutcomes };
    const waiting = battlesOnlyHere(queued, campaign).kept.length > 0;
    const isFollowed = isDayFollowedByEdits();
    writeLiveCampaign(
      source ? withBattlesOnlyHere(campaign, queued) : campaign,
      source,
    );
    return source && !isFollowed ? null : { waiting, lost: false };
  }
  const { kept, lost } = battlesOnlyHere(here, campaign);
  // What a battle did only in the old copy goes with it, so nothing merges.
  writeLiveCampaign(withBattlesOnlyHere(campaign, here), 'server-only');
  return { waiting: kept.length > 0, lost: lost.length > 0 };
}

const RESULT_WAITS =
  'A battle result waits for review again and is not saved yet: choose Save Now to keep it.';

function resultNotice({ waiting, lost }: IHostCopyReplaced): string {
  return [
    waiting && RESULT_WAITS,
    lost &&
      'A battle result could not be kept: the saved campaign has another result for that battle, or this browser no longer has it.',
  ]
    .filter(Boolean)
    .join(' ');
}

/** Tells a host that a newer row took the place of an unsaved copy. */
function tellHostCopyReplaced({ waiting, lost }: IHostCopyReplaced): void {
  toast({
    message: [
      'The saved campaign is newer than your unsaved changes in this browser, so it was opened instead.',
      resultNotice({ waiting, lost }),
      'Check the campaign and make any other changes again.',
    ]
      .filter(Boolean)
      .join(' '),
    variant: 'warning',
    // Stays until it is closed when there is something to save or to look for.
    duration: waiting || lost ? 0 : 7000,
  });
}

/**
 * Whether the server's row has all of the open copy. Each window stamps its own
 * time, and what a row does not have yet is empty: its roster, its battles.
 */
function isLiveCopyOf(record: SerializedCampaign): boolean {
  const { campaignId, body } = record;
  const live = readLiveCampaign();
  return (
    live?.id === campaignId &&
    matchesFlushedCopy(
      { ...live, updatedAt: body.updatedAt },
      readLiveRosterSnapshot(campaignId),
      {
        ...body,
        pendingBattleOutcomes: body.pendingBattleOutcomes ?? [],
        processedBattleIds: body.processedBattleIds ?? [],
        rosterProjection: savedRosterOrEmpty(campaignId, body.rosterProjection),
      },
    )
  );
}

/**
 * A waiting result whose log this browser can no longer read is the server's
 * again, before the copy that holds it is judged or saved.
 */
function takeReadableLogs({ campaignId, body }: SerializedCampaign): void {
  const live = readLiveCampaign();
  if (live?.id !== campaignId) return;
  const pendingBattleOutcomes = withReadableLogs(
    live.pendingBattleOutcomes,
    body.pendingBattleOutcomes,
  );
  if (pendingBattleOutcomes !== live.pendingBattleOutcomes)
    installWaitingResults({ ...live, pendingBattleOutcomes });
}

function preserveGuestCoopSession(
  loadedCampaign: ICampaign,
  currentCampaign: ICampaign | null,
): ICampaign {
  if (
    currentCampaign?.id !== loadedCampaign.id ||
    currentCampaign.coopSession?.mode !== 'guest'
  ) {
    return loadedCampaign;
  }
  return {
    ...loadedCampaign,
    coopSession: currentCampaign.coopSession,
  };
}

function isCoopCampaign(campaign: ICampaign | null): boolean {
  return Boolean(campaign?.coopSession);
}

function readLiveRosterSnapshot(
  campaignId: string,
): SerializedCampaignRosterState | undefined {
  return snapshotCampaignRoster(campaignId, useCampaignRosterStore.getState());
}

function rosterUnitsOf(
  campaignId: string,
  rosterProjection: SerializedCampaignRosterState,
): IRosterUnitProjection[] {
  return backfillLegacyRosterUnitRefs(
    rosterProjection.units.map((unit) => ({ ...unit })),
    {
      campaignId,
      source: 'server-roster-projection-load',
    },
  );
}

/**
 * Brings an older campaign up to date once its roster is restored: the trades
 * of its crews, then legacy session-keyed combat states (T1). Both are
 * ordinary edits after the load, so autosave persists them.
 */
async function updateLoadedCampaign(
  id: string,
  response: Response,
  record: SerializedCampaign,
): Promise<void> {
  if (isCampaignBlocked(id)) return;
  recoverPilotTraining(id, useCampaignPersistenceStore.getState, record);
  let traded = false;
  if (!writeIfRoom(() => (traded = updateSeatTrades())) || traded)
    useCampaignPersistenceStore.getState().markDirty();
  await ensureCampaignCombatStateMigration();
  void addMissingSharedLog(id, response);
}

/** A retained campaign keeps its own roster, even an intentionally empty one. */
function ensureRosterOwner(
  campaignId: string,
  projection: SerializedCampaignRosterState | undefined,
): void {
  if (useCampaignRosterStore.getState().campaignId !== campaignId)
    restoreRosterProjection(campaignId, projection);
}

/** A server copy saved before the first roster has no pilots or units. */
function savedRosterOrEmpty(
  campaignId: string,
  projection: SerializedCampaignRosterState | undefined,
): SerializedCampaignRosterState {
  return projection ?? { campaignId, ...emptyRoster() };
}

/**
 * What the page held when it opened a row without a roster. The company can be
 * in this browser alone, so taking later changes back goes back to this. It is
 * in the browser storage too, because unsaved changes outlive a reload.
 */
let rosterWithoutRow: SerializedCampaignRosterState | undefined;

const openedRosterKey = (campaignId: string) =>
  `campaign-opened-roster:${campaignId}`;

const isUntouchedRoster = (
  roster: SerializedCampaignRosterState | undefined,
): boolean =>
  !roster?.units.length &&
  !roster?.pilots.length &&
  !roster?.missions.length &&
  !roster?.missionCount;

/** An empty note this page remembers gives way to a later one of another window. */
function openedRoster(
  campaignId: string,
): SerializedCampaignRosterState | undefined {
  const mine =
    rosterWithoutRow?.campaignId === campaignId ? rosterWithoutRow : undefined;
  if (!isUntouchedRoster(mine)) return mine;
  const stored = clientSafeStorage.getItem(openedRosterKey(campaignId));
  if (stored) rosterWithoutRow = JSON.parse(stored);
  return stored ? rosterWithoutRow : mine;
}

export function forgetOpenedRoster(campaignId: string): void {
  if (rosterWithoutRow?.campaignId === campaignId) rosterWithoutRow = undefined;
  clientSafeStorage.removeItem(openedRosterKey(campaignId));
}

/**
 * Notes the page's roster before a row without one replaces anything. A note
 * stands while the page has changes to take back: a read after a command, or
 * any read under a host's unsaved edits. All windows share it: one without the
 * company leaves the note of another alone, and one that has units of the saved
 * forces replaces an empty note, because its own may not have fitted.
 */
function noteOpenedRoster(
  { campaignId, body }: SerializedCampaign,
  refresh: boolean,
): void {
  const key = openedRosterKey(campaignId);
  if (body.rosterProjection) {
    clientSafeStorage.removeItem(key);
    return;
  }
  const roster = readLiveRosterSnapshot(campaignId);
  const noted = openedRoster(campaignId);
  const savedUnits = body.forces.flatMap(([, { unitIds }]) => unitIds);
  const hasCompany = roster?.units.some(({ unitId }) =>
    savedUnits.includes(unitId),
  );
  const mayReplace =
    (hasCompany && isUntouchedRoster(noted)) ||
    (!refresh &&
      !isUntouchedRoster(roster) &&
      getCampaignStoreForRoster()?.getState().hostEdits !== campaignId);
  if (!roster || (!mayReplace && noted)) return;
  rosterWithoutRow = roster;
  clientSafeStorage.removeItem(key);
  writeIfRoom(() => clientSafeStorage.setItem(key, JSON.stringify(roster)));
}

/** The roster of a row, or for one without any what the page opened it with. */
function savedRosterOrOpened(
  campaignId: string,
  projection: SerializedCampaignRosterState | undefined,
): SerializedCampaignRosterState {
  return savedRosterOrEmpty(campaignId, projection ?? openedRoster(campaignId));
}

/**
 * The roster a save sends: the page's. A campaign just created is saved before
 * the page starts its roster, so its first save starts an empty one and the
 * next ones repeat that of the last row. None is sent for a row without one
 * when the forces have units and the page's roster is untouched: that company
 * is in another browser, and an empty roster would replace it there.
 */
function rosterToSave(
  campaign: ICampaign,
  {
    baseVersion,
    lastPersistedCampaign,
    lastPersistedRoster,
  }: CampaignSaveSnapshot,
): SerializedCampaignRosterState | undefined {
  const saved =
    lastPersistedCampaign?.id === campaign.id ? lastPersistedRoster : undefined;
  const mine = readLiveRosterSnapshot(campaign.id);
  const isElsewhere =
    !saved &&
    isUntouchedRoster(mine) &&
    Array.from(campaign.forces.values()).some(({ unitIds }) => unitIds.length);
  if (isElsewhere) return undefined;
  return (
    mine ??
    saved ??
    (baseVersion === 0 ? savedRosterOrEmpty(campaign.id, undefined) : undefined)
  );
}

/** The server has this roster, so it is shown although its copy does not fit. */
function restoreRosterProjection(
  campaignId: string,
  rosterProjection: SerializedCampaignRosterState | undefined,
): void {
  forgetSentSave();
  if (!rosterProjection) {
    const roster = useCampaignRosterStore.getState();
    if (roster.campaignId !== campaignId) {
      writeIfRoom(() => roster.initRoster(campaignId));
    }
    return;
  }

  const roster = rosterOf(campaignId, rosterProjection);
  noteServerRoster();
  writeIfRoom(() => useCampaignRosterStore.setState(roster));
}

/** The roster the page shows for a saved one. */
function rosterOf(
  campaignId: string,
  rosterProjection: SerializedCampaignRosterState,
): CampaignRosterState {
  return {
    campaignId,
    units: rosterUnitsOf(campaignId, rosterProjection),
    pilots: rosterProjection.pilots.map((entry) =>
      normalizeRosterPilotDeparture(deserializeRosterEntry(entry)),
    ),
    missions: rosterProjection.missions.map((mission) => ({
      ...mission,
      deployedUnitIds: [...mission.deployedUnitIds],
    })),
    activeMissionId: rosterProjection.activeMissionId,
    missionCount: rosterProjection.missionCount,
  };
}

/**
 * The row behind a campaign a load put or left on the page. A copy that stands
 * can hold edits the row lacks, so by itself it does not prove what is saved.
 */
const rowsOfLoaded = new WeakMap<ICampaign, ICampaign>();

/** The open co-op campaign of this host differs from its row only in the roster. */
export function hostChangedOnlyRoster(
  campaignId: string,
  roster: CampaignRosterState = useCampaignRosterStore.getState(),
): boolean {
  const { lastPersistedCampaign, lastPersistedRoster } =
    useCampaignPersistenceStore.getState();
  const campaign = readLiveCampaign();
  if (
    campaign?.id !== campaignId ||
    campaign.coopSession?.mode !== 'host' ||
    roster.campaignId !== campaignId ||
    lastPersistedCampaign?.id !== campaignId
  )
    return false;
  return changedOnlyRoster(
    { campaign, roster },
    {
      campaign:
        rowsOfLoaded.get(lastPersistedCampaign) ?? lastPersistedCampaign,
      // A row without a roster does not say which units there were.
      roster: lastPersistedRoster
        ? rosterOf(campaignId, lastPersistedRoster)
        : roster,
    },
    heldCampaignHostState(campaignId),
  );
}

/**
 * What a read of `row` leaves of the unsaved roster of a co-op host:
 * - null when more than the roster can be lost: the campaign was changed too,
 *   or nothing here says what was saved. A day or a trade that is still being
 *   settled answers for the roster itself.
 * - `unchanged` when the host has no change of its own to lose: all that differs
 *   is what the room sent, or the edits were undone or are in the row.
 * - `replaced` when the row wins over edits of the roster alone.
 * - that roster, when `mayKeep` lets it go on top of the row.
 */
function hostRosterOver(
  row: SerializedCampaign,
  { coopSession }: ICampaign,
  { dirty, baseVersion, metadata, lastPersistedRoster }: CampaignSaveSnapshot,
  mayKeep: boolean,
): ReturnType<typeof withReadinessOf> | 'replaced' | 'unchanged' | null {
  const id = row.campaignId;
  const live = readLiveCampaign();
  const mine = useCampaignRosterStore.getState();
  if (
    // Without a roster in the last row, that of the page was never saved.
    (!dirty && lastPersistedRoster) ||
    live?.id !== id ||
    live.coopSession?.mode !== 'host' ||
    mine.campaignId !== id ||
    reopenedHostTrade(id) ||
    carriedTrades(baseVersion).length > 0
  )
    return null;
  const before = rosterOf(id, savedRosterOrEmpty(id, lastPersistedRoster));
  if (isDayRosterOnPage())
    return !isDayOnPage() && hostChangedOnlyRoster(id, before)
      ? 'unchanged'
      : null;
  if (!hostChangedOnlyRoster(id)) return null;
  // restoreRosterProjection keeps the roster of this campaign when the
  // server has never stored one. Only a real projection can replace it.
  if (!row.body.rosterProjection) return 'unchanged';
  const read = rosterOf(id, row.body.rosterProjection);
  if (isSameRoster(mine, before) || isSameRoster(mine, read))
    return 'unchanged';
  const merged = mayKeep && withSavedRecruits(before, read, mine);
  return merged &&
    metadata.instanceId === row.instanceId &&
    getCoopMatchId(live.coopSession) === getCoopMatchId(coopSession)
    ? withReadinessOf(read, merged)
    : 'replaced';
}

/**
 * Attach the stored fence to an outgoing envelope.
 *
 * Conditional, never an enumerable `undefined`: a client that has seen no
 * materialization must send exactly the envelope it sent before this
 * field existed, or every unfenced row would start carrying a key the
 * server strips anyway.
 */
function withSourceReplayFence(
  envelope: SerializedCampaign,
  fence: ICampaignSourceReplayFence | null,
): SerializedCampaign {
  return fence === null ? envelope : { ...envelope, sourceReplayFence: fence };
}

/**
 * Client-side migration.
 *
 * `migrateSerializedCampaign` needs a host instance id to backfill a
 * pre-D2 record, but the BROWSER is not a hosting server and must not
 * invent one. A record read from the server already carries its
 * instanceId; only a legacy browser-local snapshot lacks it, and for
 * that case the device id is a placeholder the server overwrites on the
 * next authoritative write (the same fallback `buildSerializedCampaign`
 * uses). Expressed once here rather than at each call site.
 */
function migrateClientRecord(record: SerializedCampaign): SerializedCampaign {
  return migrateSerializedCampaign(record, record.instanceId ?? getDeviceId());
}

export function deserializeCampaignRecord(
  record: SerializedCampaign,
): ICampaign {
  return deserializeCampaignBody(migrateClientRecord(record).body);
}

/** A save that got no answer, or a status a later attempt can get past. */
class RetryableSaveError extends Error {}

/** No answer, or only a part of one: the server may have stored the save. */
class UnansweredSaveError extends RetryableSaveError {}

/** A dropped connection or truncated JSON gives each browser's own wording. */
function saveUnanswered(error: unknown): never {
  if (error instanceof TypeError || error instanceof SyntaxError)
    throw new UnansweredSaveError('MekStation did not answer');
  throw new UnansweredSaveError(
    error instanceof Error ? error.message : 'save failed',
  );
}

type SaveAttemptResult =
  | {
      readonly status: 'saved';
      readonly record: SerializedCampaign;
      /** The write was refused: another window had saved the same content. */
      readonly elsewhere?: true;
      /** The stored write was followed by another change before its receipt. */
      readonly superseded?: boolean;
      readonly response: Response;
    }
  | { readonly status: 'refused'; readonly refusal: ICampaignSaveRefusal }
  | {
      readonly status: 'conflict';
      readonly conflictServerRecord: SerializedCampaign;
      readonly conflict: ICampaignSaveConflict | null;
    };

/**
 * Read a 409 body in the typed shape, falling back to the bare record.
 *
 * The fallback is not politeness to old servers: a client that threw on
 * an unexpected 409 body would turn a conflict it can safely recover from
 * into an error state, and the recovery - take the server's record - is
 * available either way. Absent typed fields surface as a null `conflict`
 * so the UI can say "changed elsewhere" without inventing a reason.
 */
function readConflictBody(body: unknown): {
  readonly record: SerializedCampaign;
  readonly conflict: ICampaignSaveConflict | null;
} {
  const typed = body as Partial<{
    kind: string;
    reason: string;
    recoveryAction: string;
    conflictingFields: readonly string[];
    currentVersion: number;
    current: SerializedCampaign;
  }>;
  if (
    typed?.kind === 'conflict' &&
    typeof typed.reason === 'string' &&
    typeof typed.recoveryAction === 'string' &&
    typeof typed.currentVersion === 'number' &&
    typed.current !== undefined
  ) {
    return {
      record: typed.current,
      conflict: {
        reason: typed.reason,
        recoveryAction: typed.recoveryAction,
        conflictingFields: typed.conflictingFields ?? [],
        currentVersion: typed.currentVersion,
      },
    };
  }
  return { record: body as SerializedCampaign, conflict: null };
}

/** The refusal in a `401`/`403` body, or `null` for any other body. */
export function readSaveRefusal(body: unknown): ICampaignSaveRefusal | null {
  const typed = body as Partial<{
    kind: string;
    code: string;
    reason: string;
    error: string;
    matchId: string;
  }> | null;
  if (
    typed?.kind !== 'refused' ||
    typeof typed.code !== 'string' ||
    typeof typed.error !== 'string'
  ) {
    return null;
  }
  return {
    code: typed.code,
    reason: typeof typed.reason === 'string' ? typed.reason : typed.code,
    // The 426 tells a browser tab to reload; the desktop shell serves the same
    // embedded build on reload, so it is told to update the app instead.
    message: lifecycleRefusalMessageFor(typed.code, typed.error, isElectron()),
    ...(typeof typed.matchId === 'string' && { matchId: typed.matchId }),
  };
}

/** The code of a save the server cannot take because of what it stores. */
export const CAMPAIGN_BLOCKED = 'CAMPAIGN_BLOCKED';

/** Why the server can take no save of this campaign, or null for a conflict. */
function readBlockedSave(body: unknown): ICampaignSaveRefusal | null {
  const { kind, reason, error } = body as Partial<
    Record<'kind' | 'reason' | 'error', unknown>
  >;
  return kind === 'blocked' && typeof error === 'string'
    ? { code: CAMPAIGN_BLOCKED, reason: String(reason), message: error }
    : null;
}

/**
 * The stored co-op bearer for the campaign's session as request headers, or
 * none. Read at request time, so a renewed sign-in is used by the next
 * write. The server, not this header, decides who may write: a missing or
 * wrong bearer is refused there.
 */
export function coopRecordAuthHeaders(
  campaign: Pick<ICampaign, 'coopSession'>,
): Record<string, string> {
  const stored = readCoopCampaignToken(getCoopMatchId(campaign.coopSession));
  return stored ? { Authorization: `Bearer ${stored.wireToken}` } : {};
}

async function putLiveCampaign(
  campaignId: string,
  baseVersion: number,
  state: CampaignSaveSnapshot,
  command: object,
  { save }: ICopyAtSave,
  options?: ICampaignSaveOptions,
): Promise<SaveAttemptResult> {
  const campaign = readLiveCampaign();
  if (!campaign) {
    throw new Error('no live campaign to save');
  }
  const current = asLastSave(
    withSourceReplayFence(
      buildSerializedCampaign(
        campaign,
        getDeviceId(),
        baseVersion + 1,
        rosterToSave(campaign, state),
      ),
      state.sourceReplayFence,
    ),
    baseVersion,
  );
  const headers = {
    'Content-Type': 'application/json',
    ...lifecycleRulesRequestHeaders(),
    ...coopRecordAuthHeaders(campaign),
    ...(options?.hostToken && { Authorization: `Bearer ${options.hostToken}` }),
  };
  // A co-op host names the log revision its campaign holds (2.3.61),
  // which the live host records as what the saved row now includes.
  const foldSequence =
    campaign.coopSession?.mode === 'host'
      ? heldCampaignHostFoldRevision(campaign.id, campaign.coopSession)
      : undefined;
  const { id, savedAt, json } = campaignWriteFor(
    command,
    current.savedAt,
    [headers, state.metadata.instanceId, state.editSeq],
    (at) =>
      JSON.stringify({
        envelope: { ...current, savedAt: at },
        baseVersion,
        foldSequence,
        pilotRecords: options?.pilotRecords,
      }),
  );
  // The queue ends after this save, whose turn it is.
  for (const carried of carriedTrades(baseVersion))
    if (carried !== options?.confirmTrade)
      noteTradeCarrier(carried, id, saveQueue.tail);
  const envelope = { ...current, savedAt };
  // Before the request leaves: the document may close before the answer. A day
  // and a trade settle their own save.
  const digest =
    save && !options?.pilotRecords && !options?.confirmTrade
      ? campaignWriteDigest(json)
      : undefined;
  if (save && digest)
    noteSentSave(save, {
      id,
      digest,
      envelope: sentEnvelopeDigest(envelope),
      baseVersion,
      matchId: getCoopMatchId(campaign.coopSession),
    });
  if (!isCoopCampaign(campaign)) {
    const editSeq = state.editSeq;
    const evidence = (): ISentWrite => {
      const sent = {
        baseVersion,
        editSeq,
        digest: sentEnvelopeDigest(envelope),
      };
      sentAt.set(sent, savedAt);
      return sent;
    };
    if (state.dirty) syncPendingWrite(state, { save: evidence() });
    else {
      // A second attempt can also lose its reply. Keep only the older
      // digests, not the complete envelopes of earlier attempts.
      const previous = cleanSave?.isOpen() ? cleanSave.evidence() : null;
      cleanSave = {
        campaignId,
        baseVersion,
        isOpen: whileOpen(),
        evidence: () =>
          withWriteEvidence({ campaignId, baseVersion, editSeq }, previous, {
            save: evidence(),
          }),
      };
    }
  }
  options?.confirmTrade?.noteSent(envelope.body, baseVersion);
  const sent: ISentCampaignSave = {
    envelope,
    instanceId: state.metadata.instanceId,
    devicePlaceholder:
      state.metadata.instanceId === state.metadata.originDeviceId,
    trade: !!options?.confirmTrade,
    includesPilotRecords: !!options?.pilotRecords,
  };
  const result = await putCampaignWithReceipt(
    `/api/campaigns/${encodeURIComponent(campaignId)}`,
    headers,
    json,
    {
      id,
      digest,
      campaignId,
      baseVersion,
      instanceId: sent.instanceId,
      rootForceId: envelope.body.rootForceId,
      unanswered: saveUnanswered,
      readResponse: (response, writeId) =>
        readCampaignSaveAnswer(sent, response, writeId),
    },
  );
  if (result.kind === 'answer') return result.answer;
  noteLogOfAnswer(campaignId, result.response);
  return {
    status: 'saved',
    record: result.record,
    superseded: result.record.version > result.writeVersion,
    response: result.response,
  };
}

/** Read the whole answer before the race settles. A late answer has no effects. */
async function readCampaignSaveAnswer(
  sent: ISentCampaignSave,
  response: Response,
  writeId: string | undefined,
): Promise<SaveAttemptResult> {
  // Also on a conflict: the row can be an earlier save whose answer was lost.
  noteLogOfAnswer(sent.envelope.campaignId, response);
  if (response.status === 409) {
    const body: unknown = await response.json();
    const blocked = readBlockedSave(body);
    if (blocked) return { status: 'refused', refusal: blocked };
    const { record, conflict } = readConflictBody(body);
    const answer = campaignSaveAnswer(sent, response, writeId, record);
    if (
      answer === 'invalid' ||
      (conflict && conflict.currentVersion !== record.version)
    )
      return saveUnanswered(new TypeError('Invalid campaign conflict'));
    if (answer === 'saved')
      return { status: 'saved', record, elsewhere: true, response };
    if (answer === 'superseded')
      return { status: 'saved', record, superseded: true, response };
    return { status: 'conflict', conflictServerRecord: record, conflict };
  }
  // 426/422 are the contract-rules reader gate (S1b): a typed refusal that
  // retrying cannot fix, kept like the live-host refusals.
  if (
    response.status === 401 ||
    response.status === 403 ||
    response.status === 426 ||
    response.status === 422
  ) {
    const refusal = readSaveRefusal(await response.json().catch(() => null));
    if (refusal) {
      return { status: 'refused', refusal };
    }
  }
  if (!response.ok) {
    const { status } = response;
    const message = `MekStation answered with error ${status}`;
    throw status >= 500 || status === 429 || status === 408
      ? new RetryableSaveError(message)
      : new Error(message);
  }
  try {
    const record = (await response.json()) as SerializedCampaign;
    if (campaignSaveAnswer(sent, response, writeId, record) !== 'saved')
      throw new TypeError('Invalid campaign save answer');
    return { status: 'saved', record, response };
  } catch (error) {
    return saveUnanswered(error);
  }
}

/**
 * What an answer with the saved row says about the log of its room. A row that
 * stands beside the log takes nothing more from it. Otherwise room state from
 * before this answer is not newer than its record.
 */
function noteLogOfAnswer(campaignId: string, response: Response): void {
  if (response.headers?.get?.(APART_FROM_LOG_HEADER))
    keepCampaignHostApart(campaignId);
  const head = response.headers?.get?.(CAMPAIGN_LOG_HEAD_HEADER);
  if (head) noteCampaignLogHead(campaignId, Number(head));
}

/**
 * The one client read of a campaign record.
 *
 * Extracted so the post-flush reconciliation reads through exactly the
 * path a load uses - same route, same no-store policy - instead of
 * opening a second read surface that could drift from it.
 */
export async function fetchCampaignRecord(
  id: string,
  signal?: AbortSignal,
  /** A save to ask a receipt for, also while another campaign is open. */
  sent?: IHostSaveProof,
): Promise<Response> {
  const live = readLiveCampaign();
  const host = sent && readCoopCampaignToken(sent.matchId);
  const response = await fetch(`/api/campaigns/${encodeURIComponent(id)}`, {
    cache: 'no-store',
    headers: {
      ...lifecycleRulesRequestHeaders(),
      ...(live?.id === id &&
        live.coopSession?.mode === 'host' &&
        coopRecordAuthHeaders(live)),
      ...(host && { Authorization: `Bearer ${host.wireToken}` }),
      ...(sent && {
        [CAMPAIGN_WRITE_ID_HEADER]: sent.id,
        [CAMPAIGN_WRITE_DIGEST_HEADER]: sent.digest,
      }),
    },
    signal,
  });
  noteLogOfAnswer(id, response);
  return response;
}

/** Verify a save without installing its campaign over the open one. */
export async function readServerCopy(
  id: string,
  signal?: AbortSignal,
): Promise<SerializedCampaign | null> {
  try {
    const response = await fetchCampaignRecord(id, signal);
    const record = (await response.json()) as SerializedCampaign;
    return response.ok &&
      record.campaignId === id &&
      record.body?.id === id &&
      Number.isSafeInteger(record.version)
      ? record
      : null;
  } catch {
    return null;
  }
}

/** The version of the row the server holds, or null if it cannot be read. */
export async function readServerVersion(id: string): Promise<number | null> {
  return (await readServerCopy(id))?.version ?? null;
}

/**
 * The server's record once no save that sent `trade` can change it any more,
 * else null. A row newer than `baseVersion` has stored one of them or refuses
 * them all by its version. At the same version one can still be on its way, so
 * the server has to rule them out first. Runs in the save queue: nothing is
 * sent meanwhile.
 */
async function readDecidedRow(
  campaign: ICampaign,
  baseVersion: number,
  instanceId: string | null,
  trade: ITradeConfirmation | undefined,
): Promise<SerializedCampaign | null> {
  const source = {
    campaignId: campaign.id,
    rootForceId: campaign.rootForceId,
    instanceId,
  };
  const read = async (): Promise<SerializedCampaign | null> => {
    const record = await checkCampaignWrite((signal) =>
      readServerCopy(campaign.id, signal),
    );
    return record &&
      matchesCampaignWriteSource(record, source) &&
      canLoadCampaignRecord(record, campaign.id) &&
      record.version >= baseVersion
      ? record
      : null;
  };
  const record = await read();
  if (record?.version !== baseVersion) return record;
  // A reopened browser copy has no complete list of the previous page's
  // writes. Spending just this page's IDs cannot rule out an earlier save.
  if (!trade) return null;
  const outcome = await askCampaignWrites(
    source,
    trade,
    coopRecordAuthHeaders(campaign),
  );
  if (outcome === 'spent') return record;
  return outcome === 'stored' ? read() : null;
}

function applySavedRecord(
  set: PersistenceSet,
  record: SerializedCampaign,
  savedEditSeq?: number,
  keepsCopy = false,
): void {
  // An acknowledged record supersedes whatever a best-effort flush may
  // have written: there is nothing left for a later visible transition to
  // reconcile against.
  noteClosingSave({ type: 'settled' });
  cleanSave = null;
  const persistedCampaign = deserializeCampaignRecord(record);
  noteTrainingSaved(record, readCachedCampaignKey()?.instanceId == null);
  writeCachedCampaignKey(record, keepsCopy);
  dispatchSaveEvent(set, {
    type: 'save-acknowledged',
    record,
    campaign: persistedCampaign,
    savedEditSeq,
  });
}

type AddedOrders = (campaign: ICampaign) => ICampaign;
type AddedOrdersFollower = (
  add: AddedOrders,
  from: ICampaign,
  to: ICampaign,
) => void;

let ordersAdded: AddedOrdersFollower | null = null;

/**
 * Tells a day that waits for its own save which orders an earlier save put
 * under it: a refusal takes the day back to a campaign that has them too. One
 * day is saved at a time. Returns how to stop.
 */
export function followAddedOrders(follow: AddedOrdersFollower): () => void {
  ordersAdded = follow;
  return () => {
    if (ordersAdded === follow) ordersAdded = null;
  };
}

/**
 * The first save of a co-op campaign can come back with orders of the log that
 * the page had not heard of: the server adds their money and days to what was
 * sent. The page takes them with the version that has them, or its next save
 * would undo them. A copy nobody changed since is replaced by the record, one
 * with later changes gets the money added under them and moves to the record's
 * date, unless the host is there already. Orders the room put on the campaign
 * since the save was sent are there already, and only the rest is added. When
 * the room's state can include the save itself, or the answer lacks its orders,
 * only the connection knows what is missing: false, and nothing is changed.
 */
function takeAddedOrders(
  record: SerializedCampaign,
  sent: ICampaign,
  /** What `sent` was built on, by identity. */
  builtOn: ReturnType<typeof heldCampaignHostFunds>,
  /** Only the save that stores the row can come back with orders. */
  isFirst: boolean,
  isUnchanged: boolean,
): boolean {
  if (sent.coopSession?.mode !== 'host') return true;
  const heard = heldCampaignHostFunds(sent.id);
  if (
    heard !== builtOn &&
    !(isFirst && builtOn && showsOrdersBeforeHostRow(sent.id))
  )
    return false;
  const { body } = record;
  const added =
    body.finances.balance -
    sent.finances.balance.amount -
    (heard && builtOn ? heard.balance - builtOn.balance : 0);
  const isLater = Date.parse(body.currentDate) !== sent.currentDate.getTime();
  if (added === 0 && !isLater) return true;
  // The copy goes to the browser's storage with what it is built on.
  noteCampaignHostRow(sent.coopSession, record);
  const live = readLiveCampaign();
  if (isUnchanged) {
    writeLiveCampaign(deserializeCampaignRecord(record), 'server', true);
    restoreRosterProjection(
      sent.id,
      savedRosterOrEmpty(sent.id, body.rosterProjection),
    );
  } else if (live?.id === sent.id) {
    const store = getCampaignStoreForRoster();
    const change = (campaign: ICampaign): ICampaign => ({
      ...campaign,
      ...campaignDateFrom(campaign, new Date(body.currentDate)),
      finances: {
        ...campaign.finances,
        balance: new Money(campaign.finances.balance.amount + added),
      },
    });
    const changed = change(live);
    ordersAdded?.(change, live, changed);
    if (store) installProjectedServerCampaign(store, changed);
  }
  return true;
}

type CoopSaveEffect =
  | 'undone'
  | 'unsaved'
  | 'unchanged'
  | 'kept'
  | IHostCopyReplaced;

/**
 * Puts a co-op campaign back after a refused or failed save: to the server's
 * record when the refusal carried one (its campaign, roster projection,
 * version, metadata, fence and cache key), otherwise to the last persisted
 * campaign, and clears dirty. With neither, nothing was put back: the campaign
 * was never saved, so its changes stay unsaved. A battle result that only the
 * open copy had waits on what was put back, unsaved. Cancels the armed save.
 * Reports what happened to the local edits, if there were any.
 */
function rollbackCoopCampaign(
  set: PersistenceSet,
  get: PersistenceGet,
  fallbackServerRecord?: SerializedCampaign,
  dayOwnsRoster = false,
): CoopSaveEffect {
  // Read before the restore below, which the wiring marks as an edit.
  const { dirty: undone, lastPersistedCampaign, lastPersistedRoster } = get();
  const migrated =
    fallbackServerRecord && migrateClientRecord(fallbackServerRecord);
  const rollbackCampaign = migrated
    ? deserializeCampaignBody(migrated.body)
    : lastPersistedCampaign;
  let replaced: IHostCopyReplaced | null = null;
  if (rollbackCampaign) {
    replaced = replaceLiveCampaign(rollbackCampaign);
    // A failed day has its own snapshot. It undoes only that day's writes
    // and keeps later changes from another writer. A 409 still supplies a
    // newer server roster, which takes precedence over either snapshot.
    if (migrated || !dayOwnsRoster)
      restoreRosterProjection(
        rollbackCampaign.id,
        savedRosterOrOpened(
          rollbackCampaign.id,
          migrated ? migrated.body.rosterProjection : lastPersistedRoster,
        ),
      );
  }
  if (migrated) {
    // The live campaign IS this record now, so the cache names it. Left at
    // the pre-rollback revision, the next refresh would read this same row,
    // judge the copy diverged and replace the live campaign - dropping a
    // co-op effect folded onto it since (U35f).
    writeCachedCampaignKey(migrated);
    dispatchSaveEvent(set, {
      type: 'coop-rollback-record-installed',
      record: migrated,
      campaign: rollbackCampaign,
    });
  }
  clearAutoSaveTimer();
  if (rollbackCampaign)
    dispatchSaveEvent(set, { type: 'coop-rollback-settled', undone });
  if (replaced?.waiting) get().markDirty();
  if (replaced?.waiting || replaced?.lost) return replaced;
  if (!undone) return 'unchanged';
  return rollbackCampaign ? 'undone' : 'unsaved';
}

/** A solo campaign can append to the saved ledger but cannot rewrite it. */
function localLedgerMatches(
  record: SerializedCampaign,
  live: ICampaign | null,
): boolean {
  return (
    !!record.body.coopSession ||
    (live?.id === record.campaignId &&
      preservesSavedLedger(
        record.body.finances.transactions,
        live.finances.transactions,
      ))
  );
}

/** A load and a refused save must agree on which local changes may be kept. */
function decideLocalCopy(
  record: SerializedCampaign,
  marker: IPendingWrite | null,
  editedBeforeLoad: boolean,
) {
  const live = readLiveCampaign();
  return decidePendingWrite({
    marker,
    liveCampaignId: live?.id ?? null,
    liveIsCoop: isCoopCampaign(live),
    cachedInstanceId: readCachedCampaignKey()?.instanceId ?? null,
    record,
    digestOf: () => storedEnvelopeDigest(record),
    editedBeforeLoad,
    localLedgerMatches: () => localLedgerMatches(record, live),
    localCopyMatchesFlush: () =>
      live !== null &&
      matchesFlushedCopy(
        live,
        readLiveRosterSnapshot(record.campaignId),
        record.body,
      ),
  });
}

/** An earlier write may have landed even though its answer never arrived. */
function adoptOwnRefusingRow(
  set: PersistenceSet,
  campaignId: string,
  refusedBy: SerializedCampaign,
): 'resend' | 'held' | 'unrelated' {
  const marker = readPendingWrite();
  if (!marker || refusedBy.campaignId !== marker.campaignId) return 'unrelated';
  const record = migrateClientRecord(refusedBy);
  // Never adopt as clean: the refused write is still owed.
  const decision = decideLocalCopy(record, marker, true);
  if (decision.kind === 'conflict' && decision.cause === 'ledger-diverged') {
    dispatchSaveEvent(set, {
      type: 'pending-write-conflicted',
      record,
      localBaseVersion: decision.localBaseVersion,
      ledgerDiverged: true,
    });
    return 'held';
  }
  if (decision.kind !== 'keep-local' || !decision.viaFlush) return 'unrelated';
  // A flush against this base is decided too: it was this row or it lost.
  noteClosingSave({ type: 'settled' });
  writeCachedCampaignKey(record);
  dispatchSaveEvent(set, {
    type: 'pending-write-adopted',
    campaignId,
    editSeq: lastEditSeq(marker),
    record,
    campaign: deserializeCampaignRecord(record),
  });
  return 'resend';
}

/**
 * The server stored a campaign that was left meanwhile. The other windows hear
 * of it, the copy put aside for it owes nothing more, and a page that has
 * opened it again reads the record, which can be newer than what it read then.
 * An unsaved edit there is saved as usual, and that save knows this one by the
 * pending-write marker. A copy the server did not have before has no marker:
 * an edit made in it after the save was sent goes on from the new record. When
 * another writer has changed that record since (`superseded`), such an edit is
 * based on the row this save wrote and conflicts with the newer one. A host's
 * copy has no marker either: `followsSave` tells whether it goes on from `sent`.
 */
async function settleLeftSave(
  set: PersistenceSet,
  get: PersistenceGet,
  record: SerializedCampaign,
  sent: ICopyAtSave,
  /** The whole copy that was sent. The record can hold more. */
  { body }: SerializedCampaign,
  superseded = false,
): Promise<void> {
  const { campaignId, version } = record;
  const base = superseded
    ? { ...record, version: sent.baseVersion + 1 }
    : record;
  noteTrainingSaved(record, sent.baseVersion === 0);
  announceCampaignSave({ campaignId, version });
  // A load on its way may have read the row before this save. It then needs the
  // copy put aside, and takes it.
  await inFlightLoad;
  const editSeq = lastEdits.get(campaignId) ?? 0;
  const later =
    sent.baseVersion === 0 && editSeq > sent.editSeq
      ? { campaignId, baseVersion: base.version, editSeq }
      : null;
  const landed =
    version === sent.baseVersion + 1 && sameChange({ ...record, body }, record);
  noteEditsSaved(campaignId, sent, campaignCacheKeyOf(base), later, landed);
  const { baseVersion, refreshAfterCommittedCommand } = get();
  const live = readLiveCampaign();
  if (
    later &&
    baseVersion === 0 &&
    live?.id === campaignId &&
    !isCoopCampaign(live)
  ) {
    writeCachedCampaignKey(base);
    dispatchSaveEvent(set, { type: 'legacy-adopted' });
    if (superseded) {
      dispatchSaveEvent(set, {
        type: 'pending-write-conflicted',
        record,
        localBaseVersion: base.version,
      });
      return;
    }
    dispatchSaveEvent(set, {
      type: 'pending-write-adopted',
      campaignId,
      editSeq,
      record,
      campaign: deserializeCampaignRecord(record),
    });
    armAutoSaveTimer(set, get);
    return;
  }
  if (baseVersion >= version) return;
  // Confirm just the base of the copy. A later edit, including a roster change
  // during the read, must still be saved by the player.
  if (landed && maySaveOver(get(), record, sent)) {
    endReview(campaignId);
    writeCachedCampaignKey(record, true);
    dispatchSaveEvent(set, {
      type: 'record-loaded',
      campaignId,
      record,
      campaign: deserializeCampaignRecord(record),
      keepsUnsaved: true,
    });
  }
  // A newer row has all that was sent. The copy owes nothing if it is still
  // that, or if it has heard what the row has besides.
  const saved =
    superseded && !isLiveCopyOf(record) ? { ...record, body } : record;
  if (!mayReadBack(get, saved)) return;
  const generation = loadGeneration;
  void refreshAfterCommittedCommand(
    { kind: 'committed', state: { campaignId } },
    { isCurrent: () => generation === loadGeneration, savedCopy: saved },
  );
}

/** Whether the open copy is still the one of `sent`, on the row it was sent to,
 * with edits that a save can now put over `record`. A copy that waits for the
 * player's choice names that row only in its key. */
function maySaveOver(
  { dirty, campaignId, conflictServerRecord }: CampaignSaveSnapshot,
  record: SerializedCampaign,
  sent: ICopyAtSave,
): boolean {
  const key = readCachedCampaignKey();
  return (
    dirty &&
    campaignId === record.campaignId &&
    key?.revision === sent.baseVersion &&
    key.instanceId === record.instanceId &&
    (conflictServerRecord?.version ?? 0) <= record.version &&
    followsSave(campaignId, sent)
  );
}

/** Check before installing the row. The installation itself changes the copy. */
function mayReadBack(get: PersistenceGet, saved: SerializedCampaign): boolean {
  return (
    !get().dirty || (isCoopCampaign(readLiveCampaign()) && isLiveCopyOf(saved))
  );
}

function notifyFailedSave(message: string, duration = 7000): void {
  toast({ message, variant: 'error', duration });
}

const COOP_SAVE_EFFECTS: Record<Extract<CoopSaveEffect, string>, string> = {
  undone: ' Your local change was rolled back.',
  unchanged: '',
  unsaved: ' Your changes are not saved.',
  kept: ' Your changes are kept in this browser. Open that campaign again to save them.',
};

/** What a failed save of a campaign that was left meanwhile leaves of it. */
function effectAfterLeaving({ id }: ICampaign): CoopSaveEffect | undefined {
  if (readLiveCampaign()?.id !== id)
    return hasLeftCopy(id) ? 'kept' : undefined;
  return useCampaignPersistenceStore.getState().dirty ? 'unsaved' : undefined;
}

/**
 * Tells the player that a co-op save failed, and that the change was rolled
 * back, or only that it is not saved when no copy was put back. Without an
 * `effect` the campaign was left, and this says where its changes are.
 */
function tellCoopSaveFailure(
  campaign: ICampaign | null,
  message: string,
  options?: ICampaignSaveOptions,
  effect?: CoopSaveEffect,
): void {
  if (!campaign?.coopSession || options?.quiet) return;
  const outcome = effect ?? effectAfterLeaving(campaign);
  const detail =
    typeof outcome === 'object'
      ? `${COOP_SAVE_EFFECTS.undone} ${resultNotice(outcome)}`
      : ((outcome && COOP_SAVE_EFFECTS[outcome]) ?? '');
  notifyFailedSave(
    `Co-op campaign save failed: ${message.replace(/\.$/, '')}.${detail}`,
    typeof outcome === 'object' ? 0 : undefined,
  );
}

/**
 * Queue one write behind any write already running. Serializing is what makes
 * `baseVersion` a usable compare-and-swap token: concurrent callers otherwise
 * read the same token and every caller after the first is rejected as stale.
 * An autosave passes its place in `saveOrder`, and is skipped when a save before
 * it in the queue has stored a later copy. So is a co-op save that has nothing
 * to send but the campaign: it is answered with the record of that copy, which
 * has everything it was asked for. Sent again it could fail, and the player
 * would repeat what is stored. Any other save always runs. Every call is a
 * `command` of its own, except the retries of one: they name it.
 */
function performSave(
  set: PersistenceSet,
  get: PersistenceGet,
  options?: ICampaignSaveOptions,
  armedAt = Infinity,
  command: object = options?.confirmTrade ?? {},
  // Keep the original request if it yields its queue position to a trade.
  waiting?: { readonly at: number; readonly takenBack: number },
): Promise<CampaignPersistenceSaveResult> {
  const queue = saveQueue;
  const afterTrade = (
    trade: Pick<ITradeConfirmation, 'settled' | 'current'>,
    requested = waiting,
  ) =>
    trade.settled.then(() =>
      queue === saveQueue && trade.current()
        ? performSave(set, get, options, armedAt, command, requested)
        : { status: 'error' as const, errorMessage: CAMPAIGN_LEFT },
    );
  const trade = tradeBeforeSave(options);
  if (trade) return afterTrade(trade);
  const asked = readLiveCampaign();
  const sameVisit = whileOpen();
  const isOpen = () => queue === saveQueue && sameVisit();
  const copyAtRequest = waiting?.takenBack ?? editsTakenBack();
  const askedAt = waiting?.at ?? (saveOrder += 1);
  const tradeAtRequest = confirmingTrade();
  const queued = queue.tail.then(async () => {
    if (armedAt < storedCopyAt) return { status: 'skipped' } as const;
    const { storedCopy } = queue;
    if (
      !options &&
      isCoopCampaign(asked) &&
      storedCopy &&
      storedCopy.record.campaignId === asked?.id &&
      storedCopy.at > askedAt &&
      storedCopy.takenBack === copyAtRequest
    )
      return { status: 'saved', record: storedCopy.record } as const;
    // A load in flight is about to replace `baseVersion`; writing before it
    // lands sends a version the server has already superseded. Another load can
    // take its place meanwhile, and a read started below would cancel that one.
    while (inFlightLoad !== null) await inFlightLoad;
    const opening = isOpen() ? openStoredCopy(set, get) : null;
    const unopened = opening && (await opening);
    // The player can have asked for another campaign during that read.
    while (inFlightLoad !== null) await inFlightLoad;
    if (!isOpen()) {
      tellCoopSaveFailure(asked, CAMPAIGN_LEFT, options);
      return { status: 'error', errorMessage: CAMPAIGN_LEFT } as const;
    }
    if (
      !options?.confirmTrade &&
      copyAtRequest !== editsTakenBack() &&
      isCoopCampaign(asked)
    ) {
      // A preceding refusal replaced this edit. Saving the replacement
      // would report the lost edit as committed and advance the wrong row.
      const errorMessage =
        'An earlier co-op save failed. Try this change again.';
      tellCoopSaveFailure(asked, errorMessage, options, 'undone');
      return { status: 'error', errorMessage } as const;
    }
    return runSave(set, get, tradeAtRequest, command, options, unopened);
  });
  // The chain must survive a rejected write, or one failure would wedge every
  // later save. `runSave` resolves its own errors, so this is belt-and-braces.
  queue.tail = queued.catch(() => undefined);
  // Wait on the caller's promise alone. The confirming PUT and its retries
  // must be able to pass the deferred save in the queue.
  return queued.then((result) =>
    'status' in result
      ? result
      : afterTrade(result, { at: askedAt, takenBack: copyAtRequest }),
  );
}

/**
 * A page that never read the server's record knows no version to write at, and
 * the server would refuse its write as somebody else's. When the page has only
 * a stored copy of a campaign the server has had, read the record first. Null
 * when there is nothing to read; else null once the save can go on, or why the
 * record could not be read.
 *
 * Only for a change the read keeps or shows as a conflict: one marked dirty in
 * a campaign that is not co-op. Any other is replaced by the newer record, and
 * the save would then report the lost change as saved; the server refuses it.
 */
function openStoredCopy(
  set: PersistenceSet,
  get: PersistenceGet,
): Promise<string | null> | null {
  const live = readLiveCampaign();
  const id = live?.id;
  if (
    !id ||
    isCampaignBlocked(id) ||
    isCoopCampaign(live) ||
    !get().dirty ||
    get().baseVersion > 0 ||
    readRehydratedCampaignId() !== id ||
    readCachedCampaignKey() === null
  )
    return null;
  return startLoad(set, get, id).then((opened) => {
    const { errorMessage, saveState } = get();
    // Still `saving`: another load took this one's place before it answered.
    return !opened && (saveState === 'error' || saveState === 'saving')
      ? (errorMessage ?? 'load failed')
      : null;
  });
}

/**
 * One write of the live campaign at `baseVersion`. A saved answer is adopted
 * unless a read already adopted a newer row for this campaign. A refusal by an
 * earlier write of ours is followed by one more write at its version; any other
 * refusal records the conflict and rolls a co-op campaign back to the server
 * record with a toast; a failure records the error and rolls a co-op campaign
 * back to its last persisted copy. An answer for a campaign that was left
 * meanwhile only goes to the caller.
 */
async function runSave(
  set: PersistenceSet,
  get: PersistenceGet,
  tradeAtRequest: ITradeConfirmation | undefined,
  command: object,
  options?: ICampaignSaveOptions,
  /** Why the record this save builds on could not be read. */
  unopened: string | null = null,
  mayResend = true,
): Promise<CampaignPersistenceSaveResult | ITradeConfirmation> {
  // A trade can start while this write is queued or awaiting a 409. Only
  // a save requested during that trade can be a later host edit. Yield the
  // slot before either attempt reads a newer trade's provisional copy. The
  // same goes for a later edit once the server settles the trade it carries.
  const pending = confirmingTrade();
  if (
    pending &&
    (pending !== tradeAtRequest ||
      (!options?.confirmTrade && isSettlingWrites(pending))) &&
    pending.current()
  )
    return pending;
  // Check when the queued write actually runs, after any load has decided
  // pending-write adoption. Save now cannot bypass the held local conflict.
  const held = get();
  if (isPendingWriteConflict(held)) {
    return held.conflictServerRecord
      ? {
          status: 'conflict',
          conflictServerRecord: held.conflictServerRecord,
          conflict: held.saveConflict,
        }
      : { status: 'skipped' };
  }
  // The read that shows the server's version failed, so the choice is still open.
  if (isReviewOpen(readLiveCampaign()?.id)) {
    const errorMessage =
      'These changes wait for your choice. Reload the page to compare them with the server version.';
    dispatchSaveEvent(set, { type: 'operation-failed', message: errorMessage });
    return { status: 'error', errorMessage };
  }
  const campaign = readLiveCampaign();
  const campaignId = get().campaignId ?? campaign?.id ?? null;
  // Explicit writers (creation, co-op host actions, Save now and renewal)
  // may be clean. The cause of an automatic save is owned by the bridge.
  if (!campaign || !campaignId) {
    return { status: 'skipped' };
  }
  if (isCampaignBlocked(campaignId)) {
    // A skipped save counts as a successful local commit for legacy campaigns.
    // Here the edit must stay pending without claiming it was committed.
    const message = 'This campaign is read only.';
    return {
      status: 'error',
      errorMessage: message,
      refusal: { code: CAMPAIGN_BLOCKED, reason: CAMPAIGN_BLOCKED, message },
    };
  }
  // An unadopted legacy copy must not become a server source by
  // accident. A plain create stamps a journal-native cutover marker, which
  // asserts the campaign's whole history lives in a journal that holds
  // none of it - and the D10 rollback law reads that same field. Adoption
  // is an explicit act through `adoptLegacyCampaign`.
  if (get().legacyUnadopted) {
    return { status: 'skipped' };
  }
  // A guest follows the host's record and never writes it.
  if (campaign.coopSession?.mode === 'guest') {
    return {
      status: 'error',
      errorMessage: 'Only the host can change this campaign.',
    };
  }
  // A rollback or a take-server choice can discard this trade while its save
  // waits in the queue. Never send the replacement as proof of the trade.
  if (options?.confirmTrade?.recovered)
    return { status: 'saved', record: options.confirmTrade.recovered };
  if (options?.confirmTrade && !options.confirmTrade.current())
    return { status: 'skipped' };
  const baseVersion = get().baseVersion;
  const savedEditSeq = get().editSeq;
  const rosterAtSave = useCampaignRosterStore.getState();
  const sent = copyAtSave(baseVersion, savedEditSeq);
  const builtOn = heldCampaignHostFunds(campaignId);
  const queue = saveQueue;
  const copiedAt = (saveOrder += 1);
  const takenBack = editsTakenBack();
  // A load or reset during the request owns what happens next: no retry.
  const generation = loadGeneration;
  const isOpen = whileOpen();
  // The trade confirms this copy itself. Do not let a queued debounce or an
  // earlier retry answer for it. A subsequent edit arms its own save.
  if (waitingRetry !== null || options?.confirmTrade) clearAutoSaveTimer();
  dispatchSaveEvent(set, { type: 'operation-started' });

  try {
    if (unopened !== null) throw new RetryableSaveError(unopened);
    const attempt = await putLiveCampaign(
      campaignId,
      baseVersion,
      get(),
      command,
      sent,
      options,
    );
    if (
      attempt.status !== 'saved' &&
      options?.confirmTrade &&
      isOpen() &&
      !options.confirmTrade.current()
    )
      return { status: 'skipped' };
    if (attempt.status !== 'saved') {
      // The row that this copy waits for a choice about is another writer's.
      if (attempt.status === 'conflict' && followsSave(campaignId, sent))
        endReview(campaignId);
      forgetRefusedSave(campaignId, sent);
    }
    if (attempt.status === 'refused') {
      // Not rolled back and not cleared: the server holds nothing newer, so
      // the local change is still the player's and stays pending (dirty) for
      // a window that can save it. The card shows the reason.
      if (isOpen()) {
        // A later visit may already have read a repaired campaign.
        if (attempt.refusal.code === CAMPAIGN_BLOCKED)
          noteCampaignBlocked(campaignId);
        dispatchSaveEvent(set, {
          type: 'save-refused',
          refusal: attempt.refusal,
        });
        // Before a queued save can send the day.
        if (options?.undoRefusedDay?.(attempt.refusal.code)) undoneDays += 1;
      } else tellCoopSaveFailure(campaign, attempt.refusal.message, options);
      return {
        status: 'error',
        errorMessage: attempt.refusal.message,
        refusal: attempt.refusal,
      };
    }
    if (attempt.status === 'saved') {
      queue.storedCopy = { at: copiedAt, takenBack, record: attempt.record };
      if (!isOpen()) {
        const envelope = buildSerializedCampaign(
          campaign,
          getDeviceId(),
          baseVersion + 1,
          snapshotCampaignRoster(campaignId, rosterAtSave),
        );
        void settleLeftSave(
          set,
          get,
          attempt.record,
          sent,
          envelope,
          attempt.superseded,
        );
        return { status: 'saved', record: attempt.record };
      }
      restartSaveRetries();
      announcedFailureFor = null;
      // A read that adopted a NEWER row while this write was in flight (a
      // load waits for no save) already holds a record the row moved to
      // after this one - only a write built on this one could move it.
      // Applying this older answer would put baseVersion back behind the
      // row and turn the next save into a 409.
      const held = get();
      if (
        held.campaignId === attempt.record.campaignId &&
        held.baseVersion > attempt.record.version
      ) {
        noteStoredCopy(copiedAt);
        dispatchSaveEvent(set, { type: 'older-save-acknowledged' });
        return { status: 'saved', record: attempt.record };
      }
      const { record } = attempt;
      const follows = followsSave(campaignId, sent);
      // A read brought this very row first and decided what stays on top of it,
      // or it brought a newer one, which waits for the player's choice.
      if (
        campaign.coopSession?.mode === 'host' &&
        !attempt.superseded &&
        !options?.confirmTrade &&
        baseVersion < record.version &&
        held.campaignId === record.campaignId &&
        (held.baseVersion === record.version ||
          (follows &&
            isReviewOpen(campaignId) &&
            (held.conflictServerRecord?.version ?? 0) > record.version))
      ) {
        noteStoredCopy(copiedAt);
        if (held.baseVersion === record.version)
          dispatchSaveEvent(set, { type: 'older-save-acknowledged' });
        return { status: 'saved', record };
      }
      if (attempt.response.ok)
        noteCampaignChangesSupport(record, attempt.response);
      const rosterChanged = useCampaignRosterStore.getState() !== rosterAtSave;
      let keepsCopy = false;
      if (attempt.superseded) {
        // A load can install this same head while the PUT is still pending.
        // Its edits and any later conflict belong to that newer copy.
        if (
          held.baseVersion === record.version &&
          held.metadata.instanceId === record.instanceId
        ) {
          noteStoredCopy(copiedAt);
          return { status: 'saved', record };
        }
        // The receipt proves the action, but the GET is a later whole row.
        // It can replace the sent copy only while all its local edits stand.
        if (
          held.editSeq !== savedEditSeq ||
          readLiveCampaign() !== campaign ||
          rosterChanged
        ) {
          noteStoredCopy(copiedAt);
          dispatchSaveEvent(set, {
            type: 'pending-write-conflicted',
            record,
            localBaseVersion: baseVersion,
          });
          return { status: 'saved', record };
        }
        writeLiveCampaign(deserializeCampaignRecord(record), 'server');
        restoreRosterProjection(
          campaignId,
          savedRosterOrEmpty(campaignId, record.body.rosterProjection),
        );
      } else if (
        rosterChanged &&
        held.editSeq === savedEditSeq &&
        readLiveCampaign() === campaign &&
        generation === loadGeneration
      ) {
        // The roster can change independently of the campaign edit counter.
        // Keep this later edit pending when the sent copy is acknowledged.
        get().markDirty();
      }
      if (!attempt.superseded)
        keepsCopy = !takeAddedOrders(
          record,
          campaign,
          builtOn,
          baseVersion === 0,
          held.editSeq === savedEditSeq &&
            readLiveCampaign() === campaign &&
            !rosterChanged,
        );
      if (follows && !attempt.superseded) endReview(campaignId);
      applySavedRecord(set, record, savedEditSeq, keepsCopy);
      // A read during the save can end what is known of a roster edit.
      if (
        follows &&
        generation !== loadGeneration &&
        !get().dirty &&
        !isLiveCopyOf(record)
      )
        get().markDirty();
      noteStoredCopy(copiedAt);
      if (!attempt.elsewhere) dropUnreadCopies(record, () => heldBody(record));
      return { status: 'saved', record };
    }

    if (!isOpen()) {
      tellCoopSaveFailure(campaign, 'the campaign changed elsewhere', options);
      return attempt;
    }

    if (mayResend && generation === loadGeneration) {
      const decision = adoptOwnRefusingRow(
        set,
        campaignId,
        attempt.conflictServerRecord,
      );
      if (decision === 'resend')
        return runSave(set, get, tradeAtRequest, command, options, null, false);
      if (decision === 'held')
        return { ...attempt, conflict: get().saveConflict };
    }

    noteEditsRefused(campaignId);

    // One attempt: what the other writer changed is unknown here, so sending the
    // same envelope at its version would overwrite them.
    dispatchSaveEvent(set, {
      type: 'save-conflicted',
      record: attempt.conflictServerRecord,
      conflict: attempt.conflict,
    });
    if (isCoopCampaign(campaign)) {
      // On the FIRST refusal now. Waiting for a second attempt used to
      // hide this; there is no second attempt, and a co-op client left
      // rendering a change the server refused is telling its player
      // something untrue.
      const effect = rollbackCoopCampaign(
        set,
        get,
        attempt.conflictServerRecord,
      );
      tellCoopSaveFailure(
        campaign,
        'the campaign changed elsewhere',
        options,
        effect,
      );
    }
    return {
      status: 'conflict',
      conflictServerRecord: attempt.conflictServerRecord,
      conflict: attempt.conflict,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'save failed';
    let open = isOpen();
    const confirming = options?.confirmTrade;
    if (confirming && open && !confirming.current())
      return { status: 'skipped' };
    const carried = carriedTrades(baseVersion);
    // A temporary PUT failure can still leave its trades on the server. Mark
    // them before the next queued edit runs. If opening the record failed,
    // we never sent the PUT and there is nothing new to settle.
    if (unopened === null && error instanceof RetryableSaveError)
      for (const trade of carried) trade.unanswered = true;
    // A new host room may already belong to the campaign we left. Its
    // creator checks the actual room before saying it failed or closing it.
    if (
      !open &&
      error instanceof UnansweredSaveError &&
      campaign.coopSession?.mode === 'host' &&
      !held.lastPersistedCampaign?.coopSession
    )
      return {
        status: 'error',
        errorMessage: message,
        temporary: 'unanswered',
      };
    // The copy waits for the player's choice, so nothing of it is taken back.
    const isHeld = open && isReviewOpen(campaignId);
    if (!confirming) {
      let effect: CoopSaveEffect | undefined;
      const reopened = reopenedHostTrade(campaignId);
      if (isHeld) effect = 'unsaved';
      else if (
        open &&
        isCoopCampaign(campaign) &&
        options?.undoDay &&
        (reopened || carried.length > 0)
      ) {
        // The last saved copy lacks the trade this day was computed on, whose
        // save can still land. Take back only the day, before a queued save can
        // send it. The trade stays unsaved, with this save among its own.
        options.undoDay();
        undoneDays += 1;
        effect = 'undone';
      } else if (open && isCoopCampaign(campaign)) {
        // A trade this edit was made on may be in the row, or still reach it.
        // Its old baseline is only safe to restore once that is decided.
        const trades = options?.pilotRecords
          ? []
          : carried.filter(({ unanswered }) => unanswered);
        // Every later save sent the oldest one too, so it knows all their ids.
        const [oldest] = trades;
        const row =
          reopened || oldest
            ? await readDecidedRow(
                campaign,
                baseVersion,
                get().metadata.instanceId,
                reopened ? undefined : oldest,
              )
            : undefined;
        open = isOpen();
        if (
          row === null ||
          (row &&
            (readLiveCampaign() !== campaign ||
              !trades.every((trade) => trade.current())))
        ) {
          if (open) effect = 'unsaved';
        } else {
          effect = rollbackCoopCampaign(
            set,
            get,
            row,
            options?.pilotRecords !== undefined,
          );
          const trade = confirmingTrade();
          if (row && trade && trades.includes(trade) && trade.current())
            trade.recovered = row;
        }
      }
      tellCoopSaveFailure(campaign, message, options, effect);
    }
    // A trade owns its retry. Other co-op changes have already rolled back.
    const retries =
      !confirming &&
      open &&
      error instanceof RetryableSaveError &&
      !isCoopCampaign(campaign) &&
      get().dirty &&
      generation === loadGeneration;
    if (open && !isHeld)
      dispatchSaveEvent(set, {
        type: 'operation-failed',
        message,
        retries,
      });
    if (retries) {
      armSaveRetry(set, get, campaignId, command);
      if (!options?.quiet && announcedFailureFor !== campaignId) {
        announcedFailureFor = campaignId;
        notifyFailedSave(
          `Campaign save failed: ${message}. It will be tried again by itself.`,
        );
      }
    }
    return {
      status: 'error',
      errorMessage: message,
      ...(error instanceof RetryableSaveError &&
        (confirming || !isCoopCampaign(campaign)) && {
          temporary:
            error instanceof UnansweredSaveError ? 'unanswered' : 'busy',
        }),
    };
  }
}

/**
 * Read the record, published for the duration so a concurrent write waits for
 * the version this load establishes instead of racing it.
 */
function startLoad(
  set: PersistenceSet,
  get: PersistenceGet,
  id: string,
  signal?: AbortSignal,
): Promise<boolean> {
  // Even two requests for the same campaign can read different revisions.
  loadGeneration += 1;
  const asked = ++openRequest;
  if (!isReading()) beforeOpening = get();
  const wanted = () => openRequest === asked && !signal?.aborted;
  noteAskedFor(id, readLiveCampaign()?.id);
  // A guest refresh is cancellable. Stage it like other guarded reads so a
  // cancelled visit never publishes a partial copy or leaves a saving status.
  const visit = signal && whileOpen(id);
  const read = runLoad(set, get, id, wanted, visit, false, signal);
  const load = releaseOnAbort(read, signal, false);
  inFlightLoad = load;
  return load.finally(() => {
    // Also after a cancelled read, which is over but no longer wanted.
    if (openRequest === asked) noteAskedFor(null);
    if (inFlightLoad === load) {
      inFlightLoad = null;
    }
  });
}

/**
 * The player stays on `id`, the open campaign, or came back to it: a read of
 * another one still under way installs nothing. Nothing is read or changed
 * here, so unsaved edits, their save and a conflict stand as they did.
 */
export function stopOpeningAnother(id: string): void {
  noteWanted(id);
  if (!isOpeningAnother(id)) return;
  openRequest += 1;
  noteAskedFor(null);
  const { getState: get, setState: set } = useCampaignPersistenceStore;
  // A save answered meanwhile has put its own status there.
  if (get().saveState !== 'saving') return;
  dispatchSaveEvent(set, { type: 'opening-stopped', before: beforeOpening });
  // The read had dropped the next try of a failed save.
  if (get().retriesFailedSave) armSaveRetry(set, get, id);
}

/** A load somebody asks for starts the retry waits over; a save's own does not. */
function loadCampaignAction(
  set: PersistenceSet,
  get: PersistenceGet,
): CampaignPersistenceStore['loadCampaign'] {
  return (id, signal) => {
    if (signal?.aborted) return Promise.resolve(false);
    restartSaveRetries();
    const load = startLoad(set, get, id, signal);
    void load.then(
      (opened) => (opened ? takeKeptBattles(id) : undefined),
      () => undefined,
    );
    return load;
  };
}

/** Results of battles that ended while this campaign was not open. */
async function takeKeptBattles(id: string): Promise<void> {
  // They bring the battle engine, which a browser without storage never needs.
  if (typeof indexedDB === 'undefined') return;
  try {
    const { deliverKeptBattles } = await import('./campaignKeptBattles');
    await deliverKeptBattles(id);
  } catch (error) {
    logger.warn('A finished battle still waits for its campaign', error);
  }
}

/** The server answered a load, but not with the campaign. */
class FailedLoad extends Error {
  constructor(readonly answer: IFailedLoadAnswer) {
    super(`MekStation answered with error ${answer.status}`);
  }
}

/** Opening a result does not save it. Keep it before leaving its campaign. */
function keepCopyBeforeLoad(id: string): void {
  if (readLiveCampaign()?.id !== id) keepUnsavedCopiesBefore(id);
}

/** Whether the open copy is one a host still has to choose about. */
function isReviewOpen(id: string | null | undefined): boolean {
  const marker = readPendingWrite();
  return !!id && marker?.review === true && marker.campaignId === id;
}

/**
 * A host has no marker that says what an unsaved copy was built on, so a newer
 * row would replace the copy another window left before the host has seen it.
 * Marks such a copy, which `decidePendingWrite` then holds for the host. It
 * takes the session of the row: an old copy must not lead back to an old room.
 */
function holdForReview(record: SerializedCampaign): void {
  const store = getCampaignStoreForRoster();
  const live = readLiveCampaign();
  const key = readCachedCampaignKey();
  if (
    !store ||
    live?.id !== record.campaignId ||
    live.coopSession?.mode !== 'host' ||
    evaluateCampaignCache(key, campaignCacheKeyOf(record)).kind === 'usable' ||
    isLiveCopyOf(record)
  )
    return;
  store.getState().setPendingWrite?.({
    campaignId: live.id,
    baseVersion: key?.revision ?? 0,
    editSeq: 0,
    review: true,
  });
  const { coopSession } = deserializeCampaignRecord(record);
  if (!sameHostedRoom(live.coopSession, coopSession))
    installProjectedServerCampaign(store, { ...live, coopSession });
}

/** The choice about the open copy is made, or was never needed. */
function endReview(id: string): void {
  if (isReviewOpen(id))
    getCampaignStoreForRoster()?.getState().setPendingWrite?.(null);
}

/**
 * What a read `row` says of the save the open copy of a host goes on from, when
 * that save has no answer yet:
 * - `landed`: the row is that very save, by its time, device and whole content,
 *   so the copy stands on it with the edits made since;
 * - `other`: the server names another write as the next one, or put more in the
 *   row than was sent. Such a row wins over the edits, as always;
 * - `unknown`: nothing proves either. The player chooses.
 * `asked` is the save the server was asked a receipt for.
 */
function fateOfSentSave(
  row: SerializedCampaign,
  response: Response,
  asked: IHostSaveProof | undefined,
): 'landed' | 'other' | 'unknown' {
  const live = readLiveCampaign();
  const sent = sentSaveOf(row.campaignId)?.proof;
  const instanceId = readCachedCampaignKey()?.instanceId;
  if (
    !sent ||
    !instanceId ||
    live?.id !== row.campaignId ||
    row.version !== sent.baseVersion + 1 ||
    !matchesCampaignWriteSource(row, {
      campaignId: live.id,
      rootForceId: live.rootForceId,
      instanceId,
    })
  )
    return 'other';
  const receipt = campaignWriteEvidence(response, asked?.id, row.version);
  if (receipt === 'invalid') return 'unknown';
  if (storedEnvelopeDigest(row) === sent.envelope) return 'landed';
  return asked?.id === sent.id &&
    (receipt === 'verified' || offersCampaignChanges(response))
    ? 'other'
    : 'unknown';
}

/**
 * Puts the copy kept aside for `id`, if there is one, back on the page. Under a
 * day of `id` that is not saved yet it stays aside: the save of the day would
 * send that copy, or taking the day back would change it.
 */
function openUnsavedCopy(id: string, record?: SerializedCampaign): void {
  const before = readLiveCampaign();
  if (before?.id === id && isDayOnPage()) return;
  if (record)
    dropCopyUnderStoredTrade(record, () => storedEnvelopeDigest(record));
  const owesNothing =
    before?.id === id
      ? getCampaignStoreForRoster()?.getState().hostEdits !== id
      : null;
  const isOfOtherWindow =
    !(before?.id === id && before.coopSession?.mode === 'guest') &&
    bringsBackOtherWindow(id, owesNothing);
  const restored = restoreUnsavedCopy(id, () => {
    void useCampaignRosterStore.persist.rehydrate();
    rehydrateStoredCampaign();
  });
  if (record && restored && isOfOtherWindow) holdForReview(record);
  // Another window can adopt its own copy before or after this browser-only
  // one was put aside or reloaded. A different body has no proven server
  // version. Keep both for the player to decide, even on the next reload.
  if (
    !record ||
    readRehydratedCampaignId() !== id ||
    readPendingWrite() ||
    readCachedCampaignKey()
  )
    return;
  const live = readLiveCampaign();
  if (
    live?.id === id &&
    !isCoopCampaign(live) &&
    !matchesFlushedCopy(live, readLiveRosterSnapshot(id), record.body)
  ) {
    getCampaignStoreForRoster()?.getState().setPendingWrite?.({
      campaignId: id,
      baseVersion: 0,
      editSeq: 0,
    });
  }
}

/** Only an explicit Adopt may turn a browser-only copy into a server record. */
function noteMissingRecord(
  set: PersistenceSet,
  campaignId: string,
  adoptable: boolean,
): void {
  if (adoptable)
    getCampaignStoreForRoster()?.getState().setCachedCampaignKey?.(null);
  dispatchSaveEvent(set, { type: 'record-missing', campaignId, adoptable });
}

/**
 * Everything a load knows about its campaign is put on the page in one go,
 * without a wait: the campaign, its version, the key of its copy and its save
 * state. So the page never shows one campaign and answers for another, an edit
 * made from then on is an ordinary one, and a load that fails leaves the
 * campaign before it open.
 *
 * With a `guard` (a guarded refresh) a false check stops the load before any
 * further write, status and error included, and maxima are staged, not saved.
 * A commit `refresh` that reads the row this client already holds keeps any
 * unsaved state it has (2.3.61).
 */
async function runLoad(
  set: PersistenceSet,
  get: PersistenceGet,
  id: string,
  wanted: () => boolean,
  guard?: () => boolean,
  refresh = false,
  signal?: AbortSignal,
  expected?: ICampaignRefreshContext['expected'],
  savedCopy?: SerializedCampaign,
): Promise<boolean> {
  const current = () => wanted() && (guard?.() ?? true);
  if (!current()) return false;
  // Roster-only edits do not necessarily advance the campaign edit counter.
  const rosterBeforeRead = useCampaignRosterStore.getState();
  const canInstall = () =>
    current() &&
    (!savedCopy || mayReadBack(get, savedCopy)) &&
    (!expected || rosterBeforeRead === useCampaignRosterStore.getState());
  // An open review stays on show until this read has something newer to show.
  const asksHost = () =>
    isReviewOpen(id) &&
    get().campaignId === id &&
    isPendingWriteConflict(get());
  if (!guard && !asksHost())
    dispatchSaveEvent(set, { type: 'operation-started' });
  try {
    const asked = savedCopy ? undefined : sentSaveOf(id)?.proof;
    const response = await fetchCampaignRecord(id, signal, asked);
    // Discard a superseded read or an unusable background reply without
    // leaving its request open or replacing the last playable copy.
    if (
      !canInstall() ||
      (savedCopy && !response.ok) ||
      (expected &&
        (!response.ok ||
          !offersCampaignChanges(response) ||
          response.headers.get(CAMPAIGN_DAMAGED_HEADER)))
    ) {
      void response.body?.cancel().catch(() => undefined);
      return false;
    }
    if (response.status === 404) {
      keepCopyBeforeLoad(id);
      if (readLiveCampaign()?.id !== id) openUnsavedCopy(id);
      // Not every missing record is an error. A campaign the browser
      // rehydrated from storage that this server has never held is a
      // legacy copy from before campaigns became server-owned; the
      // honest response is an adoption offer, not "not found".
      const offer = evaluateCampaignAdoptionOffer({
        campaignId: id,
        browserCampaignId: readLiveCampaign()?.id ?? null,
        rehydratedCampaignId: readRehydratedCampaignId(),
        serverLookup: 'absent',
      });
      noteMissingRecord(set, id, offer.kind === 'adoptable');
      return false;
    }
    if (response.status === 426) {
      // The contract-rules reader gate (S1b): show the server's sentence,
      // not a bare status. The live copy is left alone.
      const refusal = readSaveRefusal(await response.json().catch(() => null));
      if (!current()) return false;
      if (refusal) {
        dispatchSaveEvent(set, { type: 'load-refused', refusal });
        return false;
      }
    }
    if (!response.ok) {
      // The home door refuses with an HTML page, which has no code.
      const body = (await response.json().catch(() => null)) as {
        code?: string;
      } | null;
      throw new FailedLoad({ status: response.status, code: body?.code });
    }
    const raw = (await response.json()) as SerializedCampaign;
    if (!canInstall()) return false;
    if (
      savedCopy &&
      (!matchesCampaignWriteSource(raw, {
        campaignId: savedCopy.campaignId,
        rootForceId: savedCopy.body.rootForceId,
        instanceId: savedCopy.instanceId,
      }) ||
        raw.version < savedCopy.version ||
        !canLoadCampaignRecord(raw, id))
    )
      return false;
    if (expected) {
      const live = readLiveCampaign();
      // Check the wire identity before migration can backfill missing fields.
      if (
        live?.id !== id ||
        !matchesCampaignWriteSource(raw, {
          campaignId: id,
          rootForceId: live.rootForceId,
          instanceId: expected.instanceId,
        }) ||
        raw.version < expected.minimumVersion ||
        raw.version <= get().baseVersion ||
        !canLoadCampaignRecord(raw, id)
      )
        return false;
    }
    const migrated = migrateClientRecord(raw);
    // Publish read-only status before a pending edit can trigger a save
    // or a conflict can offer to replace the browser's copy.
    noteCampaignDamage(id, response);
    // Before anything is replaced: a record that cannot be read opens nothing.
    const serverCampaign = deserializeCampaignRecord(migrated);
    keepCopyBeforeLoad(id);
    // Unsaved edits of this campaign that another window, or this one when
    // it opened another campaign, wrote over in browser storage.
    if (!guard && !refresh && readPendingWrite()?.campaignId !== id)
      openUnsavedCopy(id, migrated);
    // A notice replaces the row whole once all asynchronous staging is done.
    if (!expected) takeReadableLogs(migrated);
    // The roster stored beside the campaign can be older than the server's.
    if (!guard && rosterCopyLag() === 'server')
      restoreRosterProjection(id, migrated.body.rosterProjection);
    // This read can come before the answer to a save the copy goes on from.
    const fate = savedCopy
      ? 'other'
      : fateOfSentSave(migrated, response, asked);
    if (fate === 'landed') {
      endReview(id);
      writeCachedCampaignKey(migrated, true);
    } else if (
      fate === 'unknown' &&
      !isReviewOpen(id) &&
      getCampaignStoreForRoster()?.getState().hostEdits === id
    )
      holdForReview(migrated);
    // A copy that still owes the server edits is decided BEFORE the cache
    // verdict, which answers "is this the server's record?" and knows
    // nothing about "is this newer than it?". Either of its answers loses
    // such an edit: a matching key stamps the copy saved, a diverged key
    // replaces it whole.
    const marker = readPendingWrite();
    // An edit before the first read is not in the marker. Even a matching
    // flush cannot prove that the campaign is now clean.
    const pending = decideLocalCopy(
      migrated,
      marker,
      get().dirty && get().baseVersion === 0,
    );
    if (pending.kind === 'conflict') {
      // The room reads the row again and again. The same one changes nothing in
      // the question on show.
      if (
        asksHost() &&
        evaluateCampaignCache(
          campaignCacheKeyOf(get().conflictServerRecord ?? migrated),
          campaignCacheKeyOf(migrated),
        ).kind === 'usable'
      )
        return false;
      // No push and no replace: the local copy stays visible and dirty, and
      // the cache key keeps naming the record the copy was built on.
      dispatchSaveEvent(set, {
        type: 'pending-write-conflicted',
        record: migrated,
        localBaseVersion: pending.localBaseVersion,
        ledgerDiverged: pending.cause === 'ledger-diverged',
      });
      return false;
    }
    if (pending.kind === 'keep-local' && marker) {
      // The browser stores the roster separately. The verified base or
      // our landed flush can be its only surviving copy. A local roster
      // for this campaign takes precedence, even if deliberately empty.
      if (pending.viaFlush && rosterCopyLag())
        restoreRosterProjection(id, migrated.body.rosterProjection);
      ensureRosterOwner(id, migrated.body.rosterProjection);
      if (!current()) return false;
      writeCachedCampaignKey(migrated);
      if (!current()) return false;
      noteCampaignChangesSupport(migrated, response);
      dispatchSaveEvent(set, {
        type: 'pending-write-adopted',
        campaignId: id,
        editSeq: lastEditSeq(marker),
        record: migrated,
        campaign: serverCampaign,
      });
      if (!current()) return false;
      // The local edit stays pending. Only a writable base allows a save.
      armAutoSaveTimer(set, get);
      await updateLoadedCampaign(id, response, migrated);
      return true;
    }
    // A copy with the same cache key is the server's record and stays;
    // anything else is replaced whole, never merged.
    const verdict = evaluateCampaignCache(
      readCachedCampaignKey(),
      campaignCacheKeyOf(migrated),
    );
    const liveCampaign = readLiveCampaign();
    // Older clients could undo a paid trade and clear the pending marker.
    // Only a browser copy of this very row can be checked without a marker.
    const reloadedHere =
      !guard &&
      !refresh &&
      verdict.kind === 'usable' &&
      liveCampaign?.id === id &&
      readRehydratedCampaignId() === id;
    if (
      reloadedHere &&
      !marker &&
      !isCoopCampaign(liveCampaign) &&
      !localLedgerMatches(migrated, liveCampaign)
    ) {
      dispatchSaveEvent(set, {
        type: 'pending-write-conflicted',
        record: migrated,
        localBaseVersion: migrated.version,
        ledgerDiverged: true,
      });
      return false;
    }
    const reloadedHost =
      reloadedHere && liveCampaign.coopSession?.mode === 'host';
    // A guest's copy never stands though its key matches: the host changes it.
    const cacheStands =
      !savedCopy &&
      verdict.kind === 'usable' &&
      liveCampaign?.id === migrated.campaignId &&
      // The host can have unsaved edits but no solo marker. If only the
      // separate roster is missing, restore it below from this same row.
      (!migrated.body.rosterProjection ||
        reloadedHost ||
        useCampaignRosterStore.getState().campaignId === id) &&
      liveCampaign.coopSession?.mode !== 'guest';
    noteOpenedRoster(migrated, refresh);
    // What the row would take from a host's own unsaved copy as it is now. A
    // late save has all of the copy it replaces. A roster never saved counts
    // too, although nothing marks the copy.
    const judgeHostCopy = () => ({
      owes:
        !savedCopy &&
        !!readLiveCampaign() &&
        getCampaignStoreForRoster()?.getState().hostEdits === id &&
        !isLiveCopyOf(migrated),
      roster:
        savedCopy || cacheStands
          ? null
          : hostRosterOver(migrated, serverCampaign, get(), refresh && !guard),
    });
    let hostCopy = judgeHostCopy();
    // Changes of the campaign and its roster go together. A day or a trade
    // that is still being settled answers for its own roster.
    const rosterToShow = () =>
      hostCopy.owes &&
      hostCopy.roster === null &&
      !isDayRosterOnPage() &&
      !reopenedHostTrade(id) &&
      carriedTrades(get().baseVersion).length === 0
        ? savedRosterOrOpened(id, migrated.body.rosterProjection)
        : migrated.body.rosterProjection;
    const keptRoster =
      typeof hostCopy.roster === 'object' ? hostCopy.roster : null;
    let replaced: IHostCopyReplaced | null = null;
    let loadedCampaign = cacheStands ? liveCampaign : serverCampaign;
    if (cacheStands) {
      if (!guard && !refresh && !get().dirty && startedWithForeignRoster()) {
        restoreRosterProjection(id, migrated.body.rosterProjection);
      }
      ensureRosterOwner(id, migrated.body.rosterProjection);
    } else if (guard) {
      const projection = rosterToShow();
      const roster = useCampaignRosterStore.getState();
      const units = projection
        ? rosterUnitsOf(id, projection)
        : roster.campaignId === id
          ? roster.units
          : [];
      loadedCampaign = {
        ...loadedCampaign,
        unitMaxStates: await prepareCampaignUnitMaxStates(
          units,
          loadedCampaign.unitMaxStates,
          migrated.body.rosterProjection ? id : undefined,
        ),
      };
      if (!canInstall()) return false;
      // The host can have made a change while the limits were read.
      hostCopy = judgeHostCopy();
      const shown = rosterToShow();
      replaced = replaceLiveCampaign(loadedCampaign, 'server');
      if (!current()) return false;
      restoreRosterProjection(id, shown);
    } else {
      if (keptRoster) {
        writeLiveCampaign(loadedCampaign, 'server', true);
        writeIfRoom(() => useCampaignRosterStore.setState(keptRoster));
      } else {
        const shown = rosterToShow();
        replaced = replaceLiveCampaign(loadedCampaign, 'server');
        restoreRosterProjection(id, shown);
      }
    }
    if (!current()) return false;
    writeCachedCampaignKey(migrated, cacheStands);
    if (!current()) return false;
    // The bridge excludes server installs. A timer from an earlier edit
    // must also be disarmed before record-loaded acknowledges this row.
    clearAutoSaveTimer();
    // Hosts do not write a solo pending marker. The cache key proves the
    // base, but a closed tab may have kept edits the server never received.
    // Keep those edits for an explicit save and roll back only to the row.
    // The same goes for a trade whose save is still undecided.
    const hostHasEdits =
      cacheStands &&
      liveCampaign.coopSession?.mode === 'host' &&
      (hostCopy.owes ||
        ((reloadedHost ||
          fate === 'landed' ||
          carriedTrades(migrated.version).length > 0) &&
          !isLiveCopyOf(migrated)));
    // A commit refresh that read the row this client already holds (a
    // snapshot-authority row, which a co-op command does not move)
    // adopted nothing, so a fold the row lacks is still unsaved (2.3.61).
    noteCampaignChangesSupport(migrated, response);
    rowsOfLoaded.set(loadedCampaign, serverCampaign);
    dispatchSaveEvent(set, {
      type: 'record-loaded',
      campaignId: id,
      record: migrated,
      campaign: hostHasEdits ? serverCampaign : loadedCampaign,
      keepsUnsaved:
        hostHasEdits ||
        replaced?.waiting ||
        keptRoster !== null ||
        (refresh && cacheStands && get().dirty),
    });
    if (
      replaced &&
      (replaced.waiting ||
        replaced.lost ||
        (hostCopy.owes && hostCopy.roster === null))
    )
      tellHostCopyReplaced(replaced);
    else if (hostCopy.roster === 'replaced')
      toast({
        message:
          'The saved campaign was changed too, so your unsaved roster changes were replaced. Check the roster and make them again.',
        variant: 'warning',
        duration: 7000,
      });
    // Another campaign asked for from here on can still fail to open, so what
    // follows is for as long as this one is open.
    const isOpen = whileOpen();
    // A valid browser cache can predate version-aware repair limits.
    // A guarded command refresh must never write through the live store.
    if (
      !guard &&
      (!cacheStands || !refresh) &&
      useCampaignRosterStore.getState().campaignId === id
    ) {
      // Only a stored roster has assigned copies to read.
      await ensureCampaignUnitMaxStates(
        migrated.body.rosterProjection ? id : undefined,
      );
    }
    if (!isOpen()) return false;
    if (guard?.() ?? true) await updateLoadedCampaign(id, response, migrated);
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'load failed';
    if (!expected && current() && !asksHost()) {
      dispatchSaveEvent(set, {
        type: 'operation-failed',
        message,
        failedLoad: error instanceof FailedLoad ? error.answer : undefined,
      });
    }
    return false;
  }
}

/**
 * Hand this browser's legacy copy to the server as its source instance.
 * The envelope is built at the version the copy actually carries, so the
 * server records what was imported rather than inventing a fresh history.
 */
async function runAdoptLegacyCampaign(
  set: PersistenceSet,
  get: PersistenceGet,
): Promise<boolean> {
  const campaign = readLiveCampaign();
  const campaignId = get().campaignId ?? campaign?.id ?? null;
  if (!campaign || !campaignId) {
    return false;
  }
  // Either a load already found this copy unadopted, or it came out of
  // storage and the campaigns index is offering it. Whether adoption is
  // actually permitted is the server's answer, not a guess made here.
  const offered =
    get().legacyUnadopted || readRehydratedCampaignId() === campaignId;
  if (!offered) {
    return false;
  }
  const isOpen = whileOpen();
  const { editSeq } = get();
  const rosterAtSave = useCampaignRosterStore.getState();
  const sent = copyAtSave(0, editSeq);
  dispatchSaveEvent(set, { type: 'operation-started' });
  try {
    const envelope = buildSerializedCampaign(
      campaign,
      getDeviceId(),
      get().metadata.version,
      readLiveRosterSnapshot(campaign.id),
    );
    const response = await fetch(
      `/api/campaigns/${encodeURIComponent(campaignId)}/adopt`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...lifecycleRulesRequestHeaders(),
        },
        body: JSON.stringify({ envelope }),
      },
    ).catch(saveUnanswered);
    if (response.status === 426 || response.status === 422) {
      const refusal = readSaveRefusal(await response.json().catch(() => null));
      if (refusal) {
        if (!isOpen()) return false;
        // The server refuses an ended room only when it lacks the campaign.
        // While the copy still names that room, only Adopt may store it.
        if (
          refusal.code === endedRoomRefusal.code &&
          sameHostedRoom(campaign.coopSession, readLiveCampaign()?.coopSession)
        )
          noteMissingRecord(set, campaignId, true);
        dispatchSaveEvent(set, { type: 'load-refused', refusal });
        return false;
      }
    }
    if (!response.ok) {
      if (response.status === 409) {
        // A live host can prevent import. The server tells the player why.
        const body: unknown = await response.json().catch(() => null);
        if (
          body &&
          typeof body === 'object' &&
          'error' in body &&
          typeof body.error === 'string' &&
          body.error.trim()
        ) {
          throw new Error(body.error.trim());
        }
      }
      throw new Error(`MekStation answered with error ${response.status}`);
    }
    const record = (await response
      .json()
      .catch(saveUnanswered)) as SerializedCampaign;
    if (!isOpen()) {
      void settleLeftSave(set, get, record, sent, envelope);
      return true;
    }
    noteCampaignChangesSupport(record, response);
    // As in an ordinary save, a roster change made meanwhile was not sent.
    if (useCampaignRosterStore.getState() !== rosterAtSave) get().markDirty();
    applySavedRecord(set, record, editSeq);
    // The browser copy is now a cache of a server-held campaign.
    dispatchSaveEvent(set, { type: 'legacy-adopted' });
    // The edit's timer may already have fired while saving was still barred.
    if (get().dirty && !isCoopCampaign(campaign)) armAutoSaveTimer(set, get);
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'adoption failed';
    if (isOpen())
      dispatchSaveEvent(set, {
        type: 'operation-failed',
        message,
      });
    return false;
  }
}

function saveCampaignAction(
  set: PersistenceSet,
  get: PersistenceGet,
): CampaignPersistenceStore['saveCampaign'] {
  return async (options) => {
    clearAutoSaveTimer();
    retryCount = 0;
    return performSave(set, get, options);
  };
}

/**
 * The serialized body's size in bytes. The cap is a byte budget, so a
 * `.length` character count would under-measure any non-ASCII campaign
 * name or note and fire a request the browser rejects.
 */
function measureRequestBodyBytes(body: string): number {
  return new TextEncoder().encode(body).length;
}

/**
 * Fire and forget. Nothing here reads the response, so this write is not an
 * acknowledgement and nothing downstream may treat it as one. Only an ordinary
 * save it replaces, one that was still being packed, takes the response as its
 * own answer. The rejection handler exists only to keep a failed request from
 * surfacing as an unhandled rejection while the document is going away.
 */
function fireKeepaliveFlush(campaignId: string, body: string): void {
  try {
    const url = `/api/campaigns/${encodeURIComponent(campaignId)}`;
    const pending = fetch(url, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        ...lifecycleRulesRequestHeaders(),
      },
      body,
      keepalive: true,
    });
    replaceWaitingSave(url, pending);
    void Promise.resolve(pending).then(
      () => undefined,
      () => undefined,
    );
  } catch {
    // A discard path has no recovery to offer and no retry to make.
  }
}

/**
 * Arm the debounced ordinary save. The single definition of what it means
 * for an acknowledged write to be pending, shared by `markDirty` and by
 * the post-flush reconciliation.
 */
function armAutoSaveTimer(set: PersistenceSet, get: PersistenceGet): void {
  clearAutoSaveTimer();
  if (isPendingWriteConflict(get()) || isCampaignBlocked(get().campaignId)) {
    return;
  }
  autoSaveArmedAt = saveOrder += 1;
  const isOpen = whileOpen();
  autoSaveTimer = setTimeout(() => {
    autoSaveTimer = null;
    if (!isOpen() || get().saveState === 'conflict') {
      return;
    }
    void performSave(set, get, undefined, autoSaveArmedAt);
  }, AUTO_SAVE_DEBOUNCE_MS);
}

/**
 * One bounded, best-effort write of the pending envelope before the
 * document is discarded (task 1.6). Deliberately NOT an acknowledgement:
 * it does not clear `dirty`, does not advance `baseVersion`, and does not
 * call `applySavedRecord`. The server's compare-and-swap decides the
 * outcome and the next load re-validates the cache against the head.
 */
function flushPendingMutationsAction(
  set: PersistenceSet,
  get: PersistenceGet,
): CampaignPersistenceStore['flushPendingMutations'] {
  const flush = (): void => {
    const state = get();
    // Nothing pending, already flushed for this pending set, or a copy the
    // server has never seen and must not acquire by accident (the same
    // guard `runSave` applies to an unadopted legacy campaign).
    if (
      !state.dirty ||
      isClosingSaveSent() ||
      state.legacyUnadopted ||
      isPendingWriteConflict(state)
    ) {
      return;
    }
    const campaign = readLiveCampaign();
    const campaignId = state.campaignId ?? campaign?.id ?? null;
    if (!campaign || !campaignId || isCampaignBlocked(campaignId)) {
      return;
    }
    // A co-op campaign's writer is the session, not this PUT path; a
    // second writer there is the recorded 409 conflict noise, not a
    // rescued mutation. Same exemption `markDirty` already applies.
    if (isCoopCampaign(campaign)) {
      return;
    }
    // This write would carry a trade whose own save is not answered yet. If it
    // landed and that save was refused, the page would take back a trade the
    // server has stored. Later edits stay marked in the browser's copy, and
    // their save, still armed, waits for the trade (`tradeBeforeSave`).
    if (confirmingTrade()?.current()) {
      return;
    }
    const { baseVersion } = state;
    // Echoed here for the same reason the ordinary save echoes it: a
    // discard-time write that omitted the stored fence would be refused
    // by the fence guard, which is the one failure this path can never
    // see, because it never reads its response.
    const envelope = asLastSave(
      withSourceReplayFence(
        buildSerializedCampaign(
          campaign,
          getDeviceId(),
          baseVersion + 1,
          rosterToSave(campaign, state),
        ),
        state.sourceReplayFence,
      ),
      baseVersion,
    );
    const body = JSON.stringify({ envelope, baseVersion });
    const byteLength = measureRequestBodyBytes(body);
    if (byteLength > KEEPALIVE_FLUSH_BODY_CAP_BYTES) {
      // Measured, not attempted: an over-cap keepalive request fails as a
      // network error, and this path never reads a response, so firing it
      // would be a silent failure inside the fix for a silent failure.
      dispatchSaveEvent(set, {
        type: 'flush-skipped',
        diagnostic: {
          reason: 'envelope-over-keepalive-cap',
          campaignId,
          byteLength,
          capBytes: KEEPALIVE_FLUSH_BODY_CAP_BYTES,
        },
      });
      return;
    }
    // Cancelled only when something is sent, or an over-limit save would be
    // lost. The evidence of what is sent is stored before the request leaves.
    clearAutoSaveTimer();
    const envelopeDigest = sentEnvelopeDigest(envelope);
    noteClosingSave({
      type: 'sent',
      save: { campaignId, baseVersion, envelopeDigest, isOpen: whileOpen() },
    });
    syncPendingWrite(state, {
      flush: {
        baseVersion,
        editSeq: state.editSeq,
        digest: envelopeDigest,
      },
    });
    fireKeepaliveFlush(campaignId, body);
  };
  return () => {
    flush();
    // What the flush did not replace, and every save when it sent nothing.
    sendWaitingSavesNow();
  };
}

/**
 * Adopt the revision the flush wrote only when the row has our version and our
 * digest; on any doubt, or a failed read, adopt nothing.
 */
async function adoptFlushedRevision(
  set: PersistenceSet,
  get: PersistenceGet,
  flushed: IClosingSave,
): Promise<boolean> {
  try {
    const response = await fetchCampaignRecord(flushed.campaignId);
    if (!response.ok) {
      return false;
    }
    const record = migrateClientRecord(
      (await response.json()) as SerializedCampaign,
    );
    if (record.version !== flushed.baseVersion + 1) {
      return false;
    }
    if (storedEnvelopeDigest(record) !== flushed.envelopeDigest) {
      return false;
    }
    if (!flushed.isOpen()) return false;
    // A load or a save answered during this read: its version or conflict is
    // newer than what this one can tell.
    const { baseVersion, saveState } = get();
    if (baseVersion !== flushed.baseVersion || saveState === 'conflict') {
      return false;
    }
    // A guarded refresh that read before this adoption holds an older row:
    // a new generation stops it before its next write (CF14).
    loadGeneration += 1;
    if (!localLedgerMatches(record, readLiveCampaign())) {
      dispatchSaveEvent(set, {
        type: 'pending-write-conflicted',
        record,
        localBaseVersion: flushed.baseVersion,
        ledgerDiverged: true,
      });
      return false;
    }
    applySavedRecord(set, record);
    // The flush still is not an acknowledgement. What is adopted is the
    // compare-and-swap token, NOT the claim that this client has nothing
    // left to write - the spec requires the returning document to reach
    // an ordinary ACKNOWLEDGED save, and the re-armed save is what earns
    // it and clears the pending state.
    dispatchSaveEvent(set, { type: 'flush-acknowledgement-owed' });
    return true;
  } catch {
    // A read that never answered is not evidence either way.
    return false;
  }
}

/**
 * The page came back (a tab switch also flushes): read whether the closing save
 * landed, so the save armed next does not conflict with our own write. Nothing
 * else would arm that save again.
 */
function reconcileAfterDiscardFlushAction(
  set: PersistenceSet,
  get: PersistenceGet,
): CampaignPersistenceStore['reconcileAfterDiscardFlush'] {
  return () => {
    const flushed = unsettledClosingSave();
    const state = get();
    // Nothing is owed, or the write path is closed
    // for the same reasons the flush itself declines. A conflict is left
    // alone deliberately: auto-save is disabled there until the player
    // resolves it, and re-arming would fight that.
    if (
      !state.dirty ||
      state.legacyUnadopted ||
      state.saveState === 'conflict'
    ) {
      return;
    }
    const live = readLiveCampaign();
    if (isCoopCampaign(live) || isCampaignBlocked(live?.id)) {
      return;
    }
    if (flushed === null) {
      // An ordinary save was answered while the tab was hidden and settled
      // the flush, which had cancelled the save of an edit made since. No
      // save runs, waits or has failed, so that edit gets its turn back.
      if (state.saveState === 'idle' && autoSaveTimer === null && live) {
        armSaveRetry(set, get, live.id);
      }
      return;
    }
    // Consumed: one reconciliation per flush, so a second visible
    // transition does not re-read a record already accounted for.
    noteClosingSave({ type: 'settled' });
    // A mutation since the flush armed its own save carrying the STALE
    // token. Drop it - this reconciliation owns the next write, and it
    // arms one on every path below.
    clearAutoSaveTimer();
    const running = inFlightLoad;
    const reconciliation = adoptFlushedRevision(set, get, flushed).then(
      async (adopted) => {
        if (flushed.isOpen() && get().dirty) armAutoSaveTimer(set, get);
        // This read takes the place of a load that is still on its way.
        await running;
        return adopted;
      },
    );
    // Published the way a load is, for the reason the load guard already
    // states: this read may replace `baseVersion`, so a write that starts
    // meanwhile waits for it instead of sending a superseded token.
    inFlightLoad = reconciliation;
    void reconciliation.finally(() => {
      if (inFlightLoad === reconciliation) {
        inFlightLoad = null;
      }
    });
  };
}

/**
 * Read the record again through `runLoad` after a committed command: only the
 * row tells its version, and a failed read leaves `baseVersion` alone. Unsaved
 * edits are replaced by the read record on purpose (`runLoad` replaces the
 * campaign on a diverged cache key): skipping the refresh while dirty would
 * trade the lost edit for an unexplained conflict on the next save. Edits of a
 * co-op host in the roster alone stay on top of it, unsaved (`hostRosterOver`).
 */
function refreshAfterCommittedCommandAction(
  set: PersistenceSet,
  get: PersistenceGet,
): CampaignPersistenceStore['refreshAfterCommittedCommand'] {
  return (ack, context) => {
    const campaignId = get().campaignId;
    // An acknowledgement for another campaign is not evidence about this
    // one. Ignored rather than tolerated: refreshing on it would refetch
    // a record no command touched. A stale binding starts nothing.
    if (
      ack.kind !== 'committed' ||
      campaignId === null ||
      ack.state.campaignId !== campaignId ||
      context?.signal?.aborted ||
      context?.isCurrent() === false
    ) {
      return Promise.resolve(false);
    }
    // An armed save holds the PRE-command token and would be refused by
    // the row the command just moved. This refresh owns the next write.
    clearAutoSaveTimer();
    // Queued behind the writes already on the save chain, so they land before
    // the row is read. Not published as `inFlightLoad`: a write queued ahead
    // awaits that when it starts, and this read waits for the write (deadlock).
    // A guarded refresh is current while its binding is, and while no load or
    // reset has replaced the campaign this store held when it started.
    const isOpen = whileOpen();
    let current = isOpen;
    const refresh = saveQueue.tail
      .then(() => {
        const generation = loadGeneration;
        if (context) {
          current = () =>
            isOpen() &&
            !context.signal?.aborted &&
            context.isCurrent() &&
            generation === loadGeneration &&
            get().campaignId === campaignId;
        }
        const read = runLoad(
          set,
          get,
          campaignId,
          isOpen,
          context && current,
          true,
          context?.signal,
          context?.expected,
          context?.savedCopy,
        );
        return releaseOnAbort(read, context?.signal, false);
      })
      .then((adopted) => {
        // Only a normal refresh cancels a pending save. Reading a late
        // receipt must leave later edits on their own schedule. The host
        // decides when to save them.
        if (!adopted && !context?.savedCopy && get().dirty && current()) {
          armAutoSaveTimer(set, get);
        }
        return adopted;
      });
    saveQueue.tail = refresh.catch(() => undefined);
    return refresh;
  };
}

function markDirtyAction(
  set: PersistenceSet,
  get: PersistenceGet,
): CampaignPersistenceStore['markDirty'] {
  return () => {
    const live = readLiveCampaign();
    // A guest's copy changes with the host's and is never saved from here.
    if (live?.coopSession?.mode === 'guest') return;
    const liveId = live?.id ?? null;
    // Genuinely new pending work: a later discard may flush again.
    noteClosingSave({ type: 'edited' });
    dispatchSaveEvent(set, { type: 'edited', liveCampaignId: liveId });
    if (liveId) lastEdits.set(liveId, get().editSeq);
    clearAutoSaveTimer();
    retryCount = 0;
    if (isCoopCampaign(live)) {
      return;
    }
    armAutoSaveTimer(set, get);
  };
}

/** The open campaign with the results its store holds, waiting and applied. */
function openCampaignWithBattles(): ICampaign | null {
  const state = getCampaignStoreForRoster()?.getState();
  return state?.campaign
    ? {
        ...state.campaign,
        ...mergeBattleOutcomeState(state.campaign, state),
      }
    : null;
}

/**
 * What a save would send now, with the battle results only the store holds.
 * Null unless the page is saved at the version of `record`.
 */
function heldBody(record: SerializedCampaign): SerializedCampaignBody | null {
  const { baseVersion, dirty, saveState } =
    useCampaignPersistenceStore.getState();
  const campaign = openCampaignWithBattles();
  if (
    !campaign ||
    dirty ||
    saveState !== 'saved' ||
    baseVersion !== record.version
  )
    return null;
  return localCampaignBody(campaign, baseVersion);
}

function localCampaignBody(
  campaign: ICampaign,
  baseVersion: number,
): SerializedCampaignBody {
  return buildSerializedCampaign(
    campaign,
    getDeviceId(),
    baseVersion,
    readLiveRosterSnapshot(campaign.id),
  ).body;
}

/** Only the held local copy. A backup never includes device or server authority. */
export function getLocalConflictBackup(): SerializedCampaignBody | null {
  const state = useCampaignPersistenceStore.getState();
  if (!isPendingWriteConflict(state)) return null;
  const here = openCampaignWithBattles();
  if (
    !here ||
    here.id !== state.conflictServerRecord?.campaignId ||
    here.coopSession?.mode === 'guest'
  )
    return null;
  return localCampaignBody(here, state.baseVersion);
}

function resolveConflictTakeServerAction(
  set: PersistenceSet,
  get: PersistenceGet,
): CampaignPersistenceStore['resolveConflictTakeServer'] {
  return async () => {
    const serverRecord = get().conflictServerRecord;
    if (!serverRecord || isCampaignBlocked(serverRecord.campaignId)) {
      return false;
    }
    const migrated = migrateClientRecord(serverRecord);
    const serverCampaign = deserializeCampaignRecord(migrated);
    const here = openCampaignWithBattles();
    const taken =
      here?.id === serverCampaign.id && here.coopSession?.mode !== 'guest'
        ? withBattlesOnlyHere(serverCampaign, here)
        : serverCampaign;
    writeLiveCampaign(taken, 'server-only');
    restoreRosterProjection(
      migrated.campaignId,
      savedRosterOrEmpty(migrated.campaignId, migrated.body.rosterProjection),
    );
    writeCachedCampaignKey(migrated);
    dispatchSaveEvent(set, {
      type: 'conflict-record-taken',
      record: migrated,
      campaign: serverCampaign,
    });
    if (taken !== serverCampaign) {
      get().markDirty();
      void get().saveCampaign();
    }
    return true;
  };
}

function resyncToServerAction(
  get: PersistenceGet,
): CampaignPersistenceStore['resyncToServer'] {
  return async () => {
    // A launch resync is not the player's explicit choice to discard local edits.
    if (isPendingWriteConflict(get())) return false;
    if (get().conflictServerRecord) {
      return get().resolveConflictTakeServer();
    }
    const campaignId = get().campaignId ?? readLiveCampaign()?.id ?? null;
    if (!campaignId) {
      return false;
    }
    if (get().dirty) {
      // A co-op guest mirror and an unadopted legacy copy have no save of
      // their own, so their edits stay dirty and nothing is loaded over them.
      const canSave =
        !get().legacyUnadopted &&
        readLiveCampaign()?.coopSession?.mode !== 'guest';
      const isOpen = whileOpen();
      if (canSave && (await get().saveCampaign()).status !== 'saved') {
        return false;
      }
      // Still dirty: no save was allowed, or an edit landed during it.
      if (get().dirty || !isOpen() || isOpeningAnother(campaignId)) {
        return false;
      }
    }
    return get().loadCampaign(campaignId);
  };
}

function createPersistenceActions(
  set: PersistenceSet,
  get: PersistenceGet,
): CampaignPersistenceActions {
  return {
    loadCampaign: loadCampaignAction(set, get),
    saveCampaign: saveCampaignAction(set, get),
    retryFailedSaveNow: () => {
      const retry = waitingRetry;
      if (retry !== null) retry();
    },
    markDirty: markDirtyAction(set, get),
    initializeCreatedCampaign: (campaignId) => {
      dispatchSaveEvent(set, {
        type: 'created-campaign-initialized',
        campaignId,
      });
    },
    restoreDirtyAfterRollback: (wasDirty) => {
      // No dispatch on the old no-op paths: even a field no-op would notify.
      if (!wasDirty && get().dirty) {
        dispatchSaveEvent(set, { type: 'rollback-dirty-restored' });
      }
    },
    restoreAfterFailedCreation: (snapshot) => {
      // Coordination was reset before campaign installation; do not reset it again.
      dispatchSaveEvent(set, { type: 'creation-cleanup-restored', snapshot });
    },
    flushPendingMutations: flushPendingMutationsAction(set, get),
    reconcileAfterDiscardFlush: reconcileAfterDiscardFlushAction(set, get),
    refreshAfterCommittedCommand: refreshAfterCommittedCommandAction(set, get),
    adoptLegacyCampaign: () => runAdoptLegacyCampaign(set, get),
    resolveConflictTakeServer: resolveConflictTakeServerAction(set, get),
    resyncToServer: resyncToServerAction(get),
    // A launch refusal is recorded, never thrown away into a message
    // string: the code and the active head are what let the surface offer
    // a resync instead of "something went wrong".
    reportLaunchConflict: (conflict) => {
      dispatchSaveEvent(set, { type: 'launch-conflict-reported', conflict });
    },
    clearLaunchConflict: () => {
      dispatchSaveEvent(set, { type: 'launch-conflict-cleared' });
    },
    reset: () => {
      clearAutoSaveTimer();
      loadGeneration += 1;
      openRequest += 1;
      noteAskedFor(null);
      inFlightLoad = null;
      saveQueue = { tail: Promise.resolve() };
      noteClosingSave({ type: 'reset' });
      cleanSave = null;
      retryCount = 0;
      announcedFailureFor = null;
      dispatchSaveEvent(set, { type: 'reset' });
    },
  };
}

export const useCampaignPersistenceStore = create<CampaignPersistenceStore>()(
  (set, get) => ({
    ...INITIAL_STATE,
    ...createPersistenceActions(set, get),
  }),
);

registerCampaignSaveSource(useCampaignPersistenceStore);

// The unsaved-edit marker follows the persistence state from module load, not
// from any page's wiring: an edit made on a page that never installed the
// dirty bridge still owes the server a save. Only the fields the marker is
// derived from wake it; every other dispatch leaves the stored marker alone,
// which is what keeps a reloaded document's marker alive until it is decided.
useCampaignPersistenceStore.subscribe((state, previous) => {
  if (
    state.baseVersion !== previous.baseVersion ||
    state.campaignId !== previous.campaignId ||
    state.metadata.instanceId !== previous.metadata.instanceId
  )
    releaseUnsavedTrades();
  if (
    state.dirty === previous.dirty &&
    state.baseVersion === previous.baseVersion &&
    state.editSeq === previous.editSeq &&
    state.campaignId === previous.campaignId &&
    state.legacyUnadopted === previous.legacyUnadopted
  ) {
    return;
  }
  syncPendingWrite(state);
  syncHostEdits(state);
});
