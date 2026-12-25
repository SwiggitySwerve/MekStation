/**
 * Strict Campaign Economy Browser Proof
 *
 * This spec seeds deterministic post-battle campaign economy state through the
 * E2E-exposed stores, then verifies the real browser routes render and mutate
 * repair, salvage, finances, and day-advance state. It complements the
 * headless long-campaign stability lane by proving the player-facing campaign
 * economy pages can see and act on the same state.
 *
 * @tags @campaign @economy @strict
 */

import { expect, test, type Page } from '@playwright/test';

import { saveCampaignInContext } from './fixtures/campaign';
import { withBrowserDiagnostics } from './helpers';

interface SeededCampaign {
  campaignId: string;
  currentDate: string;
}

interface CampaignEconomySnapshot {
  acceptedSalvageValue: number;
  balance: number;
  currentDate: string;
  ledgerDescriptions: string[];
  loanCount: number;
  repairPriorities: Array<[string, number | null]>;
  salvageStatuses: Array<[string, string]>;
}

async function waitForCampaignStoresReady(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const win = window as unknown as {
        __ZUSTAND_STORES__?: { campaign?: unknown; campaignRoster?: unknown };
      };
      return Boolean(
        win.__ZUSTAND_STORES__?.campaign &&
        win.__ZUSTAND_STORES__?.campaignRoster,
      );
    },
    undefined,
    { timeout: 15_000 },
  );
}

async function waitForLoadedCampaign(
  page: Page,
  campaignId: string,
): Promise<void> {
  await waitForCampaignStoresReady(page);
  await page.waitForFunction(
    (id) => {
      type StoreApi = { getState: () => Record<string, any> };
      type ExposedStore = StoreApi | (() => StoreApi);
      const resolveStore = (store: ExposedStore): StoreApi =>
        typeof (store as StoreApi).getState === 'function'
          ? (store as StoreApi)
          : (store as () => StoreApi)();
      const stores = (
        window as unknown as {
          __ZUSTAND_STORES__?: { campaign?: ExposedStore };
        }
      ).__ZUSTAND_STORES__;
      const campaign = stores?.campaign
        ? resolveStore(stores.campaign).getState().getCampaign()
        : null;
      return campaign?.id === id;
    },
    campaignId,
    { timeout: 15_000 },
  );
}

async function readCampaignEconomySnapshot(
  page: Page,
): Promise<CampaignEconomySnapshot> {
  await waitForCampaignStoresReady(page);
  return page.evaluate(() => {
    type StoreApi = { getState: () => Record<string, any> };
    type ExposedStore = StoreApi | (() => StoreApi);
    const resolveStore = (store: ExposedStore): StoreApi =>
      typeof (store as StoreApi).getState === 'function'
        ? (store as StoreApi)
        : (store as () => StoreApi)();
    const stores = (
      window as unknown as {
        __ZUSTAND_STORES__?: { campaign?: ExposedStore };
      }
    ).__ZUSTAND_STORES__;
    if (!stores?.campaign) {
      throw new Error('Campaign E2E store is not exposed');
    }
    const campaign = resolveStore(stores.campaign).getState().getCampaign();
    if (!campaign) {
      throw new Error('Campaign is not loaded');
    }
    const salvageCandidates = Object.values(
      campaign.salvageAllocations ?? {},
    ).flatMap((allocation: any) => allocation.mercenaryAward?.candidates ?? []);
    const normalizeSalvageStatus = (status: string): string =>
      status === 'awarded' ? 'accepted' : status;
    return {
      acceptedSalvageValue: salvageCandidates
        .filter(
          (item: { status: string }) =>
            normalizeSalvageStatus(item.status) === 'accepted',
        )
        .reduce(
          (sum: number, item: { recoveredValue: number }) =>
            sum + item.recoveredValue,
          0,
        ),
      balance: campaign.finances.balance.amount,
      currentDate: campaign.currentDate.toISOString().slice(0, 10),
      ledgerDescriptions: campaign.finances.transactions.map(
        (transaction: { description: string }) => transaction.description,
      ),
      loanCount: (campaign.loans ?? []).length,
      repairPriorities: (campaign.repairQueue ?? []).map(
        (ticket: { ticketId: string; priority?: number }) => [
          ticket.ticketId,
          ticket.priority ?? null,
        ],
      ),
      salvageStatuses: salvageCandidates.map(
        (item: { partId?: string; status: string; unitId: string }) => [
          item.partId ?? item.unitId,
          normalizeSalvageStatus(item.status),
        ],
      ),
    };
  });
}

