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
import { withBattlesOnlyHere } from '@/lib/campaign/battle/battlesOnlyHere';
import { heldCampaignHostFoldRevision } from '@/lib/campaign/coop/campaignHostFoldStore';
import { readCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { getCoopMatchId } from '@/lib/campaign/coop/coopRuntimeSession';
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
  decidePendingWrite,
  derivePendingWrite,
  pendingWritesEqual,
  type IPendingWrite,
} from '@/lib/campaign/persistence/campaignPendingWrite';
import {
  lifecycleRefusalMessageFor,
  lifecycleRulesRequestHeaders,
} from '@/lib/campaign/persistence/lifecycleReaderGate';
import { deserializeRosterEntry } from '@/lib/campaign/persistence/rosterEntry';
import { withReadableLogs } from '@/lib/campaign/persistence/waitingLogs';
import { normalizeRosterPilotDeparture } from '@/lib/campaign/personnel/statusRules';
import { withoutUnreadRecords } from '@/lib/campaign/salvage/unreadSalvageRecords';
import { backfillLegacyRosterUnitRefs } from '@/lib/campaign/wizard/legacyRosterUnitBackfill';
import { writeIfRoom } from '@/stores/utils/clientSafeStorage';
import { sha256Sync, toCanonicalJson } from '@/utils/events/hashUtils';

import type { CampaignPendingOutcomeSource } from './campaignBattleOutcomeState';
import type {
  CampaignSaveEvent,
  CampaignSaveSnapshot,
  ICampaignSaveConflict,
  ICampaignSaveRefusal,
} from './campaignSaveState';
import type { IFailedLoadAnswer } from './campaignSaveState.types';

import { mergeBattleOutcomeState } from './campaignBattleOutcomeState';
import { ensureCampaignCombatStateMigration } from './campaignCombatStateMigration';
import {
  isSameCampaignContent,
  matchesFlushedCopy,
} from './campaignFlushedCopy';
import {
  noteCampaignBlocked,
  noteCampaignDamage,
  useCampaignDamageStore,
} from './campaignRepair';
import { snapshotCampaignRoster } from './campaignRosterStore.helpers';
import {
  putCampaignSave,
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
  installServerCampaign,
  installWaitingResults,
  rehydrateStoredCampaign,
} from './campaignStoreAccessor';
import {
  ensureCampaignUnitMaxStates,
  prepareCampaignUnitMaxStates,
} from './campaignUnitMaxStates';
import {
  noteEditsRefused,
  restoreUnsavedCopy,
  startedWithForeignRoster,
} from './campaignWindowCopies';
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
       * answered, but not for good. Absent in co-op, which is rolled back.
       */
      readonly temporary?: 'unanswered' | 'busy';
    };

