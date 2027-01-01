/**
 * Campaign days run locally: computed through the day pipeline
 * (campaignDayCompute), written to the stores (installDays) and saved
 * (commitDay), rolled back and reported when they are not saved. Shared by the
 * single-player day advance (useCampaignStore.dayActions) and the co-op
 * host's (coopDayAdvance). A day on the road is one of these days: a journey
 * is an ICampaignAdvance of several days in one commit.
 */

import type { IDayEvent } from '@/lib/campaign/dayPipeline';
import type { DayReport } from '@/lib/campaign/dayReportTypes';
import type { IDayPilotRecords } from '@/lib/campaign/personnel/dayPilotRecords';
import type { IActivityLogEntry } from '@/types/campaign/ActivityLog';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { toast } from '@/components/shared/Toast';
import { replaceCampaignHostCopy } from '@/lib/campaign/coop/campaignHostFoldStore';
import { dueUnitDeliveries } from '@/lib/campaign/markets/unitDelivery';
import { withoutSurplusCrew } from '@/lib/campaign/personnel/vehicleCrew';
import { persistDayAwardGrants } from '@/lib/campaign/processors';
import { rosterAfterRefits } from '@/lib/campaign/refit/refitDesign';
import { isStorageFull, writeIfRoom } from '@/stores/utils/clientSafeStorage';
import { ICampaign } from '@/types/campaign/Campaign';

import type { IDayAdvanceSnapshot } from './dayAdvanceSnapshot';
import type { ICampaignSaveOptions } from './useCampaignPersistenceStore';
import type {
  CampaignCommitResult,
  CampaignGet,
  CampaignSet,
  MaybePromise,
} from './useCampaignStore.types';

import { restoreBattleOutcomeState } from './campaignBattleOutcomeState';
import { emitDailyActivityEntries } from './campaignDayActivity';
import {
  computeDays,
  ONE_DAY,
  type ICampaignAdvance,
  type IComputedDay,
} from './campaignDayCompute';
import { campaignDayStores } from './campaignDayStores';
import { syncCampaignPilotRecords } from './campaignPilotRecords';
import { MAKE_ROOM, whatIsKept } from './campaignStorageFull';
import { whileOpen } from './campaignVisit';
import { noteDayOnPage } from './campaignWindowCopies';
import {
  captureDayAdvanceSnapshot,
  dayPilotRecords,
  recordStoredCampaign,
  rollbackDayAdvance,
  takeBackRefusedDay,
} from './dayAdvanceSnapshot';
import { exportFinancialYears } from './financialYearExport';
import { dropLostDayAwards, keepLostDayAwards } from './lostDayAwards';
import { isPromiseLike } from './maybePromise';
import { addMissionsToStore } from './missionsStoreSync';
import { deliverDueUnits } from './unitDeliveryActions';
import { announceAwardGrants } from './useAwardNoticeStore';
import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';
import { useCampaignRosterStore } from './useCampaignRosterStore';
import { serializeCampaign } from './useCampaignStore.persistence';

export const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** Follows what became of a day that took later edits with it. */
export const EDITS_LOST = 'What you changed meanwhile was taken back too.';

/**
 * Tell the player a day or a jump was not saved and what became of the
 * stores: `restoreFailure` is the message of the first restore that failed.
 * `areEditsLost`: what was edited since went with it.
 */
export function toastNotSaved(
  get: CampaignGet,
  what: string,
  reason: string,
  restoreFailure: string | null,
  areEditsLost = false,
): void {
  toast({
    message: restoreFailure
      ? `The ${what} was not saved (${reason}), and restoring the campaign failed (${restoreFailure}). Reload the campaign before you go on.`
      : isStorageFull(reason)
        ? `The ${what} did not happen, because this browser's storage is full. The campaign is as it was before it. ${whatIsKept(get())} ${MAKE_ROOM} Then try again.`
        : `The ${what} was not saved (${reason}). The campaign was restored; try again.${areEditsLost ? ` ${EDITS_LOST}` : ''}`,
    variant: 'error',
    // Stays until it is closed: it tells the player what to do.
    duration: isStorageFull(reason) ? 0 : 7000,
  });
}

/**
 * Reports a day that was not saved, after its rollback: `restoreFailure` is
 * the message of the first restore that failed.
 */
export type DayNotSavedReporter = (
  reason: string,
  restoreFailure: string | null,
) => void;

/** What the save of a day needs from it. */
export type IDaySaveOptions = Required<
  Pick<ICampaignSaveOptions, 'pilotRecords' | 'undoDay'>
>;

/** What the day wrote to the stores, ready to be committed or rolled back. */
export interface IAppliedDay {
  readonly committedReport: DayReport;
  /** Outcome-apply errors that are new this day; toasted once it is saved. */
  readonly outcomeErrorToasts: readonly string[];
  /**
   * The day's events. Its award grants are persisted to the server once the
   * day stands (persistDayAwardGrants), never from inside the pipeline.
   */
  readonly events: readonly IDayEvent[];
  /** Runs once the save committed. */
  readonly saved?: () => void;
}

