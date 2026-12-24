/**
 * The campaign bays, played through the screen on a prepared campaign: an
 * injured pilot gets a doctor and heals, a repair ticket is worked off, salvage
 * is accepted and declined, a whole unit is salvaged, a refit is cancelled, and
 * the enemy's morale on a
 * contract changes at the start of a month. Each change is read again after a
 * reload.
 *
 * @tags @campaign
 */
import { expect, test, type Page } from '@playwright/test';

import { createTestCampaign, saveCampaignInContext } from './fixtures/campaign';
import {
  ATLAS_AS7_D_E2E_UNIT_ID as UNIT_ID,
  cloneCanonicalAtlasAs7DConfig,
} from './fixtures/campaignUnits';

type Stores = Record<
  'campaign' | 'campaignRoster',
  {
    getState: () => Record<string, any>;
    setState: (state: Record<string, unknown>) => void;
  }
>;
type StoreWindow = { __ZUSTAND_STORES__: Stores };

/** A new campaign, still unsaved, in a page that can be seeded. */
async function newCampaign(page: Page, name: string): Promise<string> {
  await page.goto('/gameplay/campaigns');
  return createTestCampaign(page, { name, cBills: 5_000_000 });
}

/** The page shows a change before the server has it, so wait for its save. */
async function saved(
  page: Page,
  id: string,
  change: () => Promise<unknown>,
): Promise<void> {
  const put = page.waitForResponse(
    (response) =>
      response.request().method() === 'PUT' &&
      response.url().includes(`/api/campaigns/${id}`) &&
      response.status() === 200,
  );
  await change();
  await put;
}

/** Press Advance Day on the campaign dashboard. */
async function advanceDay(page: Page, id: string): Promise<void> {
  await page.goto(`/gameplay/campaigns/${id}`);
  const date = page.getByTestId('day-advance-current-date');
  const before = (await date.getAttribute('datetime'))!;
  await saved(page, id, () => page.getByTestId('advance-day-btn').click());
  await expect(date).not.toHaveAttribute('datetime', before);
}

/** Open a campaign screen and load it a second time, from what was saved. */
async function openReloaded(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await page.reload();
}

/** Put one Atlas in the campaign's root force and on its roster. */
async function seedAtlas(page: Page, id: string): Promise<void> {
  await page.evaluate(
    ({ campaignId, unitId, config }) => {
      const stores = (window as unknown as StoreWindow).__ZUSTAND_STORES__;
      const state = stores.campaign.getState();
      const forces = state.getForcesStore().getState();
      forces.updateForce(state.getCampaign().rootForceId, {
        unitIds: [unitId],
      });
      state.updateCampaign({
        forces: new Map(
          forces
            .getAllForces()
            .map((force: { id: string }) => [force.id, force]),
        ),
        unitConfigurations: { [unitId]: config },
      });
      stores.campaignRoster.setState({
        campaignId,
        units: [
          {
            unitId,
            unitRef: 'atlas-as7-d',
            unitName: 'Atlas',
            chassisVariant: 'AS7-D',
            readiness: 'Ready',
          },
        ],
        pilots: [],
        missions: [],
        activeMissionId: null,
        missionCount: 0,
      });
    },
    {
      campaignId: id,
      unitId: UNIT_ID,
      config: cloneCanonicalAtlasAs7DConfig(),
    },
  );
}

test.beforeEach(() => {
  test.setTimeout(120_000);
});

