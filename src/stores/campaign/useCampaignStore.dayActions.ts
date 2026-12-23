import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { toast } from '@/components/shared/Toast';
import { DayReport } from '@/lib/campaign/dayAdvancement';
import { loadPilotVaultFor } from '@/lib/campaign/processors/pilotVaultReadiness';
import {
  logTravelCommitSucceeded,
  logTravelInvalidAction,
  logTravelMalformedDestination,
  logTravelNoCampaign,
  logTravelPreview,
} from '@/lib/starmap/starmapTravelCommandDiagnostics';
import {
  buildStarmapTravelPreview,
  departForSystem,
  type IStarmapTravelPreview,
} from '@/lib/starmap/starmapTravelPreview';
import { ICampaign } from '@/types/campaign/Campaign';

import type { CampaignStore, MaybePromise } from './useCampaignStore.types';

import {
  advanceDayLocally,
  campaignDayFor,
  isPromiseLike,
  ONE_DAY,
  type CampaignGet,
  type CampaignSet,
  type ICampaignAdvance,
  type IComputedDay,
} from './campaignDayCommit';
import { campaignDayStores } from './campaignDayStores';
import {
  advanceCoopDayThroughHost,
  coopHostTransport,
  warnCoopDayAdvanceWithoutHost,
} from './coopDayAdvance';

type LoadPilotVault = (
  campaign: ICampaign,
  outcomes: readonly ICombatOutcome[],
) => Promise<void> | null;

/** loadPilotVaultFor over the app's own stores. */
const loadPilotVault: LoadPilotVault = (campaign, outcomes) =>
  loadPilotVaultFor(campaign, outcomes, campaignDayStores);

export { COOP_ADVANCE_TIMEOUT_MS } from './coopDayAdvance';

/**
 * Run `run` as the only clock-moving action (day advance, multi-day advance,
 * travel) in flight on this store, holding `dayAdvanceInFlight` until its
 * result settles. A call made meanwhile changes nothing, toasts once and
 * returns `busy`. Releases on a throw as well as on a result.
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
  set({ dayAdvanceInFlight: true });
  const release = (): void => set({ dayAdvanceInFlight: false });
  let result: MaybePromise<T>;
  try {
    result = run();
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
 * battle stays queued. A co-op campaign whose host transport is active
 * advances through the host first (advanceCoopDayThroughHost). Any other
 * campaign runs the day locally and saves it; a co-op host whose socket is
 * not up then warns that guests may need to refetch once the save committed.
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
  const vaultLoad = loadVault(campaign, get().pendingBattleOutcomes);
  if (vaultLoad) {
    return vaultLoad.then(() => {
      const loaded = get().campaign;
      return loaded ? advanceHostOrLocalDay(set, get, loaded, advance) : null;
    });
  }
  return advanceHostOrLocalDay(set, get, campaign, advance);
}

function advanceHostOrLocalDay(
  set: CampaignSet,
  get: CampaignGet,
  campaign: ICampaign,
  advance: ICampaignAdvance,
): MaybePromise<DayReport | null> {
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
 * moves the clock between two of its days. Each day is advanced by
 * advanceOneDay, not the public action, which would find the lock taken. The
 * run loads the pilot vault at most once (loadVaultOncePerRun).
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
      const reports: DayReport[] = [];
      for (let i = 0; i < count; i++) {
        const report = advanceOneDay(set, get, loadVault);
        if (isPromiseLike(report)) {
          return finishAsyncAdvanceDays(
            set,
            get,
            loadVault,
            report,
            reports,
            i + 1,
            count,
          );
        }
        if (!report) break;
        reports.push(report);
      }
      return reports.length > 0 ? reports : null;
    });
}

async function finishAsyncAdvanceDays(
  set: CampaignSet,
  get: CampaignGet,
  loadVault: LoadPilotVault,
  firstPending: Promise<DayReport | null>,
  reports: DayReport[],
  nextIndex: number,
  count: number,
): Promise<DayReport[] | null> {
  const firstReport = await firstPending;
  // A day that did not save - refused, unconfirmed, or committed by the
  // co-op host but not saved here - ends the run, as in the synchronous
  // loop: going on would advance the host again with no processor run here.
  if (!firstReport) {
    return reports.length > 0 ? reports : null;
  }
  reports.push(firstReport);
  for (let i = nextIndex; i < count; i++) {
    const report = await advanceOneDay(set, get, loadVault);
    if (!report) break;
    reports.push(report);
  }
  return reports.length > 0 ? reports : null;
}

/**
 * Commit a journey as campaign days: the whole trip is one advance of
 * `elapsedDays` through the path Advance Day uses (advanceOneDay), so every
 * day processor runs once per travel day and one owner moves the clock, the
 * host in co-op. Like a multi-day advance it does not stop for a battle, a
 * deadline or an empty balance. It is saved once: if any of its days fails
 * or the save is refused, the company is back where it left.
 */
