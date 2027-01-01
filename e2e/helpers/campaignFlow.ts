/**
 * Reusable campaign UI flow sequences for journey and flow-audit coverage.
 *
 * Each helper records strict user-visible steps. Callers may adapt `step` to a
 * normal walkthrough step or a checkpoint recorder, while the UI actions and
 * their ordering remain shared.
 */

import {
  expect,
  request as playwrightRequest,
  test,
  type Browser,
  type Page,
  type Request,
  type Response,
  type Route,
} from '@playwright/test';

import { placeOffers } from './offerPlace';
import { assertNoMekStationLoading } from './wait';

export const CAMPAIGN_ROSTER_SIZE = 4;

/**
 * Minimal recorder contract for the callers of these sequences and the flow
 * audit adapters. All sequences below are intentionally strict steps.
 */
export interface CampaignFlowRecorder {
  step(title: string, action: (page: Page) => Promise<void>): Promise<number>;
}

export interface CampaignWizardOptions {
  readonly name: string;
  readonly description: string;
  readonly rosterSize?: number;
}

export interface CampaignResult {
  readonly campaignId: string;
  readonly campaignUrl: string;
}

export interface ContractAcceptOptions {
  readonly campaignId: string;
}

/**
 * Create a campaign through the wizard and leave the browser on its dashboard.
 * Assumes the app can create a standard mercenary campaign from the campaign
 * list; leaves a complete, unsaved campaign selected in the UI.
 */
export async function createCampaignViaWizard(
  recorder: CampaignFlowRecorder,
  page: Page,
  options: CampaignWizardOptions,
): Promise<CampaignResult> {
  const rosterSize = options.rosterSize ?? CAMPAIGN_ROSTER_SIZE;

  await recorder.step('open campaign list', async () => {
    await page.goto('/gameplay/campaigns');
    await expect(page.getByTestId('create-campaign-btn')).toBeVisible({
      timeout: 20_000,
    });
    await assertNoMekStationLoading(page);
  });

  await recorder.step('start campaign wizard', async () => {
    await page.getByTestId('create-campaign-btn').click();
    await expect(page.getByTestId('campaign-name-input')).toBeVisible({
      timeout: 20_000,
    });
    await waitForE2EHydration(page);
  });

  await recorder.step('name campaign', async () => {
    await page.getByTestId('campaign-name-input').fill(options.name);
    await page
      .getByTestId('campaign-description-input')
      .fill(options.description);
    await page.getByTestId('wizard-next-btn').click();
    await expect(
      page.getByRole('heading', { name: 'Campaign Type' }),
    ).toBeVisible();
  });

  await recorder.step('keep default mercenary campaign type', async () => {
    await page.getByTestId('wizard-next-btn').click();
    await expect(
      page.getByRole('heading', { name: 'Campaign Preset' }),
    ).toBeVisible();
  });

  await recorder.step('keep standard campaign preset', async () => {
    await page.getByTestId('wizard-next-btn').click();
    await expect(
      page.getByRole('heading', { name: 'Configure Roster' }),
    ).toBeVisible();
  });

  await recorder.step('add four units and four assigned pilots', async () => {
    const addUnitButtons = page.locator('[data-testid^="add-unit-"]');
    await expect(addUnitButtons.first()).toBeVisible({ timeout: 10_000 });
    const availableUnitButtons = await addUnitButtons.count();
    for (let index = 0; index < rosterSize; index += 1) {
      await addUnitButtons.nth(index % availableUnitButtons).click();
    }
    for (let index = 0; index < rosterSize; index += 1) {
      await page.getByTestId('add-pilot-btn').click();
    }

    const unitPilotSelects = page.getByLabel(/^Assign pilot to /);
    await expect(unitPilotSelects).toHaveCount(rosterSize);
    for (let index = 0; index < rosterSize; index += 1) {
      await unitPilotSelects.nth(index).selectOption({ index: index + 1 });
    }

    await page.getByTestId('wizard-next-btn').click();
    await expect(
      page.getByRole('heading', { name: 'Review Campaign' }),
    ).toBeVisible();
  });

  await recorder.step(
    'submit campaign wizard and land on dashboard',
    async () => {
      await submitCampaignWizard(page);
      await expect(page.getByTestId('campaign-save-status-card')).toBeVisible({
        timeout: 20_000,
      });
      await assertNoMekStationLoading(page);
    },
  );

  return {
    campaignId: campaignIdFromUrl(page),
    campaignUrl: page.url(),
  };
}