test('an injured pilot gets a doctor and heals, and both survive a reload', async ({
  page,
}) => {
  const id = await newCampaign(page, 'Sick Bay');
  await page.evaluate((campaignId) => {
    const person = (
      pilotId: string,
      pilotName: string,
      primaryRole: string,
      health: Record<string, unknown>,
    ) => ({
      pilotId,
      pilotName,
      primaryRole,
      status: 'active',
      wounds: 0,
      recoveryTime: 0,
      xp: 0,
      campaignXpEarned: 0,
      campaignKills: 0,
      campaignMissions: 0,
      rankIndex: 0,
      hireDate: new Date('3025-01-01T00:00:00.000Z'),
      ...health,
    });
    (
      window as unknown as StoreWindow
    ).__ZUSTAND_STORES__.campaignRoster.setState({
      campaignId,
      units: [],
      pilots: [
        person('patient', 'Pat Hurt', 'Pilot', {
          status: 'wounded',
          wounds: 2,
          recoveryTime: 14,
        }),
        person('doctor-a', 'Ann First', 'Doctor', {}),
        person('doctor-b', 'Bea Second', 'Doctor', {}),
      ],
      missions: [],
      activeMissionId: null,
      missionCount: 0,
    });
  }, id);
  await saveCampaignInContext(page);

  const bay = `/gameplay/campaigns/${id}/medical-bay`;
  await page.goto(bay);
  const row = page.getByTestId('medical-bay-row-patient');
  const recovery = page.getByTestId('medical-bay-recovery-patient');
  const doctor = row.getByLabel('Doctor');
  await expect(recovery).toContainText('14 days to recover');
  await expect(row).toContainText('Treated by Ann First.');
  await saved(page, id, () => doctor.selectOption('doctor-b'));
  await expect(row).toContainText('Treated by Bea Second.');

  await page.reload();
  await expect(doctor).toHaveValue('doctor-b');
  await expect(row).toContainText('Treated by Bea Second.');

  await advanceDay(page, id);
  await openReloaded(page, bay);
  await expect(recovery).toContainText('13 days to recover');
  await expect(doctor).toHaveValue('doctor-b');
});

test('days of work clear a repair ticket and the damage with it', async ({
  page,
}) => {
  const id = await newCampaign(page, 'Repair Crew');
  await seedAtlas(page, id);
  await saveCampaignInContext(page);

  // The app reads the Atlas's full armour from its design when it loads.
  const mechBay = `/gameplay/campaigns/${id}/mech-bay`;
  await page.goto(mechBay);
  await page.waitForFunction(
    (unitId) =>
      Boolean(
        (
          window as unknown as Partial<StoreWindow>
        ).__ZUSTAND_STORES__?.campaign.getState().campaign?.unitMaxStates?.[
          unitId
        ],
      ),
    UNIT_ID,
  );
  await page.evaluate((unitId) => {
    const { campaign, updateCampaign } = (
      window as unknown as StoreWindow
    ).__ZUSTAND_STORES__.campaign.getState();
    const max = campaign.unitMaxStates[unitId];
    const [location, points] = Object.entries<number>(
      max.maxArmorPerLocation,
    )[0];
    updateCampaign({
      unitCombatStates: {
        [unitId]: {
          unitId,
          currentArmorPerLocation: {
            ...max.maxArmorPerLocation,
            [location]: points - 5,
          },
          currentStructurePerLocation: { ...max.maxStructurePerLocation },
          destroyedLocations: [],
          destroyedComponents: [],
          heatEnd: 0,
          ammoRemaining: { ...max.maxAmmoPerBin },
          combatReady: true,
          lastCombatOutcomeId: null,
          lastUpdated: null,
        },
      },
      // Twelve hours is a day and a half of the eight worked each day.
      repairQueue: [
        {
          ticketId: 'ticket-armor',
          unitId,
          kind: 'armor',
          location,
          pointsToRestore: 5,
          expectedHours: 12,
          partsRequired: [],
          source: 'combat',
          matchId: null,
          createdAt: campaign.currentDate.toISOString(),
          status: 'queued',
        },
      ],
    });
  }, UNIT_ID);
  await saveCampaignInContext(page);

  const unit = page.getByTestId(`mech-bay-row-${UNIT_ID}`);
  const tickets = page.getByTestId(`mech-bay-ticket-count-${UNIT_ID}`);
  await page.reload();
  await expect(unit.getByText('Damaged', { exact: true })).toBeVisible();
  await expect(tickets).toContainText('1 ticket');

  const repairBay = `/gameplay/campaigns/${id}/repair-bay`;
  const ticket = page.getByTestId('repair-ticket-ticket-armor');
  await page.goto(repairBay);
  await expect(ticket).toContainText('Queued');

  await advanceDay(page, id);
  await openReloaded(page, repairBay);
  await expect(ticket).toContainText('In Progress');

  await advanceDay(page, id);
  await openReloaded(page, repairBay);
  await expect(page.getByText('No Repair Tickets')).toBeVisible();
  await openReloaded(page, mechBay);
  // Whole again; it stays blocked because nobody is assigned to it.
  await expect(unit.getByText('blocked', { exact: true })).toBeVisible();
  await expect(unit.getByText('Damaged', { exact: true })).toHaveCount(0);
  await expect(tickets).toHaveCount(0);
});

