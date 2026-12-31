/**
 * The co-op host's day advance. The day is computed here and its save moves
 * the shared clock: the server commits the date and the day's work in one
 * step (liveDayAdvance.ts, campaignRecordJournalSave.ts), so guests and a
 * reload find either the old day or the whole new one.
 */

import type { DayReport } from '@/lib/campaign/dayReportTypes';

import { toast } from '@/components/shared/Toast';
import { campaignDaysBetween } from '@/lib/campaign/campaignCalendar';
import { getActiveCampaignSyncTransport } from '@/lib/campaign/coop/campaignSyncTransport';
import { isStorageFull, writeIfRoom } from '@/stores/utils/clientSafeStorage';
import { ICampaign } from '@/types/campaign/Campaign';

import type { ICampaignAdvance } from './campaignDayCompute';
import type {
  CampaignCommitResult,
  CampaignGet,
  CampaignSet,
  CampaignStore,
} from './useCampaignStore.types';

import { mergeBattleOutcomeState } from './campaignBattleOutcomeState';
import {
  commitDay,
  errorMessage,
  installDays,
  toastNotSaved,
  type IDaySaveOptions,
} from './campaignDayCommit';
import { computeDays } from './campaignDayCompute';
import { MAKE_ROOM, whatIsKept } from './campaignStorageFull';
import {
  captureDayAdvanceSnapshot,
  matchesSavedDay,
  recordAddedOrders,
} from './dayAdvanceSnapshot';
import { toastDayAlreadyAdvanced } from './hostClockTurn';
import { readPilotsAfterLostDay } from './lostDayAwards';
import { finishOwedDays } from './owedDayCommit';
import {
  followAddedOrders,
  useCampaignPersistenceStore,
} from './useCampaignPersistenceStore';

/** What became of a day's save that did not commit. */
type DaySaveFailure =
  /** The server took nothing; `code` names a typed refusal. */
  | {
      readonly kind: 'refused';
      readonly code?: string;
      /** Edits made while the day was being saved went with it. */
      readonly areEditsLost?: boolean;
    }
  /** No answer came, and the record could not be read either. */
  | { readonly kind: 'unconfirmed' }
  /** The record had moved on; the server's copy is live now. */
  | { readonly kind: 'conflict' };

/**
 * Advance the co-op campaign `campaign` by `asked`:
 *
 * 1. Unsaved changes are saved first, so a refused day takes none of them
 *    back. If that fails the day is not run.
 * 2. The day is computed, put in the stores and saved in one write. A throw,
 *    a refusal or an error takes all of it back.
 * 3. With no answer the record is read again. It names this very save when
 *    the server did take it; then the day stands.
 * 4. When something else was saved in between, the day is run once more on
 *    that record, unless that already moved the date.
 *
 * The write is a version compare-and-swap, so a day is never run twice.
 */
export async function advanceCoopDay(
  set: CampaignSet,
  get: CampaignGet,
  campaign: ICampaign,
  asked: ICampaignAdvance,
  mayRunAgain = true,
): Promise<DayReport | null> {
  if (
    useCampaignPersistenceStore.getState().dirty &&
    !(await saveBeforeComputingDay(get))
  ) {
    // The record the refusal brought back can owe a day's work.
    return finishIfOwed(set, get, campaign, asked);
  }
  await readPilotsAfterLostDay(campaign.id);
  // The player can switch campaigns during each wait.
  const base = get().campaign;
  if (!base || base.id !== campaign.id) return null;

  let failure: DaySaveFailure | undefined;
  let report: { reason: string; restoreFailure: string | null } | undefined;
  const snapshot = captureDayAdvanceSnapshot(get, base);
  const saved = await commitDay(
    set,
    get,
    snapshot,
    () =>
      installDays(
        set,
        get,
        computeDays(get, base, snapshot, asked),
        snapshot,
        asked,
      ),
    (reason, restoreFailure) => {
      report = { reason, restoreFailure };
    },
    (options, undoRefusedDay) => {
      const unfollow = followAddedOrders((add, from, to) =>
        recordAddedOrders(snapshot, add, from, to),
      );
      return saveDay(set, get, options, undoRefusedDay, (why) => {
        failure = why;
      }).finally(unfollow);
    },
  );
  if (!report) return saved;
  const { reason, restoreFailure } = report;
  if (restoreFailure || !failure) {
    toastNotSaved(get, asked.name, reason, restoreFailure);
    return null;
  }
  const live = get().campaign;
  if (live?.id !== campaign.id) return null;
  // The day was taken back, so a later date is the server's.
  if (campaignDaysBetween(base.currentDate, live.currentDate) > 0) {
    if (live.owedDayWork?.length)
      return finishIfOwed(set, get, campaign, asked);
    toastDayAlreadyAdvanced();
    return null;
  }
  if (failure.kind === 'conflict' && mayRunAgain)
    return advanceCoopDay(set, get, campaign, asked, false);
  if (failure.kind === 'unconfirmed') toastUnconfirmed();
  else toastDayRefused(get, asked.name, reason, failure);
  return null;
}

/**
 * Save the day that is in the stores. `failed` is told why when it is not
 * committed. A save the server only refuses for want of a sign-in stays
 * pending, and the day with it (commitDay).
 */