export interface ICampaignSaveOptions {
  /** The caller tells the player itself why a co-op save did not go through. */
  readonly quiet?: boolean;
  /** What the day in this save gave its pilots; stored with it or not at all. */
  readonly pilotRecords?: readonly IDayPilotRecords[];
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
   * Re-read the source record after a committed command that may have
   * written it was acknowledged (task 6.4) - today by the co-op host's fold
   * of a committed frame (U35f). The read waits for any save in flight.
   *
   * THE BRIDGE IS A REFETCH, NOT AN ARITHMETIC MAPPING. The two
   * optimistic-concurrency counters are the `SerializedCampaign` row
   * `version` (this store's `baseVersion`, and the revision half of task
   * 1.3's `(instanceId, revision)` cache key) and the journal stream
   * revision the command route compares. Nothing converts one into the
   * other, so the only honest way to learn the row version a source-side
   * write produced is to read the row - which is what this does, through
   * the one existing load path.
   *
   * Resolves `true` when a record was read and adopted, `false` when the
   * acknowledgement was not this campaign's or the read did not answer.
   * With a `context` the refresh is guarded: it stages missing maxima
   * instead of saving them, and a stale context, a later load or a reset
   * stops it before any further write.
   */
  refreshAfterCommittedCommand: (
    ack: ICampaignCommittedCommandAck,
    context?: ICampaignRefreshContext,
  ) => Promise<boolean>;
  /**
   * Adopt the server's record and continue from there.
   *
   * The ONLY resolution. `resolveConflictKeepLocal` used to sit beside
   * this one and re-`PUT` the same stale envelope at the server's
   * version, which is an overwrite of whatever the other writer had just
   * committed - the strategy umbrella 8.3 removes. A stale envelope
   * cannot be rebased, because nothing on this boundary knows which
   * fields it changed. Battle results only this browser has are the
   * exception: they wait for review again on the record, and are saved.
   */
  resolveConflictTakeServer: () => Promise<boolean>;
  /**
   * Bring this campaign to the server's copy, with or without a save
   * conflict. A held `conflictServerRecord` is taken exactly as
   * `resolveConflictTakeServer` takes it. Otherwise unsaved edits are saved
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

/** Retries armed since the last edit, manual save, load, success or reset. */
let retryCount = 0;

/** The campaign whose failing save was announced; a save that works clears it. */
let announcedFailureFor: string | null = null;

/**
 * True once a discard-time flush has fired for the current pending set.
 * `dirty` deliberately stays true across a flush (the response is never
 * read, so nothing was acknowledged), which would otherwise let a
 * `pagehide` immediately followed by a hidden transition write twice. A
 * new mutation clears it: that is genuinely new pending work.
 */
let pendingFlushIssued = false;

/**
 * What the last discard-time flush actually sent, or `null`.
 *
 * The flush never reads its response, so nothing here is a claim that the
 * write landed - it is the EVIDENCE a later read is checked against. The
 * revision the write would have produced and a digest of the envelope it
 * carried are both needed: a row at `baseVersion + 1` alone could equally
 * be another device's write, and adopting that would hand this client a
 * compare-and-swap token for a record it has never seen.
 *
 * Kept beside `pendingFlushIssued` rather than folded into it because it
 * outlives it: a mutation after the flush clears `pendingFlushIssued`
 * (genuinely new pending work) while the flush's own write is still the
 * thing the server row has to be reconciled against.
 */
interface IIssuedCampaignFlush {
  readonly campaignId: string;
  /** The compare-and-swap token the flush wrote against. */
  readonly baseVersion: number;
  /** Digest of the envelope fields the server stores verbatim. */
  readonly envelopeDigest: string;
}

let issuedFlush: IIssuedCampaignFlush | null = null;

/**
 * The load currently in flight, if any. `baseVersion` is the compare-and-swap
 * token for the next write, and a load replaces it with the server's current
 * version. A save that reads the token while a load is running would send a
 * version the server has already moved past, so every write waits here first.
 */
let inFlightLoad: Promise<boolean> | null = null;

/** Bumped by every load and reset; a guarded refresh started under an older one is stale. */
let loadGeneration = 0;

/**
 * Tail of the serialized write chain. Two overlapping writes would both read
 * the same `baseVersion`, so the later one is guaranteed to lose the
 * compare-and-swap; queueing makes the second read the version the first
 * produced.
 */
let saveChain: Promise<unknown> = Promise.resolve();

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
    issuedFlush !== null ||
    inFlightLoad !== null
  );
}

/**
 * Test seam: drop the module-level load/save coordination between cases.
 * Production code never calls this - the guards live for the page's lifetime.
 */
export function __resetCampaignPersistenceCoordinationForTests(): void {
  inFlightLoad = null;
  saveChain = Promise.resolve();
  pendingFlushIssued = false;
  issuedFlush = null;
  retryCount = 0;
  announcedFailureFor = null;
}

/**
 * The saved timestamp and origin device identify a particular write even
 * when another writer saves identical campaign content. Keep the wire
 * digest stable for pending markers saved by older browsers.
 *
 * `toCanonicalJson` rather than the journal canonicalizer: the comparison
 * spans a real JSON round-trip through the server's row, and this helper
 * models exactly that (key-sorted `JSON.stringify`, so an
 * `undefined`-valued key is absent on both sides), where the journal's
 * strict JCS encoder rejects `undefined` outright and would throw on the
 * discard path.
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

/**
 * Try a failed or cancelled save again after the next wait, through the ordinary
 * save path and its version token. It sends nothing unless the same campaign
 * is still open with unsaved edits and no conflict.
 */
function armSaveRetry(
  set: PersistenceSet,
  get: PersistenceGet,
  campaignId: string,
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
    void performSave(set, get);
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
 * is only ever set from a record the server actually returned.
 */
function writeCachedCampaignKey(record: SerializedCampaign): void {
  noteCampaignOnServer();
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
    previous,
    sent,
  );
  if (next === undefined || pendingWritesEqual(previous, next)) return;
  store.getState().setPendingWrite?.(next);
}