test('accepted salvage reaches the stores and declined salvage does not', async ({
  page,
}) => {
  const id = await newCampaign(page, 'Salvage Yard');
  await page.evaluate(async () => {
    const part = (
      partId: string,
      designation: string,
      recoveredValue: number,
    ) => ({
      source: 'part',
      partId,
      unitId: 'enemy-unit',
      designation,
      destroyedFromBattle: 'match-bays',
      finalStatus: 'destroyed',
      damageLevel: 'intact',
      originalValue: recoveredValue,
      recoveredValue,
      recoveryPercentage: 1,
      repairCostEstimate: 0,
      disposition: 'mercenary',
      status: 'pending',
    });
    const candidates = [
      part('laser', 'Medium Laser', 40_000),
      part('cannon', 'Autocannon/20', 300_000),
    ];
    const award = (side: string, held: typeof candidates) => ({
      side,
      candidates: held,
      totalValue: held.reduce((sum, one) => sum + one.recoveredValue, 0),
      estimatedRepairCost: 0,
    });
    await (window as unknown as StoreWindow).__ZUSTAND_STORES__.campaign
      .getState()
      .updateCampaign({
        salvageAllocations: {
          'match-bays': {
            pool: {
              battleId: 'match-bays',
              contractId: null,
              candidates,
              totalEstimatedValue: 340_000,
              hostileTerritory: false,
            },
            employerAward: award('employer', []),
            mercenaryAward: award('mercenary', candidates),
            splitMethod: 'contract',
            processed: true,
          },
        },
      });
  });
  await saveCampaignInContext(page);

  await page.goto(`/gameplay/campaigns/${id}/salvage`);
  const total = page.getByTestId('salvage-value-total');
  await expect(total).toContainText('(0 of 2)');
  await saved(page, id, () => page.getByTestId('salvage-accept-laser').click());
  await saved(page, id, () =>
    page.getByTestId('salvage-decline-cannon').click(),
  );

  await page.reload();
  await expect(total).toContainText('(1 of 2)');
  await expect(total).toContainText('40,000 C-bills');
  await expect(page.getByTestId('salvage-row-laser')).toContainText('accepted');
  await expect(page.getByTestId('salvage-accept-laser')).toBeDisabled();
  await expect(page.getByTestId('salvage-row-cannon')).toContainText(
    'declined',
  );
  await expect(page.getByTestId('salvage-decline-cannon')).toBeDisabled();

  await openReloaded(page, `/gameplay/campaigns/${id}/acquisitions`);
  const stored = page.locator('[data-testid^="stored-part-"]');
  await expect(stored.filter({ hasText: 'Medium Laser' })).toBeVisible();
  await expect(stored.filter({ hasText: 'Autocannon/20' })).toHaveCount(0);
});

