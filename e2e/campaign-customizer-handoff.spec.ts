import {
  expect,
  request as playwrightRequest,
  test,
  type APIRequestContext,
  type Page,
  type TestInfo,
} from '@playwright/test';

import warhammer from '../public/data/units/battlemechs/1-age-of-war/standard/Warhammer WHM-6R.json';
import { persistCampaignThroughDashboard } from './fixtures/campaign';
import {
  ATLAS_AS7_D_E2E_UNIT_ID,
  expectCanonicalAtlasCustomizerStats,
  expectCanonicalAtlasStoredConfiguration,
} from './fixtures/campaignUnits';
import { seedCampaignWithRoster } from './helpers/campaignSeeders';
import { sentJson } from './helpers/sentBody';
import { assertNoMekStationLoading } from './helpers/wait';

const persistedCampaignIds = new Set<string>();
const persistedDesignIds = new Set<string>();

interface ServerSavedDesign {
  readonly id: string;
  readonly name: string;
  readonly revision: number;
}

/**
 * Marks every part the campaign ordered as delivered and saves that: a real
 * delivery takes weeks of campaign days. Ends on the campaign dashboard.
 */
async function deliverOrderedParts(
  page: Page,
  campaignId: string,
): Promise<void> {
  const delivered = await page.evaluate(() => {
    type List = { items: { status: string }[] };
    type Campaign = {
      getCampaign: () => { shoppingList: List };
      updateCampaign: (updates: { shoppingList: List }) => void;
    };
    const stores = (
      window as unknown as {
        __ZUSTAND_STORES__: { campaign: { getState: () => Campaign } };
      }
    ).__ZUSTAND_STORES__;
    const state = stores.campaign.getState();
    const { items } = state.getCampaign().shoppingList;
    state.updateCampaign({
      shoppingList: {
        items: items.map((item) => ({ ...item, status: 'delivered' })),
      },
    });
    return items.length;
  });
  expect(delivered).toBeGreaterThan(0);
  await persistCampaignThroughDashboard(page, campaignId);
}

/**
 * Saves a disposable Warhammer through the custom-unit API and saves it once
 * more, so the revision a campaign pins (2) cannot pass as a default of 1.
 * The name carries the run, worker and retry so parallel runs never collide.
 */
async function createServerSavedDesign(
  request: APIRequestContext,
  testInfo: TestInfo,
  label: string,
): Promise<ServerSavedDesign> {
  const variant = `WHM-6R-Custom ${label} ${Date.now()}-${testInfo.workerIndex}-${testInfo.retry}`;
  const created = await request.post('/api/units/custom', {
    data: { chassis: 'Warhammer', variant, data: { ...warhammer, variant } },
  });
  expect(created.status()).toBe(201);
  const createdBody = (await created.json()) as {
    success: boolean;
    data: { id: string; version: number };
  };
  expect(createdBody.success).toBe(true);
  const id = createdBody.data.id;
  expect(id).toMatch(/^custom-/);
  persistedDesignIds.add(id);
  const armor = {
    ...warhammer.armor,
    allocation: {
      ...warhammer.armor.allocation,
      LEFT_ARM: warhammer.armor.allocation.LEFT_ARM - 2,
    },
  };
  const path = `/api/units/custom/${encodeURIComponent(id)}`;
  const updated = await request.put(path, {
    data: { data: { ...warhammer, variant, armor } },
  });
  expect(updated.status()).toBe(200);
  const record = await request.get(path);
  expect(record.ok()).toBe(true);
  const { currentVersion } = (await record.json()) as {
    currentVersion: unknown;
  };
  expect(currentVersion).toBe(2);
  return { id, name: `Warhammer ${variant}`, revision: 2 };
}

/** A browser-only design: the library cannot prove which revision it is. */
async function putLocalOnlyDesign(
  page: Page,
  unit: {
    id: string;
    chassis: string;
    variant: string;
    tonnage: number;
    techBase: string;
    era: string;
    unitType: string;
  },
): Promise<void> {
  await page.evaluate((row) => {
    return new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('mekstation');
      request.onerror = () => reject(request.error ?? new Error('idb'));
      request.onsuccess = () => {
        const tx = request.result.transaction('custom-units', 'readwrite');
        tx.oncomplete = () => {
          request.result.close();
          resolve();
        };
        tx.objectStore('custom-units').put(row, row.id);
      };
    });
  }, unit);
}