/** Installs `record`; a guest's page stays a guest's, whoever saved the record. */
function writeLiveCampaign(
  record: ICampaign,
  pendingSource?: CampaignPendingOutcomeSource,
): void {
  const campaign = preserveGuestCoopSession(record, readLiveCampaign());
  if (pendingSource === 'server' || pendingSource === 'server-only') {
    installServerCampaign(campaign, pendingSource);
    return;
  }
  const store = getCampaignStoreForRoster();
  store?.getState().switchCampaign(campaign, pendingSource);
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
): Promise<void> {
  if (isCampaignBlocked(id)) return;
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

/** The server has this roster, so it is shown although its copy does not fit. */
function restoreRosterProjection(
  campaignId: string,
  rosterProjection: SerializedCampaignRosterState | undefined,
  units?: IRosterUnitProjection[],
): void {
  if (!rosterProjection) {
    const roster = useCampaignRosterStore.getState();
    if (roster.campaignId !== campaignId) {
      writeIfRoom(() => roster.initRoster(campaignId));
    }
    return;
  }

  const roster = {
    campaignId,
    units: units ?? rosterUnitsOf(campaignId, rosterProjection),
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
  noteServerRoster();
  writeIfRoom(() => useCampaignRosterStore.setState(roster));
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

function saveUnanswered(error: unknown): never {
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
  pilotRecords?: ICampaignSaveOptions['pilotRecords'],
): Promise<SaveAttemptResult> {
  const campaign = readLiveCampaign();
  if (!campaign) {
    throw new Error('no live campaign to save');
  }
  const envelope = withSourceReplayFence(
    buildSerializedCampaign(
      campaign,
      getDeviceId(),
      baseVersion + 1,
      readLiveRosterSnapshot(campaign.id),
    ),
    state.sourceReplayFence,
  );
  // Before the request leaves: the document may close before the answer.
  if (state.dirty) {
    syncPendingWrite(state, {
      save: {
        baseVersion,
        editSeq: state.editSeq,
        digest: sentEnvelopeDigest(envelope),
      },
    });
  }
  const response = await putCampaignSave(
    `/api/campaigns/${encodeURIComponent(campaignId)}`,
    {
      'Content-Type': 'application/json',
      ...lifecycleRulesRequestHeaders(),
      ...coopRecordAuthHeaders(campaign),
    },
    // A co-op host names the log revision its campaign holds (2.3.61),
    // which the live host records as what the saved row now includes.
    JSON.stringify({
      envelope,
      baseVersion,
      foldSequence:
        campaign.coopSession?.mode === 'host'
          ? heldCampaignHostFoldRevision(campaign.id)
          : undefined,
      pilotRecords,
    }),
  ).catch(saveUnanswered);
  if (response.status === 409) {
    const body: unknown = await response.json();
    const blocked = readBlockedSave(body);
    if (blocked) {
      // The damage can have come since the page opened the campaign.
      noteCampaignBlocked(envelope.campaignId);
      return { status: 'refused', refusal: blocked };
    }
    const { record, conflict } = readConflictBody(body);
    // Another window saved this very change first: nothing is left to choose.
    // One of the two may have dropped the unread copies already.
    if (
      record?.body &&
      isSameCampaignContent(
        withoutUnreadRecords(envelope.body),
        withoutUnreadRecords(record.body),
      )
    ) {
      return { status: 'saved', record, elsewhere: true };
    }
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
    return {
      status: 'saved',
      record: (await response.json()) as SerializedCampaign,
    };
  } catch (error) {
    return saveUnanswered(error);
  }
}

/**
 * The one client read of a campaign record.
 *
 * Extracted so the post-flush reconciliation reads through exactly the
 * path a load uses - same route, same no-store policy - instead of
 * opening a second read surface that could drift from it.
 */
function fetchCampaignRecord(
  id: string,
  signal?: AbortSignal,
): Promise<Response> {
  return fetch(`/api/campaigns/${encodeURIComponent(id)}`, {
    cache: 'no-store',
    headers: lifecycleRulesRequestHeaders(),
    signal,
  });
}

/** The version of the row the server holds, or null if it cannot be read. */
export async function readServerVersion(id: string): Promise<number | null> {
  try {
    const response = await fetchCampaignRecord(id);
    const record = (await response.json()) as SerializedCampaign;
    return response.ok ? record.version : null;
  } catch {
    return null;
  }
}

function applySavedRecord(
  set: PersistenceSet,
  record: SerializedCampaign,
  savedEditSeq?: number,
): void {
  // An acknowledged record supersedes whatever a best-effort flush may
  // have written: there is nothing left for a later visible transition to
  // reconcile against.
  issuedFlush = null;
  const persistedCampaign = deserializeCampaignRecord(record);
  writeCachedCampaignKey(record);
  dispatchSaveEvent(set, {
    type: 'save-acknowledged',
    record,
    campaign: persistedCampaign,
    savedEditSeq,
  });
}

/**
 * Puts a co-op campaign back after a refused or failed save: to the server's
 * record when the refusal carried one (its campaign, roster projection,
 * version, metadata, fence and cache key), otherwise to the last persisted
 * campaign. Cancels the armed save and clears dirty either way.
 */
function rollbackCoopCampaign(
  set: PersistenceSet,
  get: PersistenceGet,
  fallbackServerRecord?: SerializedCampaign,
): void {
  const rollbackCampaign = fallbackServerRecord
    ? deserializeCampaignRecord(fallbackServerRecord)
    : get().lastPersistedCampaign;
  if (rollbackCampaign) {
    writeLiveCampaign(rollbackCampaign);
  }
  if (fallbackServerRecord) {
    const migrated = migrateClientRecord(fallbackServerRecord);
    restoreRosterProjection(
      migrated.campaignId,
      migrated.body.rosterProjection,
    );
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
  dispatchSaveEvent(set, { type: 'coop-rollback-settled' });
}

/**
 * A refused write's row can be an earlier write of ours whose answer never
 * arrived. When the marker proves it, adopt the row's version, leave the copy
 * dirty and return true; the caller writes again.
 */
function adoptOwnRefusingRow(
  set: PersistenceSet,
  campaignId: string,
  refusedBy: SerializedCampaign,
): boolean {
  const marker = readPendingWrite();
  if (!marker || refusedBy.campaignId !== marker.campaignId) return false;
  const record = migrateClientRecord(refusedBy);
  const live = readLiveCampaign();
  const decision = decidePendingWrite({
    marker,
    liveCampaignId: live?.id ?? null,
    liveIsCoop: isCoopCampaign(live),
    cachedInstanceId: readCachedCampaignKey()?.instanceId ?? null,
    record,
    digestOf: () => storedEnvelopeDigest(record),
    // Never adopt as clean: the refused write is still owed.
    editedBeforeLoad: true,
    localCopyMatchesFlush: () => false,
  });
  if (decision.kind !== 'keep-local' || !decision.viaFlush) return false;
  // A flush against this base is decided too: it was this row or it lost.
  issuedFlush = null;
  writeCachedCampaignKey(record);
  dispatchSaveEvent(set, {
    type: 'pending-write-adopted',
    campaignId,
    editSeq: marker.editSeq,
    record,
    campaign: deserializeCampaignRecord(record),
  });
  return true;
}

function notifyFailedSave(message: string): void {
  toast({
    message,
    variant: 'error',
    duration: 7000,
  });
}

/**
 * Queue one write behind any write already running. Serializing is what makes
 * `baseVersion` a usable compare-and-swap token: concurrent callers otherwise
 * read the same token and every caller after the first is rejected as stale.
 */
function performSave(
  set: PersistenceSet,
  get: PersistenceGet,
  options?: ICampaignSaveOptions,
): Promise<CampaignPersistenceSaveResult> {
  const queued = saveChain.then(() => runSave(set, get, options));
  // The chain must survive a rejected write, or one failure would wedge every
  // later save. `runSave` resolves its own errors, so this is belt-and-braces.
  saveChain = queued.catch(() => undefined);
  return queued;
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
    return !opened && saveState === 'error'
      ? (errorMessage ?? 'load failed')
      : null;
  });
}

/**
 * One write of the live campaign at `baseVersion` (after any published load
 * lands). A saved answer is adopted unless a read already adopted a newer
 * row for this campaign. A refusal by an earlier write of ours is followed by
 * one more write at its version; any other refusal records the conflict and rolls a co-op
 * campaign back to the server record with a toast; a failure records the
 * error and rolls a co-op campaign back to its last persisted copy.
 */
async function runSave(
  set: PersistenceSet,
  get: PersistenceGet,
  options?: ICampaignSaveOptions,
  mayResend = true,
): Promise<CampaignPersistenceSaveResult> {
  // A load in flight is about to replace `baseVersion`; writing before it
  // lands sends a version the server has already superseded.
  if (inFlightLoad !== null) {
    await inFlightLoad;
  }
  const opening = openStoredCopy(set, get);
  const unopened = opening && (await opening);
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
  const baseVersion = get().baseVersion;
  const savedEditSeq = get().editSeq;
  // A load or reset during the request owns what happens next: no retry.
  const generation = loadGeneration;
  // This attempt stands in for a waiting retry.
  if (waitingRetry !== null) clearAutoSaveTimer();
  dispatchSaveEvent(set, { type: 'operation-started' });

  try {
    if (unopened !== null) throw new RetryableSaveError(unopened);
    const attempt = await putLiveCampaign(
      campaignId,
      baseVersion,
      get(),
      options?.pilotRecords,
    );
    if (attempt.status === 'refused') {
      // Not rolled back and not cleared: the server holds nothing newer, so
      // the local change is still the player's and stays pending (dirty) for
      // a window that can save it. The card shows the reason.
      dispatchSaveEvent(set, {
        type: 'save-refused',
        refusal: attempt.refusal,
      });
      return {
        status: 'error',
        errorMessage: attempt.refusal.message,
        refusal: attempt.refusal,
      };
    }
    if (attempt.status === 'saved') {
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
        dispatchSaveEvent(set, { type: 'older-save-acknowledged' });
        return { status: 'saved', record: attempt.record };
      }
      const { record } = attempt;
      applySavedRecord(set, record, savedEditSeq);
      if (!attempt.elsewhere) dropUnreadCopies(record, () => heldBody(record));
      return { status: 'saved', record };
    }

    if (
      mayResend &&
      generation === loadGeneration &&
      adoptOwnRefusingRow(set, campaignId, attempt.conflictServerRecord)
    ) {
      return runSave(set, get, options, false);
    }

    noteEditsRefused(campaignId);

    // ONE ATTEMPT against a row not proven ours. This used to re-`PUT` the same envelope at the version
    // the server just reported, which is not a retry - the compare-and-swap
    // was never the thing that failed. It was an overwrite: the second
    // write carried a body derived from a state that predates whatever the
    // other writer committed, and the server accepts it precisely because
    // the version now matches. Nothing detected the loss, so the only
    // symptom was version churn (the "409 retry-noise" residual).
    //
    // A whole envelope cannot be rebased here either, because this
    // boundary does not know which fields it changed - which is why the
    // server answers `base-state-unavailable` and the one safe move is to
    // take its record.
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
      rollbackCoopCampaign(set, get, attempt.conflictServerRecord);
      if (!options?.quiet)
        notifyFailedSave(
          'Co-op campaign save was refused: the campaign changed elsewhere. Your local change was rolled back.',
        );
    }
    return {
      status: 'conflict',
      conflictServerRecord: attempt.conflictServerRecord,
      conflict: attempt.conflict,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'save failed';
    if (isCoopCampaign(campaign)) {
      rollbackCoopCampaign(set, get);
      if (!options?.quiet)
        notifyFailedSave(
          `Co-op campaign save failed: ${message}. Your local change was rolled back.`,
        );
    }
    // A co-op change was just rolled back, so it has nothing left to send.
    const retries =
      error instanceof RetryableSaveError &&
      !isCoopCampaign(campaign) &&
      get().dirty &&
      generation === loadGeneration;
    dispatchSaveEvent(set, {
      type: 'operation-failed',
      message,
      retries,
    });
    if (retries) {
      armSaveRetry(set, get, campaignId);
      if (announcedFailureFor !== campaignId) {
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
        !isCoopCampaign(campaign) && {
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
  loadGeneration += 1;
  const load = runLoad(set, get, id, undefined, false, signal);
  inFlightLoad = load;
  return load.finally(() => {
    if (inFlightLoad === load) {
      inFlightLoad = null;
    }
  });
}

/** A load somebody asks for starts the retry waits over; a save's own does not. */
function loadCampaignAction(
  set: PersistenceSet,
  get: PersistenceGet,
): CampaignPersistenceStore['loadCampaign'] {
  return (id, signal) => {
    restartSaveRetries();
    return startLoad(set, get, id, signal);
  };
}

/** The server answered a load, but not with the campaign. */
class FailedLoad extends Error {
  constructor(readonly answer: IFailedLoadAnswer) {
    super(`MekStation answered with error ${answer.status}`);
  }
}

/**
 * With a `guard` (a guarded refresh) a false check stops the load before any
 * further write, status and error included, and maxima are staged, not saved.
 * A commit `refresh` that reads the row this client already holds keeps any
 * unsaved state it has (2.3.61).
 */
async function runLoad(
  set: PersistenceSet,
  get: PersistenceGet,
  id: string,
  guard?: () => boolean,
  refresh = false,
  signal?: AbortSignal,
): Promise<boolean> {
  const current = guard ?? (() => true);
  {
    if (!current()) return false;
    if (!guard) dispatchSaveEvent(set, { type: 'operation-started' });
    try {
      const response = await fetchCampaignRecord(id, signal);
      if (!current()) return false;
      if (response.status === 404) {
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
        dispatchSaveEvent(set, {
          type: 'record-missing',
          adoptable: offer.kind === 'adoptable',
        });
        return false;
      }
      if (response.status === 426) {
        // The contract-rules reader gate (S1b): show the server's sentence,
        // not a bare status. The live copy is left alone.
        const refusal = readSaveRefusal(
          await response.json().catch(() => null),
        );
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
      const migrated = migrateClientRecord(
        (await response.json()) as SerializedCampaign,
      );
      if (!current()) return false;
      // Publish read-only status before a pending edit can trigger a save
      // or a conflict can offer to replace the browser's copy.
      noteCampaignDamage(id, response);
      // Unsaved edits of this campaign that another window, or this one when
      // it opened another campaign, wrote over in browser storage.
      if (!guard && !refresh && readPendingWrite()?.campaignId !== id) {
        restoreUnsavedCopy(id, () => {
          void useCampaignRosterStore.persist.rehydrate();
          rehydrateStoredCampaign();
        });
      }
      takeReadableLogs(migrated);
      // The roster stored beside the campaign can be older than the server's.
      if (!guard && rosterCopyLag() === 'server')
        restoreRosterProjection(id, migrated.body.rosterProjection);
      // A copy that still owes the server edits is decided BEFORE the cache
      // verdict, which answers "is this the server's record?" and knows
      // nothing about "is this newer than it?". Either of its answers loses
      // such an edit: a matching key stamps the copy saved, a diverged key
      // replaces it whole.
      const marker = readPendingWrite();
      const liveForPending = readLiveCampaign();
      const pending = decidePendingWrite({
        marker,
        liveCampaignId: liveForPending?.id ?? null,
        liveIsCoop: isCoopCampaign(liveForPending),
        cachedInstanceId: readCachedCampaignKey()?.instanceId ?? null,
        record: migrated,
        digestOf: () => storedEnvelopeDigest(migrated),
        // An edit this document made before its first read landed is not in
        // the marker, so a flush that matches the marker alone must not clean.
        editedBeforeLoad: get().dirty && get().baseVersion === 0,
        localCopyMatchesFlush: () =>
          liveForPending !== null &&
          matchesFlushedCopy(
            liveForPending,
            readLiveRosterSnapshot(id),
            migrated.body,
          ),
      });
      if (pending.kind === 'conflict') {
        // No push and no replace: the local copy stays visible and dirty, and
        // the cache key keeps naming the record the copy was built on.
        dispatchSaveEvent(set, {
          type: 'pending-write-conflicted',
          record: migrated,
          localBaseVersion: pending.localBaseVersion,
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
        dispatchSaveEvent(set, {
          type: 'pending-write-adopted',
          campaignId: id,
          editSeq: marker.editSeq,
          record: migrated,
          campaign: deserializeCampaignRecord(migrated),
        });
        if (!current()) return false;
        // The local edit stays pending. Only a writable base allows a save.
        armAutoSaveTimer(set, get);
        await updateLoadedCampaign(id, response);
        return true;
      }
      // Task 1.3: the cache is keyed, so "is this copy the same thing?"
      // is answered rather than assumed. A copy naming the same instance
      // at the same revision is the server's own record and is left
      // alone; anything else is REPLACED WHOLE. There is no merge -
      // reconciling field by field would assemble a campaign that never
      // existed on either side.
      const verdict = evaluateCampaignCache(
        readCachedCampaignKey(),
        campaignCacheKeyOf(migrated),
      );
      const liveCampaign = readLiveCampaign();
      // ...with one carve-out: a guest's copy is a REPLICA, not a source.
      // It is mutated by host broadcast and local session state rather
      // than by its own PUTs, so equal (instance, revision) does not imply
      // equal content the way it does for a client that writes its own
      // record. Letting such a copy stand would silently undo the forced
      // guest refresh the page shell asks for (guestNeedsServerRefresh).
      const cacheStands =
        verdict.kind === 'usable' &&
        liveCampaign?.id === migrated.campaignId &&
        // The roster lives under a separate browser key. A cached campaign
        // alone cannot stand in for a record that also supplies a roster.
        (!migrated.body.rosterProjection ||
          useCampaignRosterStore.getState().campaignId === id) &&
        liveCampaign.coopSession?.mode !== 'guest';
      let loadedCampaign = cacheStands
        ? liveCampaign
        : deserializeCampaignRecord(migrated);
      if (cacheStands) {
        if (!guard && !refresh && !get().dirty && startedWithForeignRoster()) {
          restoreRosterProjection(id, migrated.body.rosterProjection);
        }
        ensureRosterOwner(id, migrated.body.rosterProjection);
      } else if (guard) {
        const projection = migrated.body.rosterProjection;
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
            projection ? id : undefined,
          ),
        };
        if (!current()) return false;
        writeLiveCampaign(loadedCampaign, 'server');
        if (!current()) return false;
        restoreRosterProjection(id, projection, [...units]);
      } else {
        writeLiveCampaign(loadedCampaign, 'server');
        restoreRosterProjection(id, migrated.body.rosterProjection);
      }
      // The campaign is on screen from here on, while the limits below still
      // load. An edit made in that time is not in the row that was read.
      const installedEditSeq = get().editSeq;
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
      if (!current()) return false;
      writeCachedCampaignKey(migrated);
      if (!current()) return false;
      // A co-op copy has no ordinary save to wait for: its session writes.
      const editedSinceInstall =
        get().editSeq !== installedEditSeq &&
        !isCoopCampaign(readLiveCampaign());
      // The bridge excludes server installs. A timer from an earlier edit
      // must also be disarmed before record-loaded acknowledges this row.
      if (!editedSinceInstall) clearAutoSaveTimer();
      // A commit refresh that read the row this client already holds (a
      // snapshot-authority row, which a co-op command does not move)
      // adopted nothing, so a fold the row lacks is still unsaved (2.3.61).
      dispatchSaveEvent(set, {
        type: 'record-loaded',
        campaignId: id,
        record: migrated,
        campaign: loadedCampaign,
        keepsUnsaved: (refresh && cacheStands) || editedSinceInstall,
      });
      if (current()) await updateLoadedCampaign(id, response);
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'load failed';
      if (current()) {
        dispatchSaveEvent(set, {
          type: 'operation-failed',
          message,
          failedLoad: error instanceof FailedLoad ? error.answer : undefined,
        });
      }
      return false;
    }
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
    );
    if (response.status === 426 || response.status === 422) {
      const refusal = readSaveRefusal(await response.json().catch(() => null));
      if (refusal) {
        dispatchSaveEvent(set, { type: 'load-refused', refusal });
        return false;
      }
    }
    if (!response.ok) {
      throw new Error(`MekStation answered with error ${response.status}`);
    }
    const record = (await response.json()) as SerializedCampaign;
    applySavedRecord(set, record);
    // The browser copy is now a cache of a server-held campaign.
    dispatchSaveEvent(set, { type: 'legacy-adopted' });
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'adoption failed';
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
  autoSaveTimer = setTimeout(() => {
    autoSaveTimer = null;
    if (get().saveState === 'conflict') {
      return;
    }
    void performSave(set, get);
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
      pendingFlushIssued ||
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
    const { baseVersion } = state;
    // Echoed here for the same reason the ordinary save echoes it: a
    // discard-time write that omitted the stored fence would be refused
    // by the fence guard, which is the one failure this path can never
    // see, because it never reads its response.
    const envelope = withSourceReplayFence(
      buildSerializedCampaign(
        campaign,
        getDeviceId(),
        baseVersion + 1,
        readLiveRosterSnapshot(campaign.id),
      ),
      state.sourceReplayFence,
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
    // Only on the branch that actually writes, so the discard path and the
    // armed timer cannot both write. Clearing it earlier would also cancel
    // the ordinary save on the over-cap branch above - and that save has no
    // keepalive cap, so killing it there would destroy a write that was
    // about to succeed and lose the very mutation this flush exists to
    // rescue.
    clearAutoSaveTimer();
    pendingFlushIssued = true;
    // What was sent, so a later read can be checked against it rather
    // than assumed to be ours. Recorded BEFORE the request, because the
    // response is never read and this is the only trace the write leaves.
    issuedFlush = {
      campaignId,
      baseVersion,
      envelopeDigest: sentEnvelopeDigest(envelope),
    };
    // The same evidence, persisted with the copy BEFORE the request leaves:
    // it is what lets a reloaded document tell "our flush landed" from
    // "someone else wrote this version".
    syncPendingWrite(state, {
      flush: {
        baseVersion,
        editSeq: state.editSeq,
        digest: issuedFlush.envelopeDigest,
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
 * Adopt the revision the flush provably wrote, or leave the client
 * exactly where it was.
 *
 * "Provably" is the whole of it. The record must sit at the revision OUR
 * write would have produced AND digest to the envelope WE sent. Version
 * alone is not evidence: another device writing at the same moment also
 * lands `baseVersion + 1`, and adopting that would hand this client a
 * compare-and-swap token for a record it has never read - the silent
 * overwrite the strict CAS exists to prevent. When either check fails, or
 * the read does, nothing is adopted and the ordinary save carries the old
 * token into the server's judgement, exactly as it does today.
 */
async function adoptFlushedRevision(
  set: PersistenceSet,
  flushed: IIssuedCampaignFlush,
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
    // A guarded refresh that read before this adoption holds an older row:
    // a new generation stops it before its next write (CF14).
    loadGeneration += 1;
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
 * A hidden transition fires on every ordinary tab switch, minimise and app
 * switch - cases where the document is NOT discarded. The flush treats
 * them as a departure because it cannot tell the difference in advance;
 * this is the other half of that bet, run once the document is proven to
 * have survived.
 *
 * An unread flush is not an acknowledgement, so the client still owes an
 * acknowledged save, and nothing else would re-arm the debounce until the
 * next mutation - which may never come, leaving the campaign dirty with
 * no pending write. Re-arming here cannot break the "the discard path and
 * the timer cannot both write" invariant: the document came back, so
 * there is no discard in flight.
 *
 * Re-arming ALONE is not enough, though, and that was the measured bug: a
 * flush that LANDED moved the server row to `baseVersion + 1` while this
 * client, which never read the response, still holds `baseVersion`, so
 * the re-armed save is refused 409 and the player is shown a conflict
 * produced by the fix's own successful write. So the token is earned the
 * only honest way - by READING the record back and checking it is the one
 * we wrote - before the save is armed.
 */
function reconcileAfterDiscardFlushAction(
  set: PersistenceSet,
  get: PersistenceGet,
): CampaignPersistenceStore['reconcileAfterDiscardFlush'] {
  return () => {
    const flushed = issuedFlush;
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
    issuedFlush = null;
    // A mutation since the flush armed its own save carrying the STALE
    // token. Drop it - this reconciliation owns the next write, and it
    // arms one on every path below.
    clearAutoSaveTimer();
    const reconciliation = adoptFlushedRevision(set, flushed).then(
      (adopted) => {
        armAutoSaveTimer(set, get);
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
 * Re-read the source record after a committed command acknowledgement
 * (task 6.4 - the admission brief's P-C).
 *
 * WHY A REFETCH AND NOT A MAPPING. Two optimistic-concurrency counters
 * exist and always will: the `SerializedCampaign` row `version` that the
 * whole-envelope PUT compares (held here as `baseVersion`, and stamped as
 * the `revision` half of task 1.3's `(instanceId, revision)` cache key by
 * `campaignCacheKeyOf`), and the journal stream revision the command
 * route compares. They count different things, so neither can be
 * computed from the other, and the acknowledgement carries only the
 * journal ones. The row version a source-side write produced is knowable
 * only by READING the row. So this bridge reads it.
 *
 * It reads through `runLoad` deliberately, rather than through a second
 * read path: that is where the cache verdict, the whole-record
 * replacement, the roster projection restore and the cache-key stamp
 * already live. The refreshed record is what makes the accepted mission
 * render without a reload, and the fence it carries is what the next PUT
 * echoes.
 *
 * WHAT IT DOES NOT DO. It never writes, never adopts a version it did not
 * read, and never treats either journal number as a row version. A read
 * that does not answer leaves `baseVersion` exactly where it was, so the
 * next save carries the pre-command token into the server's judgement and
 * takes today's conflict path - the same "nothing is adopted that was not
 * proven" rule the post-flush reconciliation follows.
 *
 * WHAT IT DOES DO THAT NO OTHER CALL SITE DOES, SAID PLAINLY. This is a
 * refetch-replace call site WITHOUT task 1.3's dirty-state exemption. The
 * other one has it - the page shell validates the cache only when the
 * client is clean (`campaignPageShell.tsx`, `!dirty`), deferring dirty
 * state to the save path's conflict handling. Here there is no such
 * guard, and this function has just cancelled the armed save, so an
 * acknowledgement arriving while the client is dirty DISCARDS those
 * unsaved local mutations: `runLoad` replaces the campaign whole on a
 * diverged cache key and clears `dirty`. That is a loss of local work, not
 * a silent overwrite of the server - nothing of this client's is written
 * over the authority's record. It is tolerable only because the design
 * intends the window not to exist: task 6.2a's client half obtains an
 * ACKNOWLEDGED save before submitting the command, so a correctly routed
 * acceptance reaches this point clean. The co-op host's fold of a committed
 * frame (U35f) reaches it dirty with its own projection of that event: on a
 * journal-native campaign the command rewrote the row, so the re-read
 * record carries the event; on a snapshot-authority campaign the row did not
 * move, so a cache key naming that row keeps the live campaign. Adding a
 * `!dirty` guard here is deliberately NOT done - skipping the refresh while
 * dirty would trade the lost edit for an unexplained 409 on the next save,
 * and choosing between those is task 6.2b's call, not this bridge's.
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
      context?.isCurrent() === false
    ) {
      return Promise.resolve(false);
    }
    // An armed save holds the PRE-command token and would be refused by
    // the row the command just moved. This refresh owns the next write.
    clearAutoSaveTimer();
    // Queued on the save chain, behind every write already on it, so a save
    // in flight lands - version and cache key stamped - before the row is
    // read. Read first, the row could already hold that save while the
    // cache key did not name it yet, and runLoad would replace the live
    // campaign with a copy from before anything folded onto it since
    // (U35f). As the chain's tail it also makes a write requested meanwhile
    // wait for the version this read establishes. Deliberately NOT
    // published as `inFlightLoad`: a write queued ahead of this read awaits
    // `inFlightLoad` when it starts, and this read waits for that write.
    // A guarded refresh is current while its binding is, and while no load
    // or reset has replaced the campaign this store held when it started.
    let current = (): boolean => true;
    const refresh = saveChain
      .then(() => {
        const generation = loadGeneration;
        if (context) {
          current = () =>
            context.isCurrent() &&
            generation === loadGeneration &&
            get().campaignId === campaignId;
        }
        return runLoad(set, get, campaignId, context && current, true);
      })
      .then((adopted) => {
        // ...and owning it means handing it back when the read fails. A
        // refetch that did not answer leaves `dirty` exactly as it was with
        // the armed save already cancelled, so without this the campaign
        // sits dirty with NO pending write until the player's next
        // mutation, which may never come - verbatim the failure the
        // post-flush reconciliation above exists to close, and it arms on
        // every path for the same reason. Guarded rather than
        // unconditional only because the ADOPTING path clears `dirty`, so
        // arming there would fire a write with nothing to say.
        if (!adopted && get().dirty && current()) {
          armAutoSaveTimer(set, get);
        }
        return adopted;
      });
    saveChain = refresh.catch(() => undefined);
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
    pendingFlushIssued = false;
    dispatchSaveEvent(set, { type: 'edited', liveCampaignId: liveId });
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
  return buildSerializedCampaign(
    campaign,
    getDeviceId(),
    baseVersion,
    readLiveRosterSnapshot(campaign.id),
  ).body;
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
      migrated.body.rosterProjection,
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
      if (canSave && (await get().saveCampaign()).status !== 'saved') {
        return false;
      }
      // Still dirty: no save was allowed, or an edit landed during it.
      if (get().dirty) {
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
    // Called by the co-op host's fold of a committed frame (U35f). The
    // command route's client routing (task 6.2b) does not call it yet.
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
      inFlightLoad = null;
      saveChain = Promise.resolve();
      pendingFlushIssued = false;
      issuedFlush = null;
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
    state.dirty === previous.dirty &&
    state.baseVersion === previous.baseVersion &&
    state.editSeq === previous.editSeq &&
    state.campaignId === previous.campaignId &&
    state.legacyUnadopted === previous.legacyUnadopted
  ) {
    return;
  }
  syncPendingWrite(state);
});
