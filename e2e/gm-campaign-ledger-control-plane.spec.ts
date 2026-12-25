import { expect, test, type Page } from '@playwright/test';

import {
  createTestCampaign,
  deleteCampaign,
  saveCampaignInContext,
} from './fixtures/campaign';
import { clearLiveCampaignClientState } from './helpers/campaignClientState';
import { seedLedgerCharge } from './helpers/gmLedger';
import { assertNoMekStationLoading } from './helpers/wait';

test.setTimeout(120_000);

const GM_LEDGER_NAVIGATION_TIMEOUT_MS = 60_000;
const CAMPAIGN_AUTOSAVE_NEGATIVE_PROOF_MS = 2_500;
const GUEST_CLIENT_STALE_CAMPAIGN_NAME = '__guest-client-stale__';

// Pick the correction type, write the reason (and the days for a time advance),
// then fire the single preview control, as a GM does.
async function generateCorrection(
  page: Page,
  correctionType: string,
): Promise<void> {
  await page
    .getByTestId('gm-ledger-correction-type')
    .selectOption(correctionType);
  if (correctionType === 'time') {
    await page.getByTestId('gm-ledger-days').fill('2');
  }
  await page.getByTestId('gm-ledger-reason').fill('Table ruling');
  await page.getByTestId('gm-ledger-preview-btn').click();
}

test.beforeEach(async ({ page }) => {
  page.setDefaultNavigationTimeout(GM_LEDGER_NAVIGATION_TIMEOUT_MS);
});

