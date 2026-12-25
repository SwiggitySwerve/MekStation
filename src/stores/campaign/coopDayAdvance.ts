/**
 * The co-op host's day advance: the day is computed before the live host is
 * asked to commit it, then installed and saved on the row the host's commit
 * produced (see advanceCoopDayThroughHost). A day that commit produced but
 * whose work was not saved stays owed on the record (owedDayCommit).
 */

import type { DayReport } from '@/lib/campaign/dayReportTypes';

import { toast } from '@/components/shared/Toast';
import {
  addCampaignDays,
  campaignDaysBetween,
} from '@/lib/campaign/campaignCalendar';
import {
  getActiveCampaignSyncTransport,
  type ICampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import { owesDayWork, withOwedDayWork } from '@/lib/campaign/owedDayWork';
import { isStorageFull, writeIfRoom } from '@/stores/utils/clientSafeStorage';
import { ICampaign } from '@/types/campaign/Campaign';
import { INTENT_IDENTITY_CONFLICT_REASON } from '@/types/campaign/CampaignSync';
import { logger } from '@/utils/logger';

import type { IDayAdvanceSnapshot } from './dayAdvanceSnapshot';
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
} from './campaignDayCommit';
import {
  computeDays,
  type ICampaignAdvance,
  type IComputedDay,
} from './campaignDayCompute';
import { MAKE_ROOM, whatIsKept } from './campaignStorageFull';
import {
  captureDayAdvanceSnapshot,
  recordPipelineWrites,
  rollbackDayAdvance,
} from './dayAdvanceSnapshot';
import { toastDayAlreadyAdvanced } from './hostClockTurn';
import { finishOwedDays, toastHostAdvancedNotSaved } from './owedDayCommit';
import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';
import { useCampaignRosterStore } from './useCampaignRosterStore';

/**
 * How long the co-op host has to answer an AdvanceDay intent. The host's own
 * commit is a local journal append; half a minute is past any healthy answer.
 * The intent id derives from the campaign's current date, so sending it again
 * is the same command: the host never commits a second day for it, and
 * acknowledges the resend from its receipt.
 */
export const COOP_ADVANCE_TIMEOUT_MS = 30_000;

/** The active host-role transport of `campaign`'s co-op match, or null. */
export function coopHostTransport(
  campaign: ICampaign,
): ICampaignSyncTransport | null {
  const session = campaign.coopSession;
  const transport = getActiveCampaignSyncTransport(
    session?.matchId ?? session?.hostMatchId,
  );
  return transport?.role === 'host' ? transport : null;
}

/**
 * The co-op host's day advance (roadmap unit U96). The day is computed BEFORE
 * the host is asked to commit it, so a day processor that throws never
 * leaves the host at D+1 with no processor run (T6):
 *
 * 1. A dirty campaign is saved first (the 6.2a contract: the command is sent
 *    from an acknowledged save). A save that fails refuses the day; nothing
 *    is computed or sent.
 * 2. The day is computed (computeDays). A throw is rolled back and reported,
 *    and AdvanceDay is never sent; a run of days keeps those before the throw
 *    and sends their number. A journey is computed whole and sent as
 *    one AdvanceDay of that many days naming its destination, so the host
 *    never holds part of one and its record owes the whole of it.
 * 3. AdvanceDay goes to the live host, which acknowledges this intent's id
 *    once it is committed, and again for every resend. A refusal or a
 *    campaign switch rolls the computed day back (the processors' roster and
 *    vault writes included) and installs and saves nothing.
 * 4. On commit the record is re-read (refreshAfterCommittedCommand). When it
 *    is where the AdvanceDay commit alone takes it, the computed day is
 *    installed over it and saved at that version. When another command landed
 *    too, the computed day is rolled back and the day is run on the record
 *    instead. When the record is past the day and owes nothing, another
 *    window of the host already did it.
 * 5. With no answer (a timeout, a transport error), or when the host already
 *    committed another advance from this date, the computed day is
 *    rolled back and the record re-read: it owes the day exactly when the
 *    host committed it, and then the day is run on it.
 *
 * Whatever stops this between the host's commit and the day's save - a
 * failed read or save, a reload - leaves the record owing the day, and the
 * next Advance finishes it (finishOwedDays) before the clock moves again.
 *
 * Known limit, S-3: an outcome queued before the surface's fold refresh is
 * dropped by that refresh (existing behaviour).
 */
