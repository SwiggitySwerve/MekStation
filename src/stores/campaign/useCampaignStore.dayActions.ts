import type { ICombatOutcome } from '@/types/combat/CombatOutcome';
import type { IGmTimeCascadeProjectedEffect } from '@/types/interventions';

import { toast } from '@/components/shared/Toast';
import { addCampaignDays } from '@/lib/campaign/campaignCalendar';
import { DayReport } from '@/lib/campaign/dayReportTypes';
import { standingChangesHousingCost } from '@/lib/campaign/factionStanding/housingStanding';
import { turnoverNeedsStarMap } from '@/lib/campaign/homeFaction';
import { moraleNeedsStarMap } from '@/lib/campaign/processors/contractMoraleProcessor';
import {
  refreshesContractMarket,
  refreshesUnitMarket,
} from '@/lib/campaign/processors/marketProcessors';
import { loadPilotVaultFor } from '@/lib/campaign/processors/pilotVaultReadiness';
import { loadWreckDesigns } from '@/lib/campaign/salvage/wreckDesigns';
import { mayOfferContractBattle } from '@/lib/campaign/scenario/scenarioConditions';
import { isStarMapLoaded } from '@/lib/starmap/starMap';
import {
  logTravelCommitSucceeded,
  logTravelInvalidAction,
  logTravelMalformedDestination,
  logTravelNoCampaign,
  logTravelPreview,
} from '@/lib/starmap/starmapTravelCommandDiagnostics';
import { buildStarmapTravelPreview } from '@/lib/starmap/starmapTravelPreview';
import { ICampaign } from '@/types/campaign/Campaign';

import type {
  CampaignGet,
  CampaignSet,
  CampaignStore,
  MaybePromise,
} from './useCampaignStore.types';

import {
  advanceDayLocally,
  errorMessage,
  toastNotSaved,
} from './campaignDayCommit';
import { ONE_DAY, type ICampaignAdvance } from './campaignDayCompute';
import { daysOfRun, startDayRun } from './campaignDayRun';
import { campaignDayStores } from './campaignDayStores';
import { journeyAdvance } from './campaignJourney';
import { timeJumpAdvance } from './campaignTimeJump';
import {
  advanceCoopDayThroughHost,
  coopHostTransport,
  warnCoopDayAdvanceWithoutHost,
} from './coopDayAdvance';
import { inHostClockTurn } from './hostClockTurn';
import { isPromiseLike } from './maybePromise';
import { finishOwedDays } from './owedDayCommit';
import { withStarMap } from './withStarMap';

type LoadPilotVault = (
  campaign: ICampaign,
  outcomes: readonly ICombatOutcome[],
) => Promise<void> | null;

/** loadPilotVaultFor over the app's own stores. */
const loadPilotVault: LoadPilotVault = (campaign, outcomes) =>
  loadPilotVaultFor(campaign, outcomes, campaignDayStores);

/**
 * Run `run` as the only clock-moving action (day advance, multi-day advance,
 * travel) in flight on this store, holding `dayAdvanceInFlight` until its
 * result settles. A call made meanwhile changes nothing, toasts once and
 * returns `busy`, and so does one that the browser's full storage refuses.
 * Releases on a throw as well as on a result. A co-op host's
 * other windows take turns (inHostClockTurn).
 */
function runExclusive<T>(
  set: CampaignSet,
  get: CampaignGet,
  busy: T,
  run: () => MaybePromise<T>,
): MaybePromise<T> {
  if (get().dayAdvanceInFlight) {
    toast({
      message:
        'The campaign clock is already advancing. Try again in a moment.',
      variant: 'warning',
    });
    return busy;
  }
  const release = (): void => set({ dayAdvanceInFlight: false });
  try {
    set({ dayAdvanceInFlight: true });
  } catch (error) {
    // Each write also goes to the browser's storage, after the store has it:
    // a full one throws with the flag already set, and again on taking it back.
    try {
      release();
    } catch {
      // The store has it.
    }
    toastNotSaved(ONE_DAY.name, errorMessage(error), null);
    return busy;
  }
  let result: MaybePromise<T>;
  try {
    result = inHostClockTurn(get, busy, run);
  } catch (error) {
    release();
    throw error;
  }
  if (!isPromiseLike(result)) {
    release();
    return result;
  }
  return result.finally(release);
}

/**
 * Advance the campaign one day, as the only clock action in flight
 * (runExclusive). See advanceOneDay for what the day itself does.
 */
function advanceDayAction(
  set: CampaignSet,
  get: CampaignGet,
): CampaignStore['advanceDay'] {
  return () =>
    runExclusive<DayReport | null>(set, get, null, () =>
      advanceOneDay(set, get),
    );
}