async function readPersistedRosterUnit(
  request: APIRequestContext,
  campaignId: string,
): Promise<Record<string, unknown> | undefined> {
  const response = await request.get(
    `/api/campaigns/${encodeURIComponent(campaignId)}`,
  );
  expect(response.ok()).toBe(true);
  const record = (await response.json()) as {
    body: { rosterProjection?: { units?: Record<string, unknown>[] } };
  };
  return record.body.rosterProjection?.units?.[0];
}

async function waitForCampaignStores(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const win = window as unknown as {
      __ZUSTAND_STORES__?: { campaign?: unknown; campaignRoster?: unknown };
    };
    return Boolean(
      win.__ZUSTAND_STORES__?.campaign &&
      win.__ZUSTAND_STORES__?.campaignRoster,
    );
  });
}

async function makeOneCampaignRefitChange(page: Page): Promise<void> {
  await expect(page.getByTestId('campaign-refit-save')).toBeDisabled();
  await expect(page.getByTestId('campaign-refit-no-delta')).toContainText(
    'No refit order will be created',
  );
  await page.getByTestId('structure-heat-sink-decrement').click();
  await expect(page.getByTestId('campaign-refit-change-count')).toContainText(
    '1 change to this unit',
  );
  await expect(page.getByTestId('campaign-refit-save')).toBeEnabled();
}

// Cold-cache dev-server compiles can consume the whole 30s default before the
// customizer bundle's first paint; match the widened budget the other two
// quick-suite specs (starmap-logistics, gm-campaign-ledger) already use.
test.setTimeout(120_000);