async function seedPostBattleCampaign(page: Page): Promise<SeededCampaign> {
  await waitForCampaignStoresReady(page);

  const seeded = await page.evaluate(async () => {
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
          campaignRoster?: StoreApi;
        };
      }
    ).__ZUSTAND_STORES__;

    if (!stores?.campaign || !stores.campaignRoster) {
      throw new Error('Campaign E2E stores are not exposed');
    }

    const campaignStore = resolveStore(stores.campaign);
    const campaignState = campaignStore.getState();
    const campaignId = campaignState.createCampaign(
      'E2E Campaign Economy Co.',
      'mercenary',
      { startingFunds: 2_500_000 },
    );
    const baseCampaign = campaignState.getCampaign();
    if (!baseCampaign) {
      throw new Error('Campaign was not created');
    }

    const currentDate = '3025-01-01T00:00:00.000Z';
    const repairTickets = [
      {
        ticketId: 'ticket-armor-ct',
        unitId: 'unit-atlas',
        kind: 'armor',
        location: 'CT',
        expectedHours: 6,
        partsRequired: [],
        source: 'combat',
        matchId: 'match-economy-1',
        createdAt: currentDate,
        status: 'queued',
      },
      {
        ticketId: 'ticket-structure-lt',
        unitId: 'unit-atlas',
        kind: 'structure',
        location: 'LT',
        expectedHours: 12,
        partsRequired: [{ partId: 'structure-lt', quantity: 1, matched: true }],
        source: 'combat',
        matchId: 'match-economy-1',
        createdAt: currentDate,
        status: 'queued',
      },
    ];
    const repairBay = [
      {
        ticketId: 'ticket-armor-ct',
        unitId: 'unit-atlas',
        kind: 'armor',
        location: 'CT',
        expectedHours: 6,
        partsReady: true,
        status: 'queued',
      },
      {
        ticketId: 'ticket-structure-lt',
        unitId: 'unit-atlas',
        kind: 'structure',
        location: 'LT',
        expectedHours: 12,
        partsReady: true,
        status: 'queued',
      },
    ];
    // Feed recorded battle facts through the production day/salvage pipeline.
    // Never pre-enroll the enemy or construct a recovery payload in this spec.
    stores.campaignRoster.getState().initRoster(campaignId);
    const zero = baseCampaign.finances.balance.subtract(
      baseCampaign.finances.balance,
    );
    const contract = {
      id: 'contract-economy-1',
      name: 'E2E Salvage Contract',
      type: 'contract',
      status: 'Active',
      systemId: 'e2e-ridge',
      scenarioIds: [],
      employerId: 'lyran-commonwealth',
      targetId: 'pirates',
      salvageRights: 'Integrated',
      salvagePercent: 100,
      commandRights: 'House',
      createdAt: currentDate,
      updatedAt: currentDate,
      paymentTerms: {
        basePayment: zero,
        successPayment: zero,
        partialPayment: zero,
        failurePayment: zero,
        transportPayment: zero,
        supportPayment: zero,
        salvagePercent: 100,
      },
    };
    campaignState.getMissionsStore().getState().addMission(contract);
    campaignState.updateCampaign({
      currentDate: new Date(currentDate),
      missions: new Map([[contract.id, contract]]),
    });
    campaignState.enqueueOutcome({
      version: 1,
      matchId: 'match-economy-1',
      contractId: contract.id,
      scenarioId: null,
      endReason: 'withdrawal',
      capturedAt: currentDate,
      report: {
        version: 1,
        matchId: 'match-economy-1',
        winner: 'player',
        reason: 'concede',
        turnCount: 5,
        units: [],
        mvpUnitId: null,
        log: [],
      },
      unitDeltas: [
        {
          unitId: 'enemy-atlas',
          unitRef: 'atlas-as7-d',
          side: 'opponent',
          destroyed: false,
          finalStatus: 'crippled',
          armorRemaining: { CT: 3, LT: 0 },
          internalsRemaining: { CT: 7, LT: 0 },
          destroyedLocations: ['LT'],
          destroyedComponents: ['Medium Laser'],
          heatEnd: 8,
          ammoRemaining: { ac20: 2 },
          pilotState: {
            conscious: true,
            wounds: 0,
            killed: false,
            finalStatus: 'active',
          },
        },
      ],
    });
    await campaignState.advanceDay();
    const produced = campaignState.getCampaign();
    const salvageCandidate =
      produced.salvageAllocations?.['match-economy-1']?.mercenaryAward
        .candidates[0];
    if (!salvageCandidate?.recovery)
      throw new Error(
        'Production salvage pipeline did not preserve recovery facts',
      );
    const activityLog = [
      {
        id: 'activity-battle-economy-1',
        timestamp: currentDate,
        campaignDay: 1,
        category: 'battle',
        message: 'Victory at E2E Ridge produced salvage and repair work.',
      },
      {
        id: 'activity-finances-economy-1',
        timestamp: currentDate,
        campaignDay: 1,
        category: 'finances',
        message: 'Contract advance recorded before post-battle processing.',
      },
    ];

    stores.campaignRoster.setState?.({
      campaignId,
      units: [
        {
          unitId: 'unit-atlas',
          unitRef: 'atlas-as7-d',
          unitName: 'Atlas AS7-D',
          chassis: 'Atlas',
          model: 'AS7-D',
          pilotId: 'pilot-atlas',
          readiness: 'Damaged',
        },
      ],
      pilots: [
        {
          pilotId: 'pilot-atlas',
          pilotName: 'Morgan Kell',
          status: 'active',
          wounds: 0,
          recoveryTime: 0,
          xp: 0,
          campaignXpEarned: 0,
          campaignKills: 1,
          campaignMissions: 1,
          primaryRole: 'Pilot',
          rankIndex: 0,
          hireDate: new Date(currentDate),
          assignedUnitId: 'unit-atlas',
        },
      ],
      missions: [
        {
          id: 'mission-economy-1',
          missionNumber: 1,
          name: 'E2E Contract Battle',
          result: 'victory',
          encounterId: 'encounter-economy-1',
          campaignId,
          deployedUnitIds: ['unit-atlas'],
          completedAt: currentDate,
          turnsPlayed: 5,
        },
      ],
      activeMissionId: null,
      missionCount: 1,
    });

    campaignState.updateCampaign({
      currentDate: new Date(currentDate),
      finances: baseCampaign.finances,
      activeContract: {
        id: 'contract-economy-1',
        name: 'E2E Garrison Contract',
        employerFactionId: 'lyran-commonwealth',
        deadlineDay: 18,
        objectivesCompleted: 1,
        objectivesTotal: 3,
      },
      repairQueue: repairTickets,
      repairBay: { tickets: repairTickets },
      salvageAllocations: produced.salvageAllocations,
      salvageReports: produced.salvageReports,
      campaignInventory: {
        campaignId,
        generatedAt: currentDate,
        repairBay,
        salvageBay: [
          {
            partId: salvageCandidate.unitId,
            sourceUnitId: salvageCandidate.unitId,
            designation: salvageCandidate.designation,
            recoveredValue: salvageCandidate.recoveredValue,
            disposition: salvageCandidate.disposition,
            status: 'accepted',
          },
        ],
        medicalBay: [],
        summary: {
          repairTicketCount: 2,
          totalRepairHours: 18,
          salvageValueTotal: salvageCandidate.recoveredValue,
          pilotsInMedical: 0,
        },
      },
    });

    campaignStore.setState?.({ activityLog });

    return { campaignId, currentDate };
  });

  await saveCampaignInContext(page);
  return seeded;
}