export async function advanceCoopDayThroughHost(
  set: CampaignSet,
  get: CampaignGet,
  transport: ICampaignSyncTransport,
  campaign: ICampaign,
  asked: ICampaignAdvance,
): Promise<DayReport | null> {
  // Awaited only when there is something to save, so a clean campaign's
  // intent goes out in the same tick as the call.
  if (
    useCampaignPersistenceStore.getState().dirty &&
    !(await saveBeforeComputingDay(get))
  ) {
    // The save may have been refused because the host had already advanced
    // this day; the record it brought back then owes the day's work.
    return finishIfOwed(set, get, campaign, asked);
  }
  // The awaits here and below are windows in which the player can switch
  // campaigns; the day belongs to the campaign it was started on.
  const base = get().campaign;
  if (!base || base.id !== campaign.id) {
    return null;
  }
  // The version read right after the pre-save, which the host's AdvanceDay
  // commit starts from.
  const savedVersion = useCampaignPersistenceStore.getState().baseVersion;
  const snapshot = captureDayAdvanceSnapshot(get, base);
  let days: readonly IComputedDay[];
  try {
    days = computeDays(get, base, snapshot, asked);
  } catch (error) {
    toastNotSaved(
      get,
      asked.name,
      errorMessage(error),
      rollbackDayAdvance(set, get, snapshot),
    );
    return null;
  }
  // A run may have stopped early: the host moves by the days there are.
  const advance = { ...asked, days: days.length };
  const discard = (): void =>
    toastIfRestoreFailed(rollbackDayAdvance(set, get, snapshot));
  // The refresh installs the server's battle queue; an outcome queued while
  // the host answered is carried over from here.
  let queuedBeforeRefresh = get().pendingBattleOutcomes;
  const refresh = (): Promise<boolean> => {
    queuedBeforeRefresh = get().pendingBattleOutcomes;
    return useCampaignPersistenceStore.getState().refreshAfterCommittedCommand({
      kind: 'committed',
      state: { campaignId: campaign.id },
    });
  };
  const answer = await sendAdvanceDay(transport, base, advance);
  if (answer.kind === 'timeout' || answer.kind === 'unconfirmed') {
    if (answer.kind === 'unconfirmed') {
      logger.warn('[coopDayAdvance] AdvanceDay answer unconfirmed', {
        campaignId: campaign.id,
        intentId: advanceDayIntentId(base),
        reason: answer.reason,
      });
    }
    discard();
    if (get().campaign?.id !== campaign.id) return null;
    await refresh();
    keepQueuedOutcomes(set, get, campaign.id, queuedBeforeRefresh);
    const finished = await finishIfOwed(set, get, campaign, advance);
    if (!finished && !get().campaign?.owedDayWork) toastUnconfirmed();
    return finished;
  }
  if (answer.kind === 'refused') {
    discard();
    toast({
      message: refusalMessage(answer.code),
      variant: 'error',
      duration: 7000,
    });
    return null;
  }
  if (get().campaign?.id !== campaign.id) {
    discard();
    return null;
  }
  const adopted = await refresh();
  // The campaign the refresh left live: gone or another one is the switch
  // exit.
  const installedRecord = get().campaign;
  if (!installedRecord || installedRecord.id !== campaign.id) {
    discard();
    return null;
  }
  if (!adopted) {
    // The record the host's commit produced was not read, so its version is
    // unknown: a save now would go out at the old version and be refused.
    // The record owes the day; the next Advance reads it and finishes it.
    discard();
    toast({
      message:
        'The host advanced the day, but the campaign could not be re-read here. Advance the day again to finish it.',
      variant: 'error',
      duration: 7000,
    });
    return null;
  }
  // A snapshot-authority campaign's row does not move on a commit, so its
  // record can still be on the day itself.
  const moved =
    campaignDaysBetween(base.currentDate, installedRecord.currentDate) > 0;
  if (moved && !owesDayWork(installedRecord.owedDayWork, base.currentDate)) {
    discard();
    keepQueuedOutcomes(set, get, campaign.id, queuedBeforeRefresh);
    toastDayAlreadyAdvanced();
    return null;
  }
  if (!isOnlyAdvanceDayCommitted(savedVersion)) {
    // Another command committed after the day was computed. The computed day
    // is taken back and the day is run on the record that holds both.
    discard();
    keepQueuedOutcomes(set, get, campaign.id, queuedBeforeRefresh);
    const live = get().campaign;
    if (!moved && live) {
      const currentDate = addCampaignDays(live.currentDate, advance.days);
      const owing: ICampaign = {
        ...live,
        currentDate,
        owedDayWork: withOwedDayWork(
          live.owedDayWork,
          live.currentDate,
          currentDate,
        ),
        owedJourney:
          advance.travelToSystemId === undefined
            ? undefined
            : {
                systemId: advance.travelToSystemId,
                departs: live.currentDate.toISOString(),
                days: advance.days,
              },
      };
      writeIfRoom(() => set({ campaign: owing }));
    }
    return finishIfOwed(set, get, campaign, advance);
  }
  // What a failed save puts back. The host has committed, so its campaign is
  // the record the refresh installed (the host's D+1 with this client's
  // battle ledgers), never the pre-commit D: a D left live over a baseVersion
  // naming the host's D+1 row would be saved over it by the next Advance's
  // pre-save. Its battle ledgers and roster are read after the refresh; the
  // roster is the pre-compute one instead when the refresh left the computed
  // roster in place (a snapshot-authority row the cache already names), since
  // that roster carries the day's patches. A roster the refresh replaced is
  // the record's, the day's real start (M5). The vault's is the one from
  // before the compute.
  const refreshed = captureDayAdvanceSnapshot(get, installedRecord);
  const installSnapshot: IDayAdvanceSnapshot = {
    ...refreshed,
    vaultPilots: snapshot.vaultPilots,
    rosterPilots:
      refreshed.rosterPilots === snapshot.appliedRosterPilots
        ? snapshot.rosterPilots
        : refreshed.rosterPilots,
  };
  return commitDay(
    set,
    get,
    installSnapshot,
    () => {
      // The refresh adopted the record the day was computed from (the save
      // above made it the live state), so the computed roster replaces it.
      useCampaignRosterStore
        .getState()
        .replacePilotsForCampaign(
          snapshot.rosterCampaignId,
          snapshot.appliedRosterPilots,
        );
      recordPipelineWrites(
        installSnapshot,
        days[days.length - 1].report.campaign.missions,
      );
      return installDays(
        set,
        get,
        days,
        installSnapshot,
        advance,
        queuedBeforeRefresh,
      );
    },
    toastHostAdvancedNotSaved(get),
  );
}

