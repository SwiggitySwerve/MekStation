/** Shared production-store mutation, warm-worker and discard probes. */
import { errors, expect, type Page } from '@playwright/test';

import { UNLOAD_TIMING_KEY } from './unloadFlushEvidence';

/** Where the page notes the result it is about to queue. */
const QUEUED_OUTCOME_KEY = 'campaign-unload-queued-outcome';

interface CampaignSnapshot {
  campaign: { currentDate: string | Date } | null;
  pendingBattleOutcomes: readonly { matchId: string }[];
  enqueueOutcome: (outcome: Record<string, unknown>) => void;
}

export type SweepWindow = {
  __ZUSTAND_STORES__?: {
    campaign: {
      getState: () => CampaignSnapshot;
      subscribe: (listener: (state: CampaignSnapshot) => void) => () => void;
    };
    campaignPersistence: {
      getState: () => {
        dirty: boolean;
        saveState: string;
        baseVersion: number;
      };
    };
  };
};

export interface ReloadTiming {
  offsetMs: number;
  expectedDate: string | null;
  expectedMatchId: string | null;
  editEpochMs: number;
  reloadCallMs: number;
  pagehideMs: number;
  /** The battle result as it was queued; absent for a date and in old records. */
  queued?: unknown;
}

export async function waitForCleanCampaign(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const state = (
      window as SweepWindow
    ).__ZUSTAND_STORES__?.campaignPersistence.getState();
    return state && !state.dirty && state.saveState === 'saved';
  });
  await expect(page.getByTestId('advance-day-btn')).toBeEnabled();
}

/** `unsettled`: the page still owed the server a save when the wait ended. */
export type FinalSaveState = 'saved' | 'conflict' | 'unsettled';

/**
 * Waits until the page has nothing more to send (`saved`) or asks the player
 * about a conflict. `unsettled` when that takes longer than the limit.
 */
export async function waitForFinalSave(
  page: Page,
  timeout: number,
): Promise<FinalSaveState> {
  try {
    const settled = await page.waitForFunction(
      () => {
        const state = (
          window as SweepWindow
        ).__ZUSTAND_STORES__?.campaignPersistence.getState();
        if (state?.saveState === 'conflict') return 'conflict' as const;
        return state?.saveState === 'saved' && !state.dirty
          ? ('saved' as const)
          : null;
      },
      undefined,
      { timeout },
    );
    return (await settled.jsonValue()) ?? 'unsettled';
  } catch (error) {
    if (error instanceof errors.TimeoutError) return 'unsettled';
    throw error;
  }
}

/**
 * Inspect the actual controller each trial, rather than infer it from a ready
 * registration. A controlled, unique no-store GET completes a worker fetch
 * dispatch before the edit; activated alone does not prove a worker is running.
 * Other requests keep the normal HTTP cache (no context.route/CDP overrides).
 */
interface ControllerSnapshot {
  controlled: boolean;
  scriptURL: string | null;
  state: ServiceWorkerState | null;
}

export interface ControllerProbe {
  beforeFetch: ControllerSnapshot;
  afterFetch: ControllerSnapshot;
  warmFetchStatus: number;
  registrationScope: string | null;
  activeScriptURL: string | null;
  activeState: ServiceWorkerState | null;
  installing: ServiceWorkerState | null;
  waiting: ServiceWorkerState | null;
  visibilityState: DocumentVisibilityState;
}

/** A newly claimed WebKit page can have a controller during activation. */
export async function waitForActivatedController(page: Page): Promise<void> {
  // waitForFunction treats an async predicate's Promise as truthy on its first
  // poll. Check the resolved registration and the controller on every attempt.
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const registration = await navigator.serviceWorker?.getRegistration();
          const controller = navigator.serviceWorker?.controller;
          return (
            controller?.state === 'activated' &&
            registration?.active?.state === 'activated' &&
            registration.active.scriptURL === controller.scriptURL
          );
        }),
      { timeout: 30_000 },
    )
    .toBe(true);
}

/** Let the first document finish installing the worker before navigating.
 * WebKit can otherwise leave the next document without a controller. */
export async function openControlledHome(page: Page): Promise<void> {
  await page.goto('/');
  await waitForActivatedController(page);
}

export async function probeController(
  page: Page,
  warmFetchPath: string,
): Promise<ControllerProbe> {
  await waitForActivatedController(page);
  return page.evaluate(async (path) => {
    const snapshot = () => ({
      controlled: navigator.serviceWorker.controller !== null,
      scriptURL: navigator.serviceWorker.controller?.scriptURL ?? null,
      state: navigator.serviceWorker.controller?.state ?? null,
    });
    const beforeFetch = snapshot();
    const response = await fetch(path, { cache: 'no-store' });
    await response.text();
    const registration = await navigator.serviceWorker.getRegistration();
    return {
      beforeFetch,
      afterFetch: snapshot(),
      warmFetchStatus: response.status,
      registrationScope: registration?.scope ?? null,
      activeScriptURL: registration?.active?.scriptURL ?? null,
      activeState: registration?.active?.state ?? null,
      installing: registration?.installing?.state ?? null,
      waiting: registration?.waiting?.state ?? null,
      visibilityState: document.visibilityState,
    };
  }, warmFetchPath);
}