test.describe('Campaign economy browser proof', () => {
  test(
    'routes post-battle state through dashboard, repair, salvage, finances, and day advance',
    { tag: ['@campaign', '@economy', '@strict'] },
    async ({ page }, testInfo) =>
      withBrowserDiagnostics(page, testInfo, async () => {
        await page.goto('/gameplay/campaigns');
        const seeded = await seedPostBattleCampaign(page);

        await page.goto(`/gameplay/campaigns/${seeded.campaignId}`);
        await waitForLoadedCampaign(page, seeded.campaignId);
        await expect(page.getByTestId('dashboard-card-finances')).toBeVisible();
        await expect(page.getByTestId('advance-day-btn')).toBeVisible();
        await expect(page.getByTestId('finances-balance')).toContainText(
          '2,500,000 C-bills',
        );
        const dateBefore = await page
          .getByTestId('day-advance-current-date')
          .getAttribute('datetime');
        expect(dateBefore).toBe('3025-01-01');

        await page.goto(`/gameplay/campaigns/${seeded.campaignId}/repair-bay`);
        await waitForLoadedCampaign(page, seeded.campaignId);
        await expect(page.getByTestId('repair-bay-queue')).toBeVisible();
        await expect(
          page.getByTestId('repair-ticket-ticket-armor-ct'),
        ).toContainText('6h');
        await page.getByTestId('repair-ticket-down-ticket-armor-ct').click();
        const repairPriorities = await page.evaluate(() => {
          type StoreApi = { getState: () => Record<string, any> };
          type ExposedStore = StoreApi | (() => StoreApi);
          const resolveStore = (store: ExposedStore): StoreApi =>
            typeof (store as StoreApi).getState === 'function'
              ? (store as StoreApi)
              : (store as () => StoreApi)();
          const stores = (
            window as unknown as {
              __ZUSTAND_STORES__?: { campaign?: ExposedStore };
            }
          ).__ZUSTAND_STORES__;
          if (!stores?.campaign) {
            throw new Error('Campaign E2E store is not exposed');
          }
          const campaign = resolveStore(stores.campaign)
            .getState()
            .getCampaign();
          return (campaign?.repairQueue ?? []).map(
            (ticket: { ticketId: string; priority?: number }) => [
              ticket.ticketId,
              ticket.priority ?? null,
            ],
          );
        });
        expect(repairPriorities).toEqual([
          ['ticket-armor-ct', 1],
          ['ticket-structure-lt', 0],
        ]);
        const repairSnapshot = await readCampaignEconomySnapshot(page);
        expect(repairSnapshot.repairPriorities).toEqual(repairPriorities);

        // Confirm a server save before reload; browser-cache state alone
        // does not prove the mutation reached the canonical record.
        await saveCampaignInContext(page);
        await page.reload({ waitUntil: 'networkidle' });
        await waitForLoadedCampaign(page, seeded.campaignId);
        await expect(page.getByTestId('repair-bay-queue')).toBeVisible();
        await expect(readCampaignEconomySnapshot(page)).resolves.toMatchObject({
          repairPriorities,
        });

        await page.goto(`/gameplay/campaigns/${seeded.campaignId}/salvage`);
        await waitForLoadedCampaign(page, seeded.campaignId);
        await expect(page.getByTestId('salvage-panel')).toBeVisible();
        await expect(page.getByTestId('salvage-row-enemy-atlas')).toContainText(
          'Atlas AS7-D',
        );
        // The allocator awards candidates before the player enrolls them.
        // Decline then accept exercises the real enrollment decision.
        await page.getByTestId('salvage-decline-enemy-atlas').click();
        await expect(page.getByTestId('salvage-value-total')).toContainText(
          '0 C-bills',
        );
        await page.getByTestId('salvage-accept-enemy-atlas').click();
        await expect(page.getByTestId('salvage-value-total')).toContainText(
          '2,406,500 C-bills',
        );
        const salvageSnapshot = await readCampaignEconomySnapshot(page);
        expect(salvageSnapshot).toMatchObject({
          acceptedSalvageValue: 2_406_500,
          salvageStatuses: [['enemy-atlas', 'accepted']],
        });
        await expect
          .poll(() =>
            page.evaluate(() => {
              const stores = (
                window as unknown as {
                  __ZUSTAND_STORES__: {
                    campaignRoster: {
                      getState: () => {
                        units: Array<{
                          unitId: string;
                          unitRef?: string;
                          pilotId?: string;
                        }>;
                      };
                    };
                  };
                }
              ).__ZUSTAND_STORES__;
              return stores.campaignRoster.getState().units.map((unit) => ({
                unitId: unit.unitId,
                unitRef: unit.unitRef,
                pilotId: unit.pilotId ?? null,
              }));
            }),
          )
          .toEqual([
            {
              unitId: 'unit-atlas',
              unitRef: 'atlas-as7-d',
              pilotId: 'pilot-atlas',
            },
            { unitId: 'enemy-atlas', unitRef: 'atlas-as7-d', pilotId: null },
          ]);

        await saveCampaignInContext(page);
        await page.reload({ waitUntil: 'networkidle' });
        await waitForLoadedCampaign(page, seeded.campaignId);
        await expect(page.getByTestId('salvage-panel')).toBeVisible();
        await expect(page.getByTestId('salvage-value-total')).toContainText(
          '2,406,500 C-bills',
        );
        await expect(readCampaignEconomySnapshot(page)).resolves.toMatchObject({
          acceptedSalvageValue: 2_406_500,
          salvageStatuses: [['enemy-atlas', 'accepted']],
        });

        await page.goto(`/gameplay/campaigns/${seeded.campaignId}/finances`);
        await waitForLoadedCampaign(page, seeded.campaignId);
        await expect(page.getByTestId('finances-panel')).toBeVisible();
        await expect(page.getByTestId('finances-balance')).toContainText(
          '2,500,000 C-bills',
        );
        await page.getByTestId('loan-submit').click();
        await expect(page.getByTestId('finances-balance')).toContainText(
          '3,500,000 C-bills',
        );
        await expect(page.getByTestId('finances-ledger')).toBeVisible();
        await expect(page.getByTestId('finances-loan-list')).toBeVisible();
        const financeSnapshot = await readCampaignEconomySnapshot(page);
        expect(financeSnapshot).toMatchObject({
          balance: 3_500_000,
          loanCount: 1,
        });
        expect(financeSnapshot.ledgerDescriptions).toContain(
          'Loan disbursement: 1,000,000 C-bills',
        );

        await saveCampaignInContext(page);
        await page.reload({ waitUntil: 'networkidle' });
        await waitForLoadedCampaign(page, seeded.campaignId);
        await expect(page.getByTestId('finances-panel')).toBeVisible();
        await expect(page.getByTestId('finances-balance')).toContainText(
          '3,500,000 C-bills',
        );
        await expect(page.getByTestId('finances-loan-list')).toBeVisible();
        const reloadedFinanceSnapshot = await readCampaignEconomySnapshot(page);
        expect(reloadedFinanceSnapshot).toMatchObject({
          balance: 3_500_000,
          loanCount: 1,
        });
        expect(reloadedFinanceSnapshot.ledgerDescriptions).toContain(
          'Loan disbursement: 1,000,000 C-bills',
        );

        await page.goto(`/gameplay/campaigns/${seeded.campaignId}`);
        await waitForLoadedCampaign(page, seeded.campaignId);
        await page.getByTestId('advance-day-btn').click();
        await expect(
          page.getByTestId('day-advance-current-date'),
        ).not.toHaveAttribute('datetime', '3025-01-01');
        await expect(
          page.getByTestId('day-advance-current-date'),
        ).toHaveAttribute('datetime', '3025-01-02');
        const advancedSnapshot = await readCampaignEconomySnapshot(page);
        expect(advancedSnapshot.currentDate).toBe('3025-01-02');
        expect(advancedSnapshot.balance).toBeLessThan(financeSnapshot.balance);

        await saveCampaignInContext(page);
        await page.reload({ waitUntil: 'networkidle' });
        await waitForLoadedCampaign(page, seeded.campaignId);
        await expect(
          page.getByTestId('day-advance-current-date'),
        ).toHaveAttribute('datetime', '3025-01-02');
        await expect(readCampaignEconomySnapshot(page)).resolves.toMatchObject({
          acceptedSalvageValue: 2_406_500,
          balance: advancedSnapshot.balance,
          currentDate: '3025-01-02',
          loanCount: 1,
          repairPriorities,
          salvageStatuses: [['enemy-atlas', 'accepted']],
        });
      }),
  );
});