test('an accepted whole unit joins the roster with its battle damage', async ({
  page,
}) => {
  const id = await newCampaign(page, 'Prize Crew');
  await page.evaluate(async () => {
    const locust = {
      source: 'unit',
      unitId: 'enemy-locust',
      designation: 'Locust LCT-1V',
      destroyedFromBattle: 'match-prize',
      finalStatus: 'damaged',
      damageLevel: 'light',
      originalValue: 1_500_000,
      recoveredValue: 1_125_000,
      recoveryPercentage: 0.75,
      repairCostEstimate: 375_000,
      disposition: 'mercenary',
      status: 'pending',
      recovery: {
        unitRef: 'locust-lct-1v',
        unitSource: 'canonical',
        combatState: {
          unitId: 'enemy-locust',
          currentArmorPerLocation: { left_arm: 1 },
          currentStructurePerLocation: { left_arm: 3, center_torso: 6 },
          destroyedLocations: [],
          destroyedComponents: [],
          heatEnd: 0,
          ammoRemaining: {},
          combatReady: true,
          lastCombatOutcomeId: 'match-prize',
          lastUpdated: '3025-01-01T00:00:00.000Z',
        },
      },
    };
    const award = (side: string, held: (typeof locust)[]) => ({
      side,
      candidates: held,
      totalValue: held.reduce((sum, one) => sum + one.recoveredValue, 0),
      estimatedRepairCost: 0,
    });
    await (window as unknown as StoreWindow).__ZUSTAND_STORES__.campaign
      .getState()
      .updateCampaign({
        salvageAllocations: {
          'match-prize': {
            pool: {
              battleId: 'match-prize',
              contractId: null,
              candidates: [locust],
              totalEstimatedValue: locust.recoveredValue,
              hostileTerritory: false,
            },
            employerAward: award('employer', []),
            mercenaryAward: award('mercenary', [locust]),
            splitMethod: 'contract',
            processed: true,
          },
        },
      });
  });
  await saveCampaignInContext(page);

  const mechBay = `/gameplay/campaigns/${id}/mech-bay`;
  const unit = page.getByTestId('mech-bay-row-enemy-locust');
  await page.goto(mechBay);
  await expect(page.getByTestId('bay-empty')).toBeVisible();

  await page.goto(`/gameplay/campaigns/${id}/salvage`);
  await saved(page, id, () =>
    page.getByTestId('salvage-accept-enemy-locust').click(),
  );
  await page.reload();
  await expect(page.getByTestId('salvage-row-enemy-locust')).toContainText(
    'accepted',
  );
  await expect(page.getByTestId('salvage-accept-enemy-locust')).toBeDisabled();

  await openReloaded(page, mechBay);
  await expect(unit).toContainText('Locust LCT-1V');
  await expect(unit.getByText('Damaged', { exact: true })).toBeVisible();
});

test('a cancelled refit order stays closed after a reload', async ({
  page,
}) => {
  const id = await newCampaign(page, 'Refit Shop');
  await seedAtlas(page, id);
  await page.evaluate(
    async ({ unitId, config }) => {
      await (window as unknown as StoreWindow).__ZUSTAND_STORES__.campaign
        .getState()
        .updateCampaign({
          refitOrders: [
            {
              id: 'refit-bays',
              unitId,
              targetConfiguration: config,
              refitClass: 'equipment-swap',
              estimatedCost: 0,
              estimatedHours: 24,
              hoursCompleted: 0,
              status: 'in-progress',
              createdAt: '3025-01-01T00:00:00.000Z',
            },
          ],
        });
    },
    { unitId: UNIT_ID, config: cloneCanonicalAtlasAs7DConfig() },
  );
  await saveCampaignInContext(page);

  await page.goto(`/gameplay/campaigns/${id}/mech-bay`);
  const order = page.getByTestId('refit-order-refit-bays');
  await expect(order).toContainText('Atlas');
  await expect(order).toContainText('In Progress');
  await expect(order).toContainText('0/24h');
  await saved(page, id, () =>
    order.getByRole('button', { name: 'Cancel Refit' }).click(),
  );
  await expect(page.getByText('Refit cancellation saved.')).toBeVisible();

  await page.reload();
  await expect(page.getByText('No open refit orders.')).toBeVisible();
  await expect(order).toHaveCount(0);
});