/** Require a successful save and a real dashboard before inspecting its widgets. */
export async function submitCampaignWizard(page: Page): Promise<void> {
  const isCampaignSave = (request: Request) =>
    request.method() === 'PUT' &&
    /\/api\/campaigns\/[^/?]+$/.test(new URL(request.url()).pathname);
  let saveStarted = false;
  const onRequest = (request: Request) => {
    if (isCampaignSave(request)) saveStarted = true;
  };
  page.on('request', onRequest);
  // Playwright's response and URL waits have no abort option. Own their
  // listeners/timers so a losing wait cannot consume the caller's test budget.
  let cancelSave: (() => void) | undefined;
  const saved = new Promise<void>((resolve, reject) => {
    let finished = false;
    const finish = (settle: () => void) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      page.off('response', onResponse);
      page.off('close', onClose);
      settle();
    };
    const onResponse = (response: Response) => {
      if (!isCampaignSave(response.request())) return;
      page.off('response', onResponse);
      if (response.ok()) finish(resolve);
      else {
        void response.text().then(
          (body) =>
            finish(() =>
              reject(
                new Error(
                  `Campaign create save failed: PUT ${response.url()} returned ${response.status()}\n${body}`,
                ),
              ),
            ),
          (error: unknown) => finish(() => reject(error)),
        );
      }
    };
    const onClose = () =>
      finish(() =>
        reject(
          new Error('Campaign create page closed before submission completed'),
        ),
      );
    const timer = setTimeout(
      () =>
        finish(() =>
          reject(new Error('Campaign create save timed out after 30000ms')),
        ),
      30_000,
    );
    cancelSave = () => finish(resolve);
    page.on('response', onResponse);
    page.on('close', onClose);
  });
  const errorLocator = page.getByTestId('name-error');
  const submissionDeadline = Date.now() + 30_000;
  let stopped = false;
  let wakeProbe: (() => void) | undefined;
  const dashboard = (async () => {
    while (!stopped) {
      if (
        /\/gameplay\/campaigns\/(?!create(?:[/?#]|$))[^/?#]+\/?(?:[?#].*)?$/.test(
          page.url(),
        )
      ) {
        return;
      }
      const visible = await errorLocator.isVisible();
      if (stopped) return;
      if (visible) {
        // Once a PUT starts, its status/body owns the diagnostic. The inline
        // error can render before response.text() finishes reading that body.
        if (saveStarted) await saved;
        if (stopped) return;
        // The error can disappear after isVisible. Unlike innerText, this
        // probe does not retry a missing element and create another long wait.
        const [message] = await errorLocator.allInnerTexts();
        if (stopped) return;
        if (message !== undefined) {
          throw new Error(`Campaign create failed: ${message}`);
        }
      }
      const remaining = submissionDeadline - Date.now();
      if (remaining <= 0) {
        throw new Error('Campaign create dashboard timed out after 30000ms');
      }
      // URL reads are synchronous and isVisible does not retry. Only an
      // already-started locator probe needs draining after this pause stops.
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, Math.min(100, remaining));
        wakeProbe = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      wakeProbe = undefined;
    }
  })();
  // Install all rejection handlers before clicking: a fast failed PUT must
  // surface its status/body, and a local save error may precede any request.
  const completed = Promise.all([saved, dashboard]);
  let clicked: Promise<void> | undefined;
  try {
    clicked = page.getByTestId('wizard-submit-btn').click();
    await Promise.all([completed, clicked]);
  } finally {
    stopped = true;
    wakeProbe?.();
    cancelSave?.();
    page.off('request', onRequest);
    // All losing waits are stopped before draining in-flight work. Preserve
    // the winning error and leave the caller's page open for its assertions.
    await Promise.allSettled([saved, dashboard, completed, clicked]);
  }
}