/** Finish the work `campaign` owes, if it is live and owes any. */
async function finishIfOwed(
  set: CampaignSet,
  get: CampaignGet,
  campaign: ICampaign,
  { run }: ICampaignAdvance,
): Promise<DayReport | null> {
  const live = get().campaign;
  if (live?.id !== campaign.id) return null;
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
 * Whether the record the refresh read is the one the AdvanceDay commit alone
 * produced from `savedVersion`: a journal-native campaign's commit rewrites
 * the record at the next version (campaignRecordJournalState
 * rewriteCampaignRecordAfterCommand), a snapshot-authority campaign's leaves
 * it where it was. Any other version means another command committed (a
 * guest proposal, or this client's own) after the day was computed.
 */
function isOnlyAdvanceDayCommitted(savedVersion: number): boolean {
  const version = useCampaignPersistenceStore.getState().baseVersion;
  return version === savedVersion || version === savedVersion + 1;
}

/**
 * Save a dirty campaign before its day is computed and sent to the host, so
 * the host commits on the record the day is computed from. Toasts and
 * resolves false when the save did not commit.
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
      ? `The day was not advanced, because this browser's storage is full. ${whatIsKept(get())} Nothing was sent to the host. ${MAKE_ROOM} Then try again.`
      : `The day was not advanced: the campaign could not be saved before asking the host (${reason}). Nothing was sent to the host; try again.`,
    variant: 'error',
    // Stays until it is closed: it tells the player what to do.
    duration: isStorageFull(reason) ? 0 : 7000,
  });
  return false;
}

/**
 * The host's answer did not arrive (a timeout) or could not be trusted (a
 * transport error), and the record does not owe the day.
 */
function toastUnconfirmed(): void {
  toast({
    message:
      "The host didn't confirm the day advance, so nothing was changed here. Try again: a day is never applied twice.",
    variant: 'error',
    duration: 7000,
  });
}

/**
 * The player's words for a host refusal of AdvanceDay, by the Error frame's
 * code (bindCampaignSyncConnection handleCampaignHostIntent). The raw server
 * reason is not shown.
 */
function refusalMessage(code: string): string {
  switch (code) {
    case 'CAMPAIGN_NOT_CONVERGED':
      return 'Co-op day advance was refused by the host: not every player has caught up with the campaign yet. Nothing was changed. Try again in a moment.';
    case 'CAMPAIGN_STALE_HEAD':
      return 'Co-op day advance was refused by the host: the campaign changed on the host. Nothing was saved. Reload the campaign before trying again.';
    case 'AUTH_REJECTED':
      // Also sent for a session that must rebind and for a credential the
      // host does not accept, not only for a player who is not the host.
      return "Co-op day advance was refused by the host: the host didn't accept this request from this session. Nothing was saved. Reload or rejoin the campaign, and make sure you are the campaign's host.";
    default:
      return 'Co-op day advance was refused by the host: the host could not apply it. Nothing was saved.';
  }
}

/** Tell the player when putting a discarded day back failed. */
function toastIfRestoreFailed(restoreFailure: string | null): void {
  if (!restoreFailure) return;
  toast({
    message: `Restoring the campaign after the day advance failed (${restoreFailure}). Reload the campaign before you go on.`,
    variant: 'error',
    duration: 7000,
  });
}

/**
 * The AdvanceDay intent id for the day `campaign` is on. It does not name the
 * day count, so a day and a journey sent from the same date are one command
 * and the host never commits both.
 */
function advanceDayIntentId(campaign: ICampaign): string {
  return `host-advance-day-${campaign.id}-${campaign.currentDate.toISOString()}`;
}

/** The host's answer to an AdvanceDay intent, or its absence. */
type AdvanceDayAnswer =
  | { readonly kind: 'committed' }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unconfirmed'; readonly reason: string }
  | { readonly kind: 'timeout' };

/**
 * Send the AdvanceDay host intent for `advance` from `campaign`'s date and
 * resolve
 * with the host's answer on `transport`: committed when the IntentAck
 * carrying the intent's id arrives, refused with the code of the Error frame
 * carrying it (so a late answer for another day is neither), unconfirmed with the
 * message of a transport error or of a send that threw (the host may still
 * have committed), or timeout when nothing answered within
 * COOP_ADVANCE_TIMEOUT_MS. The listeners and the timer are
 * dropped on the first answer, so a frame that arrives later is ignored.
 */
function sendAdvanceDay(
  transport: ICampaignSyncTransport,
  campaign: ICampaign,
  advance: ICampaignAdvance,
): Promise<AdvanceDayAnswer> {
  const intentId = advanceDayIntentId(campaign);
  return new Promise((resolve) => {
    const stops: (() => void)[] = [];
    let settled = false;
    const answer = (result: AdvanceDayAnswer): void => {
      if (settled) return;
      settled = true;
      stops.forEach((stop) => stop());
      resolve(result);
    };
    const refuse = (code: string): void => answer({ kind: 'refused', code });
    const unconfirmed = (reason: string): void =>
      answer({ kind: 'unconfirmed', reason });
    stops.push(
      transport.onFrame((message) => {
        if (message.kind === 'Error' && message.intentId === intentId) {
          // The host already committed another advance from this date, so
          // the record, not this answer, says what became of the day.
          if (message.reason === INTENT_IDENTITY_CONFLICT_REASON) {
            unconfirmed(message.reason);
          } else {
            refuse(message.code);
          }
          return;
        }
        if (message.kind === 'IntentAck' && message.intentId === intentId) {
          answer({ kind: 'committed' });
        }
      }),
      transport.onError((error) =>
        unconfirmed(
          error instanceof Error ? error.message : 'campaign sync error',
        ),
      ),
    );
    const timer = setTimeout(
      () => answer({ kind: 'timeout' }),
      COOP_ADVANCE_TIMEOUT_MS,
    );
    stops.push(() => clearTimeout(timer));
    try {
      transport.sendHostIntent({
        kind: 'AdvanceDay',
        campaignId: campaign.id,
        intentId,
        payload: {
          days: advance.days,
          ...(advance.travelToSystemId === undefined
            ? {}
            : { travelToSystemId: advance.travelToSystemId }),
        },
      });
    } catch (error) {
      unconfirmed(error instanceof Error ? error.message : 'co-op push failed');
    }
  });
}

/**
 * Toast that a saved co-op day advance did not reach a live host, when
 * `campaign` names a co-op match (the caller found no host transport).
 */
export function warnCoopDayAdvanceWithoutHost(campaign: ICampaign): void {
  const session = campaign.coopSession;
  if (!session?.matchId && !session?.hostMatchId) {
    return;
  }
  toast({
    message:
      'Co-op day advance was saved but the live host connection is unavailable. Guests may need to refetch.',
    variant: 'warning',
    duration: 7000,
  });
}
