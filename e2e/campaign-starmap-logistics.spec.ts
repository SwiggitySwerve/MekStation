import {
  expect,
  request as playwrightRequest,
  test,
  type Page,
} from '@playwright/test';

import { persistCampaignThroughDashboard } from './fixtures/campaign';
import { withBrowserDiagnostics } from './helpers';
import { assertNoMekStationLoading } from './helpers/wait';

interface SeededCampaign {
  readonly campaignId: string;
  readonly initialDate: string;
  readonly startingFunds: number;
}

test.setTimeout(120_000);

// The browser keeps UTC, as CI does. Campaign days step by the player's local
// calendar while this screen shows the UTC date, so a midnight-UTC date that
// crosses a clock change would show a day early.
test.use({ timezoneId: 'UTC' });

const persistedCampaignIds = new Set<string>();

async function waitForCampaignStoresReady(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const stores = (
        window as unknown as {
          __ZUSTAND_STORES__?: { campaign?: unknown; campaignRoster?: unknown };
        }
      ).__ZUSTAND_STORES__;
      return Boolean(stores?.campaign && stores.campaignRoster);
    },
    undefined,
    { timeout: 15_000 },
  );
}

async function seedTravelCampaign(page: Page): Promise<SeededCampaign> {
  await page.goto('/gameplay/campaigns');
  await waitForCampaignStoresReady(page);

  return page.evaluate(() => {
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
    const campaignId = campaignState.createCampaign(
      'E2E Starmap Logistics Company',
      'Davion',
      {
        startingFunds,
        payForMaintenance: false,
        payForSalaries: false,
        unitMarketMethod: 'none',
        personnelMarketStyle: 'disabled',
        contractMarketMethod: 'none',
      },
    );
    const initialDate = '3025-01-01T00:00:00.000Z';
    campaignState.updateCampaign({
      currentDate: new Date(initialDate),
      currentSystemId: 'terra',
      updatedAt: initialDate,
    });

    return { campaignId, initialDate, startingFunds };
  });
}

interface IPayDayCampaign {
  readonly currentDate: Date;
  readonly options: Record<string, unknown>;
  readonly finances: {
    readonly balance: { readonly amount: number };
    readonly transactions: readonly {
      readonly type: string;
      readonly description: string;
    }[];
  };
}

interface IPayDayCampaignStore {
  readonly getState: () => {
    readonly getCampaign: () => IPayDayCampaign | null;
    readonly updateCampaign: (updates: Partial<IPayDayCampaign>) => void;
  };
}

interface IPayDayStores {
  readonly campaign: IPayDayCampaignStore | (() => IPayDayCampaignStore);
  readonly campaignRoster: {
    readonly getState: () => {
      readonly pilots: readonly {
        readonly pilotId: string;
        readonly status: string;
        readonly recoveryTime: number;
      }[];
      readonly initRoster: (campaignId: string) => void;
      readonly addPilot: (pilot: Record<string, unknown>) => void;
    };
  };
}

/** Pay the crew, and put a paid, wounded pilot on the roster. */
async function seedPayDayCompany(page: Page): Promise<SeededCampaign> {
  const seeded = await seedTravelCampaign(page);
  // 25 January: the 16 days to Outreach cross one pay day, 1 February.
  const initialDate = '3025-01-25T00:00:00.000Z';
  await page.evaluate(
    ({ campaignId, date }) => {
      const { campaign: exposed, campaignRoster } = (
        window as unknown as { __ZUSTAND_STORES__: IPayDayStores }
      ).__ZUSTAND_STORES__;
      const campaignState = (
        'getState' in exposed ? exposed : exposed()
      ).getState();
      campaignState.updateCampaign({
        currentDate: new Date(date),
        options: {
          ...campaignState.getCampaign()?.options,
          payForSalaries: true,
          useRoleBasedSalaries: true,
          // Pay day is also when a pilot may roll to quit.
          turnoverCheckFrequency: 'never',
        },
      });
      campaignRoster.getState().initRoster(campaignId);
      campaignRoster.getState().addPilot({
        pilotId: 'e2e-travel-patient',
        pilotName: 'Travel Patient',
        status: 'wounded',
        wounds: 1,
        recoveryTime: 5,
        xp: 0,
        campaignXpEarned: 0,
        campaignKills: 0,
        campaignMissions: 0,
        hireDate: new Date('3020-01-01T00:00:00.000Z'),
        primaryRole: 'Pilot',
        rankIndex: 0,
      });
    },
    { campaignId: seeded.campaignId, date: initialDate },
  );
  return { ...seeded, initialDate };
}

