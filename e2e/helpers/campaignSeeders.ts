/**
 * Campaign-state seed helpers for Phase 6.1.C subsystem validation specs.
 *
 * Each helper mutates `window.__ZUSTAND_STORES__.campaign.getState()`
 * directly via the PT-004 store-exposure pattern. The helpers exist so
 * subsystem specs don't have to drive multi-step campaign flows just to
 * reach a particular pre-condition state — e.g. a Medical Bay spec
 * needs an injured pilot in the store before it can assert recovery
 * countdown, but injuring a pilot through the UI requires running a
 * combat encounter. The seed helper does it directly.
 *
 * The helpers are intentionally thin — they call `updateCampaign` with
 * the same shape the production code uses. No new store contract.
 */

import type { Page } from '@playwright/test';

import { waitForCampaignStoreExposure } from '../fixtures/campaign';
import {
  ATLAS_AS7_D_E2E_UNIT_ID,
  cloneCanonicalAtlasAs7DConfig,
} from '../fixtures/campaignUnits';
import { createTestPilot, PILOT_SKILL_PRESETS } from '../fixtures/pilot';

export interface ISeedHiringCandidate {
  readonly offerId: string;
  readonly pilotName: string;
  readonly hireBonus: number;
}

export interface ISeedCareerPilotOpts {
  readonly name?: string;
  readonly callsign?: string;
  readonly affiliation?: string;
}

export interface ISeedCareerPilotResult {
  readonly id: string;
  readonly name: string;
  readonly callsign: string;
  readonly affiliation: string;
}

// =============================================================================
// Internal: store accessor
// =============================================================================

async function waitForPilotStore(page: Page): Promise<void> {
  await page.waitForFunction(
    () =>
      Boolean(
        (window as unknown as { __ZUSTAND_STORES__?: Record<string, unknown> })
          .__ZUSTAND_STORES__?.pilot,
      ),
    undefined,
    { timeout: 15_000 },
  );
}

/**
 * Apply a campaign-store `updateCampaign(updates)` from the test side.
 *
 * Each seeder builds its (JSON-serializable) update payload in Node and
 * passes it INTO the page. The previous implementation serialized a
 * worker callback via `worker.toString()` + `new Function` — closure
 * variables (the seeder's own arguments) did not survive serialization
 * and threw `ReferenceError: <arg> is not defined` inside the page
 * (e2e triage RC17 follow-on, surfaced once the invalid-hook-call
 * normalization bug ahead of it was fixed).
 */
async function applyCampaignUpdate(
  page: Page,
  updates: Record<string, unknown>,
): Promise<void> {
  // Store exposure runs in a post-hydration `useEffect` (`_app.tsx` →
  // `exposeStoresForE2E()`); seeders frequently run right after a `goto`,
  // so poll for the handle instead of racing it (CI failure mode).
  await waitForCampaignStoreExposure(page);

  await page.evaluate((u) => {
    const store = window.__ZUSTAND_STORES__?.campaign;
    if (!store) {
      throw new Error('Campaign store not exposed');
    }
    store.getState().updateCampaign(u);
  }, updates);
}

// =============================================================================
// Seeders
// =============================================================================

/**
 * Seed a pilot that the roster and career-history navigation specs can assert
 * against without relying on ambient local database state.
 */
export async function seedCareerPilot(
  page: Page,
  opts: ISeedCareerPilotOpts = {},
): Promise<ISeedCareerPilotResult> {
  await waitForPilotStore(page);

  const seededPilot = {
    name: opts.name ?? `E2E Career Pilot ${Date.now()}`,
    callsign: opts.callsign ?? 'Ledger',
    affiliation: opts.affiliation ?? 'E2E Test Command',
  };
  const id = await createTestPilot(page, {
    ...seededPilot,
    skills: PILOT_SKILL_PRESETS.veteran,
    startingXp: 12,
    rank: 'MechWarrior',
  });

  if (!id) {
    throw new Error('Pilot seeder failed to create a career-history pilot');
  }

  await page.waitForFunction(
    (pilotId) => {
      const pilots = window.__ZUSTAND_STORES__?.pilot.getState().pilots;
      return (
        Array.isArray(pilots) && pilots.some((pilot) => pilot.id === pilotId)
      );
    },
    id,
    { timeout: 15_000 },
  );

  return { id, ...seededPilot };
}

/**
 * Seed the hiring-hall personnel market so the spec doesn't have to
 * advance a day to populate it.
 */