/**
 * One commit of `advance` (a day unless a journey is given), with the clock
 * lock already held by the caller. A guest
 * mirror refuses: it cannot save, and the host's clock is the only one, so
 * running the pipeline there would only diverge the mirror from the host.
 * When a queued battle needs the pilot vault and it never loaded, the vault
 * loads first (`loadVault`, loadPilotVaultFor by default); if that fails the
 * battle stays queued. The designs its wrecks are named and priced by load at
 * the same time. A co-op campaign whose host transport is active
 * advances through the host first (advanceCoopDayThroughHost). Any other
 * campaign runs the day locally and saves it; a co-op host whose socket is
 * not up then warns that guests may need to refetch once the save committed.
 * Finding parts by the planet the company is on needs the star map first, and
 * so does a contract battle, for its gravity, a housing bill that standing
 * changes, a refresh of either market, and the turnover of a force that names
 * its House or Clan. A campaign opened while the map or the vault loads is left alone.
 */
function advanceOneDay(
  set: CampaignSet,
  get: CampaignGet,
  loadVault: LoadPilotVault = loadPilotVault,
  advance: ICampaignAdvance = ONE_DAY,
): MaybePromise<DayReport | null> {
  const { campaign } = get();
  if (!campaign) {
    return null;
  }
  if (campaign.coopSession?.mode === 'guest') {
    toast({
      message: 'Only the host can advance the day.',
      variant: 'warning',
    });
    return null;
  }
  if (
    (campaign.options.planetAffectsParts ||
      campaign.options.usePlanetaryCostReductions ||
      standingChangesHousingCost(campaign) ||
      mayOfferContractBattle(campaign) ||
      turnoverNeedsStarMap(campaign) ||
      Array.from({ length: advance.days }, (_, index) =>
        addCampaignDays(campaign.currentDate, index),
      ).some(
        (day) =>
          refreshesContractMarket(campaign, day) ||
          moraleNeedsStarMap(campaign, day) ||
          refreshesUnitMarket(campaign, day),
      )) &&
    !isStarMapLoaded()
  ) {
    return withStarMap(null, () =>
      get().campaign?.id === campaign.id
        ? advanceOneDay(set, get, loadVault, advance)
        : null,
    );
  }
  const queued = get().pendingBattleOutcomes;
  const loads = [loadVault(campaign, queued), loadWreckDesigns(queued)].filter(
    (load) => load !== null,
  );
  if (loads.length > 0) {
    return Promise.all(loads).then(() => {
      const loaded = get().campaign;
      return loaded?.id === campaign.id
        ? advanceHostOrLocalDay(set, get, loaded, advance)
        : null;
    });
  }
  return advanceHostOrLocalDay(set, get, campaign, advance);
}

/**
 * One advance for a campaign that may move its clock: the days or the journey
 * it still owes first (finishOwedDays, which leaves the date alone), otherwise
 * `advance`.
 */
function advanceHostOrLocalDay(
  set: CampaignSet,
  get: CampaignGet,
  campaign: ICampaign,
  advance: ICampaignAdvance,
): MaybePromise<DayReport | null> {
  const finished = finishOwedDays(set, get, campaign, advance.run);
  if (finished !== undefined) return finished;
  const transport = coopHostTransport(campaign);
  if (transport) {
    return advanceCoopDayThroughHost(set, get, transport, campaign, advance);
  }
  const report = advanceDayLocally(set, get, campaign, advance);
  if (!isPromiseLike(report)) {
    return report;
  }
  return report.then((committed) => {
    if (committed) warnCoopDayAdvanceWithoutHost(campaign);
    return committed;
  });
}

/**
 * loadPilotVaultFor for one multi-day run: after the run's first load, every
 * later day skips it. A load that failed would fail again, and each attempt
 * at an API that never answers waits out its abort (PILOT_REQUEST_TIMEOUT_MS)
 * with the clock lock held. The battle stays queued: applyOutcome refuses it
 * while the vault is unloaded. A later advance or retry loads again.
 */
function loadVaultOncePerRun(): LoadPilotVault {
  let tried = false;
  return (campaign, outcomes) => {
    if (tried) return null;
    const load = loadPilotVault(campaign, outcomes);
    tried = load !== null;
    return load;
  };
}

/**
 * Advance `count` days holding the clock lock for the whole run, so nothing
 * moves the clock between two of its days. They are computed and saved in one
 * step, or in a few where a day must be saved before the next (startDayRun).
 * Each step is an advanceOneDay, not the public action, which would find the
 * lock taken. The run loads the pilot vault at most once (loadVaultOncePerRun).
 */