/**
 * Navigate a campaign to its contract market and wait for the offer grid to
 * render. Split out of `acceptContractAndOpenLaunch` (design D1's "flow
 * helpers drift from journey specs" risk) so checkpoint-based callers (flow
 * audits) and step-based callers (umbrella journeys) share this exact action
 * body instead of each re-implementing it.
 */
export async function openContractMarketAction(
  page: Page,
  campaignId: string,
): Promise<void> {
  await page.goto(`/gameplay/campaigns/${campaignId}/contract-market`);
  await expect(page.getByTestId('contract-market-grid')).toBeVisible({
    timeout: 20_000,
  });
}

/** Click the first available contract offer's accept button, on Terra. */
export async function acceptFirstContractAction(page: Page): Promise<void> {
  const acceptButton = page.locator('[data-testid^="offer-accept-"]').first();
  await expect(acceptButton).toBeVisible({ timeout: 20_000 });
  // The accept is a client-side store mutation whose debounced auto-save
  // (AUTO_SAVE_DEBOUNCE_MS = 2s) must land BEFORE the next hard
  // navigation: the campaign-authority hydration rules refetch-replace a
  // rehydrated-but-unvalidated cache, so an un-PUT-ed accept is discarded
  // on reload. Wait for the PUT to return instead of sleeping a fixed
  // interval shorter than the debounce (the old 1s wait raced it).
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === 'PUT' &&
      response.url().includes('/api/campaigns/') &&
      response.ok(),
    { timeout: 30_000 },
  );
  await placeOffers(page);
  await acceptButton.click();
  await saved;
}

/** Navigate to a campaign's mission list and wait for at least one mission card. */
export async function openMissionListAction(
  page: Page,
  campaignId: string,
): Promise<void> {
  await page.goto(`/gameplay/campaigns/${campaignId}/missions`);
  await expect(
    page.locator('[data-testid^="mission-card-"]').first(),
  ).toBeVisible({
    timeout: 20_000,
  });
}

/** Click the first mission's launch control and wait for the launch briefing. */
export async function openLaunchBriefingAction(page: Page): Promise<void> {
  const launch = page.locator('[data-testid^="mission-launch-"]').first();
  await expect(launch).toBeVisible({ timeout: 20_000 });
  await launch.click();
  await expect(page.getByTestId('mission-launch-briefing')).toBeVisible({
    timeout: 20_000,
  });
}

/**
 * Accept the first market contract and leave the browser at its mission launch
 * briefing. Assumes the supplied campaign has a renderable contract market.
 * Composed from the four action bodies above (no behavior change from the
 * pre-split version — same steps, same order, same recorder calls).
 */
export async function acceptContractAndOpenLaunch(
  recorder: CampaignFlowRecorder,
  page: Page,
  options: ContractAcceptOptions,
): Promise<void> {
  await recorder.step('open contract market', () =>
    openContractMarketAction(page, options.campaignId),
  );
  await recorder.step('accept first available contract', () =>
    acceptFirstContractAction(page),
  );
  await recorder.step('open campaign missions', () =>
    openMissionListAction(page, options.campaignId),
  );
  await recorder.step('open mission launch briefing', () =>
    openLaunchBriefingAction(page),
  );
}

/**
 * Select the available roster and launch to pre-battle. Assumes the mission
 * launch briefing is already open; leaves the browser on the pre-battle page
 * and returns the encounter id.
 */
