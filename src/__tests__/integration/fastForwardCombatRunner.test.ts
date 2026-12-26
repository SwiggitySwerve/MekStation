/**
 * `runFastForwardBattle` — one bridged
 * scenario runs end-to-end through the real API handlers, the real
 * catalog-adapted construction path, and the real `GameEngine`, and the
 * published outcome lands + applies through the production combat-outcome
 * bus and the NEXT `advanceDay()` (task 3.3 acceptance).
 *
 * Drift correction (surfaced by wiring in the task 4.1 damage guard):
 * `CanonicalUnitService.getById()` loads bundled unit data via `fetch()`
 * (`services/units/CanonicalUnitService.ts:161`) — there is no
 * filesystem fallback, so an UNMOCKED `adaptUnit()` always resolves to
 * `null` in a plain jest/node environment (no server to fetch from,
 * confirmed during authoring: every other jest suite in this repo that
 * exercises `adaptUnit` mocks `@/engine/adapters/CompendiumAdapter`,
 * this file was the first to call it unmocked). Unmocked, every unit's
 * `armorByLocation`/`structureByLocation` stay empty and the battle
 * silently runs zero real armor/structure — invisible to this file's
 * PRE-4.1 assertions (`campaignMissions`/`xp` increment unconditionally
 * per applied outcome, `postBattleProcessor.helpers.ts:158-159`,
 * regardless of whether real combat occurred) but caught immediately by
 * `assertSessionInflictedDamage` (task 4.1) as a zero-armor-start battle
 * — exactly the class it exists to catch. The fix mirrors this repo's
 * own established precedent (`campaignMissionEncounterLaunchIntegrity
 * .test.ts`'s `CANONICAL_COMBAT_SHEETS`/`makeAdaptedUnit`): mock the
 * catalog LOOKUP boundary only (the network fetch), not combat
 * mechanics, using the SAME canonical armor/structure sheets for the
 * SAME representative refs the fast-forward fixture deploys — so real
 * armor/structure data flows through the real engine, same as it does
 * live.
 */

import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import type { IAdaptedUnit } from '@/engine/types';
import type { ICampaignWithBridgeState } from '@/lib/campaign/processors/scenarioEncounterBridgeProcessor';
import type { IWeapon } from '@/simulation/ai/types';