export async function seedHiringHall(
  page: Page,
  offers: readonly ISeedHiringCandidate[],
): Promise<void> {
  // Canonical `IPersonnelMarketOffer` shape (marketTypes.ts:160-181): the
  // panel keys cards by `id`, renders `name`, badges `experienceLevel`,
  // and builds the hire price via `new Money(offer.hireCost)` — all
  // JSON-safe, so a page-evaluate seed satisfies the full contract.
  // The market drops an offer that is past the campaign's own date (3025 in a
  // new campaign), so the offer outlasts any date.
  const expirationDate = '9999-12-31';
  await applyCampaignUpdate(page, {
    personnelMarket: offers.map((o) => ({
      id: o.offerId,
      name: o.pilotName,
      role: 'Pilot', // CampaignPersonnelRole.PILOT
      experienceLevel: 'regular', // MarketExperienceLevel.REGULAR
      skills: { gunnery: 4, piloting: 5 },
      hireCost: o.hireBonus,
      expirationDate,
    })),
  });
}

// NOTE: there is deliberately NO seedContractMarket helper. Contract-market
// offers are full `IContract` records whose `paymentTerms.basePayment` must
// be a live `Money` INSTANCE (`OfferCard` calls `.format()` on it,
// ContractMarketPanel.tsx:88) — a page-evaluate seed can only inject plain
// JSON and would crash the card. The contract-market page auto-seeds a
// deterministic 5-offer market on first open (`generateAtBContracts`,
// contract-market.tsx:63-72), so specs assert against that instead.

export interface SeededCustomizerCampaign {
  readonly campaignId: string;
  readonly missionId: string;
}

/** Seed an Atlas and mission; leave its pilot unassigned for readiness proofs. */
export async function seedCampaignWithRoster(
  page: Page,
  options: {
    readonly name?: string;
    readonly missionName?: string;
    readonly owned?: boolean;
  } = {},
): Promise<SeededCustomizerCampaign> {
  const atlasConfig = cloneCanonicalAtlasAs7DConfig();
  return page.evaluate(
    ({
      atlasConfig: seededAtlasConfig,
      atlasUnitId,
      name,
      missionName,
      owned,
    }) => {
      const stores = window.__ZUSTAND_STORES__;

      if (!stores?.campaign || !stores.campaignRoster) {
        throw new Error('Campaign E2E stores are not exposed');
      }

      const campaignState = stores.campaign.getState();
      const campaignId = campaignState.createCampaign(name, 'mercenary', {
        startingFunds: 2_500_000,
      });
      // The campaign was created just above.
      const campaign = campaignState.getCampaign()!;
      const forcesState = campaignState.getForcesStore()?.getState();
      const rootForce = forcesState?.getForce(campaign.rootForceId);
      if (!forcesState || !rootForce) {
        throw new Error('Seeded campaign has no root force');
      }
      forcesState.updateForce(campaign.rootForceId, {
        unitIds: owned
          ? [...rootForce.unitIds, atlasUnitId]
          : rootForce.unitIds,
      });
      const forces = new Map(
        forcesState.getAllForces().map((force) => [force.id, force]),
      );
      const missionId = 'mission-alpha';
      const mission = {
        id: missionId,
        name: missionName,
        status: 'Active',
        type: 'mission',
        systemId: 'terra',
        scenarioIds: [],
        description: 'Browser proof mission for readiness customizer handoff.',
        briefing:
          'Verify readiness refit returns without resetting deployment.',
        startDate: '3025-01-03',
        createdAt: '3025-01-03T00:00:00.000Z',
        updatedAt: '3025-01-03T00:00:00.000Z',
      };
      // The mission and configuration are synthetic, narrower than the types.
      const updates: Record<string, unknown> = {
        ...campaign,
        forces,
        currentDate: new Date('3025-01-03T00:00:00.000Z'),
        missions: new Map([[missionId, mission]]),
        unitConfigurations: {
          ...((campaign.unitConfigurations as Record<string, unknown>) ?? {}),
          [atlasUnitId]: seededAtlasConfig,
        },
      };
      campaignState.updateCampaign(updates);
      const missions = campaignState.getMissionsStore()!.getState();
      missions.addMission(
        mission as unknown as Parameters<typeof missions.addMission>[0],
      );
      stores.campaignRoster.setState({
        campaignId,
        units: [
          {
            unitId: atlasUnitId,
            unitRef: 'atlas-as7-d',
            unitName: 'Atlas',
            chassisVariant: 'AS7-D',
            readiness: 'Ready',
          },
        ],
        pilots: [],
        missions: [],
        activeMissionId: null,
        missionCount: 1,
      });
      return { campaignId, missionId };
    },
    {
      name: options.name ?? 'E2E Customizer Handoff',
      missionName: options.missionName ?? 'Mission Readiness Browser Proof',
      owned: options.owned ?? true,
      atlasConfig,
      atlasUnitId: ATLAS_AS7_D_E2E_UNIT_ID,
    },
  );
}