async function chooseDestination(page: Page, name: string): Promise<void> {
  const search = page.getByRole('combobox', { name: 'Destination' });
  await search.fill(name);
  await page.getByRole('option', { name }).first().click();
  await expect(search).toHaveValue(name);
}

async function readJourneyResult(page: Page): Promise<{
  readonly date: string | null;
  readonly balance: number | null;
  readonly salaries: number;
  readonly travelFees: number;
  readonly patient: { status: string; recoveryTime: number } | null;
}> {
  return page.evaluate(() => {
    const { campaign: exposed, campaignRoster } = (
      window as unknown as { __ZUSTAND_STORES__: IPayDayStores }
    ).__ZUSTAND_STORES__;
    const campaign = ('getState' in exposed ? exposed : exposed())
      .getState()
      .getCampaign();
    const transactions = campaign?.finances.transactions ?? [];
    const patient = campaignRoster
      .getState()
      .pilots.find((pilot) => pilot.pilotId === 'e2e-travel-patient');
    return {
      date: campaign?.currentDate.toISOString() ?? null,
      balance: campaign?.finances.balance.amount ?? null,
      salaries: transactions.filter((tx) => tx.type === 'salary').length,
      travelFees: transactions.filter((tx) =>
        tx.description.startsWith('Travel fee from'),
      ).length,
      patient: patient
        ? { status: patient.status, recoveryTime: patient.recoveryTime }
        : null,
    };
  });
}

async function readTravelState(page: Page): Promise<{
  readonly currentSystemId: string | null;
  readonly currentDate: string | null;
  readonly balance: number | null;
  readonly activityCategories: readonly string[];
  readonly travelTransactionCount: number;
}> {
  return page.evaluate(() => {
    type StoreApi = { getState: () => Record<string, any> };
    type ExposedStore = StoreApi | (() => StoreApi);
    const resolveStore = (store: ExposedStore): StoreApi =>
      typeof (store as StoreApi).getState === 'function'
        ? (store as StoreApi)
        : (store as () => StoreApi)();
    const campaignState = resolveStore(
      (
        window as unknown as {
          __ZUSTAND_STORES__?: { campaign?: ExposedStore };
        }
      ).__ZUSTAND_STORES__?.campaign as ExposedStore,
    ).getState();
    const campaign = campaignState.getCampaign?.();
    const activityLog = campaignState.activityLog ?? [];
    const transactions = campaign?.finances?.transactions ?? [];

    return {
      currentSystemId: campaign?.currentSystemId ?? null,
      currentDate: campaign?.currentDate?.toISOString?.() ?? null,
      balance: campaign?.finances?.balance?.amount ?? null,
      activityCategories: activityLog.map(
        (entry: { category: string }) => entry.category,
      ),
      travelTransactionCount: transactions.filter(
        (tx: { description?: string }) =>
          typeof tx.description === 'string' &&
          tx.description.includes('Travel fee from Terra to Luthien'),
      ).length,
    };
  });
}

