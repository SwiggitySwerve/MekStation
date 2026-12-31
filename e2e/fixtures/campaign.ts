import { expect, Page, type Response } from '@playwright/test';

/**
 * Waits for the campaign store to be exposed on `window.__ZUSTAND_STORES__`.
 *
 * Store exposure runs in a post-hydration `useEffect` (`_app.tsx` →
 * `exposeStoresForE2E()`), so a fixture call landing right after
 * `domcontentloaded` can race it — especially on slow CI machines where
 * hydration trails the navigation event by seconds. Poll on the real
 * condition (the store handle existing) instead of throwing immediately.
 */
export async function waitForCampaignStoreExposure(page: Page): Promise<void> {
  await page.waitForFunction(
    () =>
      Boolean(
        (
          window as unknown as {
            __ZUSTAND_STORES__?: { campaign?: unknown };
          }
        ).__ZUSTAND_STORES__?.campaign,
      ),
    undefined,
    { timeout: 15_000 },
  );
}

/**
 * Options for creating a test campaign
 */
export interface TestCampaignOptions {
  /** Campaign name. Defaults to 'Test Campaign {timestamp}' */
  name?: string;
  /** Campaign description */
  description?: string;
  /** Unit IDs to include in roster */
  unitIds?: string[];
  /** Pilot IDs to include in roster */
  pilotIds?: string[];
  /** Starting C-Bills. Defaults to 1000000 */
  cBills?: number;
  /** Starting supplies. Defaults to 100 */
  supplies?: number;
  /** Starting morale (0-100). Defaults to 75 */
  morale?: number;
  /** Difficulty modifier. Defaults to 0 */
  difficultyModifier?: number;
  /** Persist the created campaign through the product dashboard save flow. */
  persist?: boolean;
}

export interface PersistedCampaignRecord {
  readonly version: number;
}

/**
 * Creates a test campaign via the campaign store.
 * Requires the store to be exposed on window.__ZUSTAND_STORES__.campaign
 *
 * @param page - Playwright page object
 * @param options - Campaign creation options
 * @returns The created campaign ID
 * @throws Error if campaign store is not exposed
 *
 * @example
 * ```typescript
 * const campaignId = await createTestCampaign(page, {
 *   name: 'Iron Warriors Campaign',
 *   cBills: 5000000,
 * });
 * ```
 */
export async function createTestCampaign(
  page: Page,
  options: TestCampaignOptions = {},
): Promise<string> {
  // Exposure is post-hydration — poll before evaluating (CI race fix).
  await waitForCampaignStoreExposure(page);

  const campaignId = await page.evaluate((opts) => {
    type CampaignStoreApi = {
      getState: () => {
        createCampaign: (
          name: string,
          factionId: string,
          options?: { startingFunds?: number },
        ) => string;
        updateCampaign: (updates: Record<string, unknown>) => void;
      };
    };
    type ExposedCampaignStore = CampaignStoreApi | (() => CampaignStoreApi);

    const stores = (
      window as unknown as {
        __ZUSTAND_STORES__?: {
          campaign?: ExposedCampaignStore;
        };
      }
    ).__ZUSTAND_STORES__;

    if (!stores?.campaign) {
      throw new Error(
        'Campaign store not exposed. Ensure window.__ZUSTAND_STORES__.campaign is set in your app for E2E testing.',
      );
    }

    const exposed = stores.campaign;
    const store = 'getState' in exposed ? exposed : exposed();

    const state = store.getState();
    const name = opts.name || `Test Campaign ${Date.now()}`;
    const campaignId = state.createCampaign(name, 'mercenary', {
      startingFunds: opts.cBills ?? 1000000,
    });

    const description = opts.description || 'E2E test campaign';
    state.updateCampaign({
      description,
      resources: {
        cBills: opts.cBills ?? 1000000,
        supplies: opts.supplies ?? 100,
        morale: opts.morale ?? 75,
        salvageParts: 0,
      },
    });

    return campaignId;
  }, options);

  if (options.persist) {
    await persistCampaignThroughDashboard(page, campaignId);
  }

  return campaignId;
}

/** Persist all seed or mutation updates before leaving the page context. */
export async function saveCampaignInContext(page: Page): Promise<void> {
  // The product's create wizard persists a new campaign server-side in the
  // SAME page context it was created in, before any navigation
  // (CreateCampaignPage.submit.ts). A store-seeded campaign that first meets
  // the server AFTER a full reload instead looks like a rehydrated legacy
  // copy, and the save path then demands explicit adoption rather than
  // birthing the record — Save-now silently skips. Mirror the wizard: save
  // once here, while the seeding context still holds the campaign.
  const status = await page.evaluate(async () => {
    type PersistenceStoreApi = {
      getState: () => {
        saveCampaign: (options?: {
          retryOnConflict?: boolean;
        }) => Promise<{ status: string }>;
      };
    };
    type ExposedPersistenceStore =
      | PersistenceStoreApi
      | (() => PersistenceStoreApi);
    const stores = (
      window as unknown as {
        __ZUSTAND_STORES__?: { campaignPersistence?: ExposedPersistenceStore };
      }
    ).__ZUSTAND_STORES__;
    if (!stores?.campaignPersistence) {
      throw new Error(
        'Campaign persistence store not exposed on window.__ZUSTAND_STORES__.',
      );
    }
    const exposed = stores.campaignPersistence;
    const store = 'getState' in exposed ? exposed : exposed();
    const result = await store
      .getState()
      .saveCampaign({ retryOnConflict: false });
    return result.status;
  });
  if (status !== 'saved') {
    throw new Error(
      `In-context campaign save did not persist (status: ${status})`,
    );
  }
}