function advanceDaysAction(
  set: CampaignSet,
  get: CampaignGet,
): CampaignStore['advanceDays'] {
  return (count: number) =>
    runExclusive<DayReport[] | null>(set, get, null, () => {
      if (!get().campaign) {
        return null;
      }
      const loadVault = loadVaultOncePerRun();
      const run = startDayRun(get);
      const left = (): number => count - run.reports.length;
      const step = (): MaybePromise<DayReport | null> =>
        advanceOneDay(set, get, loadVault, daysOfRun(run, left()));
      // A step that did not save - refused, unconfirmed, or committed by the
      // co-op host but not saved here - ends the run: going on would advance
      // the host again with no processor run here.
      const after = (
        report: DayReport | null,
      ): MaybePromise<DayReport[] | null> => {
        let saved = report;
        while (saved && left() > 0 && run.mayGoOn()) {
          const next = step();
          if (isPromiseLike(next)) return next.then(after);
          saved = next;
        }
        return run.reports.length > 0 ? [...run.reports] : null;
      };
      if (count < 1) return null;
      const first = step();
      return isPromiseLike(first) ? first.then(after) : after(first);
    });
}

/**
 * Commit a journey as campaign days: the whole trip is one advance of
 * `elapsedDays` through the path Advance Day uses (advanceOneDay), so every
 * day processor runs once per travel day and one owner moves the clock, the
 * host in co-op. It does not stop for a battle, a deadline or an
 * empty balance; no battle is offered on the way. It is saved once: if any of its days fails
 * or the save is refused, the company is back where it left. A journey the
 * co-op host already made is finished first (finishOwedDays).
 */
function travelToSystemAction(
  set: CampaignSet,
  get: CampaignGet,
): CampaignStore['travelToSystem'] {
  const depart = (systemId: string): MaybePromise<boolean> => {
    const preview = get().previewTravelToSystem(systemId);
    if (preview?.status !== 'ready') {
      logTravelInvalidAction(get().campaign, systemId, preview);
      return false;
    }
    // A campaign that owed work did that instead, so the report is this
    // journey's only when the company is where it was going.
    const settle = (report: DayReport | null): boolean => {
      if (report?.campaign.currentSystemId !== systemId) return false;
      logTravelCommitSucceeded(report.campaign, preview);
      return true;
    };
    const report = advanceOneDay(
      set,
      get,
      loadPilotVault,
      journeyAdvance(get, systemId, preview),
    );
    return isPromiseLike(report) ? report.then(settle) : settle(report);
  };
  return (systemId: string) =>
    runExclusive<boolean>(set, get, false, () =>
      withStarMap(false, () => depart(systemId)),
    );
}

/**
 * Play a game master's accepted time jump: one commit of its days through the
 * path Advance Day uses (advanceOneDay), so it does what playing them does. A
 * jump that would differ from the preview, fails or is not saved leaves the
 * campaign as it was. Null once the jump stands, else why it does not.
 */
function jumpTimeAction(
  set: CampaignSet,
  get: CampaignGet,
): CampaignStore['jumpTime'] {
  return (effect: IGmTimeCascadeProjectedEffect) =>
    runExclusive<string | null>(
      set,
      get,
      'The clock is already moving.',
      () => {
        const { campaign } = get();
        if (!campaign) return 'No campaign is open.';
        const settle = (): string | null =>
          get().campaign?.timeCascadeEvents?.some(
            ({ interventionId }) => interventionId === effect.interventionId,
          )
            ? null
            : 'The time jump was not applied. Check the campaign date, then generate it again.';
        const report = advanceOneDay(
          set,
          get,
          loadPilotVault,
          timeJumpAdvance(get, campaign, effect),
        );
        return isPromiseLike(report) ? report.then(settle) : settle();
      },
    );
}

function previewTravelToSystemAction(
  get: CampaignGet,
): CampaignStore['previewTravelToSystem'] {
  return (systemId: string) => {
    const { campaign } = get();
    if (!campaign) {
      logTravelNoCampaign(systemId);
      return null;
    }
    if (!systemId) {
      logTravelMalformedDestination(campaign);
      return null;
    }

    const preview = buildStarmapTravelPreview(
      campaign,
      systemId,
      campaignDayStores,
    );
    logTravelPreview(campaign, systemId, preview);
    return preview;
  };
}

export function createCampaignDayActions(
  set: CampaignSet,
  get: CampaignGet,
): Pick<
  CampaignStore,
  | 'advanceDay'
  | 'advanceDays'
  | 'jumpTime'
  | 'previewTravelToSystem'
  | 'travelToSystem'
> {
  return {
    advanceDay: advanceDayAction(set, get),
    advanceDays: advanceDaysAction(set, get),
    jumpTime: jumpTimeAction(set, get),
    previewTravelToSystem: previewTravelToSystemAction(get),
    travelToSystem: travelToSystemAction(set, get),
  };
}