import { liveCampaignStores } from '@/__tests__/integration/fastForwardCampaignStores';
import {
  adaptUnit,
  adaptUnitFromData,
} from '@/engine/adapters/CompendiumAdapter';
import { _resetCombatOutcomeBus } from '@/engine/combatOutcomeBus';
import { OrdinaryRulesRefused } from '@/lib/campaign/authority/ordinaryCampaignRules';
import { _resetDayPipeline } from '@/lib/campaign/dayPipeline';
import { deriveBattleSeed } from '@/lib/campaign/fastForward/deriveBattleSeed';
import { establishFastForwardCampaign } from '@/lib/campaign/fastForward/fastForwardBattleRules';
import {
  runFastForwardBattle as runBattleWithStores,
  type FastForwardCombatRunnerOptions,
} from '@/lib/campaign/fastForward/fastForwardCombatRunner';
import { buildFastForwardFixture } from '@/lib/campaign/fastForward/fastForwardFixture';
import {
  createInProcessApiFetch,
  initializeInProcessApiDatabase,
} from '@/lib/campaign/fastForward/inProcessApiRouter';
import { _resetBuiltinRegistration } from '@/lib/campaign/processors';
import { resolveCampaignSeed } from '@/lib/campaign/utils/campaignRng';
import { writeCampaignUnitConstruction } from '@/services/campaignPersistence/CampaignUnitConstructionStore';
import {
  getEncounterRepository,
  resetEncounterRepository,
} from '@/services/encounter/EncounterRepository';
import { resetEncounterService } from '@/services/encounter/EncounterService';
import {
  getForceRepository,
  resetForceRepository,
} from '@/services/forces/ForceRepository';
import { resetForceService } from '@/services/forces/ForceService';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  getPilotRepository,
  resetPilotRepository,
} from '@/services/pilots/PilotRepository';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import {
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';
import { resetVersionRepository } from '@/services/units/VersionRepository';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { EncounterStatus } from '@/types/encounter';
import { Facing, GameSide, LockState, MovementType } from '@/types/gameplay';
import { LIVE_TURN_RELEASE } from '@/types/gameplay/ReplayFidelityVersion';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';

import atlas from '../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';

jest.mock('@/engine/adapters/CompendiumAdapter', () => {
  const real = jest.requireActual<
    typeof import('@/engine/adapters/CompendiumAdapter')
  >('@/engine/adapters/CompendiumAdapter');
  return {
    ...real,
    adaptUnit: jest.fn(),
    adaptUnitFromData: jest.fn(real.adaptUnitFromData),
  };
});

const adaptUnitMock = adaptUnit as jest.MockedFunction<typeof adaptUnit>;

// Same representative refs + canonical combat sheets as
// `campaignMissionEncounterLaunchIntegrity.test.ts` — the fast-forward
// fixture (`fastForwardFixture.ts`) deploys exactly these four refs.
const CANONICAL_COMBAT_SHEETS: Record<
  string,
  {
    readonly armor: Record<string, number>;
    readonly structure: Record<string, number>;
    readonly tonnage: number;
  }
> = {
  'locust-lct-1v': {
    armor: { head: 9, center_torso: 20, left_torso: 10, right_torso: 10 },
    structure: { head: 3, center_torso: 10, left_torso: 5, right_torso: 5 },
    tonnage: 20,
  },
  'hunchback-hbk-4g': {
    armor: { head: 9, center_torso: 30, left_torso: 22, right_torso: 22 },
    structure: { head: 3, center_torso: 21, left_torso: 15, right_torso: 15 },
    tonnage: 50,
  },
  'marauder-mad-3r': {
    armor: { head: 9, center_torso: 36, left_torso: 26, right_torso: 26 },
    structure: { head: 3, center_torso: 23, left_torso: 16, right_torso: 16 },
    tonnage: 75,
  },
  'atlas-as7-d': {
    armor: { head: 9, center_torso: 47, left_torso: 32, right_torso: 32 },
    structure: { head: 3, center_torso: 31, left_torso: 21, right_torso: 21 },
    tonnage: 100,
  },
};

// Real weapon data so `runToCompletion` can actually inflict damage —
// the sibling precedent (`campaignMissionEncounterLaunchIntegrity
// .test.ts`) leaves `weapons: []` because it never advances past
// Initiative; this file runs the battle to completion, so an
// unarmed unit would trip the task 4.1 guard's zero-damage condition
// for a different (equally real) reason than the drift this comment
// documents. Most battles here only have to happen, so the weapon hits
// harder than a medium laser and they end sooner.
const SHORT_BATTLE_DAMAGE = 25;
const MEDIUM_LASER_DAMAGE = 5;
function createTestWeapon(id: string, damage: number): IWeapon {
  return {
    id,
    name: 'Medium Laser',
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    damage,
    heat: 3,
    minRange: 0,
    ammoPerTon: -1,
    destroyed: false,
  };
}

function makeAdaptedUnit(
  unitRef: string,
  side: GameSide,
  damage = SHORT_BATTLE_DAMAGE,
): IAdaptedUnit | null {
  // A drawn opponent can be any design; it fights with the Locust's sheet.
  const sheet =
    CANONICAL_COMBAT_SHEETS[unitRef] ??
    (side === GameSide.Opponent
      ? CANONICAL_COMBAT_SHEETS['locust-lct-1v']
      : undefined);
  if (!sheet) return null;
  return {
    id: unitRef,
    side,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    heatSinks: 10,
    heatSinkType: 'single',
    armor: { ...sheet.armor },
    structure: { ...sheet.structure },
    startingInternalStructure: { ...sheet.structure },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    hasRetreated: false,
    hasEjected: false,
    tonnage: sheet.tonnage,
    weapons: [createTestWeapon(`${unitRef}-ml-1`, damage)],
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
  };
}

function resetDatabaseState(): void {
  resetForceService();
  resetForceRepository();
  resetEncounterService();
  // Verified during authoring: `EncounterRepository` (unlike
  // `PilotRepository`) guards its `CREATE TABLE` DDL behind its own
  // `this.initialized` instance flag — the same pattern
  // `ForceRepository` uses, and its reset is symmetric. Skipping this
  // reset leaves a later test's fresh `:memory:` SQLite connection (from
  // `resetSQLiteService()` + `initializeInProcessApiDatabase()` below)
  // with no `encounters` table while the cached repository instance
  // believes it already ran the DDL — "no such table: encounters" on the
  // first encounter write of any test after the first one to touch it.
  resetEncounterRepository();
  resetPilotRepository();
  resetUnitRepository();
  resetVersionRepository();
  resetSQLiteService();
}

function resetWorld(): void {
  resetDatabaseState();
  resetCampaignStore();
  // The campaign store persists to localStorage and a fresh store rehydrates
  // from it. Without this a previous test's pending outcome settles the next
  // test's fixture contract before scenario generation runs.
  localStorage.clear();
  _resetCombatOutcomeBus();
  _resetDayPipeline();
  _resetBuiltinRegistration();
  useCampaignRosterStore.getState().reset();
  // No pilot API here: the vault in memory is the whole vault, loaded as it
  // stands (pilotVaultReadiness).
  usePilotStore.setState({ vaultLoaded: true });
}

/** Freezes plain data all the way down, so a test that reads it cannot change it. */
function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

/** One battle against the app's own stores. */
const runFastForwardBattle = (
  handoff: Parameters<typeof runBattleWithStores>[0],
  options: Omit<FastForwardCombatRunnerOptions, 'stores'> = {},
) => runBattleWithStores(handoff, { stores: liveCampaignStores, ...options });

describe('runFastForwardBattle', () => {
  beforeEach(() => {
    resetWorld();
    initializeInProcessApiDatabase();
    adaptUnitMock.mockImplementation(async (unitRef, options) =>
      makeAdaptedUnit(unitRef, options?.side ?? GameSide.Player),
    );
  });

  afterEach(() => {
    resetWorld();
    adaptUnitMock.mockReset();
  });

  it('fights without quirks when the campaign plays without them', async () => {
    const fixture = buildFastForwardFixture({ useRoleBasedSalaries: false });
    const campaign = {
      ...fixture.campaign,
      options: { ...fixture.campaign.options, playWithoutQuirks: true },
    };
    establishFastForwardCampaign(campaign);
    const store = useCampaignStore();
    store.getState().switchCampaign(campaign);
    const report = await store.getState().advanceDay();
    const after = report!.campaign as ICampaignWithBridgeState;
    const scenarioId = after.bridgedScenarioIds![0];
    const bridged = after.bridgedEncounters![scenarioId];

    const detail = await runFastForwardBattle({
      scenarioId,
      contractId: bridged.campaignMeta!.contractId,
      encounterId: bridged.id,
    });

    expect(detail).not.toBeNull();
    const fought = getEncounterRepository()
      .getAllEncounters()
      .filter(({ optionalRules }) => optionalRules.includes('quirks_off'));
    expect(fought).toHaveLength(1);
  });

  it('fights with the skills of the trade each unit asks for', async () => {
    const fixture = buildFastForwardFixture({ useRoleBasedSalaries: false });
    const campaign = {
      ...fixture.campaign,
      options: { ...fixture.campaign.options, useTradeSkills: true },
    };
    establishFastForwardCampaign(campaign);
    const store = useCampaignStore();
    store.getState().switchCampaign(campaign);
    const report = await store.getState().advanceDay();
    const after = report!.campaign as ICampaignWithBridgeState;
    const scenarioId = after.bridgedScenarioIds![0];
    const bridged = after.bridgedEncounters![scenarioId];
    const { units, pilots } = useCampaignRosterStore.getState();
    useCampaignRosterStore.setState({
      pilots: pilots.map((pilot) => ({
        ...pilot,
        secondaryRole: CampaignPersonnelRole.VEHICLE_DRIVER,
        tradeSkills: { 'Gunnery/Vehicle': 7, 'Piloting/Ground': 6 },
      })),
    });
    store.getState().updateCampaign({
      unitMaxStates: Object.fromEntries(
        units.map(({ unitId }) => [
          unitId,
          {
            unitId,
            maxArmorPerLocation: {},
            maxStructurePerLocation: {},
            maxAmmoPerBin: {},
            crewRole: CampaignPersonnelRole.VEHICLE_DRIVER,
          },
        ]),
      ),
    });

    const detail = await runFastForwardBattle({
      scenarioId,
      contractId: bridged.campaignMeta!.contractId,
      encounterId: bridged.id,
    });

    const ours = detail!.session.units.filter(
      ({ side }) => side === GameSide.Player,
    );
    expect(ours.length).toBeGreaterThan(0);
    for (const unit of ours)
      expect(unit).toMatchObject({ gunnery: 7, piloting: 6 });
  });

  it('seats the named crew of a Tripod whose save does not name its seats', async () => {
    const tripod = 'ares-ars-v1-zeus';
    adaptUnitMock.mockImplementation(async (unitRef, options) => {
      const side = options?.side ?? GameSide.Player;
      const atlasSheet = makeAdaptedUnit('atlas-as7-d', side)!;
      return unitRef === tripod
        ? { ...atlasSheet, id: tripod, crewType: 'SUPERHEAVY_TRIPOD' }
        : makeAdaptedUnit(unitRef, side);
    });
    const fixture = buildFastForwardFixture({ useRoleBasedSalaries: false });
    establishFastForwardCampaign(fixture.campaign);
    const store = useCampaignStore();
    store.getState().switchCampaign(fixture.campaign);
    const report = await store.getState().advanceDay();
    const after = report!.campaign as ICampaignWithBridgeState;
    const scenarioId = after.bridgedScenarioIds![0];
    const bridged = after.bridgedEncounters![scenarioId];
    const { units, pilots } = useCampaignRosterStore.getState();
    useCampaignRosterStore.setState({
      units: units.map((unit) => ({
        ...unit,
        unitRef: tripod,
        crewIds: [`gunner-${unit.unitId}`],
      })),
      pilots: [
        ...pilots,
        ...units.map((unit) => ({
          ...pilots[0]!,
          pilotId: `gunner-${unit.unitId}`,
          assignedUnitId: unit.unitId,
          statblockData: { name: 'Gunner', gunnery: 1, piloting: 7 },
        })),
      ],
    });
    const unitMaxStates = Object.fromEntries(
      units.map(({ unitId }) => [
        unitId,
        {
          unitId,
          maxArmorPerLocation: {},
          maxStructurePerLocation: {},
          maxAmmoPerBin: {},
          crewRole: CampaignPersonnelRole.PILOT,
        },
      ]),
    );
    store.getState().updateCampaign({ unitMaxStates });

    const detail = await runFastForwardBattle({
      scenarioId,
      contractId: bridged.campaignMeta!.contractId,
      encounterId: bridged.id,
    });

    const ours = detail!.session.units.filter(
      ({ side }) => side === GameSide.Player,
    );
    expect(ours.length).toBeGreaterThan(0);
    for (const { gunnery, crewSkills } of ours) {
      expect(gunnery).toBe(1);
      expect(crewSkills?.[1]).toEqual({ gunnery: 1, piloting: 7 });
    }
    expect(store.getState().campaign!.unitMaxStates).toEqual(unitMaxStates);
  });

  it('runs one bridged scenario end-to-end: real SQLite rows, W1-stamped derived seed, outcome lands in pendingBattleOutcomes via the store, and the NEXT advanceDay() applies pilot attribution through vault-shaped ids', async () => {
    const fixture = buildFastForwardFixture({ useRoleBasedSalaries: false });
    establishFastForwardCampaign(fixture.campaign);
    const store = useCampaignStore();
    store.getState().switchCampaign(fixture.campaign);

    // Monday: scenario generation + bridge fire through the registered
    // pipeline (`advanceDay` self-registers processors).
    const dayOneReport = await store.getState().advanceDay();
    if (!dayOneReport) {
      throw new Error('day 1 advanceDay() returned null');
    }
    const afterDayOne = dayOneReport.campaign as ICampaignWithBridgeState;
    const scenarioId = afterDayOne.bridgedScenarioIds?.[0];
    if (!scenarioId) {
      throw new Error(
        'no scenario bridged on the fixture Monday — fixture roll budget regressed',
      );
    }
    const bridgedEncounter = afterDayOne.bridgedEncounters?.[scenarioId];
    if (!bridgedEncounter?.campaignMeta) {
      throw new Error(
        `bridged encounter for ${scenarioId} has no campaignMeta`,
      );
    }

    // Identify the fought team's roster unit + pilot BEFORE the battle so
    // the post-drain XP assertion has a known baseline (0, per the
    // fixture's freshly-seeded roster).
    const teamForceId = bridgedEncounter.playerForce?.forceId;
    if (!teamForceId) {
      throw new Error(`bridged encounter ${scenarioId} has no player force`);
    }
    const teamForce = afterDayOne.forces.get(teamForceId);
    const teamUnitIds = new Set(teamForce?.unitIds ?? []);
    const rosterUnit = useCampaignRosterStore
      .getState()
      .units.find((unit) => teamUnitIds.has(unit.unitId));
    if (!rosterUnit?.pilotId) {
      throw new Error(`no roster unit/pilot resolves for force ${teamForceId}`);
    }
    const rosterUnitId = rosterUnit.unitId;
    const pilotIdBefore = rosterUnit.pilotId;
    // Vault-shaped, never session-unit-id-shaped (spec: XP invariants ban
    // the rig) — the fixture's own contract, asserted here so a future
    // fixture regression fails this test loudly.
    expect(pilotIdBefore).toMatch(/^vault-pilot-\d{3}$/);
    const pilotBefore = useCampaignRosterStore
      .getState()
      .pilots.find((p) => p.pilotId === pilotIdBefore);
    expect(pilotBefore?.xp).toBe(0);
    expect(pilotBefore?.campaignMissions).toBe(0);

    expect(store.getState().getPendingOutcomeCount()).toBe(0);

    const detail = await runFastForwardBattle({
      scenarioId,
      contractId: bridgedEncounter.campaignMeta.contractId,
      encounterId: bridgedEncounter.id,
    });
    if (!detail) {
      throw new Error(
        'runFastForwardBattle returned null for a Ready encounter',
      );
    }

    // W1 stamping (`GameEngine.ts:141`): the session's config.seed equals
    // the deterministically derived seed.
    const expectedSeed = deriveBattleSeed(
      resolveCampaignSeed(fixture.campaign),
      scenarioId,
    );
    expect(detail.seed).toBe(expectedSeed);
    expect(detail.session.config.seed).toBe(expectedSeed);

    // Real SQLite rows exist for both forces + the encounter, written by
    // the imported production handler modules (design D3).
    expect(
      getForceRepository().getForceById(detail.playerForceId),
    ).not.toBeNull();
    expect(
      getForceRepository().getForceById(detail.opponentForceId),
    ).not.toBeNull();
    expect(
      getEncounterRepository().getEncounterById(detail.encounterId),
    ).not.toBeNull();

    // The published outcome lands in pendingBattleOutcomes via the real
    // store subscription — never injected directly (design D5).
    expect(
      store
        .getState()
        .getPendingOutcomes()
        .some((o) => o.matchId === detail.matchId),
    ).toBe(true);
    expect(store.getState().getPendingOutcomeCount()).toBe(1);

    // The NEXT advanceDay() drains + applies it.
    const dayTwoReport = await store.getState().advanceDay();
    if (!dayTwoReport) {
      throw new Error('day 2 advanceDay() returned null');
    }
    expect(store.getState().getPendingOutcomeCount()).toBe(0);
    expect(store.getState().getProcessedBattleIds()).toContain(detail.matchId);

    // Roster XP moved through the D9 pilot-attribution fix. The pilot id
    // that actually resolved the delta is real-SQLite-shaped
    // (`pilot-<uuid>`) — still emphatically NOT session-unit-id-shaped
    // (`${side}-${slot}-${unitRef}`), which is the spec's actual ban.
    const rosterUnitAfter = useCampaignRosterStore
      .getState()
      .units.find((unit) => unit.unitId === rosterUnitId);
    const resolvedPilotId = rosterUnitAfter?.pilotId;
    expect(resolvedPilotId).toBeDefined();
    expect(resolvedPilotId).not.toMatch(/^(player|opponent)-\d+-/);
    const pilotAfter = useCampaignRosterStore
      .getState()
      .pilots.find((p) => p.pilotId === resolvedPilotId);
    expect(pilotAfter?.xp).toBeGreaterThan(0);
    expect(pilotAfter?.campaignMissions).toBe(1);
  });

  it('returns null without throwing for a Draft-status bridged encounter (no resolvable player force)', async () => {
    const fixture = buildFastForwardFixture({ useRoleBasedSalaries: false });
    const store = useCampaignStore();
    store.getState().switchCampaign(fixture.campaign);

    const dayOneReport = await store.getState().advanceDay();
    if (!dayOneReport) {
      throw new Error('day 1 advanceDay() returned null');
    }
    const afterDayOne = dayOneReport.campaign as ICampaignWithBridgeState;
    const scenarioId = afterDayOne.bridgedScenarioIds?.[0];
    if (!scenarioId) {
      throw new Error('no scenario bridged on the fixture Monday');
    }
    const bridgedEncounter = afterDayOne.bridgedEncounters?.[scenarioId];
    if (!bridgedEncounter?.campaignMeta) {
      throw new Error(
        `bridged encounter for ${scenarioId} has no campaignMeta`,
      );
    }

    // Force a Draft shape by pointing the runner at an encounter whose
    // playerForce is undefined — mirrors what the bridge itself would
    // have produced for an unresolvable team force.
    const draftView = {
      ...afterDayOne,
      bridgedEncounters: {
        ...afterDayOne.bridgedEncounters,
        [scenarioId]: { ...bridgedEncounter, playerForce: undefined },
      },
    };
    store.getState().switchCampaign(draftView);

    const result = await runFastForwardBattle({
      scenarioId,
      contractId: bridgedEncounter.campaignMeta.contractId,
      encounterId: bridgedEncounter.id,
    });
    expect(result).toBeNull();
  });

  /**
   * Bring the fixture to a bridged encounter, which is the point the
   * launch gate sits in front of.
   */
  async function bridgeOneScenario({ establish = true } = {}) {
    const fixture = buildFastForwardFixture({
      useRoleBasedSalaries: false,
    });
    const rules = establish
      ? establishFastForwardCampaign(fixture.campaign)
      : undefined;
    const store = useCampaignStore();
    store.getState().switchCampaign(fixture.campaign);
    const dayOneReport = await store.getState().advanceDay();
    if (!dayOneReport) throw new Error('day 1 advanceDay() returned null');
    const afterDayOne = dayOneReport.campaign as ICampaignWithBridgeState;
    const scenarioId = afterDayOne.bridgedScenarioIds?.[0];
    if (!scenarioId)
      throw new Error('no scenario bridged on the fixture Monday');
    const bridgedEncounter = afterDayOne.bridgedEncounters?.[scenarioId];
    if (!bridgedEncounter?.campaignMeta) {
      throw new Error(`bridged encounter ${scenarioId} has no campaignMeta`);
    }
    return {
      scenarioId,
      bridgedEncounter,
      campaignMeta: bridgedEncounter.campaignMeta,
      campaign: fixture.campaign,
      rules,
    };
  }

  /**
   * The real in-process fetch, with only the launch-authority call answered by
   * the test. Everything else still runs the production handlers, so "nothing
   * was created" is a real claim about real routes rather than about a stubbed
   * world.
   */
  function fetchWithAuthority(answer: {
    readonly status: number;
    readonly body: unknown;
  }) {
    const real = createInProcessApiFetch();
    const calls: string[] = [];
    const impl = (async (input: unknown, init?: RequestInit) => {
      const url = String(input);
      calls.push(url);
      if (url.endsWith('/launch-authority')) {
        return {
          ok: answer.status >= 200 && answer.status < 300,
          status: answer.status,
          json: async () => answer.body,
        } as Response;
      }
      return real(input as RequestInfo, init);
    }) as unknown as typeof fetch;
    return { impl, calls };
  }

  const STALE = {
    kind: 'refused',
    code: 'STALE_REVISION',
    reason: 'launch head is stale (STALE_REVISION)',
    activeHead: { branchId: 'root', revision: 9, effectiveGeneration: 1 },
    resyncAction: 'resync-to-active-head',
  };

  /**
   * One ordinary battle of the established fixture, fought with no expected
   * head against an authority that would refuse. It keeps only what the tests
   * below read, copied out of the stores and mocks and frozen.
   */
  async function fightPlainBattle() {
    const { scenarioId, bridgedEncounter, campaignMeta, campaign, rules } =
      await bridgeOneScenario();
    // Full length: the replay below is compared over every event of it.
    adaptUnitMock.mockImplementation(async (unitRef, options) =>
      makeAdaptedUnit(
        unitRef,
        options?.side ?? GameSide.Player,
        MEDIUM_LASER_DAMAGE,
      ),
    );
    const { impl, calls } = fetchWithAuthority({ status: 409, body: STALE });
    const detail = await runFastForwardBattle(
      {
        scenarioId,
        contractId: campaignMeta.contractId,
        encounterId: bridgedEncounter.id,
      },
      { fetchImpl: impl },
    );
    if (!detail) throw new Error('runFastForwardBattle returned null');
    const stored = getEncounterRepository().getEncounterById(
      detail.encounterId,
    );
    return deepFreeze({
      session: detail.session,
      rules,
      campaignId: campaign.id,
      seed: deriveBattleSeed(resolveCampaignSeed(campaign), scenarioId),
      stored: { ...stored },
      calls: [...calls],
      playerReaders: adaptUnitMock.mock.calls
        .filter(([, options]) => options?.side === GameSide.Player)
        .map(([, , reader]) => typeof reader),
    });
  }
  let plain: ReturnType<typeof fightPlainBattle> | undefined;
  /** Fought by the first test that asks, in that test's fresh world. */
  const plainBattle = () => (plain ??= fightPlainBattle());

  describe('campaign battle rules', () => {
    it('records the pinned campaign rules on the opening with the same derived seed', async () => {
      const { session, rules, campaignId, seed } = await plainBattle();
      const opening = session.events[0].payload as {
        config: { houseRules?: unknown; seed?: number; campaignId?: unknown };
      };
      expect(rules).toBeDefined();
      expect(opening.config.houseRules).toEqual(rules);
      expect(session.config.houseRules).toEqual(rules);
      expect(opening.config.campaignId).toBe(campaignId);
      expect(opening.config.seed).toBe(seed);
      expect(opening).toMatchObject({
        replayFidelityVersion: LIVE_TURN_RELEASE.writer,
        turnSequence: 'alternating',
      });
      const { id, events, currentState } = session;
      expect(currentState.sequencedTurns).toBe(true);
      const replay = hydrateGameSessionFromEvents(
        id,
        JSON.parse(JSON.stringify(events)),
      );
      expect(replay.currentState).toEqual(currentState);
    });

    it('refuses a campaign that was never established before any write', async () => {
      const { scenarioId, bridgedEncounter, campaignMeta } =
        await bridgeOneScenario({ establish: false });
      const fetchImpl = jest.fn(createInProcessApiFetch());
      await expect(
        runFastForwardBattle(
          {
            scenarioId,
            contractId: campaignMeta.contractId,
            encounterId: bridgedEncounter.id,
          },
          { fetchImpl },
        ),
      ).rejects.toThrow(OrdinaryRulesRefused);
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(getPilotRepository().list()).toEqual([]);
      expect(useCampaignStore().getState().getPendingOutcomeCount()).toBe(0);
    });
  });

  describe('encounter completion without a mounted page (S1b)', () => {
    it('links the materialized encounter to the fought session and completes it', async () => {
      const { session, stored } = await plainBattle();
      expect(stored.status).toBe(EncounterStatus.Completed);
      expect(stored.gameSessionId).toBe(session.id);
    });

    it.each(['POST', 'PATCH'])(
      'a refused %s session write fails the battle before any outcome is published',
      async (refusedMethod) => {
        const { scenarioId, bridgedEncounter, campaignMeta } =
          await bridgeOneScenario();
        const real = createInProcessApiFetch();
        const impl = (async (input: unknown, init?: RequestInit) => {
          if (
            String(input).endsWith('/session') &&
            init?.method === refusedMethod
          ) {
            return {
              ok: false,
              status: 409,
              json: async () => ({ success: false, error: 'refused by test' }),
            } as Response;
          }
          return real(input as RequestInfo, init);
        }) as unknown as typeof fetch;

        await expect(
          runFastForwardBattle(
            {
              scenarioId,
              contractId: campaignMeta.contractId,
              encounterId: bridgedEncounter.id,
            },
            { fetchImpl: impl },
          ),
        ).rejects.toThrow('refused by test');
        expect(useCampaignStore().getState().getPendingOutcomeCount()).toBe(0);
      },
    );
  });

  describe('launch authority gate (umbrella 10.3)', () => {
    it('never asks for authority when no head is supplied', async () => {
      // No expectedHead means ungated - the pre-10.3 behaviour, kept
      // structurally. A refusing authority must not even be consulted.
      const { calls } = await plainBattle();
      expect(calls.length).toBeGreaterThan(0);
      expect(calls.filter((url) => url.endsWith('/launch-authority'))).toEqual(
        [],
      );
    });
  });
  describe('campaign revision binding (1.2.2)', () => {
    it.each([1, 3, undefined])(
      'checks saved revision %s before materializing and fights with the assigned construction',
      async (sourceVersion) => {
        const { scenarioId, bridgedEncounter, campaignMeta } =
          await bridgeOneScenario();
        const original = getUnitRepository().create({
          chassis: 'Atlas',
          variant: 'Pinned',
          data: atlas,
        });
        if (!original.data) throw new Error('Failed to create custom unit');
        const unitRef = original.data.id;
        const edited = {
          ...atlas,
          armor: {
            ...atlas.armor,
            allocation: { ...atlas.armor.allocation, LEFT_ARM: 1 },
          },
        };
        expect(
          getUnitRepository().update(unitRef, { data: edited }).success,
        ).toBe(true);
        useCampaignRosterStore.setState({
          units: useCampaignRosterStore.getState().units.map((unit) => ({
            ...unit,
            unitRef,
            unitSource: 'custom',
            sourceVersion,
          })),
        });
        const real = jest.requireActual<
          typeof import('@/engine/adapters/CompendiumAdapter')
        >('@/engine/adapters/CompendiumAdapter');
        adaptUnitMock.mockImplementation(async (id, options, reader) =>
          id === unitRef
            ? real.adaptUnit(id, options, reader)
            : makeAdaptedUnit(id, options?.side ?? GameSide.Player),
        );
        const fetchImpl = jest.fn(createInProcessApiFetch());
        const battle = runFastForwardBattle(
          {
            scenarioId,
            contractId: campaignMeta.contractId,
            encounterId: bridgedEncounter.id,
          },
          { fetchImpl },
        );
        if (sourceVersion !== 1) {
          await expect(battle).rejects.toThrow(
            sourceVersion === 3 ? /version 3/ : /no saved version/,
          );
          expect(fetchImpl).not.toHaveBeenCalled();
          return;
        }
        const result = await battle;
        const players = result?.session.units.filter(
          (unit) => unit.side === GameSide.Player,
        );
        expect(players?.length).toBeGreaterThan(0);
        for (const player of players ?? []) {
          expect(player.customUnitDefinition).toMatchObject({
            id: unitRef,
            armor: {
              allocation: { LEFT_ARM: atlas.armor.allocation.LEFT_ARM },
            },
          });
        }
      },
    );

    it('refuses a roster-linked slot whose read-back unit differs from its launch-roster unit', async () => {
      const { scenarioId, bridgedEncounter, campaignMeta } =
        await bridgeOneScenario();
      const real = createInProcessApiFetch();
      let playerForceId: string | undefined;
      let tampered: { rosterUnitId?: string; from?: string; to?: string } = {};
      const impl = (async (input: unknown, init?: RequestInit) => {
        const url = String(input);
        const response = await real(input as RequestInfo, init);
        if (init?.method !== undefined && init.method !== 'GET')
          return response;
        if (url.startsWith('/api/encounters/') && response.ok) {
          const body = (await response.json()) as {
            encounter?: { playerForce?: { forceId?: string } };
          };
          playerForceId = body.encounter?.playerForce?.forceId ?? playerForceId;
          return {
            ok: true,
            status: response.status,
            json: async () => body,
          } as Response;
        }
        if (
          playerForceId === undefined ||
          url !== `/api/forces/${encodeURIComponent(playerForceId)}`
        )
          return response;
        const body = (await response.json()) as {
          force: {
            assignments: { unitId: string | null; rosterUnitId?: string }[];
          };
        };
        const slot = body.force.assignments.find(
          (assignment) => assignment.rosterUnitId && assignment.unitId,
        );
        if (!slot?.unitId) throw new Error('no roster-linked player slot');
        const other = Object.keys(CANONICAL_COMBAT_SHEETS).find(
          (ref) => ref !== slot.unitId,
        );
        tampered = {
          rosterUnitId: slot.rosterUnitId,
          from: slot.unitId,
          to: other,
        };
        slot.unitId = other ?? null;
        return {
          ok: true,
          status: 200,
          json: async () => body,
        } as Response;
      }) as unknown as typeof fetch;

      await expect(
        runFastForwardBattle(
          {
            scenarioId,
            contractId: campaignMeta.contractId,
            encounterId: bridgedEncounter.id,
          },
          { fetchImpl: impl },
        ),
      ).rejects.toThrow(/is assigned '.+', not '.+'/);
      expect(tampered.to).toBeDefined();
      expect(tampered.to).not.toBe(tampered.from);
      expect(useCampaignStore().getState().getPendingOutcomeCount()).toBe(0);
    });

    it('passes no revision reader for canonical roster units', async () => {
      const { playerReaders } = await plainBattle();
      expect(playerReaders.length).toBeGreaterThan(0);
      expect(playerReaders.every((reader) => reader === 'undefined')).toBe(
        true,
      );
    });
  });

  describe('campaign assigned constructions (1.2.2)', () => {
    function campaignId(): string {
      const campaign = useCampaignStore().getState().getCampaign();
      if (!campaign) throw new Error('no campaign loaded');
      return campaign.id;
    }

    function teamUnitIds(forceId: string | undefined): string[] {
      const force = useCampaignStore()
        .getState()
        .getCampaign()
        ?.forces.get(forceId ?? '');
      const ids = useCampaignRosterStore
        .getState()
        .units.map((unit) => unit.unitId)
        .filter((unitId) => force?.unitIds.includes(unitId));
      if (ids.length === 0) throw new Error('no team roster units');
      return ids;
    }

    /** The fixture fields one unit per team; move another team's unit over. */
    function widenTeam(forceId: string | undefined): void {
      const forces = useCampaignStore().getState().getCampaign()?.forces;
      const force = forces?.get(forceId ?? '');
      const donor = [...(forces?.values() ?? [])].find(
        (entry) => entry.id !== forceId && entry.unitIds.length > 0,
      );
      if (!forces || !force || !donor) throw new Error('no forces to widen');
      const [moved, ...rest] = donor.unitIds;
      forces.set(donor.id, { ...donor, unitIds: rest });
      forces.set(force.id, { ...force, unitIds: [...force.unitIds, moved] });
    }

    function customCopy(unitRef: string, leftArm: number): string {
      return JSON.stringify({
        ...atlas,
        id: unitRef,
        chassis: 'Atlas',
        variant: 'Pinned',
        armor: {
          ...atlas.armor,
          allocation: { ...atlas.armor.allocation, LEFT_ARM: leftArm },
        },
      });
    }

    function createLibraryUnit(): string {
      const created = getUnitRepository().create({
        chassis: 'Atlas',
        variant: 'Pinned',
        data: atlas,
      });
      if (!created.data) throw new Error('Failed to create custom unit');
      return created.data.id;
    }

    /** Assign every roster unit a copy of `unitRef`, pinned at version 1. */
    function bindRosterToCustom(
      unitRef: string,
      leftArmFor: (index: number) => number,
    ): Map<string, number> {
      const db = getSQLiteService().getDatabase();
      const assigned = new Map<string, number>();
      const units = useCampaignRosterStore
        .getState()
        .units.map((unit, index) => {
          const leftArm = leftArmFor(index);
          writeCampaignUnitConstruction(db, {
            campaignId: campaignId(),
            unitId: unit.unitId,
            unitRef,
            unitSource: 'custom',
            sourceVersion: 1,
            data: customCopy(unitRef, leftArm),
          });
          assigned.set(unit.unitId, leftArm);
          return {
            ...unit,
            unitRef,
            unitSource: 'custom' as const,
            sourceVersion: 1,
          };
        });
      useCampaignRosterStore.setState({ units });
      return assigned;
    }

    async function expectRefusedBeforeWrites(
      handoff: Parameters<typeof runFastForwardBattle>[0],
      message: RegExp,
    ): Promise<void> {
      const fetchImpl = jest.fn(createInProcessApiFetch());
      await expect(
        runFastForwardBattle(handoff, { fetchImpl }),
      ).rejects.toThrow(message);
      expect(fetchImpl).not.toHaveBeenCalled();
      // No SQLite pilot was bootstrapped either.
      expect(getPilotRepository().list()).toEqual([]);
      expect(useCampaignStore().getState().getPendingOutcomeCount()).toBe(0);
    }

    it.each(['edited', 'deleted'] as const)(
      'fights each instance with its own assigned copy after the library unit is %s',
      async (change) => {
        const { scenarioId, bridgedEncounter, campaignMeta } =
          await bridgeOneScenario();
        widenTeam(bridgedEncounter.playerForce?.forceId);
        const unitRef = createLibraryUnit();
        const assigned = bindRosterToCustom(unitRef, (index) => index + 1);
        if (change === 'edited') {
          const edited = {
            ...atlas,
            armor: {
              ...atlas.armor,
              allocation: { ...atlas.armor.allocation, LEFT_ARM: 0 },
            },
          };
          expect(
            getUnitRepository().update(unitRef, { data: edited }).success,
          ).toBe(true);
        } else {
          expect(getUnitRepository().delete(unitRef).success).toBe(true);
        }

        const detail = await runFastForwardBattle({
          scenarioId,
          contractId: campaignMeta.contractId,
          encounterId: bridgedEncounter.id,
        });
        if (!detail) throw new Error('no battle');
        const force = getForceRepository().getForceById(detail.playerForceId);
        const slots = force?.assignments.filter((slot) => slot.unitId) ?? [];
        expect(force?.stats.complete).toBe(true);
        expect(slots.map((slot) => slot.campaignId)).toEqual(
          slots.map(() => campaignId()),
        );
        const players = detail.session.units.filter(
          (unit) => unit.side === GameSide.Player,
        );
        expect(players).toHaveLength(slots.length);
        // A bound instance never asks the live library for its design.
        expect(adaptUnitMock.mock.calls.map(([id]) => id)).not.toContain(
          unitRef,
        );
        // Two instances of one design, each with its own copy.
        expect(players.length).toBeGreaterThan(1);
        const fought = players.map((player, index) => [
          slots[index]?.rosterUnitId,
          (
            player.customUnitDefinition as {
              armor?: { allocation?: { LEFT_ARM?: number } };
            }
          )?.armor?.allocation?.LEFT_ARM,
        ]);
        expect(fought).toEqual(
          teamUnitIds(bridgedEncounter.playerForce?.forceId).map((unitId) => [
            unitId,
            assigned.get(unitId),
          ]),
        );
      },
    );

    it('refuses before any write when the assigned copy fails its digest', async () => {
      const { scenarioId, bridgedEncounter, campaignMeta } =
        await bridgeOneScenario();
      const unitRef = createLibraryUnit();
      bindRosterToCustom(unitRef, () => 1);
      const [victim] = teamUnitIds(bridgedEncounter.playerForce?.forceId);
      const db = getSQLiteService().getDatabase();
      const row = db
        .prepare(
          'SELECT * FROM campaign_unit_construction WHERE campaign_id = ? AND unit_id = ?',
        )
        .get(campaignId(), victim) as Record<string, unknown>;
      db.prepare(
        'DELETE FROM campaign_unit_construction WHERE campaign_id = ? AND unit_id = ?',
      ).run(campaignId(), victim);
      db.prepare(
        `INSERT INTO campaign_unit_construction
           (campaign_id, unit_id, unit_ref, unit_source, source_version, data, digest)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        row.campaign_id,
        row.unit_id,
        row.unit_ref,
        row.unit_source,
        row.source_version,
        customCopy(unitRef, 2),
        row.digest,
      );

      await expectRefusedBeforeWrites(
        {
          scenarioId,
          contractId: campaignMeta.contractId,
          encounterId: bridgedEncounter.id,
        },
        /could not be verified/,
      );
    });

    it('refuses before any write when the roster names another revision than its assignment', async () => {
      const { scenarioId, bridgedEncounter, campaignMeta } =
        await bridgeOneScenario();
      const unitRef = createLibraryUnit();
      bindRosterToCustom(unitRef, () => 1);
      useCampaignRosterStore.setState({
        units: useCampaignRosterStore
          .getState()
          .units.map((unit) => ({ ...unit, sourceVersion: 2 })),
      });

      await expectRefusedBeforeWrites(
        {
          scenarioId,
          contractId: campaignMeta.contractId,
          encounterId: bridgedEncounter.id,
        },
        /does not match the roster/,
      );
    });

    it.each([false, true])(
      'adapts the bound built-in even if the catalog differs (changed = %s)',
      async (edited) => {
        const { scenarioId, bridgedEncounter, campaignMeta } =
          await bridgeOneScenario();
        const db = getSQLiteService().getDatabase();
        const expected = new Map<string, unknown>();
        for (const unit of useCampaignRosterStore.getState().units) {
          if (!unit.unitRef) continue;
          const live = getNodeCanonicalUnitService().getByIdSync(unit.unitRef);
          if (!live) throw new Error(`${unit.unitRef} missing from catalog`);
          const copy = edited
            ? { ...live, movement: { ...Object(live.movement), walk: 5 } }
            : live;
          expected.set(live.id, copy);
          writeCampaignUnitConstruction(db, {
            campaignId: campaignId(),
            unitId: unit.unitId,
            unitRef: unit.unitRef,
            unitSource: 'canonical',
            data: JSON.stringify(copy),
          });
        }
        const handoff = {
          scenarioId,
          contractId: campaignMeta.contractId,
          encounterId: bridgedEncounter.id,
        };
        jest.mocked(adaptUnitFromData).mockClear();
        expect(await runFastForwardBattle(handoff)).not.toBeNull();
        const adapted = jest
          .mocked(adaptUnitFromData)
          .mock.calls.filter(
            ([, options]) => options?.side === GameSide.Player,
          );
        expect(adapted.length).toBeGreaterThan(0);
        for (const [design] of adapted)
          expect(design).toEqual(expected.get(design.id));
      },
    );
  });

  it('blocks a custom roster unit before materializing a fast-forward encounter', async () => {
    const fixture = buildFastForwardFixture({ useRoleBasedSalaries: false });
    const store = useCampaignStore();
    store.getState().switchCampaign(fixture.campaign);
    const dayOneReport = await store.getState().advanceDay();
    const afterDayOne = dayOneReport?.campaign as ICampaignWithBridgeState;
    const scenarioId = afterDayOne.bridgedScenarioIds?.[0] ?? '';
    const bridged = afterDayOne.bridgedEncounters?.[scenarioId];
    useCampaignRosterStore.setState({
      units: useCampaignRosterStore.getState().units.map((unit) => ({
        ...unit,
        unitSource: 'custom',
      })),
    });
    await expect(
      runFastForwardBattle({
        scenarioId,
        contractId: bridged?.campaignMeta?.contractId ?? '',
        encounterId: bridged?.id ?? '',
      }),
    ).rejects.toThrow('cannot launch yet');
  });
});