/** The next successful PUT of this campaign; start it before what saves. */
export function waitForCampaignSave(
  page: Page,
  campaignId: string,
): Promise<Response> {
  return page.waitForResponse(
    (response) =>
      response.request().method() === 'PUT' &&
      response.url().includes(`/api/campaigns/${campaignId}`) &&
      response.ok(),
    { timeout: 30_000 },
  );
}

/** Presses Save now on the campaign dashboard; resolves to the PUT response. */
export async function saveCampaignOnDashboard(
  page: Page,
  campaignId: string,
): Promise<Response> {
  await page.goto(`/gameplay/campaigns/${campaignId}`, {
    waitUntil: 'domcontentloaded',
  });
  await expect(page.getByTestId('campaign-save-status-card')).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByTestId('campaign-save-now-btn')).toBeEnabled({
    timeout: 20_000,
  });

  const [saveResponse] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.request().method() === 'PUT' &&
        response.url().includes(`/api/campaigns/${campaignId}`) &&
        response.status() === 200,
      { timeout: 20_000 },
    ),
    page.getByTestId('campaign-save-now-btn').click(),
  ]);
  return saveResponse;
}

export async function persistCampaignThroughDashboard(
  page: Page,
  campaignId: string,
): Promise<PersistedCampaignRecord> {
  await saveCampaignInContext(page);

  const saveResponse = await saveCampaignOnDashboard(page, campaignId);
  const saved = (await saveResponse.json()) as {
    campaignId?: unknown;
    version?: unknown;
  };

  if (saved.campaignId !== campaignId || typeof saved.version !== 'number') {
    throw new Error(
      'Campaign dashboard save did not return the persisted campaign',
    );
  }

  return { version: saved.version };
}

/**
 * Creates a minimal test campaign with default values.
 * Useful for tests that just need a campaign to exist.
 *
 * @param page - Playwright page object
 * @returns The created campaign ID
 */
export async function createMinimalCampaign(page: Page): Promise<string> {
  return createTestCampaign(page, {
    name: `Minimal Campaign ${Date.now()}`,
  });
}

/**
 * Deletes a campaign by ID.
 *
 * @param page - Playwright page object
 * @param campaignId - The campaign ID to delete
 */
export async function deleteCampaign(
  page: Page,
  campaignId: string,
): Promise<void> {
  // Body extracted so the context-destroyed retry below can reuse it.
  const evaluateDelete = async (): Promise<void> => {
    await page.evaluate((id) => {
      type CampaignStoreApi = {
        getState: () => {
          getCampaign: () => { id: string } | null;
        };
        setState: (state: Record<string, unknown>) => void;
      };
      type ExposedCampaignStore = CampaignStoreApi | (() => CampaignStoreApi);

      const stores = (
        window as unknown as {
          __ZUSTAND_STORES__?: {
            campaign?: ExposedCampaignStore;
          };
        }
      ).__ZUSTAND_STORES__;

      if (!stores?.campaign) {
        throw new Error('Campaign store not exposed');
      }

      const exposed = stores.campaign;
      const store = 'getState' in exposed ? exposed : exposed();
      const campaign = store.getState().getCampaign();

      if (campaign?.id === id) {
        store.setState({
          campaign: null,
          forcesStore: null,
          missionsStore: null,
          pendingBattleOutcomes: [],
          processedBattleIds: [],
          reviewedBattleIds: {},
          outcomeApplyErrors: {},
        });
      }
      // The browser keeps a campaign the server does not have when it is
      // closed. The list would show that copy again.
      window.localStorage.removeItem(`unsaved-campaign-${id}`);
    }, campaignId);
  };

  // Teardown often runs while a client navigation is still in flight; a bare
  // evaluate then dies with "Execution context was destroyed". Settle the
  // document and poll for store exposure first (bounded, real conditions).
  await page.waitForLoadState('domcontentloaded');
  await waitForCampaignStoreExposure(page);

  try {
    await evaluateDelete();
  } catch (error) {
    // A navigation that starts BETWEEN the settle-wait and the evaluate can
    // still destroy the context mid-call. The delete is idempotent (no-op if
    // the campaign is already gone), so re-settle and retry exactly once.
    const message = error instanceof Error ? error.message : String(error);
    if (!message.includes('Execution context was destroyed')) {
      throw error;
    }
    await page.waitForLoadState('domcontentloaded');
    await waitForCampaignStoreExposure(page);
    await evaluateDelete();
  }

  await deleteServerCampaign(page, campaignId);
}

/** Deletes the server's record of a campaign; a missing one is fine. */
export async function deleteServerCampaign(
  page: Page,
  campaignId: string,
): Promise<void> {
  await page.evaluate(async (id) => {
    const response = await fetch(`/api/campaigns/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (!response.ok && response.status !== 404) {
      throw new Error(`Failed to delete server campaign: ${response.status}`);
    }
  }, campaignId);
}

/** The parts of a saved campaign that browser tests about money read. */
export interface SavedCampaignBody {
  readonly currentDate: string;
  readonly finances: {
    readonly balance: number;
    readonly transactions: readonly {
      readonly type: string;
      readonly amount: number;
      readonly description: string;
    }[];
  };
  readonly [field: string]: unknown;
}

/**
 * The campaign as the server has it. A screen shows a change before the server
 * has it, so poll this until the change is there, then reload.
 */
export async function savedCampaign(
  page: Page,
  campaignId: string,
): Promise<SavedCampaignBody> {
  const response = await page.request.get(`/api/campaigns/${campaignId}`, {
    headers: { 'X-MekStation-Lifecycle-Rules': '3' },
  });
  expect(response.status(), 'the server SHALL have the campaign').toBe(200);
  return ((await response.json()) as { body: SavedCampaignBody }).body;
}