export async function launchMissionToPreBattle(
  recorder: CampaignFlowRecorder,
  page: Page,
): Promise<string> {
  await recorder.step(
    'select roster and launch mission to pre-battle',
    async () => {
      await selectAvailableRoster(page, CAMPAIGN_ROSTER_SIZE);
      await page.getByTestId('launch-mission-direct').click();
      await expect(page).toHaveURL(
        /\/gameplay\/encounters\/[^/]+\/pre-battle/,
        {
          timeout: 30_000,
        },
      );
      await expect(page.getByTestId('pre-battle-page')).toBeVisible({
        timeout: 20_000,
      });
      await expect(page.getByTestId('player-force-card')).toBeVisible({
        timeout: 20_000,
      });
    },
  );
  return encounterIdFromUrl(page);
}

export function campaignIdFromUrl(page: Page): string {
  const match = page.url().match(/\/gameplay\/campaigns\/([^/?#]+)/);
  if (!match) {
    throw new Error(`Could not read campaign id from ${page.url()}`);
  }
  return decodeURIComponent(match[1]);
}

export function encounterIdFromUrl(page: Page): string {
  const match = page
    .url()
    .match(/\/gameplay\/encounters\/([^/?#]+)(?:\/pre-battle)?/);
  if (!match) {
    throw new Error(`Could not read encounter id from ${page.url()}`);
  }
  return decodeURIComponent(match[1]);
}

async function selectAvailableRoster(
  page: Page,
  desiredCount: number,
): Promise<void> {
  await expect(page.getByTestId('mission-readiness-panel')).toBeVisible({
    timeout: 20_000,
  });
  const checkboxes = page
    .getByTestId('mission-readiness-panel')
    .locator('input[type="checkbox"]');
  const count = await checkboxes.count();
  const limit = Math.min(count, desiredCount);
  for (let index = 0; index < limit; index += 1) {
    const checkbox = checkboxes.nth(index);
    if ((await checkbox.isEnabled()) && !(await checkbox.isChecked())) {
      await checkbox.check();
    }
  }
}

/** Wait until the app has said it runs in E2E mode. */
export async function waitForE2EHydration(page: Page): Promise<void> {
  await page.waitForFunction(() => window.__E2E_MODE__ === true, undefined, {
    timeout: 15_000,
  });
}

/** Wait until the campaign and roster stores are on the window. */
export async function waitForCampaignStoresReady(page: Page): Promise<void> {
  await page.waitForFunction(
    () =>
      Boolean(
        window.__ZUSTAND_STORES__?.campaign &&
        window.__ZUSTAND_STORES__?.campaignRoster,
      ),
    undefined,
    { timeout: 15_000 },
  );
}

/** The dashboard's rendered campaign date, read from the header block. */
export function campaignDateText(page: Page): Promise<string> {
  return page.locator('p:has-text("Current Date") + p').innerText();
}

/** Load a campaign dashboard and wait for its save-status card. */
export async function openDashboard(
  page: Page,
  campaignId: string,
): Promise<void> {
  await page.goto(`/gameplay/campaigns/${campaignId}`);
  await expect(page.getByTestId('campaign-save-status-card')).toBeVisible({
    timeout: 20_000,
  });
}

/**
 * Seed a campaign through the exposed store and adopt it, so the row exists
 * server-side and the copy is NOT `legacyUnadopted` — an unadopted copy is a
 * case both the ordinary save and the flush deliberately decline, not the
 * case under test. Adoption, not the dashboard's "Save now": that button
 * routes to `saveCampaign`, which skips an unadopted copy by design.
 */
export async function seedSavedCampaign(
  page: Page,
  label: string,
): Promise<string> {
  await page.goto('/gameplay/campaigns');
  await page.waitForFunction(
    () => Boolean(window.__ZUSTAND_STORES__?.campaign),
    undefined,
    { timeout: 20_000 },
  );
  const campaignId = await page.evaluate((name: string) => {
    const store = window.__ZUSTAND_STORES__?.campaign;
    if (!store) throw new Error('campaign store is not exposed');
    return store
      .getState()
      .createCampaign(name, 'mercenary', { startingFunds: 3_000_000 });
  }, `${label} ${Date.now()}`);
  await openDashboard(page, campaignId);
  await adoptAndAwaitSaved(page, campaignId);
  return campaignId;
}

/** Adopt the loaded campaign if it needs it, until the server holds its row. */
export async function adoptAndAwaitSaved(
  page: Page,
  campaignId: string,
): Promise<void> {
  // Polled rather than fired once: the dashboard's route loader raises
  // `legacyUnadopted` asynchronously, so an adopt attempted before that
  // load lands is a no-op. The server row is the condition, not the call.
  await expect
    .poll(
      async () => {
        await page.evaluate(async () => {
          const store = window.__ZUSTAND_STORES__?.campaignPersistence;
          if (store?.getState().legacyUnadopted) {
            await store.getState().adoptLegacyCampaign();
          }
        });
        return (
          await page.request.get(`/api/campaigns/${campaignId}`)
        ).status();
      },
      { timeout: 30_000 },
    )
    .toBe(200);
}

/** Advance the campaign one day and wait for the header to show the change. */
export async function advanceDayInUi(page: Page): Promise<string> {
  const before = await campaignDateText(page);
  await page.getByTestId('advance-day-btn').click();
  await expect
    .poll(() => campaignDateText(page), { timeout: 10_000 })
    .not.toBe(before);
  return campaignDateText(page);
}

/** The next response to a campaign PUT, whatever its status. */
export function waitForCampaignPut(page: Page, campaignId: string) {
  return page.waitForResponse(
    (response) =>
      response.request().method() === 'PUT' &&
      response.url().includes(`/api/campaigns/${campaignId}`),
    { timeout: 30_000 },
  );
}

/**
 * Keeps the window's campaign saves from leaving until `release`. An open page
 * loads a newer save as soon as it hears of one, unless it has an edit of its
 * own to save. So an edit has to be held back like this before another writer
 * can overtake it.
 */
export async function holdSaves(page: Page, campaignId: string) {
  let release = (): void => undefined;
  const released = new Promise<void>((resolve) => (release = resolve));
  let arrive = (): void => undefined;
  const reached = new Promise<void>((resolve) => (arrive = resolve));
  const url = `**/api/campaigns/${campaignId}`;
  const hold = async (route: Route): Promise<void> => {
    if (route.request().method() === 'PUT') {
      arrive();
      await released;
    }
    await route.fallback();
  };
  await page.route(url, hold);
  return {
    reached,
    release: async () => {
      release();
      await page.unroute(url, hold);
    },
  };
}

/**
 * A second writer that moves the server two days on through the real UI in its
 * own browser context, and returns the date it wrote.
 */
export async function moveServerOn(
  browser: Browser,
  baseURL: string | undefined,
  campaignId: string,
): Promise<string> {
  const writerContext = await browser.newContext({
    baseURL,
    serviceWorkers: 'block',
  });
  try {
    const writer = await writerContext.newPage();
    await openDashboard(writer, campaignId);
    const written = waitForCampaignPut(writer, campaignId);
    await advanceDayInUi(writer);
    const writerDate = await advanceDayInUi(writer);
    expect((await written).status()).toBe(200);
    return writerDate;
  } finally {
    await writerContext.close();
  }
}

/** Timestamp every campaign PUT the page issues from now on, in order. */
export function recordCampaignPuts(page: Page, campaignId: string): number[] {
  const issuedAt: number[] = [];
  page.on('request', (request) => {
    if (
      request.method() === 'PUT' &&
      request.url().includes(`/api/campaigns/${campaignId}`)
    ) {
      issuedAt.push(Date.now());
    }
  });
  return issuedAt;
}

/**
 * Delete, after the suite, the server rows of the campaigns whose ids the tests
 * put in the set. Call it at the file or describe scope the hook belongs to.
 */
export function registerCampaignCleanup(campaignIds: Set<string>): void {
  test.afterAll(async ({}, testInfo) => {
    if (campaignIds.size === 0) {
      return;
    }
    // page/context fixtures are per-test and unavailable in afterAll
    // (Playwright 1.57 hard-rejects them); use a standalone request context.
    const baseURL = testInfo.project.use.baseURL ?? 'http://localhost:3600';
    const ctx = await playwrightRequest.newContext({ baseURL });
    for (const campaignId of Array.from(campaignIds)) {
      try {
        await ctx.delete(`/api/campaigns/${encodeURIComponent(campaignId)}`);
      } catch {
        // Cleanup is best-effort; the campaign may already be deleted.
      }
    }
    campaignIds.clear();
    await ctx.dispose();
  });
}

interface CampaignContractSnapshot {
  readonly campaignId: string | null;
  readonly missionIds: readonly string[];
  readonly missionNames: readonly string[];
  readonly missionStatuses: readonly string[];
  readonly missionScenarioIds: readonly string[];
  readonly contractMarketOfferIds: readonly string[];
  readonly rosterUnitNames: readonly string[];
  readonly rosterPilotNames: readonly string[];
}

export async function getCampaignContractSnapshot(
  page: Page,
): Promise<CampaignContractSnapshot> {
  return page.evaluate(() => {
    type StoreApi = {
      getState: () => Record<string, unknown>;
    };
    type ExposedStore = StoreApi | (() => StoreApi);
    type MissionRecord = {
      id?: unknown;
      name?: unknown;
      status?: unknown;
      scenarioIds?: unknown;
    };
    type CampaignRecord = {
      id?: unknown;
      missions?: unknown;
      contractMarket?: {
        offers?: readonly { id?: unknown }[];
      };
    };
    type RosterState = {
      units?: readonly { unitName?: unknown }[];
      pilots?: readonly { pilotName?: unknown }[];
    };

    const resolveStore = (raw: ExposedStore | undefined): StoreApi => {
      if (!raw) {
        throw new Error('Expected E2E store to be exposed');
      }
      return 'getState' in raw ? raw : raw();
    };

    const stores = (
      window as unknown as {
        __ZUSTAND_STORES__?: {
          campaign?: ExposedStore;
          campaignRoster?: ExposedStore;
        };
      }
    ).__ZUSTAND_STORES__;
    const campaignState = resolveStore(stores?.campaign).getState() as {
      getCampaign?: () => CampaignRecord | null;
    };
    const rosterState = resolveStore(stores?.campaignRoster).getState() as
      | RosterState
      | undefined;
    const campaign = campaignState.getCampaign?.() ?? null;
    const missions =
      campaign?.missions instanceof Map
        ? (Array.from(campaign.missions.values()) as MissionRecord[])
        : [];

    return {
      campaignId: typeof campaign?.id === 'string' ? campaign.id : null,
      missionIds: missions
        .map((mission) => mission.id)
        .filter((id): id is string => typeof id === 'string'),
      missionNames: missions
        .map((mission) => mission.name)
        .filter((name): name is string => typeof name === 'string'),
      missionStatuses: missions
        .map((mission) => mission.status)
        .filter((status): status is string => typeof status === 'string'),
      missionScenarioIds: missions.flatMap((mission) =>
        Array.isArray(mission.scenarioIds)
          ? mission.scenarioIds.filter(
              (scenarioId): scenarioId is string =>
                typeof scenarioId === 'string',
            )
          : [],
      ),
      contractMarketOfferIds:
        campaign?.contractMarket?.offers
          ?.map((offer) => offer.id)
          .filter((id): id is string => typeof id === 'string') ?? [],
      rosterUnitNames:
        rosterState?.units
          ?.map((unit) => unit.unitName)
          .filter((name): name is string => typeof name === 'string') ?? [],
      rosterPilotNames:
        rosterState?.pilots
          ?.map((pilot) => pilot.pilotName)
          .filter((name): name is string => typeof name === 'string') ?? [],
    };
  });
}

/**
 * Save the current campaign to the server through the dashboard save card.
 * Waits for the actual save PUT to
 * resolve rather than a loose text match — the card's "Last saved: Never
 * saved" fallback and its "Unsaved Changes" badge both satisfy a bare
 * /saved|server|sync|clean/i regex even when nothing has persisted, which
 * would let a holdSafe checkpoint record `ok` with zero evidence of server
 * persistence (design D3's holdSafe honesty contract). Leaves the save
 * status synced so a subsequent holdSafe checkpoint reflects server-persisted
 * state, matching the `saveCampaignThroughDashboard` pattern already used in
 * campaign-flow.spec.ts / gm-campaign-ledger-control-plane.spec.ts.
 */
export async function saveCampaignToServer(
  page: Page,
  campaignId: string,
): Promise<void> {
  await expect(page.getByTestId('campaign-save-status-card')).toBeVisible({
    timeout: 20_000,
  });
  const saveNow = page.getByTestId('campaign-save-now-btn');
  if ((await saveNow.count()) > 0 && (await saveNow.first().isVisible())) {
    await Promise.all([
      page.waitForResponse(
        (response) =>
          response.request().method() === 'PUT' &&
          response.url().includes(`/api/campaigns/${campaignId}`) &&
          response.status() === 200,
        { timeout: 30_000 },
      ),
      saveNow.click(),
    ]);
  }
  await expect(page.getByTestId('campaign-last-saved')).not.toContainText(
    'Never saved',
    { timeout: 5_000 },
  );
}

/**
 * Give the campaign autosave debounce a beat to flush. Campaign command
 * mutations mark the persistence store dirty and re-arm the debounce
 * (campaignPersistenceWiring), so a short settle keeps holdSafe checkpoints
 * honest without racing config collection.
 */
export async function settleAutosave(page: Page): Promise<void> {
  await page
    .waitForLoadState('networkidle', { timeout: 5_000 })
    .catch(() => undefined);
  await page.waitForTimeout(2_000);
}

export interface SeededTravelCampaign {
  readonly campaignId: string;
  readonly initialDate: string;
  readonly startingFunds: number;
}

/** A Davion campaign on Terra on 1 January 3025, with its markets off. */
export async function seedTravelCampaign(
  page: Page,
  name = 'E2E Starmap Logistics Company',
): Promise<SeededTravelCampaign> {
  await page.goto('/gameplay/campaigns');
  await waitForCampaignStoresReady(page);

  return page.evaluate((campaignName) => {
    type StoreApi = {
      getState: () => Record<string, any>;
      setState?: (state: Record<string, any>) => void;
    };
    type ExposedStore = StoreApi | (() => StoreApi);
    const resolveStore = (store: ExposedStore): StoreApi =>
      typeof (store as StoreApi).getState === 'function'
        ? (store as StoreApi)
        : (store as () => StoreApi)();

    const stores = (
      window as unknown as {
        __ZUSTAND_STORES__?: {
          campaign?: ExposedStore;
        };
      }
    ).__ZUSTAND_STORES__;

    if (!stores?.campaign) {
      throw new Error('Campaign store is not exposed');
    }

    const campaignStore = resolveStore(stores.campaign);
    const campaignState = campaignStore.getState();
    const startingFunds = 2_000_000;
    const campaignId = campaignState.createCampaign(campaignName, 'Davion', {
      startingFunds,
      payForMaintenance: false,
      payForSalaries: false,
      unitMarketMethod: 'none',
      personnelMarketStyle: 'disabled',
      contractMarketMethod: 'none',
    });
    const initialDate = '3025-01-01T00:00:00.000Z';
    campaignState.updateCampaign({
      currentDate: new Date(initialDate),
      currentSystemId: 'terra',
    });

    return { campaignId, initialDate, startingFunds };
  }, name);
}