/**
 * Run the days of `advance` through the day pipeline, store the result
 * (campaign, battle queue, outcome errors, missions, activity entries) and
 * save it once; a run may save fewer days (IDayRun). Returns the last day's
 * report once the save committed, or null when it did not; a promise when the
 * save is asynchronous (a co-op campaign).
 *
 * A day that is not saved - a day processor threw, the save refused, or a
 * throw anywhere after the stores were first written - is rolled back
 * (dayAdvanceSnapshot) and reported with a toast, so the player can retry it.
 * A failed day is never saved.
 */
export function advanceDayLocally(
  set: CampaignSet,
  get: CampaignGet,
  campaign: ICampaign,
  advance: ICampaignAdvance = ONE_DAY,
): MaybePromise<DayReport | null> {
  const snapshot = captureDayAdvanceSnapshot(get, campaign);
  return commitDay(
    set,
    get,
    snapshot,
    () =>
      installDays(
        set,
        get,
        computeDays(get, campaign, snapshot, advance),
        snapshot,
        advance,
      ),
    (reason, restoreFailure) =>
      toastNotSaved(get, advance.name, reason, restoreFailure),
  );
}

/** Save and announce the vault awards of a day that stands. */
export function sendDayAwards(events: readonly IDayEvent[]): void {
  persistDayAwardGrants(events, campaignDayStores);
  announceAwardGrants(events);
  void syncCampaignPilotRecords();
}

/**
 * Write a day to the stores (`install`) and save it, then enrol the bought
 * units that are due. Returns the day report
 * once the save committed, or null; a day that is not saved is rolled back
 * to `snapshot` and reported with a toast. `save` puts the campaign in the
 * store as it is sent before it first waits, and sends what the day gave its
 * pilots with it. What a co-op save without an answer gave them is kept
 * (lostDayAwards). The save queue can take the day back itself (`undoDay`), or
 * only a day the server refused, from under the edits made since
 * (`undoRefusedDay`, which returns whether those were lost with it). A day is
 * taken back once; the answer of its save comes after that.
 */
export function commitDay(
  set: CampaignSet,
  get: CampaignGet,
  snapshot: IDayAdvanceSnapshot,
  install: () => IAppliedDay,
  notSaved: DayNotSavedReporter,
  save: (
    options: IDaySaveOptions,
    undoRefusedDay: () => boolean,
  ) => MaybePromise<CampaignCommitResult> = (options) =>
    get().saveCampaign(options),
): MaybePromise<DayReport | null> {
  // Until it is saved or taken back, leaving the campaign leaves the day too.
  const dayIsOver = noteDayOnPage({
    isOpen: whileOpen(),
    isOnPage: snapshot.isSameCopy,
    isEdited: () =>
      useCampaignPersistenceStore.getState().editSeq !==
      snapshot.appliedEditSeq,
    campaigns: () => [
      serializeCampaign(snapshot.campaign),
      serializeCampaign(snapshot.appliedCampaign),
    ],
  });
  /** What rollbackDayAdvance returned, once the save queue has undone the day. */
  let undone: string | null | undefined;
  const undoDay = (): void => {
    // Edits made since are on top of the day: put back the copy before both.
    if (get().campaign !== snapshot.appliedCampaign) {
      replaceCampaignHostCopy(snapshot.campaign, snapshot.hostPlace);
      writeIfRoom(() => get().switchCampaign(snapshot.campaign));
    }
    undone = rollbackDayAdvance(set, get, snapshot);
    dayIsOver();
  };
  let areEditsLost = false;
  const undoRefusedDay = (): boolean => {
    if (undone === undefined)
      ({ areEditsLost, undone } = takeBackRefusedDay(set, get, snapshot));
    dayIsOver();
    return areEditsLost;
  };
  const fail = (reason: string): null => {
    notSaved(
      reason,
      undone === undefined ? rollbackDayAdvance(set, get, snapshot) : undone,
    );
    dayIsOver();
    return null;
  };
  let day: IAppliedDay;
  let pilotRecords: readonly IDayPilotRecords[];
  let saveResult: MaybePromise<CampaignCommitResult>;
  try {
    day = install();
    pilotRecords = dayPilotRecords(snapshot);
    try {
      saveResult = save({ pilotRecords, undoDay }, undoRefusedDay);
    } finally {
      recordStoredCampaign(snapshot, get().campaign);
    }
  } catch (error) {
    return fail(errorMessage(error));
  }
  // Orders an earlier save adds reach the snapshot, but not what was sent.
  const sent = { ...snapshot };
  const keepAwards = (): void =>
    keepLostDayAwards(sent, pilotRecords, () => sendDayAwards(day.events));
  const settle = (
    result: CampaignCommitResult,
  ): MaybePromise<DayReport | null> => {
    // A recoverable refusal (no credential the server accepts) is not a
    // rejection: the persistence layer keeps the change, pending, for a later
    // save once the player renews it, so the day stands. It is not committed,
    // so no report is returned.
    if (!result.committed && !result.recoverable) {
      const failed = fail(result.reason ?? 'the save was refused');
      if (!result.refusalCode && !result.isConflict) keepAwards();
      return failed;
    }
    dayIsOver();
    day.outcomeErrorToasts.forEach((message) =>
      toast({ message, variant: 'error' }),
    );
    dropLostDayAwards(snapshot.campaign.id);
    // Undone, then found on the server: the vault gets its awards back.
    if (undone === undefined) sendDayAwards(day.events);
    else keepAwards();
    exportFinancialYears(get().campaign, day.events);
    if (!result.committed) return null;
    day.saved?.();
    // Bought units that are due join once the day is saved.
    const saved = get().campaign;
    return saved && dueUnitDeliveries(saved).length > 0
      ? deliverDueUnits(get).then(() => day.committedReport)
      : day.committedReport;
  };
  return isPromiseLike(saveResult)
    ? saveResult.then(settle, (error) => fail(errorMessage(error)))
    : settle(saveResult);
}