test("a new month changes the enemy's morale on a contract", async ({
  page,
}) => {
  const id = await newCampaign(page, 'Front Line');
  // Seed a running contract, find a campaign seed whose 1 February roll moves
  // the enemy's morale, then put the day back so the screen can play it.
  const level = await page.evaluate(async () => {
    const store = (window as unknown as StoreWindow).__ZUSTAND_STORES__
      .campaign;
    const { balance } = store.getState().campaign.finances;
    const zero = balance.subtract(balance);
    const contract = {
      id: 'contract-morale',
      name: 'Morale Contract',
      type: 'contract',
      status: 'Active',
      systemId: 'terra',
      scenarioIds: [],
      employerId: 'lyran-commonwealth',
      targetId: 'pirates',
      salvageRights: 'Integrated',
      salvagePercent: 50,
      commandRights: 'House',
      startDate: '3025-01-01',
      endDate: '3025-12-31',
      createdAt: '3025-01-01T00:00:00.000Z',
      updatedAt: '3025-01-01T00:00:00.000Z',
      lifecycleRulesVersion: 2,
      lifecycle: {
        termDays: 364,
        results: [],
        installments: { paidThrough: 0, creditedCents: 0 },
      },
      paymentTerms: {
        basePayment: zero,
        successPayment: zero,
        partialPayment: zero,
        failurePayment: zero,
        transportPayment: zero,
        supportPayment: zero,
        salvagePercent: 50,
      },
    };
    const sign = async (rngSeed: number) => {
      store.getState().getMissionsStore().getState().addMission(contract);
      await store.getState().updateCampaign({
        rngSeed,
        currentDate: new Date('3025-02-01T00:00:00.000Z'),
        missions: new Map([[contract.id, contract]]),
      });
    };
    for (let seed = 1; seed < 40; seed++) {
      await sign(seed);
      await store.getState().advanceDay();
      const after = store.getState().campaign.missions.get(contract.id);
      if (after.moraleLevel) {
        await sign(seed);
        return String(after.moraleLevel);
      }
    }
    throw new Error('No seed moved the morale.');
  });
  await saveCampaignInContext(page);
  const changed = level[0].toUpperCase() + level.slice(1).toLowerCase();
  expect(changed).not.toBe('Stalemate');

  const missions = `/gameplay/campaigns/${id}/missions`;
  const morale = page
    .locator('dt', { hasText: 'Enemy Morale' })
    .locator('xpath=following-sibling::dd');
  await page.goto(missions);
  await expect(morale).toHaveText('Stalemate');

  await advanceDay(page, id);
  await openReloaded(page, missions);
  await expect(morale).toHaveText(changed);
});

test('a lost unit waits for the choice, and the money takes the wreck', async ({
  page,
}) => {
  const id = await newCampaign(page, 'Money or Wreck');
  await seedAtlas(page, id);
  await page.evaluate((unitId) => {
    const { updateCampaign } = (
      window as unknown as StoreWindow
    ).__ZUSTAND_STORES__.campaign.getState();
    updateCampaign({
      unitCombatStates: {
        [unitId]: {
          unitId,
          currentArmorPerLocation: { center_torso: 0 },
          currentStructurePerLocation: { center_torso: 0 },
          destroyedLocations: ['center_torso'],
          destroyedComponents: [],
          heatEnd: 0,
          ammoRemaining: {},
          combatReady: false,
          lastCombatOutcomeId: 'match-1',
          lastUpdated: null,
        },
      },
      battleLossOffers: [
        {
          matchId: 'match-1',
          contractId: 'contract-1',
          unitId,
          unitName: 'Atlas AS7-D',
          amount: 3_850_000,
        },
      ],
    });
  }, UNIT_ID);
  await saveCampaignInContext(page);

  // Nobody has to choose today.
  await advanceDay(page, id);
  await page.reload();
  const offers = page.getByTestId('battle-loss-offers');
  await expect(offers).toContainText('Atlas AS7-D: 3,850,000 C-bills');

  await page.goto(`/gameplay/campaigns/${id}/unit-market`);
  await page.getByTestId(`price-unit-${UNIT_ID}`).click();
  await expect(
    page.getByText(/Choose first on the campaign page/),
  ).toBeVisible();

  await page.goto(`/gameplay/campaigns/${id}`);
  await saved(page, id, () =>
    offers.getByRole('button', { name: /^Take the Money/ }).click(),
  );
  // The page writes its log line after the save has answered.
  await expect(offers).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('day-advance-current-date')).toBeVisible();
  await expect(offers).toHaveCount(0);
  await openReloaded(page, `/gameplay/campaigns/${id}/unit-market`);
  await expect(page.getByTestId(`owned-unit-${UNIT_ID}`)).toHaveCount(0);
  await openReloaded(page, `/gameplay/campaigns/${id}/log`);
  await expect(page.getByText(/for the wreck of Atlas AS7-D/)).toBeVisible();
});