test.describe('campaign starmap logistics', () => {
  // Runs once after the whole describe block (== whole file, single
  // describe), not after each test: intra-file tests may chain on state a
  // prior test persisted. Cleaning up per-test would delete that state
  // mid-file; afterAll still clears the shared DB before the next spec file.
  test.afterAll(async ({}, testInfo) => {
    if (persistedCampaignIds.size === 0) {
      return;
    }
    // page/context fixtures are per-test and unavailable in afterAll
    // (Playwright 1.57 hard-rejects them); use a standalone request context.
    const baseURL = testInfo.project.use.baseURL ?? 'http://localhost:3600';
    const ctx = await playwrightRequest.newContext({ baseURL });
    for (const campaignId of Array.from(persistedCampaignIds)) {
      try {
        await ctx.delete(`/api/campaigns/${encodeURIComponent(campaignId)}`);
      } catch {
        // Cleanup is best-effort; the campaign may already be deleted.
      }
    }
    persistedCampaignIds.clear();
    await ctx.dispose();
  });

  test(
    'previews, approves, and reloads campaign travel consequences',
    { tag: ['@campaign', '@starmap', '@logistics'] },
    async ({ page }, testInfo) =>
      withBrowserDiagnostics(page, testInfo, async () => {
        const seeded = await seedTravelCampaign(page);
        persistedCampaignIds.add(seeded.campaignId);
        await persistCampaignThroughDashboard(page, seeded.campaignId);

        await page.goto(`/gameplay/campaigns/${seeded.campaignId}/starmap`);
        await assertNoMekStationLoading(page);
        await expect(page.getByTestId('starmap-travel-controls')).toBeVisible({
          timeout: 20_000,
        });
        await expect(page.getByTestId('starmap-current-system')).toContainText(
          'Terra',
        );

        await chooseDestination(page, 'Luthien');
        await expect(page.getByTestId('starmap-selected-system')).toContainText(
          'Luthien',
        );
        await expect(page.getByTestId('starmap-route-status')).toContainText(
          'ready',
        );
        await expect(page.getByTestId('starmap-jump-count')).toHaveText('14');
        await expect(page.getByTestId('starmap-route-leg')).toHaveCount(14);
        await expect(
          page.getByTestId('starmap-route-leg').last(),
        ).toContainText('Luthien');
        await expect(page.getByTestId('starmap-elapsed-days')).toContainText(
          '100 days',
        );
        await expect(page.getByTestId('starmap-travel-fees')).toContainText(
          'C-bills',
        );
        await expect(page.getByTestId('starmap-lens-risk')).toContainText(
          'high',
        );
        await expect(page.getByTestId('starmap-detail-status')).toContainText(
          'Zoom',
        );
        await expect(
          page.getByTestId('starmap-detail-status'),
        ).not.toContainText('Detail');
        await expect(
          page.getByTestId('starmap-detail-status'),
        ).not.toContainText('LOD');
        await expect(
          page.getByTestId('starmap-annotation-legend'),
        ).toBeVisible();
        await expect(
          page.getByTestId('starmap-travel-preview'),
        ).not.toContainText('roster-owned');
        await expect(
          page.getByTestId('starmap-travel-preview'),
        ).not.toContainText('GM time cascade');

        // Approving travel is a client-side store mutation riding the 2s
        // debounced auto-save (AUTO_SAVE_DEBOUNCE_MS). Everything between the
        // click and the reload below is read-only, so the reload lands inside
        // that debounce window and discards the document while the write is
        // still pending — the discard-time keepalive flush is then aborted by
        // Chromium on a navigation and reported (correctly) as an aborted API
        // write. Settle the ordinary PUT first, as the acquisitions journey
        // already does, so the post-reload assertions read the server's
        // record rather than a client cache.
        const travelSaved = page.waitForResponse(
          (response) =>
            response.request().method() === 'PUT' &&
            response.url().includes(`/api/campaigns/${seeded.campaignId}`) &&
            response.ok(),
          { timeout: 30_000 },
        );
        await page.getByTestId('starmap-travel-btn').click();
        await expect(page.getByTestId('starmap-current-system')).toContainText(
          'Luthien',
        );
        // Arrival-appropriate copy (re-audit DC-05): the already-here state
        // reads 'at destination', not the engine's raw 'blocked'.
        await expect(page.getByTestId('starmap-route-status')).toContainText(
          'at destination',
        );
        await expect(page.getByTestId('starmap-arrival-date')).toContainText(
          '3025-04-11 (now)',
        );
        await expect(page.getByTestId('starmap-travel-btn')).toBeDisabled();
        await expect(page.getByTestId('starmap-travel-btn')).toContainText(
          'Approve Travel',
        );
        await expect(
          page.getByTestId('starmap-travel-action-reason'),
        ).toContainText('Luthien is already the campaign location.');
        await expect(
          page.getByTestId('starmap-travel-action-reason'),
        ).not.toContainText('destination-current-system');
        await expect(page.getByTestId('starmap-lens-panel')).toContainText(
          'Luthien is already the campaign location.',
        );
        await expect(page.getByTestId('starmap-lens-panel')).not.toContainText(
          'Single-jump reachable',
        );

        const afterTravel = await readTravelState(page);
        expect(afterTravel).toMatchObject({
          currentSystemId: 'luthien',
          currentDate: '3025-04-11T00:00:00.000Z',
          travelTransactionCount: 1,
        });
        expect(afterTravel.balance).toBeLessThan(seeded.startingFunds);
        expect(afterTravel.activityCategories).toEqual(
          expect.arrayContaining(['travel', 'finances']),
        );

        await travelSaved;
        await page.reload({ waitUntil: 'networkidle' });
        await assertNoMekStationLoading(page);
        await waitForCampaignStoresReady(page);
        await expect(page.getByTestId('starmap-current-system')).toContainText(
          'Luthien',
        );
        const afterReload = await readTravelState(page);
        expect(afterReload).toMatchObject({
          currentSystemId: 'luthien',
          currentDate: '3025-04-11T00:00:00.000Z',
          travelTransactionCount: 1,
        });
        expect(afterReload.activityCategories).toEqual(
          expect.arrayContaining(['travel', 'finances']),
        );
      }),
  );

  test(
    'a journey pays the crew and heals the wounded on the way',
    { tag: ['@campaign', '@starmap', '@logistics'] },
    async ({ page }, testInfo) =>
      withBrowserDiagnostics(page, testInfo, async () => {
        const seeded = await seedPayDayCompany(page);
        persistedCampaignIds.add(seeded.campaignId);
        await persistCampaignThroughDashboard(page, seeded.campaignId);

        await page.goto(`/gameplay/campaigns/${seeded.campaignId}/starmap`);
        await assertNoMekStationLoading(page);
        await chooseDestination(page, 'Outreach');
        await expect(page.getByTestId('starmap-route-status')).toContainText(
          'ready',
        );
        await expect(page.getByTestId('starmap-elapsed-days')).toContainText(
          '16 days',
        );

        // Looking at the route changes nothing.
        expect(await readJourneyResult(page)).toEqual({
          date: seeded.initialDate,
          balance: seeded.startingFunds,
          salaries: 0,
          travelFees: 0,
          patient: { status: 'wounded', recoveryTime: 5 },
        });

        const travelSaved = page.waitForResponse(
          (response) =>
            response.request().method() === 'PUT' &&
            response.url().includes(`/api/campaigns/${seeded.campaignId}`) &&
            response.ok(),
          { timeout: 30_000 },
        );
        await page.getByTestId('starmap-travel-btn').click();
        await expect(page.getByTestId('starmap-current-system')).toContainText(
          'Outreach',
        );

        const arrived = await readJourneyResult(page);
        expect(arrived).toMatchObject({
          date: '3025-02-10T00:00:00.000Z',
          salaries: 1,
          travelFees: 1,
          patient: { status: 'active', recoveryTime: 0 },
        });
        expect(arrived.balance).toBeLessThan(seeded.startingFunds);

        await travelSaved;
        await page.reload({ waitUntil: 'networkidle' });
        await assertNoMekStationLoading(page);
        await waitForCampaignStoresReady(page);
        await expect(page.getByTestId('starmap-current-system')).toContainText(
          'Outreach',
        );
        expect(await readJourneyResult(page)).toEqual(arrived);
      }),
  );
});