/**
 * Move each unit whose refit finished on any of the advance's days to its new
 * design in the live roster, noted on `snapshot` so a rollback takes it back.
 * Whoever sat in a seat the new design lacks is left without a unit.
 */
function installFinishedRefits(
  snapshot: IDayAdvanceSnapshot,
  campaign: ICampaign,
): void {
  const { units, pilots, replaceUnitsForCampaign, replacePilotsForCampaign } =
    useCampaignRosterStore.getState();
  const refitted = rosterAfterRefits(
    units,
    snapshot.campaign.refitOrders,
    campaign.refitOrders,
  );
  if (refitted === units) return;
  const roster = withoutSurplusCrew(
    { units: refitted, pilots },
    campaign.unitMaxStates,
  );
  snapshot.appliedRosterUnits = [...roster.units];
  replaceUnitsForCampaign(campaign.id, snapshot.appliedRosterUnits);
  if (roster.pilots === pilots) return;
  snapshot.appliedRosterPilots = [...roster.pilots];
  replacePilotsForCampaign(campaign.id, snapshot.appliedRosterPilots);
}

/**
 * Write computed days to the stores, up to the save: the state the last one
 * left, and every day's activity entries. An outcome queued since the days
 * were computed (in the store, or in `laterQueued`) is not theirs: it stays
 * queued for the next day, by the rule a rollback keeps such an outcome
 * (restoreBattleOutcomeState).
 */
export function installDays(
  set: CampaignSet,
  get: CampaignGet,
  days: readonly IComputedDay[],
  snapshot: IDayAdvanceSnapshot,
  advance: ICampaignAdvance,
  laterQueued: readonly ICombatOutcome[] = [],
): IAppliedDay {
  const state = get();
  const day = days[days.length - 1];
  const ledgers = restoreBattleOutcomeState(
    {
      pendingBattleOutcomes: day.pendingBattleOutcomes,
      processedBattleIds: day.processedBattleIds,
      reviewedBattleIds: state.reviewedBattleIds,
    },
    { pendingBattleOutcomes: days[0].queuedOutcomes },
    {
      pendingBattleOutcomes: [...state.pendingBattleOutcomes, ...laterQueued],
    },
  );
  const campaign =
    ledgers.pendingBattleOutcomes === day.pendingBattleOutcomes
      ? day.campaign
      : {
          ...day.campaign,
          pendingBattleOutcomes: ledgers.pendingBattleOutcomes,
          processedBattleIds: ledgers.processedBattleIds,
        };
  // Noted first: a write that does not fit in the browser storage throws with
  // the campaign already in the store, and the rollback has to know it.
  recordStoredCampaign(snapshot, campaign);
  set({
    campaign,
    pendingBattleOutcomes: ledgers.pendingBattleOutcomes,
    processedBattleIds: ledgers.processedBattleIds,
    outcomeApplyErrors: day.outcomeApplyErrors,
  });
  // A save reads the forces from their own store: give it what the days left.
  const forcesStore = get().forcesStore;
  if (forcesStore && campaign.forces !== snapshot.campaign.forces) {
    snapshot.appliedForces = new Map(campaign.forces);
    forcesStore.setState({ forces: snapshot.appliedForces });
  }
  installFinishedRefits(snapshot, campaign);
  addMissionsToStore(get().missionsStore, day.report.campaign.missions);
  // Every store write puts the whole campaign into browser storage: one write.
  const entries: IActivityLogEntry[] = [];
  days.forEach((each) =>
    emitDailyActivityEntries(
      (...lines) => entries.push(...lines),
      each.report,
      each,
      each.events,
    ),
  );
  get().appendActivityLogEntry(...entries);
  advance.arrive?.(days);
  const committedReport = { ...day.report, campaign };
  return {
    committedReport,
    saved: () =>
      advance.run?.saved([
        ...days
          .slice(0, -1)
          .map((each) => ({ ...each.report, campaign: each.campaign })),
        committedReport,
      ]),
    outcomeErrorToasts: days.flatMap((each) => each.outcomeErrorToasts),
    events: days.flatMap((each) => each.events),
  };
}