function travelToSystemAction(
  set: CampaignSet,
  get: CampaignGet,
): CampaignStore['travelToSystem'] {
  return (systemId: string) =>
    runExclusive<boolean>(set, get, false, () => {
      const preview = get().previewTravelToSystem(systemId);
      if (preview?.status !== 'ready') {
        logTravelInvalidAction(get().campaign, systemId, preview);
        return false;
      }
      const settle = (report: DayReport | null): boolean => {
        if (!report) return false;
        logTravelCommitSucceeded(report.campaign, preview);
        return true;
      };
      const report = advanceOneDay(set, get, loadPilotVault, {
        days: preview.elapsedDays,
        name: 'jump',
        depart: (campaign) => departForSystem(campaign, preview),
        arrive: (days) => emitTravelActivityEntries(get, preview, days),
      });
      return isPromiseLike(report) ? report.then(settle) : settle(report);
    });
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

/**
 * The journey's own entries: the jump, its fee and the repairs finished on
 * the way. Each day's costs and recoveries are logged with the day.
 */
function emitTravelActivityEntries(
  get: CampaignGet,
  preview: IStarmapTravelPreview,
  days: readonly IComputedDay[],
): void {
  const { campaign } = get();
  const destination = preview.destinationSystem;
  if (!campaign || !destination) return;

  const campaignDay = campaignDayFor(campaign);
  const append = get().appendActivityLogEntry;
  append({
    id: `travel-${campaign.id}-${preview.generatedAt}-${destination.id}`,
    timestamp: preview.generatedAt,
    campaignDay,
    category: 'travel',
    message: `Jumped to ${destination.name} over ${preview.elapsedDays} days.`,
    payload: {
      event: 'jump',
      fromSystemId: preview.fromSystem.id,
      toSystemId: destination.id,
      toSystemName: destination.name,
    },
  });

  if (!preview.travelFees.isZero()) {
    append({
      id: `act-finances-travel-fee-${campaign.id}-${preview.generatedAt}-${destination.id}`,
      timestamp: preview.generatedAt,
      campaignDay,
      category: 'finances',
      message: `Travel fees: ${preview.travelFees.format()}`,
      payload: {
        event: 'spend',
        amount: -preview.travelFees.amount,
        currency: 'C-bills',
        memo: `${preview.fromSystem.name} to ${destination.name}`,
      },
    });
  }

  days
    .flatMap((day) => day.events)
    .filter((event) => event.type === 'repair_completed')
    .forEach((event, index) => {
      const unitId =
        typeof event.data?.unitId === 'string' ? event.data.unitId : 'unit';
      append({
        id: `act-technical-travel-repair-${campaign.id}-${preview.generatedAt}-${unitId}-${index}`,
        timestamp: preview.generatedAt,
        campaignDay,
        category: 'technical',
        message: event.description,
        payload: {
          event: 'repair-complete',
          unitId,
          unitName: unitId,
        },
      });
    });
}

export function createCampaignDayActions(
  set: CampaignSet,
  get: CampaignGet,
): Pick<
  CampaignStore,
  'advanceDay' | 'advanceDays' | 'previewTravelToSystem' | 'travelToSystem'
> {
  return {
    advanceDay: advanceDayAction(set, get),
    advanceDays: advanceDaysAction(set, get),
    previewTravelToSystem: previewTravelToSystemAction(get),
    travelToSystem: travelToSystemAction(set, get),
  };
}
