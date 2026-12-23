/**
 * The co-op host's day advance: the day is computed before the live host is
 * asked to commit it, then installed and saved on the row the host's commit
 * produced (see advanceCoopDayThroughHost).
 */

import type { DayReport } from '@/lib/campaign/dayAdvancement';

import { toast } from '@/components/shared/Toast';
import {
  campaignEventFromMessage,
  getActiveCampaignSyncTransport,
  type ICampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import { ICampaign } from '@/types/campaign/Campaign';
import { logger } from '@/utils/logger';

import type { IDayAdvanceSnapshot } from './dayAdvanceSnapshot';
import type { CampaignCommitResult } from './useCampaignStore.types';

import { mergeBattleOutcomeState } from './campaignBattleOutcomeState';
import {
  commitDay,
  computeDays,
  errorMessage,
  installDays,
  toastNotSaved,
  type CampaignGet,
  type CampaignSet,
  type DayNotSavedReporter,
  type ICampaignAdvance,
  type IComputedDay,
} from './campaignDayCommit';
import {
  captureDayAdvanceSnapshot,
  recordPipelineWrites,
  rollbackDayAdvance,
} from './dayAdvanceSnapshot';
import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';
import { useCampaignRosterStore } from './useCampaignRosterStore';

/**
 * How long the co-op host has to answer an AdvanceDay intent. The host's own
 * commit is a local journal append; half a minute is past any healthy answer.
 * The intent id derives from the campaign's current date, so sending it again
 * is the same command, and the host never commits a second day for it. It
 * answers a resend in one of two ways: while a joined participant has not
 * acknowledged the commit, its convergence gate refuses it
 * (CAMPAIGN_NOT_CONVERGED with the intent id); once all have, it replays it
 * from its receipt and sends no answer frame, so the resend times out.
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
 * leaves the host at D+1 with no processor run (T6). Every attempt is a
 * first attempt:
 *
 * 1. A dirty campaign is saved first (the 6.2a contract: the command is sent
 *    from an acknowledged save). A save that fails refuses the day; nothing
 *    is computed or sent.
 * 2. The day is computed (computeDays). A throw is rolled back and reported,
 *    and AdvanceDay is never sent. A journey is computed whole and sent as
 *    one AdvanceDay of that many days, so the host never holds part of one.
 * 3. AdvanceDay goes to the live host. A refusal (an Error frame carrying the
 *    intent's id), a timeout, a transport error or a campaign switch rolls
 *    the computed day back (the processors' roster and vault writes
 *    included) and installs and saves nothing.
 * 4. On commit the record is re-read (refreshAfterCommittedCommand). A read
 *    that did not adopt the record saves nothing. When the record is where
 *    the AdvanceDay commit alone takes it from the version read after the
 *    pre-save, the computed day is installed over it and saved at that
 *    version; otherwise another command committed in between, and the day is
 *    rolled back and refused (C4 ruling (b)).
 *
 * Residuals - C4's atomicity OPEN (C8 T6 r8, reduced scope):
 * - Retry confirmation (B-1): a resent intent is replayed from the host's
 *   receipt with no answer frame, so after a late commit, an unconfirmed
 *   answer, an unread record or a failed day save, a retry times out; after
 *   a reload the next advance starts the host's D+1, and day D's processors
 *   never run.
 * - Refusal before the receipt (B-2): on the host's legacy path the
 *   convergence gate (refuseUnconvergedProgression) can refuse a resent
 *   intent before its receipt is consulted.
 * - A late commit absorbed by the host surface's fold moves the live
 *   campaign to the host's D+1 with no processor run.
 * - Reload: nothing here survives one.
 * - Stale: the host is at D+1 with the other command; day D's processors do
 *   not run (refused, the status quo on main).
 * - S-3: an outcome queued before the surface's fold refresh is dropped by
 *   that refresh (existing behaviour).
 * - A snapshot-authority campaign's row does not move on a commit, so the
 *   stale check has no version signal there.
 * - Whether the saved record and the journal can diverge on balance,
 *   consumed offers or roster readiness at commit (the AdvanceDay record
 *   rewrite re-projects them from the journal).
 */
export async function advanceCoopDayThroughHost(
  set: CampaignSet,
  get: CampaignGet,
  transport: ICampaignSyncTransport,
  campaign: ICampaign,
  advance: ICampaignAdvance,
): Promise<DayReport | null> {
  // Awaited only when there is something to save, so a clean campaign's
  // intent goes out in the same tick as the call.
  if (
    useCampaignPersistenceStore.getState().dirty &&
    !(await saveBeforeComputingDay(get))
  ) {
    return null;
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
    days = computeDays(get, base, snapshot, advance);
  } catch (error) {
    toastNotSaved(
      advance.name,
      errorMessage(error),
      rollbackDayAdvance(set, get, snapshot),
    );
    return null;
  }
  const discard = (): void =>
    toastIfRestoreFailed(rollbackDayAdvance(set, get, snapshot));
  const answer = await sendAdvanceDay(transport, base, advance.days);
  if (answer.kind === 'timeout' || answer.kind === 'unconfirmed') {
    if (answer.kind === 'unconfirmed') {
      logger.warn('[coopDayAdvance] AdvanceDay answer unconfirmed', {
        campaignId: campaign.id,
        intentId: advanceDayIntentId(base),
        reason: answer.reason,
      });
    }
    discard();
    toastUnconfirmed();
    return null;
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
  // The refresh installs the server's battle queue; an outcome queued while
  // the host answered is carried over to the next day from here.
  const queuedBeforeRefresh = get().pendingBattleOutcomes;
  const adopted = await useCampaignPersistenceStore
    .getState()
    .refreshAfterCommittedCommand({
      kind: 'committed',
      state: { campaignId: campaign.id },
    });
  // The campaign the refresh left live: gone or another one is the switch
  // exit.
  const installedRecord = get().campaign;
  if (!installedRecord || installedRecord.id !== campaign.id) {
    discard();
    return null;
  }
  if (!adopted) {
    // The record the host's commit produced was not read, so its version is
    // unknown: a save now would go out at the old version and be refused,
    // and the refusal would install the host's D+1 with no processor run.
    discard();
    toast({
      message:
        'The host advanced the day, but the campaign could not be re-read here, so the day was not applied. Reload the campaign before you go on.',
      variant: 'error',
      duration: 7000,
    });
    return null;
  }
  // The version check, against the version read after the pre-save. A
  // journal-native campaign's AdvanceDay commit rewrites its record at
  // exactly savedVersion + 1 (campaignRecordJournalState
  // rewriteCampaignRecordAfterCommand runs once per committed command or
  // combat outcome); a snapshot-authority campaign's commit does not touch
  // the row, so it stays at savedVersion - the blind spot. Anything else
  // means another command committed after the day was computed: stale.
  if (!isOnlyAdvanceDayCommitted(savedVersion)) {
    // Stale: the day is not recomputed from the host's record (C4 ruling
    // (b)). It is rolled back and refused; nothing is installed or saved,
    // and the live campaign is the host's record the refresh installed.
    discard();
    // The refresh installed the server's battle queue; an outcome queued
    // before it stays queued.
    const state = get();
    const ledgers = mergeBattleOutcomeState(state.campaign, {
      pendingBattleOutcomes: [
        ...state.pendingBattleOutcomes,
        ...queuedBeforeRefresh,
      ],
      processedBattleIds: state.processedBattleIds,
      reviewedBattleIds: state.reviewedBattleIds,
    });
    set({
      ...ledgers,
      campaign: state.campaign && { ...state.campaign, ...ledgers },
    });
    toast({
      message:
        "The campaign changed on the host while the day advanced, so the day wasn't applied here. Reload the campaign to see the host's state.",
      variant: 'error',
      duration: 7000,
    });
    return null;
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
    toastHostAdvancedNotSaved,
  );
}

/**
 * Whether the record the refresh read is the one the AdvanceDay commit alone
 * produced from `savedVersion`: a journal-native campaign's commit rewrites
 * the record at the next version (campaignRecordJournalState
 * rewriteCampaignRecordAfterCommand), a snapshot-authority campaign's leaves
 * it where it was. Any other version means another command committed (a
 * guest proposal, or this client's own), so the day is stale and refused.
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
  toast({
    message: `The day was not advanced: the campaign could not be saved before asking the host (${result.reason ?? 'the save was refused'}). Nothing was sent to the host; try again.`,
    variant: 'error',
    duration: 7000,
  });
  return false;
}

/**
 * The host's answer did not arrive (a timeout) or could not be trusted (a
 * transport error): it may have committed, and a resend would be replayed
 * without an answer.
 */
function toastUnconfirmed(): void {
  toast({
    message:
      "The host didn't confirm the day advance. It may already have advanced. Reload the campaign before trying again.",
    variant: 'error',
    duration: 7000,
  });
}

/**
 * The host committed the day, but its save here failed: the campaign shows
 * the host's record, not a restored one.
 */
const toastHostAdvancedNotSaved: DayNotSavedReporter = (
  reason,
  restoreFailure,
) =>
  toast({
    message: restoreFailure
      ? `The day advance was not saved here (${reason}), and restoring the campaign failed (${restoreFailure}), but the host has advanced the day. Reload the campaign before you go on.`
      : `The day advance was not saved here (${reason}), but the host has advanced the day. Reload the campaign before you go on.`,
    variant: 'error',
    duration: 7000,
  });

/**
 * The player's words for a host refusal of AdvanceDay, by the Error frame's
 * code (bindCampaignSyncConnection handleCampaignHostIntent). The raw server
 * reason is not shown. The convergence gate also refuses a resend the host
 * may already have committed, so that message says so.
 */
function refusalMessage(code: string): string {
  switch (code) {
    case 'CAMPAIGN_NOT_CONVERGED':
      return 'Co-op day advance was refused by the host: not every player has caught up with the campaign yet. Nothing was saved here. The host may already have advanced the day; reload the campaign before trying again.';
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
 * Send the AdvanceDay host intent for `days` from `campaign`'s date and resolve
 * with the host's answer on `transport`: committed when a CampaignDayAdvanced
 * event of the campaign arrives, refused with the code of the Error frame
 * carrying the intent's id, unconfirmed with the
 * message of a transport error or of a send that threw (the host may still
 * have committed), or timeout when nothing answered within
 * COOP_ADVANCE_TIMEOUT_MS. The listeners and the timer are
 * dropped on the first answer, so a frame that arrives later is ignored.
 */
function sendAdvanceDay(
  transport: ICampaignSyncTransport,
  campaign: ICampaign,
  days: number,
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
          refuse(message.code);
          return;
        }
        const event =
          message.kind === 'CampaignEvent'
            ? campaignEventFromMessage(message)
            : null;
        if (
          event?.type === 'CampaignDayAdvanced' &&
          event.campaignId === campaign.id
        ) {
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
        payload: { days },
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