async function waitForCampaignStoreExposure(page: Page): Promise<void> {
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

type CampaignTimeState = {
  readonly currentDate: string | null;
  readonly timeCascadeEventCount: number;
};

type CampaignLedgerSnapshot = {
  readonly balance: number | null;
  readonly gmInterventionEventCount: number;
  readonly playerSummaries: readonly string[];
};

type CampaignServerLedgerSnapshot = CampaignLedgerSnapshot & {
  readonly coopSessionMode: string | null;
};

type CampaignBaseFixSnapshot = {
  readonly repairStatus?: string;
  readonly repairRemainingHours?: number;
  readonly salvageProcessed?: boolean;
  readonly unitCombatReady?: boolean;
  readonly unitLastUpdated?: string;
  readonly gmInterventionEventFamilies: readonly string[];
};

type SavedCampaignRecord = {
  readonly version: number;
};

async function deleteServerCampaign(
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

async function readClientLedgerSnapshot(
  page: Page,
): Promise<CampaignLedgerSnapshot> {
  return page.evaluate(() => {
    function readBalance(value: unknown): number | null {
      if (typeof value === 'number') return value;
      if (
        value &&
        typeof value === 'object' &&
        typeof (value as { amount?: unknown }).amount === 'number'
      ) {
        return (value as { amount: number }).amount;
      }
      return null;
    }

    const stores = (
      window as unknown as {
        __ZUSTAND_STORES__?: {
          campaign?: {
            getState: () => {
              getCampaign?: () => {
                finances?: { balance?: { amount?: unknown } };
                gmInterventionEvents?: readonly {
                  publicSummary?: unknown;
                }[];
              } | null;
            };
          };
        };
      }
    ).__ZUSTAND_STORES__;
    const campaign = stores?.campaign?.getState().getCampaign?.();
    const events = campaign?.gmInterventionEvents ?? [];

    return {
      balance: readBalance(campaign?.finances?.balance),
      gmInterventionEventCount: events.length,
      playerSummaries: events
        .map((event) => event.publicSummary)
        .filter((summary): summary is string => typeof summary === 'string'),
    };
  });
}

async function readServerLedgerSnapshot(
  page: Page,
  campaignId: string,
): Promise<CampaignServerLedgerSnapshot> {
  return page.evaluate(async (id) => {
    function readBalance(value: unknown): number | null {
      if (typeof value === 'number') return value;
      if (
        value &&
        typeof value === 'object' &&
        typeof (value as { amount?: unknown }).amount === 'number'
      ) {
        return (value as { amount: number }).amount;
      }
      return null;
    }

    const response = await fetch(`/api/campaigns/${encodeURIComponent(id)}`, {
      cache: 'no-store',
    });
    if (!response.ok) {
      throw new Error(`server responded ${response.status}`);
    }
    const record = (await response.json()) as {
      body?: {
        finances?: { balance?: { amount?: unknown } };
        coopSession?: { mode?: unknown };
        gmInterventionEvents?: readonly {
          publicSummary?: unknown;
        }[];
      };
    };
    const events = record.body?.gmInterventionEvents ?? [];

    return {
      balance: readBalance(record.body?.finances?.balance),
      coopSessionMode:
        typeof record.body?.coopSession?.mode === 'string'
          ? record.body.coopSession.mode
          : null,
      gmInterventionEventCount: events.length,
      playerSummaries: events
        .map((event) => event.publicSummary)
        .filter((summary): summary is string => typeof summary === 'string'),
    };
  }, campaignId);
}

async function saveCampaignThroughDashboard(
  page: Page,
  campaignId: string,
): Promise<SavedCampaignRecord> {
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

  const saved = (await saveResponse.json()) as {
    version?: unknown;
  };

  expect(typeof saved.version).toBe('number');
  await expect(page.getByTestId('campaign-last-saved')).not.toContainText(
    'Never saved',
  );

  return {
    version: saved.version as number,
  };
}

async function stampGuestCoopSession(page: Page): Promise<void> {
  await waitForCampaignStoreExposure(page);
  await page.evaluate((staleCampaignName) => {
    type CampaignStoreApi = {
      getState: () => {
        getCampaign: () => Record<string, unknown> | null;
        switchCampaign: (campaign: Record<string, unknown>) => void;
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
      throw new Error('Campaign store not exposed');
    }

    const exposed = stores.campaign;
    const store = 'getState' in exposed ? exposed : exposed();
    const state = store.getState();
    const campaign = state.getCampaign();
    if (!campaign) {
      throw new Error('Campaign not loaded');
    }
    state.switchCampaign({
      ...campaign,
      name: staleCampaignName,
      coopSession: {
        mode: 'guest',
        roomCode: 'GUESTGM',
        hostMatchId: 'match-gm-ledger-host',
      },
    });
  }, GUEST_CLIENT_STALE_CAMPAIGN_NAME);

  await page.waitForFunction(() => {
    const raw = localStorage.getItem('campaign-store');
    if (!raw) return false;
    const persisted = JSON.parse(raw) as {
      state?: { campaign?: { coopSession?: { mode?: unknown } } };
    };
    return persisted.state?.campaign?.coopSession?.mode === 'guest';
  });
}

async function readCampaignTimeState(page: Page): Promise<CampaignTimeState> {
  await waitForCampaignStoreExposure(page);
  return page.evaluate(() => {
    function toIsoDate(value: unknown): string | null {
      if (value instanceof Date) return value.toISOString();
      if (typeof value === 'string') {
        const parsed = new Date(value);
        return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
      }
      return null;
    }

    const stores = (
      window as unknown as {
        __ZUSTAND_STORES__?: {
          campaign?: {
            getState: () => {
              getCampaign?: () => {
                currentDate?: Date | string;
                timeCascadeEvents?: readonly unknown[];
              } | null;
            };
          };
        };
      }
    ).__ZUSTAND_STORES__;
    const campaign = stores?.campaign?.getState().getCampaign?.();
    return {
      currentDate: toIsoDate(campaign?.currentDate),
      timeCascadeEventCount: campaign?.timeCascadeEvents?.length ?? 0,
    };
  });
}

async function seedCampaignBaseFixState(page: Page): Promise<void> {
  await waitForCampaignStoreExposure(page);

  await page.evaluate(() => {
    type CampaignStoreApi = {
      getState: () => {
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
      throw new Error('Campaign store not exposed');
    }

    const exposed = stores.campaign;
    const store = 'getState' in exposed ? exposed : exposed();
    const candidate = {
      source: 'part',
      unitId: 'enemy-1',
      designation: 'Medium Laser',
      destroyedFromBattle: 'match-1',
      finalStatus: 'destroyed',
      damageLevel: 'moderate',
      originalValue: 40_000,
      recoveredValue: 20_000,
      recoveryPercentage: 0.5,
      repairCostEstimate: 2_000,
      partId: 'medium-laser',
      location: 'RA',
      disposition: 'mercenary',
      status: 'awarded',
    };

    store.getState().updateCampaign({
      updatedAt: '3025-02-01T00:00:00.000Z',
      repairQueue: [
        {
          ticketId: 'ticket-1',
          unitId: 'unit-1',
          kind: 'armor',
          location: 'CT',
          pointsToRestore: 8,
          expectedHours: 4,
          remainingHours: 4,
          partsRequired: [],
          source: 'combat',
          matchId: 'match-1',
          createdAt: '3025-02-01T00:00:00.000Z',
          status: 'queued',
        },
      ],
      salvageAllocations: {
        'match-1': {
          pool: {
            battleId: 'match-1',
            contractId: 'contract-1',
            candidates: [candidate],
            totalEstimatedValue: 20_000,
            hostileTerritory: false,
          },
          employerAward: {
            side: 'employer',
            candidates: [],
            totalValue: 0,
            estimatedRepairCost: 0,
          },
          mercenaryAward: {
            side: 'mercenary',
            candidates: [candidate],
            totalValue: 20_000,
            estimatedRepairCost: 2_000,
          },
          splitMethod: 'contract',
          processed: false,
        },
      },
      unitCombatStates: {
        'unit-1': {
          unitId: 'unit-1',
          currentArmorPerLocation: {
            CT: 20,
            RA: 8,
          },
          currentStructurePerLocation: {
            CT: 10,
            RA: 0,
          },
          destroyedLocations: ['RA'],
          destroyedComponents: [],
          heatEnd: 0,
          ammoRemaining: {},
          combatReady: false,
          lastCombatOutcomeId: 'match-1',
          lastUpdated: '3025-02-01T00:00:00.000Z',
        },
      },
    });
  });
}

async function readCampaignBaseFixSnapshot(
  page: Page,
): Promise<CampaignBaseFixSnapshot> {
  return page.evaluate(() => {
    const stores = (
      window as unknown as {
        __ZUSTAND_STORES__?: {
          campaign?: {
            getState: () => {
              getCampaign?: () => {
                repairQueue?: readonly {
                  status?: unknown;
                  remainingHours?: unknown;
                }[];
                salvageAllocations?: Record<string, { processed?: unknown }>;
                unitCombatStates?: Record<
                  string,
                  {
                    combatReady?: unknown;
                    lastUpdated?: unknown;
                  }
                >;
                gmInterventionEvents?: readonly {
                  family?: unknown;
                }[];
              } | null;
            };
          };
        };
      }
    ).__ZUSTAND_STORES__;
    const campaign = stores?.campaign?.getState().getCampaign?.();
    const repair = campaign?.repairQueue?.[0];
    const salvage = campaign?.salvageAllocations?.['match-1'];
    const unit = campaign?.unitCombatStates?.['unit-1'];

    return {
      repairStatus:
        typeof repair?.status === 'string' ? repair.status : undefined,
      repairRemainingHours:
        typeof repair?.remainingHours === 'number'
          ? repair.remainingHours
          : undefined,
      salvageProcessed:
        typeof salvage?.processed === 'boolean' ? salvage.processed : undefined,
      unitCombatReady:
        typeof unit?.combatReady === 'boolean' ? unit.combatReady : undefined,
      unitLastUpdated:
        typeof unit?.lastUpdated === 'string' ? unit.lastUpdated : undefined,
      gmInterventionEventFamilies: (campaign?.gmInterventionEvents ?? [])
        .map((event) => event.family)
        .filter((family): family is string => typeof family === 'string'),
    };
  });
}

/** A lost battle counts, the campaign is saved, and four more days pass. */
async function playALostBattle(page: Page, campaignId: string): Promise<void> {
  await page.evaluate(async (id) => {
    const created = await fetch('/api/pilots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'full',
        options: {
          identity: { name: 'Natasha Vale' },
          type: 'persistent',
          skills: { gunnery: 4, piloting: 5 },
        },
      }),
    });
    const { id: pilotId } = (await created.json()) as { id?: string };
    if (!pilotId) throw new Error(`No pilot: ${created.status}`);
    type Store = {
      getState: () => {
        updateCampaign: (updates: Record<string, unknown>) => void;
        enqueueOutcome: (outcome: Record<string, unknown>) => void;
      };
      setState: (state: Record<string, unknown>) => void;
    };
    const stores = (
      window as unknown as {
        __ZUSTAND_STORES__: { campaign: Store; campaignRoster: Store };
      }
    ).__ZUSTAND_STORES__;
    stores.campaignRoster.setState({
      campaignId: id,
      units: [
        {
          unitId: 'our-locust',
          unitRef: 'locust-lct-1v',
          unitSource: 'canonical',
          unitName: 'Locust LCT-1V',
          chassisVariant: 'LCT-1V',
          readiness: 'Ready',
          pilotId,
        },
      ],
      pilots: [
        {
          pilotId,
          pilotName: 'Natasha Vale',
          status: 'active',
          wounds: 0,
          recoveryTime: 0,
          xp: 0,
          campaignXpEarned: 0,
          campaignKills: 0,
          campaignMissions: 0,
          primaryRole: 'Pilot',
          rankIndex: 0,
          hireDate: new Date('3025-01-01T00:00:00.000Z'),
        },
      ],
    });
    const whole = { CT: 10, LT: 8 };
    stores.campaign.getState().updateCampaign({
      unitMaxStates: {
        'our-locust': {
          unitId: 'our-locust',
          maxArmorPerLocation: whole,
          maxStructurePerLocation: whole,
          maxAmmoPerBin: {},
        },
      },
    });
    const unit = (unitId: string, designation: string, side: string) => ({
      delta: {
        unitId,
        side,
        destroyed: side === 'player',
        finalStatus: side === 'player' ? 'destroyed' : 'damaged',
        armorRemaining: side === 'player' ? { CT: 0, LT: 0 } : whole,
        internalsRemaining: side === 'player' ? { CT: 0, LT: 0 } : whole,
        destroyedLocations: side === 'player' ? ['CT', 'LT'] : [],
        destroyedComponents: [],
        heatEnd: 0,
        ammoRemaining: {},
        ...(side === 'player' && { pilotRef: pilotId }),
        pilotState: {
          conscious: side !== 'player',
          wounds: side === 'player' ? 6 : 0,
          killed: side === 'player',
          finalStatus: side === 'player' ? 'kia' : 'active',
        },
      },
      report: {
        unitId,
        side,
        designation,
        damageDealt: 0,
        damageReceived: 0,
        kills: 0,
        heatProblems: 0,
        physicalAttacks: 0,
        xpPending: true,
      },
    });
    const units = [
      unit('our-locust', 'Locust LCT-1V', 'player'),
      unit('their-atlas', 'Atlas AS7-D', 'opponent'),
    ];
    stores.campaign.getState().enqueueOutcome({
      version: 1,
      matchId: 'e2e-corrected',
      contractId: null,
      scenarioId: null,
      endReason: 'destruction',
      report: {
        version: 1,
        matchId: 'e2e-corrected',
        winner: 'opponent',
        reason: 'destruction',
        turnCount: 5,
        units: units.map(({ report }) => report),
        mvpUnitId: null,
        log: [],
      },
      unitDeltas: units.map(({ delta }) => delta),
      unitManifest: { 'our-locust': { rosterUnitId: 'our-locust' } },
      capturedAt: new Date().toISOString(),
    });
  }, campaignId);
  await saveCampaignInContext(page);
  for (let day = 0; day < 5; day += 1) {
    await page.evaluate(async () => {
      await (
        window as unknown as {
          __ZUSTAND_STORES__: {
            campaign: { getState: () => { advanceDay: () => unknown } };
          };
        }
      ).__ZUSTAND_STORES__.campaign
        .getState()
        .advanceDay();
    });
    await saveCampaignInContext(page);
  }
}

test.describe('GM campaign ledger control plane @gm-ledger', () => {
  test('corrects a counted battle from the save before it, after saying what is lost', async ({
    page,
  }) => {
    await page.goto('/gameplay/campaigns', { waitUntil: 'domcontentloaded' });
    const campaignId = await createTestCampaign(page, {
      name: 'Corrected Battle Company',
      cBills: 5_000_000,
    });
    try {
      await playALostBattle(page, campaignId);
      await page.goto(`/gameplay/campaigns/${campaignId}/gm-ledger`, {
        waitUntil: 'domcontentloaded',
      });
      await assertNoMekStationLoading(page);
      const panel = page.getByTestId('battle-correction');
      await expect(panel).toContainText('Natasha Vale');
      await panel.getByLabel('Result').selectOption('draw');
      await panel.getByLabel('Locust LCT-1V: unit').selectOption('spared');
      await panel.getByLabel('Natasha Vale: hits').selectOption('1');
      await panel
        .getByTestId('battle-correction-reason')
        .fill('The Locust left the field a turn earlier.');
      await panel.getByTestId('battle-correction-ask').click();

      const loss = page.getByTestId('battle-correction-loss');
      await expect(loss).toContainText('Campaign Day');
      await page.getByTestId('battle-correction-confirm').click();
      await expect(loss).toBeHidden();

      const row = page.getByTestId('battle-correction-row');
      await expect(row).toContainText('pilots killed 1 → 0');
      await expect(row).toContainText('left the field a turn earlier');

      // The corrected result has counted, once, and stays after a reload.
      await saveCampaignInContext(page);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await assertNoMekStationLoading(page);
      await expect(row).toBeVisible();
      const body = await page.evaluate(async (id) => {
        const response = await fetch(`/api/campaigns/${id}`, {
          cache: 'no-store',
        });
        return ((await response.json()) as { body: Record<string, unknown> })
          .body as {
          processedBattleIds: string[];
          pendingBattleOutcomes: unknown[];
          rosterProjection: { pilots: { status: string }[] };
        };
      }, campaignId);
      expect(body.processedBattleIds).toEqual(['e2e-corrected']);
      expect(body.pendingBattleOutcomes).toEqual([]);
      expect(body.rosterProjection.pilots[0].status).not.toBe('kia');
    } finally {
      await deleteCampaign(page, campaignId);
    }
  });

  test('blocks every stale correction before save and keeps freshness out of saved history', async ({
    page,
  }) => {
    let campaignId = '';
    await page.goto('/gameplay/campaigns', { waitUntil: 'domcontentloaded' });
    campaignId = await createTestCampaign(page, {
      name: 'GM Stale Preview Proof',
      cBills: 1_000_000,
      persist: true,
    });
    try {
      await page.goto(`/gameplay/campaigns/${campaignId}/gm-ledger`, {
        waitUntil: 'domcontentloaded',
      });
      await assertNoMekStationLoading(page);
      await waitForCampaignStoreExposure(page);
      await seedCampaignBaseFixState(page);
      await seedLedgerCharge(page);
      for (const kind of [
        'funds',
        'repair',
        'salvage',
        'unit-reload',
        'time',
      ]) {
        await generateCorrection(page, kind);
        await expect(
          page.getByTestId('gm-ledger-preview-status'),
        ).toContainText('ready');
        await page.evaluate((correctionType) => {
          const stores = (
            window as unknown as {
              __ZUSTAND_STORES__: {
                campaign: {
                  getState: () => {
                    updateCampaign: (updates: { name: string }) => void;
                  };
                };
              };
            }
          ).__ZUSTAND_STORES__;
          stores.campaign.getState().updateCampaign({
            name: `GM Stale Preview Proof ${correctionType}`,
          });
        }, kind);
        await page.getByTestId('gm-ledger-approve-btn').click();
        await expect(
          page.getByTestId('gm-ledger-approval-status'),
        ).toContainText('Approval blocked.');
        await expect(
          page.getByTestId('gm-ledger-approval-reason'),
        ).toContainText('stale campaign version');
        await expect(page.getByTestId('gm-ledger-approve-btn')).toBeDisabled();
        expect(
          (await readClientLedgerSnapshot(page)).gmInterventionEventCount,
        ).toBe(0);
        expect((await readCampaignTimeState(page)).timeCascadeEventCount).toBe(
          0,
        );
      }
      await saveCampaignThroughDashboard(page, campaignId);
      expect(
        (await readServerLedgerSnapshot(page, campaignId))
          .gmInterventionEventCount,
      ).toBe(0);
      await page.goto(`/gameplay/campaigns/${campaignId}/gm-ledger`, {
        waitUntil: 'domcontentloaded',
      });
      await assertNoMekStationLoading(page);
      await generateCorrection(page, 'funds');
      await page.getByTestId('gm-ledger-approve-btn').click();
      await expect(page.getByTestId('gm-ledger-approval-status')).toContainText(
        'Approved and applied',
      );
      await saveCampaignThroughDashboard(page, campaignId);
      const saved = await page.request.get(
        `/api/campaigns/${encodeURIComponent(campaignId)}`,
      );
      expect(saved.ok()).toBe(true);
      expect(await saved.text()).not.toContain('"freshness"');
      expect(
        (await readServerLedgerSnapshot(page, campaignId))
          .gmInterventionEventCount,
      ).toBe(1);
    } finally {
      if (campaignId) await deleteCampaign(page, campaignId);
    }
  });

  test('previews, approves, and redacts a merchant reversal', async ({
    page,
  }) => {
    let campaignId = '';

    await page.goto('/gameplay/campaigns', { waitUntil: 'domcontentloaded' });
    campaignId = await createTestCampaign(page, {
      name: 'GM Ledger Browser Proof',
      cBills: 1_000_000,
      persist: true,
    });

    try {
      await page.goto(`/gameplay/campaigns/${campaignId}/gm-ledger`, {
        waitUntil: 'domcontentloaded',
      });
      await assertNoMekStationLoading(page);

      await expect(page.getByTestId('page-title')).toContainText('GM Ledger');
      await expect(page.getByTestId('gm-ledger-balance')).toContainText(
        '1,000,000 C-bills',
      );

      await seedLedgerCharge(page);
      await generateCorrection(page, 'funds');
      await expect(page.getByTestId('gm-ledger-preview-status')).toContainText(
        'ready',
      );
      await expect(
        page.getByTestId('gm-ledger-preview-net-effect'),
      ).toContainText(
        '1,000,000 C-bills -> 1,002,500 C-bills (+2,500 C-bills)',
      );

      await page.getByTestId('gm-ledger-approve-btn').click();

      await expect(page.getByTestId('gm-ledger-approval-status')).toContainText(
        'Approved and applied',
      );
      await expect(page.getByTestId('gm-ledger-balance')).toContainText(
        '1,002,500 C-bills',
      );
      await expect(page.getByTestId('gm-ledger-player-log')).toContainText(
        'Funds corrected by +2,500 C-bills.',
      );
      await expect(page.getByTestId('gm-ledger-player-log')).not.toContainText(
        /Table ruling|GM-only/i,
      );
      await expect(page.getByTestId('gm-ledger-private-log')).toContainText(
        'Table ruling',
      );

      await page.reload({ waitUntil: 'domcontentloaded' });
      await assertNoMekStationLoading(page);
      await expect(page.getByTestId('page-title')).toContainText('GM Ledger');
      await expect(page.getByTestId('gm-ledger-balance')).toContainText(
        '1,002,500 C-bills',
      );
      await expect(page.getByTestId('gm-ledger-player-log')).toContainText(
        'Funds corrected by +2,500 C-bills.',
      );
      await expect(page.getByTestId('gm-ledger-player-log')).not.toContainText(
        /Table ruling|GM-only/i,
      );
      await expect(page.getByTestId('gm-ledger-private-log')).toContainText(
        'Funds corrected by +2,500 C-bills.',
      );
      await expect(page.getByTestId('gm-ledger-private-log')).not.toContainText(
        /Table ruling|GM-only/i,
      );
    } finally {
      if (campaignId) {
        await deleteCampaign(page, campaignId);
      }
    }
  });

  test('guest direct route shows only player-safe ledger projection', async ({
    page,
  }) => {
    let campaignId = '';
    const campaignName = 'GM Ledger Guest Direct Proof';

    await page.goto('/gameplay/campaigns', { waitUntil: 'domcontentloaded' });
    campaignId = await createTestCampaign(page, {
      name: campaignName,
      cBills: 1_000_000,
      persist: true,
    });

    try {
      await page.goto(`/gameplay/campaigns/${campaignId}/gm-ledger`, {
        waitUntil: 'domcontentloaded',
      });
      await assertNoMekStationLoading(page);
      await seedLedgerCharge(page);
      await generateCorrection(page, 'funds');
      await page.getByTestId('gm-ledger-approve-btn').click();
      await expect(page.getByTestId('gm-ledger-approval-status')).toContainText(
        'Approved and applied',
      );
      await expect
        .poll(
          async () =>
            (await readServerLedgerSnapshot(page, campaignId)).playerSummaries,
          { timeout: 20_000 },
        )
        .toContain('Funds corrected by +2,500 C-bills.');

      await stampGuestCoopSession(page);
      // Keep the page alive beyond AUTO_SAVE_DEBOUNCE_MS (2 seconds) so a
      // mistakenly scheduled guest-state save cannot be cancelled by navigation.
      await page.waitForTimeout(CAMPAIGN_AUTOSAVE_NEGATIVE_PROOF_MS);
      expect(
        (await readServerLedgerSnapshot(page, campaignId)).coopSessionMode,
      ).toBeNull();
      const refreshedCampaignResponse = page.waitForResponse((response) => {
        const request = response.request();
        return (
          request.method() === 'GET' &&
          new URL(response.url()).pathname ===
            `/api/campaigns/${encodeURIComponent(campaignId)}` &&
          response.status() === 200
        );
      });
      await page.goto(`/gameplay/campaigns/${campaignId}/gm-ledger`, {
        waitUntil: 'domcontentloaded',
      });
      const refreshedRecord = (await (
        await refreshedCampaignResponse
      ).json()) as { body?: { name?: unknown } };
      expect(refreshedRecord.body?.name).toBe(campaignName);
      await page.waitForFunction((expectedName) => {
        type CampaignStoreApi = {
          getState: () => {
            getCampaign: () => {
              name?: unknown;
              coopSession?: { mode?: unknown };
            } | null;
          };
        };
        const exposed = (
          window as unknown as {
            __ZUSTAND_STORES__?: {
              campaign?: CampaignStoreApi | (() => CampaignStoreApi);
            };
          }
        ).__ZUSTAND_STORES__?.campaign;
        if (!exposed) return false;
        const store = 'getState' in exposed ? exposed : exposed();
        const campaign = store.getState().getCampaign();
        return (
          campaign?.name === expectedName &&
          campaign.coopSession?.mode === 'guest'
        );
      }, campaignName);
      await assertNoMekStationLoading(page);

      await expect(page.getByTestId('page-title')).toContainText('GM Ledger');
      await expect(page.getByTestId('coop-session-badge')).toContainText(
        'Co-op session: Guest',
      );
      await expect(
        page.getByTestId('gm-ledger-player-only-notice'),
      ).toContainText(
        'GM controls are available only to the campaign owner or co-op host',
      );
      await expect(page.getByTestId('gm-ledger-player-log')).toContainText(
        'Funds corrected by +2,500 C-bills.',
      );
      await expect(page.getByTestId('gm-ledger-player-log')).not.toContainText(
        /Table ruling|GM-only|default outcome/i,
      );
      await expect(page.getByTestId('gm-ledger-preview-btn')).toHaveCount(0);
      await expect(page.getByTestId('gm-ledger-approve-btn')).toHaveCount(0);
      await expect(page.getByTestId('gm-ledger-manual-btn')).toHaveCount(0);
      await expect(page.getByTestId('gm-ledger-private-log')).toHaveCount(0);
      await expect(
        page
          .getByRole('navigation', { name: 'Campaign sections' })
          .getByRole('link', { name: 'GM Ledger' }),
      ).toHaveCount(0);
    } finally {
      if (campaignId) {
        await deleteCampaign(page, campaignId);
      }
    }
  });

  test('saves and reloads a player-safe merchant reversal from the server campaign list', async ({
    page,
  }) => {
    let campaignId = '';
    const campaignName = `GM Ledger Server Persistence ${Date.now()}`;

    await page.goto('/gameplay/campaigns', { waitUntil: 'domcontentloaded' });
    campaignId = await createTestCampaign(page, {
      name: campaignName,
      cBills: 1_000_000,
      persist: true,
    });

    try {
      await page.goto(`/gameplay/campaigns/${campaignId}/gm-ledger`, {
        waitUntil: 'domcontentloaded',
      });
      await assertNoMekStationLoading(page);

      await seedLedgerCharge(page);
      await generateCorrection(page, 'funds');
      await page.getByTestId('gm-ledger-approve-btn').click();
      await expect(page.getByTestId('gm-ledger-approval-status')).toContainText(
        'Approved and applied',
      );

      await expect
        .poll(async () => readClientLedgerSnapshot(page))
        .toMatchObject({
          balance: 1_002_500,
          gmInterventionEventCount: 1,
          playerSummaries: ['Funds corrected by +2,500 C-bills.'],
        });

      const saved = await saveCampaignThroughDashboard(page, campaignId);
      expect(saved.version).toBeGreaterThan(0);
      await expect
        .poll(async () => readServerLedgerSnapshot(page, campaignId))
        .toMatchObject({
          balance: 1_002_500,
          gmInterventionEventCount: 1,
          playerSummaries: ['Funds corrected by +2,500 C-bills.'],
        });

      await clearLiveCampaignClientState(page);
      await page.goto('/gameplay/campaigns', { waitUntil: 'domcontentloaded' });

      const serverBackedCard = page.getByTestId(`campaign-card-${campaignId}`);
      await expect(serverBackedCard).toContainText(campaignName, {
        timeout: 20_000,
      });
      await serverBackedCard.click();
      await page.waitForURL(new RegExp(`/gameplay/campaigns/${campaignId}$`), {
        timeout: 20_000,
      });

      await page.goto(`/gameplay/campaigns/${campaignId}/gm-ledger`, {
        waitUntil: 'domcontentloaded',
      });
      await assertNoMekStationLoading(page);
      await expect(page.getByTestId('page-title')).toContainText('GM Ledger');
      await expect(page.getByTestId('gm-ledger-balance')).toContainText(
        '1,002,500 C-bills',
      );
      await expect(page.getByTestId('gm-ledger-player-log')).toContainText(
        'Funds corrected by +2,500 C-bills.',
      );
      await expect(page.getByTestId('gm-ledger-player-log')).not.toContainText(
        /Table ruling|GM-only/i,
      );
      await expect(page.getByTestId('gm-ledger-private-log')).toContainText(
        'Funds corrected by +2,500 C-bills.',
      );
      await expect(page.getByTestId('gm-ledger-private-log')).not.toContainText(
        /Table ruling|GM-only/i,
      );
      await expect
        .poll(async () => readClientLedgerSnapshot(page))
        .toMatchObject({
          balance: 1_002_500,
          gmInterventionEventCount: 1,
          playerSummaries: ['Funds corrected by +2,500 C-bills.'],
        });
    } finally {
      if (campaignId) {
        await deleteServerCampaign(page, campaignId).catch(() => undefined);
        await deleteCampaign(page, campaignId).catch(() => undefined);
      }
    }
  });

  test('previews and applies repair, salvage, and unit reload corrections', async ({
    page,
  }) => {
    let campaignId = '';

    await page.goto('/gameplay/campaigns', { waitUntil: 'domcontentloaded' });
    campaignId = await createTestCampaign(page, {
      name: 'GM Base Fix Browser Proof',
      cBills: 1_000_000,
      persist: true,
    });

    try {
      await page.goto(`/gameplay/campaigns/${campaignId}/gm-ledger`, {
        waitUntil: 'domcontentloaded',
      });
      await assertNoMekStationLoading(page);
      await seedCampaignBaseFixState(page);

      await generateCorrection(page, 'repair');
      await expect(page.getByTestId('gm-ledger-preview-status')).toContainText(
        'ready',
      );
      await expect(
        page.getByTestId('gm-ledger-preview-state-summary'),
      ).toContainText('Repair queued, 4h remaining');
      await expect(
        page.getByTestId('gm-ledger-preview-state-summary'),
      ).toContainText('Repair completed, 0h remaining');
      await page.getByTestId('gm-ledger-approve-btn').click();
      await expect
        .poll(async () => readCampaignBaseFixSnapshot(page))
        .toMatchObject({
          repairStatus: 'completed',
          repairRemainingHours: 0,
        });

      await generateCorrection(page, 'salvage');
      await expect(
        page.getByTestId('gm-ledger-preview-state-summary'),
      ).toContainText('Salvage not handled yet');
      await expect(
        page.getByTestId('gm-ledger-preview-state-summary'),
      ).toContainText('Salvage handled');
      await page.getByTestId('gm-ledger-approve-btn').click();
      await expect
        .poll(async () => readCampaignBaseFixSnapshot(page))
        .toMatchObject({
          salvageProcessed: true,
        });

      await generateCorrection(page, 'unit-reload');
      await expect(
        page.getByTestId('gm-ledger-preview-state-summary'),
      ).toContainText('Unit not ready');
      await expect(
        page.getByTestId('gm-ledger-preview-state-summary'),
      ).toContainText('Unit ready');
      await page.getByTestId('gm-ledger-approve-btn').click();
      await expect
        .poll(async () => readCampaignBaseFixSnapshot(page))
        .toMatchObject({
          unitCombatReady: true,
          unitLastUpdated: expect.any(String),
          gmInterventionEventFamilies: [
            // Repair emits two effects: GmCampaignInterventionImplementer.test.ts:594.
            'repair-ticket',
            'base-unit-state',
            'salvage-allocation',
            'base-unit-state',
          ],
        });

      await expect(page.getByTestId('gm-ledger-player-log')).toContainText(
        /Repair of .+ completed by the GM\./,
      );
      await expect(page.getByTestId('gm-ledger-player-log')).toContainText(
        'Battle - Medium Laser corrected by the GM.',
      );
      await expect(page.getByTestId('gm-ledger-player-log')).toContainText(
        / set ready by the GM\./,
      );
      await expect(page.getByTestId('gm-ledger-player-log')).not.toContainText(
        /Table ruling|GM-only/i,
      );
      await expect(page.getByTestId('gm-ledger-private-log')).toContainText(
        'Table ruling',
      );
      await expect(page.getByTestId('gm-ledger-private-log')).toContainText(
        'Table ruling',
      );
      await expect(page.getByTestId('gm-ledger-private-log')).toContainText(
        'Table ruling',
      );
    } finally {
      if (campaignId) {
        await deleteCampaign(page, campaignId);
      }
    }
  });

  test('previews and approves an accumulated time cascade', async ({
    page,
  }) => {
    let campaignId = '';

    await page.goto('/gameplay/campaigns', { waitUntil: 'domcontentloaded' });
    campaignId = await createTestCampaign(page, {
      name: 'GM Time Cascade Browser Proof',
      cBills: 1_000_000,
      persist: true,
    });

    try {
      await page.goto(`/gameplay/campaigns/${campaignId}/gm-ledger`, {
        waitUntil: 'domcontentloaded',
      });
      await assertNoMekStationLoading(page);

      await expect(page.getByTestId('page-title')).toContainText('GM Ledger');
      await expect(page.getByTestId('gm-ledger-balance')).toContainText(
        '1,000,000 C-bills',
      );

      await expect
        .poll(async () => (await readCampaignTimeState(page)).currentDate)
        .not.toBeNull();
      const initialState = await readCampaignTimeState(page);
      if (!initialState.currentDate) {
        throw new Error(
          'Campaign currentDate did not hydrate before time-cascade preview.',
        );
      }
      const expectedDate = new Date(
        new Date(initialState.currentDate).getTime() + 2 * 24 * 60 * 60 * 1000,
      ).toISOString();

      await generateCorrection(page, 'time');
      await expect(page.getByTestId('gm-ledger-preview-status')).toContainText(
        'ready',
      );
      await expect(
        page.getByTestId('gm-ledger-preview-time-effect'),
      ).toContainText('2 days');

      await page.getByTestId('gm-ledger-approve-btn').click();

      await expect(page.getByTestId('gm-ledger-approval-status')).toContainText(
        'Approved and applied',
      );
      await expect(page.getByTestId('gm-ledger-player-log')).toContainText(
        'Campaign time corrected by 2 days.',
      );
      await expect(page.getByTestId('gm-ledger-player-log')).not.toContainText(
        /Table ruling|GM-only/i,
      );
      await expect(page.getByTestId('gm-ledger-private-log')).toContainText(
        'Table ruling',
      );

      await expect
        .poll(async () => readCampaignTimeState(page))
        .toEqual({
          currentDate: expectedDate,
          timeCascadeEventCount: 1,
        });

      await page.reload({ waitUntil: 'domcontentloaded' });
      await assertNoMekStationLoading(page);
      await expect(page.getByTestId('page-title')).toContainText('GM Ledger');
      await expect
        .poll(async () => readCampaignTimeState(page))
        .toEqual({
          currentDate: expectedDate,
          timeCascadeEventCount: 1,
        });
      await expect(page.getByTestId('gm-ledger-player-log')).toContainText(
        'Campaign time corrected by 2 days.',
      );
      await expect(page.getByTestId('gm-ledger-player-log')).not.toContainText(
        /Table ruling|GM-only/i,
      );
      await expect(page.getByTestId('gm-ledger-private-log')).toContainText(
        'Campaign time corrected by 2 days.',
      );
      await expect(page.getByTestId('gm-ledger-private-log')).not.toContainText(
        /Table ruling|GM-only/i,
      );
    } finally {
      if (campaignId) {
        await deleteCampaign(page, campaignId);
      }
    }
  });
});