async function saveDay(
  set: CampaignSet,
  get: CampaignGet,
  options: IDaySaveOptions,
  undoRefusedDay: () => boolean,
  failed: (why: DaySaveFailure) => void,
): Promise<CampaignCommitResult> {
  const saving = get().saveCampaign({
    ...options,
    quiet: true,
    undoRefusedDay: (code) => !awaitsSignIn(code) && undoRefusedDay(),
  });
  const sent = get().campaign;
  const result = await saving;
  if (result.committed) return result;
  const persistence = useCampaignPersistenceStore.getState();
  const { refusalCode } = result;
  if (refusalCode !== undefined) {
    if (awaitsSignIn(refusalCode)) return result;
    // The save queue did so already, unless it refused without a request.
    const areEditsLost = undoRefusedDay();
    failed({ kind: 'refused', code: refusalCode, areEditsLost });
    return { committed: false, reason: result.reason, refusalCode };
  }
  if (!sent || get().campaign?.id !== sent.id) {
    failed({ kind: 'unconfirmed' });
    return result;
  }
  let isRead = false;
  if (!result.isConflict) {
    const queued = get().pendingBattleOutcomes;
    // Another campaign the player opens meanwhile stays open.
    isRead = await persistence.refreshAfterCommittedCommand(
      { kind: 'committed', state: { campaignId: sent.id } },
      { isCurrent: () => get().campaign?.id === sent.id },
    );
    keepQueuedOutcomes(set, get, sent.id, queued);
  }
  const live = get().campaign;
  // A conflict explicitly rejected this write. Another window can save
  // the same date and timestamp while committing a different change.
  if (!result.isConflict && live && matchesSavedDay(live, sent))
    return { committed: true };
  failed(
    result.isConflict
      ? { kind: 'conflict' }
      : isRead
        ? { kind: 'refused' }
        : { kind: 'unconfirmed' },
  );
  return result;
}

/** The day stands and is saved once the host has signed in again. */
const awaitsSignIn = (refusalCode: string): boolean =>
  refusalCode.startsWith('HOST_SESSION');

/** Finish the work `campaign` owes, if it is live and owes any. */
async function finishIfOwed(
  set: CampaignSet,
  get: CampaignGet,
  campaign: ICampaign,
  { run }: ICampaignAdvance,
): Promise<DayReport | null> {
  const live = get().campaign;
  if (live?.id !== campaign.id) return null;
  await readPilotsAfterLostDay(campaign.id);
  return (await finishOwedDays(set, get, live, run)) ?? null;
}

/**
 * Put outcomes queued before a refresh back in the queue the refresh
 * installed from the server, leaving out any it already holds or applied.
 */
function keepQueuedOutcomes(
  set: CampaignSet,
  get: CampaignGet,
  campaignId: string,
  queued: CampaignStore['pendingBattleOutcomes'],
): void {
  const state = get();
  const { campaign } = state;
  if (campaign?.id !== campaignId) return;
  const ledgers = mergeBattleOutcomeState(campaign, {
    pendingBattleOutcomes: [...state.pendingBattleOutcomes, ...queued],
    processedBattleIds: state.processedBattleIds,
    reviewedBattleIds: state.reviewedBattleIds,
  });
  if (
    ledgers.pendingBattleOutcomes.length === state.pendingBattleOutcomes.length
  ) {
    return;
  }
  writeIfRoom(() => set({ ...ledgers, campaign: { ...campaign, ...ledgers } }));
}

/**
 * Save a dirty campaign before its day is computed. Toasts and resolves false
 * when the save did not commit.
 */
async function saveBeforeComputingDay(get: CampaignGet): Promise<boolean> {
  let result: CampaignCommitResult;
  try {
    result = await get().saveCampaign();
  } catch (error) {
    result = { committed: false, reason: errorMessage(error) };
  }
  if (result.committed) {
    return true;
  }
  // The caller finishes an owed day and says so.
  if (get().campaign?.owedDayWork) return false;
  const reason = result.reason ?? 'the save was refused';
  toast({
    message: isStorageFull(reason)
      ? `The day was not advanced, because this browser's storage is full. ${whatIsKept(get())} ${MAKE_ROOM} Then try again.`
      : `The day was not advanced: the campaign could not be saved first (${reason}). Try again.`,
    variant: 'error',
    // Stays until it is closed: it tells the player what to do.
    duration: isStorageFull(reason) ? 0 : 7000,
  });
  return false;
}

function toastUnconfirmed(): void {
  toast({
    message:
      "The host didn't confirm the day advance, so nothing was changed here. Try again: a day is never applied twice.",
    variant: 'error',
    duration: 7000,
  });
}

/** The player's words for a refused day. */
function toastDayRefused(
  get: CampaignGet,
  what: string,
  reason: string,
  failure: DaySaveFailure,
): void {
  const code = failure.kind === 'refused' ? failure.code : undefined;
  if (code !== 'CAMPAIGN_NOT_CONVERGED' && code !== 'SYSTEM_CLOSED') {
    toastNotSaved(get, what, reason, null);
    return;
  }
  const outcome =
    failure.kind === 'refused' && failure.areEditsLost
      ? 'What you changed meanwhile was taken back too.'
      : 'Nothing was changed.';
  toast({
    message:
      code === 'SYSTEM_CLOSED'
        ? `The jump was refused: that system is closed to the company. ${outcome}`
        : `Co-op day advance was refused by the host: not every player has caught up with the campaign yet. ${outcome} Try again in a moment.`,
    variant: 'error',
    duration: 7000,
  });
}

/**
 * Toast that a saved co-op day advance did not reach a live host, when
 * `campaign` names a co-op match that has no host connection here.
 */
export function warnCoopDayAdvanceWithoutHost(campaign: ICampaign): void {
  const session = campaign.coopSession;
  const matchId = session?.matchId ?? session?.hostMatchId;
  if (!matchId || getActiveCampaignSyncTransport(matchId)?.role === 'host') {
    return;
  }
  toast({
    message:
      'Co-op day advance was saved but the live host connection is unavailable. Guests may need to refetch.',
    variant: 'warning',
    duration: 7000,
  });
}