test.describe('campaign customizer handoff @campaign @customizer', () => {
  // Runs once after the whole describe block (== whole file, single
  // describe), not after each test: intra-file tests may chain on state a
  // prior test persisted. Cleaning up per-test would delete that state
  // mid-file; afterAll still clears the shared DB before the next spec file.
  test.afterAll(async ({}, testInfo) => {
    if (persistedCampaignIds.size === 0 && persistedDesignIds.size === 0) {
      return;
    }
    // page/context fixtures are per-test and unavailable in afterAll
    // (Playwright 1.57 hard-rejects them); use a standalone request context.
    const baseURL = testInfo.project.use.baseURL ?? 'http://localhost:3600';
    const ctx = await playwrightRequest.newContext({ baseURL });
    for (const campaignId of Array.from(persistedCampaignIds)) {
      const path = `/api/campaigns/${encodeURIComponent(campaignId)}`;
      try {
        // Each refit order saved its design to the library.
        const record = (await (await ctx.get(path)).json()) as {
          body?: {
            refitOrders?: readonly { targetDesign?: { unitRef: string } }[];
          };
        };
        for (const { targetDesign } of record.body?.refitOrders ?? [])
          if (targetDesign) persistedDesignIds.add(targetDesign.unitRef);
        await ctx.delete(path);
      } catch {
        // Cleanup is best-effort; the campaign may already be deleted.
      }
    }
    persistedCampaignIds.clear();
    for (const designId of Array.from(persistedDesignIds)) {
      try {
        await ctx.delete(`/api/units/custom/${encodeURIComponent(designId)}`);
      } catch {
        // Cleanup is best-effort; the Mech Bay test deletes its own design.
      }
    }
    persistedDesignIds.clear();
    await ctx.dispose();
  });

  test('routes Mech Bay refit into campaign customizer and saves a refit order', async ({
    page,
  }) => {
    await page.goto('/gameplay/campaigns');
    await waitForCampaignStores(page);
    const { campaignId } = await seedCampaignWithRoster(page);
    await expectCanonicalAtlasStoredConfiguration(page);
    persistedCampaignIds.add(campaignId);
    await persistCampaignThroughDashboard(page, campaignId);

    await page.goto(`/gameplay/campaigns/${campaignId}/mech-bay`);
    await assertNoMekStationLoading(page);
    await expect(page.getByTestId('mech-bay-grid')).toBeVisible();
    await page.getByTestId('mech-bay-refit-unit-atlas-e2e').click();

    await expect(page).toHaveURL(/\/customizer.*mode=campaign-refit/);
    await expect(page.getByTestId('campaign-refit-command-bar')).toBeVisible();
    await expectCanonicalAtlasCustomizerStats(page);
    await expect(page.getByTestId('campaign-refit-context')).toContainText(
      'Campaign refit limits',
    );
    await expect(page.getByTestId('campaign-refit-context')).toContainText(
      '3025-01-03',
    );
    await expect(page.getByTestId('campaign-refit-context')).not.toContainText(
      'campaign-owned-refit',
    );
    await expect(page.getByTestId('campaign-refit-context')).not.toContainText(
      '3025-01-03T00:00:00.000Z',
    );
    await makeOneCampaignRefitChange(page);

    await page.getByTestId('campaign-refit-save').click();

    await expect(page).toHaveURL(
      new RegExp(
        `/gameplay/campaigns/${campaignId}/mech-bay\\?.*customizerResult=saved`,
      ),
    );
    await expect(page.getByTestId('mech-bay-grid')).toBeVisible();
    // The return is a full page load, and the stores are exposed after
    // render; reading earlier sees no stores and reports zero orders.
    await waitForCampaignStores(page);

    const refitOrders = await page.evaluate(() => {
      type StoreApi = {
        getState: () => Record<string, unknown>;
      };
      const resolveStore = (store: StoreApi | (() => StoreApi)): StoreApi =>
        typeof (store as StoreApi).getState === 'function'
          ? (store as StoreApi)
          : (store as () => StoreApi)();
      const stores = (
        window as unknown as {
          __ZUSTAND_STORES__?: {
            campaign?: StoreApi | (() => StoreApi);
          };
        }
      ).__ZUSTAND_STORES__;
      const campaignState = stores?.campaign
        ? (resolveStore(stores.campaign).getState() as {
            getCampaign: () => { refitOrders?: readonly unknown[] } | null;
          })
        : null;
      return campaignState?.getCampaign()?.refitOrders ?? [];
    });
    expect(refitOrders).toHaveLength(1);
    expect(refitOrders[0]).toMatchObject({
      unitId: 'unit-atlas-e2e',
      status: 'in-progress',
      estimatedHours: 3,
    });
    // The browser copy survives in storage even when the server refuses the
    // write, so check the server's record too.
    const serverRecord = (await (
      await page.request.get(`/api/campaigns/${encodeURIComponent(campaignId)}`)
    ).json()) as { body: { refitOrders?: readonly unknown[] } };
    expect(serverRecord.body.refitOrders).toHaveLength(1);
    expect(serverRecord.body.refitOrders?.[0]).toMatchObject({
      targetDesign: {
        unitRef: expect.stringMatching(/^custom-/),
        sourceVersion: 1,
      },
    });

    // One heat sink is under a day's work, also when the technician's roll
    // fails and it is done twice.
    const order = page.locator('[data-testid^="refit-order-"]');
    await expect(order).toContainText('In Progress');
    await page.goto(`/gameplay/campaigns/${campaignId}`);
    const date = page.getByTestId('day-advance-current-date');
    const before = (await date.getAttribute('datetime'))!;
    await page.getByTestId('advance-day-btn').click();
    await expect(date).not.toHaveAttribute('datetime', before);
    await expect
      .poll(async () => {
        const { body } = (await (
          await page.request.get(
            `/api/campaigns/${encodeURIComponent(campaignId)}`,
          )
        ).json()) as {
          body: {
            refitOrders?: readonly { status: string }[];
            rosterProjection?: { units?: readonly { unitRef: string }[] };
          };
        };
        return [
          body.refitOrders?.[0]?.status,
          body.rosterProjection?.units?.[0]?.unitRef,
        ];
      })
      .toEqual(['completed', expect.stringMatching(/^custom-/)]);

    await page.goto(`/gameplay/campaigns/${campaignId}/mech-bay`);
    await expect(page.getByText('No open refit orders.')).toBeVisible();
    await expect(order).toHaveCount(0);
  });

  test('refuses a refit for a roster projection without campaign force ownership', async ({
    page,
  }) => {
    await page.goto('/gameplay/campaigns');
    await waitForCampaignStores(page);
    const { campaignId } = await seedCampaignWithRoster(page, { owned: false });
    persistedCampaignIds.add(campaignId);
    await persistCampaignThroughDashboard(page, campaignId);

    await page.goto(`/gameplay/campaigns/${campaignId}/mech-bay`);
    await expect(page.getByTestId('mech-bay-grid')).toBeVisible();
    await page.getByTestId('mech-bay-refit-unit-atlas-e2e').click();
    await expect(page.getByTestId('campaign-refit-command-bar')).toBeVisible();
    await makeOneCampaignRefitChange(page);
    await page.getByTestId('campaign-refit-save').click();

    await expect(page.getByTestId('campaign-refit-save-error')).toHaveText(
      'This unit does not belong to the campaign.',
    );
    await expect(page).toHaveURL(/\/customizer.*mode=campaign-refit/);
    const record = await page.request.get(`/api/campaigns/${campaignId}`);
    expect(record.ok()).toBe(true);
    const saved = (await record.json()) as {
      body: { refitOrders?: readonly unknown[] };
    };
    expect(saved.body.refitOrders ?? []).toHaveLength(0);
  });

  test('returns from campaign customizer into mission readiness with deployment validation refresh', async ({
    page,
  }) => {
    await page.goto('/gameplay/campaigns');
    await waitForCampaignStores(page);
    const { campaignId, missionId } = await seedCampaignWithRoster(page);
    await expectCanonicalAtlasStoredConfiguration(page);
    persistedCampaignIds.add(campaignId);
    await persistCampaignThroughDashboard(page, campaignId);

    await page.goto(
      `/gameplay/campaigns/${campaignId}/missions/${missionId}/launch`,
    );
    await assertNoMekStationLoading(page);
    await expect(page.getByTestId('mission-readiness-panel')).toBeVisible();
    await expect(page.getByTestId('mission-readiness-status')).toContainText(
      'Launch blocked',
    );
    await expect(
      page.getByTestId(
        `mission-readiness-action-${ATLAS_AS7_D_E2E_UNIT_ID}-pilot_unassigned`,
      ),
    ).toContainText('Assign Pilot');
    await expect(
      page.getByTestId('mission-readiness-panel').getByRole('alert'),
    ).toContainText('No pilot assigned. Assign one before launch.');
    await expect(page.getByTestId('launch-mission-direct')).toBeDisabled();
    await page
      .getByTestId(`mission-readiness-customize-${ATLAS_AS7_D_E2E_UNIT_ID}`)
      .click();

    await expect(page).toHaveURL(/\/customizer.*returnTo=mission-readiness/);
    await expect(page.getByTestId('campaign-refit-command-bar')).toBeVisible();
    await expectCanonicalAtlasCustomizerStats(page);
    await expect(page.getByTestId('campaign-refit-context')).toContainText(
      'Campaign refit limits',
    );
    await expect(page.getByTestId('campaign-refit-context')).toContainText(
      '3025-01-03',
    );
    await expect(page.getByTestId('campaign-refit-context')).not.toContainText(
      'campaign-owned-refit',
    );
    await expect(page.getByTestId('campaign-refit-context')).not.toContainText(
      '3025-01-03T00:00:00.000Z',
    );
    await makeOneCampaignRefitChange(page);

    await page.getByTestId('campaign-refit-save').click();

    await expect(page).toHaveURL(
      new RegExp(
        `/gameplay/campaigns/${campaignId}/missions/${missionId}/launch\\?.*refresh=deployment-validation.*customizerResult=saved`,
      ),
    );
    await expect(
      page.getByTestId('mission-readiness-refit-return-status'),
    ).toContainText('Refit order saved');
    await expect(
      page.getByTestId('mission-readiness-refit-return-status'),
    ).not.toContainText('refit-');
    await expect(
      page.getByTestId('mission-readiness-refit-return-status'),
    ).not.toContainText(ATLAS_AS7_D_E2E_UNIT_ID);
    await expect(page.getByTestId('mission-readiness-panel')).toBeVisible();
    await expect(page.getByTestId('mission-readiness-status')).toContainText(
      'Launch blocked',
    );
    await expect(
      page.getByTestId('mission-readiness-panel').getByRole('alert'),
    ).toContainText([
      'No pilot assigned. Assign one before launch.',
      'Unit is being refit and cannot deploy.',
    ]);
    await expect(
      page.getByTestId(
        `mission-readiness-action-${ATLAS_AS7_D_E2E_UNIT_ID}-pilot_unassigned`,
      ),
    ).toHaveAttribute(
      'href',
      `/gameplay/campaigns/${campaignId}/personnel?intent=assign-pilot&unit=${ATLAS_AS7_D_E2E_UNIT_ID}`,
    );
    await expect(page.getByTestId('launch-mission-direct')).toBeDisabled();
    await waitForCampaignStores(page);

    const refitOrders = await page.evaluate(() => {
      type StoreApi = {
        getState: () => Record<string, unknown>;
      };
      const resolveStore = (store: StoreApi | (() => StoreApi)): StoreApi =>
        typeof (store as StoreApi).getState === 'function'
          ? (store as StoreApi)
          : (store as () => StoreApi)();
      const stores = (
        window as unknown as {
          __ZUSTAND_STORES__?: {
            campaign?: StoreApi | (() => StoreApi);
          };
        }
      ).__ZUSTAND_STORES__;
      const campaignState = stores?.campaign
        ? (resolveStore(stores.campaign).getState() as {
            getCampaign: () => { refitOrders?: readonly unknown[] } | null;
          })
        : null;
      return campaignState?.getCampaign()?.refitOrders ?? [];
    });
    expect(refitOrders).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          unitId: 'unit-atlas-e2e',
          status: 'in-progress',
        }),
      ]),
    );
  });

  test('selects a saved custom unit at desktop and 390x844 without collapsing identities', async ({
    page,
    request,
  }, testInfo) => {
    const saved = await createServerSavedDesign(request, testInfo, 'E');
    const localOnly = {
      id: `custom-local-only-${Date.now()}-${testInfo.workerIndex}-${testInfo.retry}`,
      chassis: 'Warhammer',
      variant: `WHM-6R-Local ${Date.now()}-${testInfo.workerIndex}-${testInfo.retry}`,
      tonnage: 70,
      techBase: 'INNER_SPHERE',
      era: 'LATE_SUCCESSION_WARS',
      unitType: 'BattleMech',
    };
    const localOnlyName = `${localOnly.chassis} ${localOnly.variant}`;
    await page.goto('/gameplay/campaigns');
    await waitForCampaignStores(page);
    await putLocalOnlyDesign(page, localOnly);
    await page.goto('/gameplay/campaigns/create');
    await page.getByTestId('campaign-name-input').fill('Saved Picker');
    await page.getByTestId('wizard-next-btn').click();
    await page.getByTestId('wizard-next-btn').click();
    await page.getByTestId('wizard-next-btn').click();
    await expect(page.getByText('Stock Templates')).toBeVisible();
    const selected = page.locator('[data-unit-source="custom"]');
    const refusal = page
      .getByRole('alert')
      .filter({ hasText: 'has no valid saved version' });

    // Negative control: a browser-only design has no provable revision.
    await page
      .getByRole('button', {
        name: `Add saved design ${localOnlyName}`,
        exact: true,
      })
      .click();
    await expect(refusal).toContainText(localOnlyName);
    await expect(selected).toHaveCount(0);

    await page
      .getByRole('button', {
        name: `Add saved design ${saved.name}`,
        exact: true,
      })
      .click();
    await expect(refusal).toHaveCount(0);
    await expect(selected).toHaveCount(1);
    await expect(selected).toHaveAttribute('data-unit-ref', saved.id);
    await expect(selected).toHaveAttribute(
      'data-source-version',
      String(saved.revision),
    );
    expect(await selected.getAttribute('data-testid')).not.toContain(saved.id);
  });

  test('creates a saved custom unit campaign through accepted server persistence', async ({
    page,
    request,
  }, testInfo) => {
    const saved = await createServerSavedDesign(request, testInfo, 'F');
    const savedId = saved.id;
    // prettier-ignore
    type Put = { campaignId: string; baseVersion: number; unitId?: string; unitRef?: string; unitSource?: string; sourceVersion?: number; constructionAbsent: boolean; rootContainsInstance: boolean };
    const puts: Put[] = [];
    let phase: 'fail' | 'conflict' | 'pass' = 'fail';
    await page.route('**/api/campaigns/**', async (route) => {
      const request = route.request();
      if (request.method() !== 'PUT') {
        return route.continue();
      }
      const json = sentJson(request) as {
        envelope: { campaignId: string; body: Record<string, unknown> };
        baseVersion: number;
      };
      const body = json.envelope.body;
      const unit = (body.rosterProjection as { units?: Array<Put> } | undefined)
        ?.units?.[0];
      const root = (
        body.forces as Array<[string, { id: string; unitIds: string[] }]>
      ).find((entry) => entry[1].id === body.rootForceId)?.[1];
      puts.push({
        campaignId: json.envelope.campaignId,
        baseVersion: json.baseVersion,
        unitId: unit?.unitId,
        unitRef: unit?.unitRef,
        unitSource: unit?.unitSource,
        sourceVersion: unit?.sourceVersion,
        constructionAbsent: !body.unitConfigurations,
        rootContainsInstance: Boolean(
          unit?.unitId && root?.unitIds.includes(unit.unitId),
        ),
      });
      if (phase === 'pass') {
        return route.continue();
      }
      await route.fulfill({
        status: phase === 'fail' ? 500 : 409,
        contentType: 'application/json',
        body: JSON.stringify(
          phase === 'fail'
            ? { error: 'persist failed' }
            : {
                ...json.envelope,
                version: 9,
                body: { ...body, name: 'Server Wins' },
              },
        ),
      });
    });
    await page.goto('/gameplay/campaigns/create');
    await page.getByTestId('campaign-name-input').fill('Persist Co.');
    await page.getByTestId('wizard-next-btn').click();
    await page.getByTestId('wizard-next-btn').click();
    await page.getByTestId('wizard-next-btn').click();
    await page
      .getByRole('button', {
        name: `Add saved design ${saved.name}`,
        exact: true,
      })
      .click();
    await expect(page.locator('[data-unit-source="custom"]')).toHaveAttribute(
      'data-source-version',
      String(saved.revision),
    );
    await page.getByTestId('wizard-next-btn').click();
    await page.getByTestId('wizard-submit-btn').click();
    await expect(
      page
        .getByTestId('toast-container')
        .getByText('MekStation answered with error 500'),
    ).toBeVisible();
    phase = 'conflict';
    await page.getByTestId('wizard-submit-btn').click();
    await expect(
      page.getByTestId('toast-container').getByText(/Campaign save conflict/),
    ).toBeVisible();
    phase = 'pass';
    await page.getByTestId('wizard-submit-btn').click();
    await page.waitForURL(/\/gameplay\/campaigns\/(?!create).+/);
    const campaignId = puts[0]?.campaignId ?? '';
    expect(campaignId).toBeTruthy();
    persistedCampaignIds.add(campaignId);
    const accepted = puts[2];
    expect(puts.every((entry) => entry.campaignId === campaignId)).toBe(true);
    expect(puts[1]?.baseVersion).toBe(0);
    expect(accepted?.unitRef).toBe(savedId);
    expect(accepted?.unitSource).toBe('custom');
    expect(accepted?.sourceVersion).toBe(saved.revision);
    expect(accepted?.constructionAbsent).toBe(true);
    expect(accepted?.rootContainsInstance).toBe(true);
    expect(accepted?.unitId).toBeTruthy();
    expect(accepted?.unitId).not.toBe(savedId);
    const persisted = await readPersistedRosterUnit(request, campaignId);
    expect(persisted).toMatchObject({
      unitId: accepted?.unitId,
      unitRef: savedId,
      unitSource: 'custom',
      sourceVersion: saved.revision,
    });
  });

  test('cold reloads a saved custom unit into Mech Bay without source substitution', async ({
    page,
    request,
  }, testInfo) => {
    const saved = await createServerSavedDesign(request, testInfo, 'G');
    const savedId = saved.id;
    const savedName = saved.name;
    await page.goto('/gameplay/campaigns/create');
    await page.getByTestId('campaign-name-input').fill('Mech Bay Co.');
    await page.getByTestId('wizard-next-btn').click();
    await page.getByTestId('wizard-next-btn').click();
    await page.getByTestId('wizard-next-btn').click();
    await page
      .getByRole('button', {
        name: `Add saved design ${savedName}`,
        exact: true,
      })
      .click();
    await page.getByTestId('wizard-next-btn').click();
    await page.getByTestId('wizard-submit-btn').click();
    await page.waitForURL(/\/gameplay\/campaigns\/(?!create).+/);
    const campaignPath = new URL(page.url()).pathname;
    const campaignId = decodeURIComponent(campaignPath.split('/').pop() ?? '');
    expect(campaignId).toBeTruthy();
    persistedCampaignIds.add(campaignId);
    expect(await readPersistedRosterUnit(request, campaignId)).toMatchObject({
      unitRef: savedId,
      unitSource: 'custom',
      sourceVersion: saved.revision,
    });
    await page.goto(`${campaignPath}/mech-bay`);
    await page.reload();
    const row = page.locator('[data-testid^="mech-bay-row-"]').first();
    await expect(row).toBeVisible();
    const heading = row.locator('h3 [data-unit-ref]');
    await expect(heading).toHaveAttribute('data-unit-source', 'custom');
    await expect(heading).toHaveAttribute('data-unit-ref', savedId);
    await expect(heading).toHaveText(savedName);
    await expect(row).toHaveText(/70 tons/);
    // The value shows once the saved design has loaded; until then it says "unavailable".
    await expect(row).toHaveText(/BV: [\d,]+ \(available\)/);
    const instanceId = (await row.getAttribute('data-testid'))?.replace(
      'mech-bay-row-',
      '',
    );
    expect(instanceId).toBeTruthy();
    expect(instanceId).not.toBe(savedId);
    await expect(
      page.getByTestId(`mech-bay-unresolved-${instanceId}`),
    ).toHaveCount(0);
    // Remove the saved design itself; the roster must keep its source.
    const removed = await request.delete(
      `/api/units/custom/${encodeURIComponent(savedId)}`,
    );
    expect(removed.ok()).toBe(true);
    persistedDesignIds.delete(savedId);
    expect(
      (
        await request.get(`/api/units/custom/${encodeURIComponent(savedId)}`)
      ).status(),
    ).toBe(404);
    await page.reload();
    await expect(
      page.getByTestId(`mech-bay-unresolved-${instanceId}`),
    ).toBeVisible();
    const unresolvedHeading = page
      .getByTestId(`mech-bay-row-${instanceId}`)
      .locator('h3 [data-unit-ref]');
    await expect(unresolvedHeading).toHaveAttribute(
      'data-unit-source',
      'custom',
    );
    await expect(unresolvedHeading).toHaveAttribute('data-unit-ref', savedId);
    await expect(unresolvedHeading).toHaveText(savedName);
    await expect(page.getByTestId(`mech-bay-row-${instanceId}`)).toHaveText(
      /70 tons/,
    );
  });

  test('fights with the refitted design once Advance Day finishes the refit', async ({
    page,
  }) => {
    await page.goto('/gameplay/campaigns/create');
    await page.getByTestId('campaign-name-input').fill('Refit Battle Co.');
    await page.getByTestId('wizard-next-btn').click();
    await page.getByTestId('wizard-next-btn').click();
    await page.getByTestId('wizard-next-btn').click();
    await page.getByTestId('add-unit-light-mech').click();
    await page.getByTestId('add-pilot-btn').click();
    await page
      .getByLabel(/^Assign pilot to /)
      .first()
      .selectOption({ index: 1 });
    await page.getByTestId('wizard-next-btn').click();
    await page.getByTestId('wizard-submit-btn').click();
    await page.waitForURL(/\/gameplay\/campaigns\/(?!create)[^/]+$/);
    const campaignId = new URL(page.url()).pathname.split('/').pop()!;
    persistedCampaignIds.add(campaignId);
    const path = `/api/campaigns/${campaignId}`;
    const readOrder = async () => {
      const record = (await (await page.request.get(path)).json()) as {
        body: {
          refitOrders?: {
            status: string;
            targetDesign?: { unitRef: string };
          }[];
        };
      };
      return record.body.refitOrders?.[0];
    };

    await page.goto(`/gameplay/campaigns/${campaignId}/mech-bay`);
    await page.locator('[data-testid^="mech-bay-refit-"]').first().click();
    // The stock Locust is full: its laser makes room for an 11th heat sink.
    const laser = (action: string) =>
      page.getByRole('button', {
        name: new RegExp(`${action}.*Medium Laser`),
      });
    await laser('Show actions for').click();
    await laser('Remove').click();
    await laser('Confirm').click();
    await expect(page.getByTestId('campaign-refit-change-count')).toContainText(
      '1 change to this unit',
    );
    await expect(page.getByTestId('campaign-refit-save')).toBeEnabled();
    await page.getByTestId('structure-heat-sink-increment').click();
    await expect(page.getByTestId('campaign-refit-change-count')).toContainText(
      '2 changes to this unit',
    );
    // The engine holds six sinks, so this one waits for a place first.
    await expect(page.getByTestId('campaign-refit-unplaced')).toContainText(
      'Heat Sink',
    );
    await expect(page.getByTestId('campaign-refit-save')).toBeDisabled();
    await page.getByRole('tab', { name: /^Critical Slots/ }).click();
    await page
      .getByRole('region', { name: 'Equipment to place' })
      .getByRole('button', { name: 'Select Heat Sink' })
      .click();
    await page
      .getByRole('group', { name: 'Left Torso critical slots', exact: true })
      .getByRole('gridcell', { name: /empty/i })
      .first()
      .click();
    await expect(page.getByTestId('campaign-refit-unplaced')).toHaveCount(0);
    await expect(page.getByTestId('campaign-refit-class')).toContainText(
      'Refit',
    );
    await page.getByTestId('campaign-refit-save').click();
    await expect(page).toHaveURL(/\/mech-bay\?.*customizerResult=saved/);
    await waitForCampaignStores(page);
    await expect
      .poll(async () => (await readOrder())?.status)
      .toBe('in-progress');
    const designRef = (await readOrder())?.targetDesign?.unitRef;
    expect(designRef).toMatch(/^custom-/);
    const row = page.locator('[data-testid^="refit-order-"]');
    await expect(row).toContainText('Waiting For Parts');
    await expect(row).toContainText('Waiting for Heat Sink');

    // Seeded so one day is enough: the order is left one tech-hour of work, on
    // its second try, which needs no roll.
    await page.evaluate(() => {
      type Order = { estimatedHours: number; hoursCompleted: number };
      type Campaign = {
        getCampaign: () => { refitOrders: Order[] };
        updateCampaign: (updates: { refitOrders: Order[] }) => void;
      };
      const stores = (
        window as unknown as {
          __ZUSTAND_STORES__: { campaign: { getState: () => Campaign } };
        }
      ).__ZUSTAND_STORES__;
      const state = stores.campaign.getState();
      state.updateCampaign({
        refitOrders: state.getCampaign().refitOrders.map((order) => ({
          ...order,
          hoursCompleted: order.estimatedHours - 1,
          failedCheck: true,
        })),
      });
    });
    await deliverOrderedParts(page, campaignId);
    await page.getByTestId('advance-day-btn').click();
    await expect
      .poll(async () => (await readOrder())?.status)
      .toBe('completed');

    await page.reload();
    await page.getByTestId('generate-mission-btn').click();
    // The button comes with the generated battle, which a busy machine builds slowly.
    await page.getByTestId('launch-encounter-btn').click({ timeout: 30_000 });
    await page.getByTestId('auto-resolve-btn').click();
    await expect(page.getByTestId('game-completed')).toBeVisible({
      timeout: 60_000,
    });
    const fielded = await page.evaluate(() => {
      type Unit = { side: string; unitRef: string; heatSinks?: number };
      type Gameplay = {
        session: {
          events: { type: string; payload: { units?: Unit[] } }[];
        };
      };
      const stores = (
        window as unknown as {
          __ZUSTAND_STORES__: { gameplay: { getState: () => Gameplay } };
        }
      ).__ZUSTAND_STORES__;
      return stores.gameplay
        .getState()
        .session.events.find((event) => event.type === 'game_created')
        ?.payload.units?.filter((unit) => unit.side === 'player')
        .map(({ unitRef, heatSinks }) => ({ unitRef, heatSinks }));
    });
    expect(fielded).toEqual([{ unitRef: designRef, heatSinks: 11 }]);
  });
});