/** The same public action and outcome fixture used by both discard scenarios. */
export async function enqueueUnloadOutcome(
  page: Page,
  outcomeMatchId: string,
): Promise<void> {
  await page.evaluate(
    ({ outcomeMatchId, queuedKey }) => {
      const campaign = (window as SweepWindow).__ZUSTAND_STORES__?.campaign;
      if (!campaign) throw new Error('Campaign store is not exposed');
      // Same public action called by the combat-outcome bus subscriber.
      // No setState, hand-written campaign edit, or direct dirty marking.
      const outcome = {
        version: 1,
        matchId: outcomeMatchId,
        contractId: null,
        scenarioId: `unload-scenario-${outcomeMatchId}`,
        endReason: 'objective',
        capturedAt: new Date().toISOString(),
        report: {
          version: 1,
          matchId: outcomeMatchId,
          winner: 'player',
          reason: 'objective',
          turnCount: 1,
          units: [],
          mvpUnitId: null,
          log: [],
        },
        unitDeltas: [],
      };
      sessionStorage.setItem(queuedKey, JSON.stringify(outcome));
      campaign.getState().enqueueOutcome(outcome);
      const state = campaign.getState();
      if (
        !state.pendingBattleOutcomes.some(
          (outcome) => outcome.matchId === outcomeMatchId,
        ) ||
        !(
          window as SweepWindow
        ).__ZUSTAND_STORES__?.campaignPersistence.getState().dirty
      ) {
        throw new Error(
          'Production outcome enqueue did not mark campaign dirty',
        );
      }
    },
    { outcomeMatchId, queuedKey: QUEUED_OUTCOME_KEY },
  );
}

/** One timer implementation for both arms; t0 is the mutation/arming task. */
export async function reloadAtOffset(
  page: Page,
  offsetMs: number,
  controlTrial: string | null = null,
  outcomeMatchId: string | null = null,
): Promise<ReloadTiming> {
  // Not waitForNavigation: that also ends when the router rewrites the address
  // of the document that is still open, before the reload has happened.
  const navigation = page.waitForEvent('domcontentloaded');
  const trigger = (async () => {
    await page.evaluate(
      ({ offsetMs, controlTrial, outcomeMatchId, timingKey }) => {
        const start = (expectedDate: string | null) => {
          const t0 = performance.now();
          const timing: ReloadTiming = {
            offsetMs,
            expectedDate,
            expectedMatchId: outcomeMatchId,
            editEpochMs: performance.timeOrigin + t0,
            reloadCallMs: 0,
            pagehideMs: 0,
          };
          const record = () =>
            sessionStorage.setItem(timingKey, JSON.stringify(timing));
          record();
          if (controlTrial) sessionStorage.setItem('armed-trial', controlTrial);
          window.addEventListener(
            'pagehide',
            () => {
              timing.pagehideMs = performance.now() - t0;
              record();
            },
            { once: true },
          );
          // Same 10 ms navigation lead as the original audit sweep. Busy wait
          // only the final slice; record actual call AND pagehide offsets.
          const target = t0 + offsetMs - 10;
          setTimeout(
            () => {
              while (performance.now() < target) {
                /* wait for the target offset */
              }
              timing.reloadCallMs = performance.now() - t0;
              record();
              window.location.reload();
            },
            Math.max(0, offsetMs - 40),
          );
        };
        if (controlTrial) {
          start(null);
          return;
        }
        const campaign = (window as SweepWindow).__ZUSTAND_STORES__?.campaign;
        if (!campaign) throw new Error('Campaign store is not exposed');
        const selected = campaign.getState().campaign;
        if (!selected) throw new Error('No campaign selected');
        const before = new Date(selected.currentDate).toISOString();
        const unsubscribe = campaign.subscribe((state) => {
          if (!state.campaign) return;
          const expectedDate = new Date(
            state.campaign.currentDate,
          ).toISOString();
          if (outcomeMatchId) {
            if (
              !state.pendingBattleOutcomes.some(
                (outcome) => outcome.matchId === outcomeMatchId,
              )
            )
              return;
          } else if (expectedDate === before) return;
          unsubscribe();
          start(expectedDate);
        });
      },
      { offsetMs, controlTrial, outcomeMatchId, timingKey: UNLOAD_TIMING_KEY },
    );
    if (!controlTrial && outcomeMatchId) {
      await enqueueUnloadOutcome(page, outcomeMatchId);
    }
    if (!controlTrial && !outcomeMatchId) {
      await page.getByTestId('advance-day-btn').click({ noWaitAfter: true });
    }
  })();
  await Promise.all([navigation, trigger]);
  const { timing, queued } = await page.evaluate(
    ({ timingKey, queuedKey }) => {
      const read = (key: string): unknown =>
        JSON.parse(sessionStorage.getItem(key) ?? 'null');
      return {
        timing: read(timingKey) as ReloadTiming | null,
        queued: read(queuedKey),
      };
    },
    { timingKey: UNLOAD_TIMING_KEY, queuedKey: QUEUED_OUTCOME_KEY },
  );
  if (!timing || !timing.pagehideMs)
    throw new Error('Missing reload/pagehide timing');
  return outcomeMatchId ? { ...timing, queued } : timing;
}
