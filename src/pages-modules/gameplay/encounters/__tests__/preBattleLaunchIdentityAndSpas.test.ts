/**
 * Pre-battle force/skirmish launch identity normalization (G5) and trusted
 * assigned-pilot SPA projection (G6).
 */

import type { NextRouter } from 'next/router';

import '@/lib/p2p/localBattleHost';
import { act, renderHook } from '@testing-library/react';

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { CampaignRosterBinding } from '@/lib/battle-session/preBattleSessionBuilder';
import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { IEncounter } from '@/types/encounter';
import type { IForce } from '@/types/force';
import type { IPilot } from '@/types/pilot';
import type { ISkirmishLaunchConfig } from '@/utils/gameplay/preBattleSessionBuilder';

import { GameEngine } from '@/engine/GameEngine';
import { deriveAdaptedUnitsFromSession } from '@/engine/InteractiveSession.recovery';
import { buildPreparedBattleData } from '@/lib/battle-session/preBattleSessionBuilder';
import { fetchAssignedDesign } from '@/lib/campaign/fetchAssignedDesign';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { usePreBattleLaunch } from '@/pages-modules/gameplay/encounters/usePreBattleLaunch';
import { usePreBattleSkirmish } from '@/pages-modules/gameplay/encounters/usePreBattleSkirmish';
import { buildGameUnitsFromEncounter } from '@/services/encounter/encounterToGameSession';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { uninstallCampaignPersistenceWiring } from '@/stores/campaign/campaignPersistenceWiring';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import {
  EncounterStatus,
  TerrainPreset,
  VictoryConditionType,
} from '@/types/encounter';
import { ForcePosition, ForceStatus, ForceType } from '@/types/force';
import { GameSide, RangeBracket } from '@/types/gameplay';
import { DEFAULT_HOUSE_RULES_DRAFT } from '@/types/gameplay/HouseRules';
import { PilotStatus, PilotType } from '@/types/pilot';
import { resolveBattleMechAmmoExplosionPilotDamage } from '@/utils/gameplay/ammoTracking';
import { reviewHouseRules } from '@/utils/gameplay/houseRules';
import { buildFromSkirmishConfig } from '@/utils/gameplay/preBattleSessionBuilder';
import { getConsciousnessCheckModifier } from '@/utils/gameplay/spaModifiers';

import atlasJson from '../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';

const atlas = atlasJson as unknown as IFullUnit;
const CUSTOM_MECH_ID = 'custom-alias-atlas';

jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({
    getIndex: async () => [],
    getById: jest.fn(async (id: string) => {
      if (id === 'atlas-as7-d' || id === 'battlemechs:atlas-as7-d') {
        return { ...atlas, id: 'atlas-as7-d' };
      }
      return null;
    }),
  }),
}));

jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: {
    getById: jest.fn(),
    getVersion: jest.fn(),
  },
}));

jest.mock('@/lib/campaign/fetchAssignedDesign', () => ({
  fetchAssignedDesign: jest.fn(),
}));

jest.mock('@/engine/InteractiveSession.persistence', () => ({
  persistInteractiveLaunchRecoveryLog: jest.fn(async () => undefined),
}));

jest.mock('@/services/encounter/encounterLifecycleClient', () => ({
  linkEncounterSession: jest.fn(async () => undefined),
  completeEncounterSession: jest.fn(async () => undefined),
}));

jest.mock('@/stores/campaign/campaignBattleUnitManifests', () => ({
  recordCampaignBattleUnitManifest: jest.fn(() => true),
}));

function makeCustomAtlas(leftArm: number): IFullUnit {
  return {
    ...atlas,
    id: CUSTOM_MECH_ID,
    armor: {
      ...atlasJson.armor,
      allocation: { ...atlasJson.armor.allocation, LEFT_ARM: leftArm },
    },
  } as unknown as IFullUnit;
}

function makeForce(
  id: string,
  slots: readonly {
    unitId: string;
    pilotId?: string | null;
    rosterUnitId?: string;
    campaignId?: string;
  }[],
): IForce {
  return {
    id,
    name: id,
    forceType: ForceType.Lance,
    status: ForceStatus.Active,
    childIds: [],
    assignments: slots.map((slot, index) => ({
      id: `${id}-slot-${index + 1}`,
      pilotId: slot.pilotId ?? null,
      unitId: slot.unitId,
      position: ForcePosition.Member,
      slot: index + 1,
      ...(slot.rosterUnitId ? { rosterUnitId: slot.rosterUnitId } : {}),
      ...(slot.campaignId ? { campaignId: slot.campaignId } : {}),
    })),
    stats: {
      totalBV: 0,
      totalTonnage: 0,
      assignedPilots: slots.filter((slot) => Boolean(slot.pilotId)).length,
      assignedUnits: slots.length,
      emptySlots: 0,
      averageSkill: { gunnery: 3, piloting: 4 },
    },
    createdAt: '2026-12-13T00:00:00.000Z',
    updatedAt: '2026-12-13T00:00:00.000Z',
  };
}

function makePilot(id: string, overrides: Partial<IPilot> = {}): IPilot {
  return {
    id,
    name: `Pilot ${id}`,
    callsign: `Callsign ${id}`,
    type: PilotType.Persistent,
    status: PilotStatus.Active,
    skills: { gunnery: 3, piloting: 4 },
    wounds: 0,
    abilities: [],
    createdAt: '2026-12-13T00:00:00.000Z',
    updatedAt: '2026-12-13T00:00:00.000Z',
    ...overrides,
  };
}

function makeEncounter(): IEncounter {
  return {
    id: 'enc-g5-g6',
    name: 'Identity & SPA Launch Test',
    status: EncounterStatus.Ready,
    mapConfig: {
      radius: 5,
      terrain: TerrainPreset.Clear,
      playerDeploymentZone: 'south',
      opponentDeploymentZone: 'north',
    },
    victoryConditions: [{ type: VictoryConditionType.DestroyAll }],
    optionalRules: [],
    createdAt: '2026-12-13T00:00:00.000Z',
    updatedAt: '2026-12-13T00:00:00.000Z',
  };
}

const OPPONENT_FORCE = makeForce('opfor', [{ unitId: 'atlas-as7-d' }]);

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(fetchAssignedDesign).mockResolvedValue({ kind: 'unbound' });
  jest
    .mocked(customUnitApiService.getById)
    .mockResolvedValue(makeCustomAtlas(20) as never);
  jest
    .mocked(customUnitApiService.getVersion)
    .mockImplementation(async (_id, version) =>
      version === 1
        ? ({ version: 1, data: makeCustomAtlas(34) } as never)
        : null,
    );
  useCampaignRosterStore.getState().reset();
});

afterEach(() => {
  uninstallCampaignPersistenceWiring();
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
  localStorage.clear();
});

/** The pinned custom Atlas on `campaignId`'s roster, with that campaign open. */
function seedCustomRoster(campaignId: string, unitId: string): void {
  useCampaignStore().setState({
    campaign: { ...buildPopulatedCampaign(), id: campaignId },
  });
  useCampaignRosterStore.setState({
    campaignId,
    units: [
      {
        unitId,
        unitRef: CUSTOM_MECH_ID,
        unitSource: 'custom',
        sourceVersion: 1,
        unitName: 'Pinned Custom Atlas',
        chassisVariant: 'AS7-D',
        readiness: 'Ready',
      } as IRosterUnitProjection,
    ],
  });
}

type LaunchProps = Parameters<typeof usePreBattleLaunch>[0];

/** The launch hook with a neutral page around it; a case passes what it varies. */
function renderLaunch(
  props: Partial<LaunchProps> & Pick<LaunchProps, 'playerForce' | 'linkage'>,
) {
  return renderHook(() =>
    usePreBattleLaunch({
      opponentForce: OPPONENT_FORCE,
      mapConfig: makeEncounter().mapConfig,
      pilots: [],
      router: { push: jest.fn(async () => true) } as unknown as NextRouter,
      setSession: jest.fn(),
      setInteractiveSession: jest.fn(),
      setSpectatorMode: jest.fn(),
      setIsResolving: jest.fn(),
      showToast: jest.fn(),
      ...props,
    }),
  );
}

describe('G5: Pre-battle launch unit-reference identity normalization', () => {
  it('accepts battlemechs:<id> alias against bare roster unitRef and recovers bound canonical snapshot cleanly', async () => {
    const binding: CampaignRosterBinding = {
      unitId: 'ru-atlas-1',
      unitRef: 'atlas-as7-d',
      unitSource: 'canonical',
    };
    const boundCopy = {
      kind: 'bound' as const,
      unitSource: 'canonical' as const,
      design: {
        ...atlas,
        movement: { ...atlasJson.movement, walk: 5 },
      } as unknown as IFullUnit,
      digest: 'a'.repeat(64),
    };

    const prepared = await buildPreparedBattleData({
      playerForce: makeForce('player', [
        { unitId: 'battlemechs:atlas-as7-d', rosterUnitId: 'ru-atlas-1' },
      ]),
      opponentForce: OPPONENT_FORCE,
      pilots: [],
      campaignRoster: [binding],
      readCampaignDesign: () => boundCopy,
    });

    expect(prepared.playerAdapted[0]?.walkMP).toBe(5);
    expect(prepared.gameUnits[0]?.unitRef).toBe('atlas-as7-d');
    expect(prepared.assignedCatalogUnits).toHaveLength(1);

    const engine = new GameEngine({
      seed: 77,
      mapRadius: 5,
      houseRules: reviewHouseRules({
        ...DEFAULT_HOUSE_RULES_DRAFT,
        revision: 1,
      }).recorded,
    });
    const session = engine
      .createInteractiveSession(
        prepared.playerAdapted,
        prepared.opponentAdapted,
        prepared.gameUnits,
        { campaignId: 'camp-alias' },
      )
      .getSession();

    jest.mocked(fetchAssignedDesign).mockResolvedValue(boundCopy);
    const recovered = await deriveAdaptedUnitsFromSession(
      session,
      undefined,
      prepared.assignedCatalogUnits,
    );
    expect(
      recovered.find((unit) => unit.side === GameSide.Player)?.walkMP,
    ).toBe(5);
  });

  it('accepts reverse BattleMech alias and custom BattleMech alias while preserving pinned revision', async () => {
    const preparedCanonical = await buildPreparedBattleData({
      playerForce: makeForce('player', [
        { unitId: 'atlas-as7-d', rosterUnitId: 'ru-canon' },
      ]),
      opponentForce: OPPONENT_FORCE,
      pilots: [],
      campaignRoster: [
        {
          unitId: 'ru-canon',
          unitRef: 'battlemechs:atlas-as7-d',
          unitSource: 'canonical',
        },
      ],
    });
    expect(preparedCanonical.playerAdapted).toHaveLength(1);

    const preparedCustom = await buildPreparedBattleData({
      playerForce: makeForce('player', [
        { unitId: `battlemechs:${CUSTOM_MECH_ID}`, rosterUnitId: 'ru-custom' },
      ]),
      opponentForce: OPPONENT_FORCE,
      pilots: [],
      campaignRoster: [
        {
          unitId: 'ru-custom',
          unitRef: CUSTOM_MECH_ID,
          unitSource: 'custom',
          sourceVersion: 1,
        },
      ],
    });
    expect(preparedCustom.playerAdapted[0]?.armor.left_arm).toBe(34);
    expect(customUnitApiService.getVersion).toHaveBeenCalledWith(
      CUSTOM_MECH_ID,
      1,
    );
    expect(customUnitApiService.getById).not.toHaveBeenCalled();
  });

  it.each<[string, string, string]>([
    [
      'cross-family vehicle vs mech collision',
      'vehicles:atlas-as7-d',
      'atlas-as7-d',
    ],
    [
      'cross-family aerospace vs vehicle collision',
      'aerospace:tomahawk-c',
      'vehicles:tomahawk-c',
    ],
    ['mismatched BattleMech design', 'marauder-mad-3r', 'atlas-as7-d'],
    ['malformed empty family ref', 'vehicles:', 'atlas-as7-d'],
    ['unknown family ref', 'invalid:atlas-as7-d', 'atlas-as7-d'],
  ])('refuses %s in rosterBinding', async (_label, slotUnitId, rosterRef) => {
    await expect(
      buildPreparedBattleData({
        playerForce: makeForce('player', [
          { unitId: slotUnitId, rosterUnitId: 'ru-1' },
        ]),
        opponentForce: OPPONENT_FORCE,
        pilots: [],
        campaignRoster: [
          {
            unitId: 'ru-1',
            unitRef: rosterRef,
            unitSource: 'canonical',
          },
        ],
      }),
    ).rejects.toThrow();
  });

  it('usePreBattleLaunch falls back to single slot-level assignment.campaignId when linkage.campaignId is absent', async () => {
    const campaignId = 'camp-slot-only';
    seedCustomRoster(campaignId, 'ru-slot-v1');
    jest.mocked(fetchAssignedDesign).mockResolvedValue({
      kind: 'bound',
      unitSource: 'custom',
      design: makeCustomAtlas(27) as unknown as Record<string, unknown>,
      digest: 'b'.repeat(64),
    });

    let launchedSession: InteractiveSession | undefined;
    const showToast = jest.fn();
    const { result } = renderLaunch({
      playerForce: makeForce('player', [
        {
          unitId: `battlemechs:${CUSTOM_MECH_ID}`,
          rosterUnitId: 'ru-slot-v1',
          campaignId,
        },
      ]),
      mapConfig: {
        ...makeEncounter().mapConfig,
        minefields: { count: 8, density: 10 },
      },
      linkage: { encounterId: 'enc-slot-only' },
      reviewedRules: {
        campaignId,
        encounterId: 'enc-slot-only',
        selection: { ...DEFAULT_HOUSE_RULES_DRAFT, revision: 4 },
      },
      setInteractiveSession: (session) => {
        launchedSession = session;
      },
      showToast,
      seedOverride: 11,
    });

    await act(async () => result.current('interactive'));

    expect(showToast).not.toHaveBeenCalledWith(
      expect.objectContaining({ variant: 'error' }),
    );
    expect(launchedSession?.getSession().config).toMatchObject({
      campaignId,
      houseRules: { sourceRevision: 4 },
      seed: 11,
    });
    // The encounter's minefield setting reaches the battle that is fought.
    expect(
      Object.keys(launchedSession!.getSession().currentState.minefields ?? {}),
    ).toHaveLength(8);
    expect(fetchAssignedDesign).toHaveBeenCalledWith(
      campaignId,
      expect.objectContaining({
        unitId: 'ru-slot-v1',
        unitRef: CUSTOM_MECH_ID,
      }),
    );
    expect(
      launchedSession?.getSession().units[0]?.customUnitDefinition,
    ).toMatchObject({
      armor: { allocation: { LEFT_ARM: 27 } },
    });
    expect(customUnitApiService.getById).not.toHaveBeenCalled();
  });

  it('usePreBattleLaunch fails closed when slot campaignId conflicts with linkage or sibling slot', async () => {
    const campaignId = 'camp-a';
    seedCustomRoster(campaignId, 'ru-1');

    const showToast = jest.fn();
    const setInteractiveSession = jest.fn();
    const { result } = renderLaunch({
      playerForce: makeForce('player', [
        {
          unitId: CUSTOM_MECH_ID,
          rosterUnitId: 'ru-1',
          campaignId: 'camp-b',
        },
      ]),
      linkage: { encounterId: 'enc-conflict', campaignId },
      setInteractiveSession,
      showToast,
    });

    await act(async () => result.current('interactive'));

    expect(setInteractiveSession).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: 'error' }),
    );
    expect(customUnitApiService.getById).not.toHaveBeenCalled();

    // Also fails closed when sibling roster-linked slots name conflicting campaigns with no linkage.campaignId
    const showToastSibling = jest.fn();
    const setSessionSibling = jest.fn();
    const { result: siblingResult } = renderLaunch({
      playerForce: makeForce('player-mixed', [
        {
          unitId: CUSTOM_MECH_ID,
          rosterUnitId: 'ru-1',
          campaignId: 'camp-a',
        },
        {
          unitId: 'atlas-as7-d',
          rosterUnitId: 'ru-2',
          campaignId: 'camp-b',
        },
      ]),
      linkage: { encounterId: 'enc-sibling-conflict' },
      setInteractiveSession: setSessionSibling,
      showToast: showToastSibling,
    });

    await act(async () => siblingResult.current('interactive'));

    expect(setSessionSibling).not.toHaveBeenCalled();
    expect(showToastSibling).toHaveBeenCalledWith(
      expect.objectContaining({ variant: 'error' }),
    );
    expect(customUnitApiService.getById).not.toHaveBeenCalled();
  });

  it('usePreBattleSkirmish deduplicates BattleMech aliases while keeping cross-family collisions distinct', () => {
    const { result } = renderHook(() =>
      usePreBattleSkirmish({
        encounter: makeEncounter(),
        router: { push: jest.fn(async () => true) } as unknown as NextRouter,
        setInteractiveSession: jest.fn(),
        showToast: jest.fn(),
      }),
    );

    const pilot = makePilot('p-skirmish');
    act(() => {
      result.current.addPlayerUnit({
        unitId: 'atlas-as7-d',
        designation: 'Atlas AS7-D',
        tonnage: 100,
        bv: 1897,
        pilot: null,
      });
      // Explicit battlemechs: alias of the same BattleMech must not duplicate
      result.current.addPlayerUnit({
        unitId: 'battlemechs:atlas-as7-d',
        designation: 'Atlas AS7-D',
        tonnage: 100,
        bv: 1897,
        pilot: null,
      });
    });
    expect(result.current.playerUnits).toHaveLength(1);

    // Assigning pilot and removing unit via battlemechs: alias matches the bare slot
    act(() => {
      result.current.assignPlayerPilot('battlemechs:atlas-as7-d', pilot);
    });
    expect(result.current.playerUnits[0]?.pilot?.pilotId).toBe('p-skirmish');

    act(() => {
      result.current.removePlayerUnit('battlemechs:atlas-as7-d');
    });
    expect(result.current.playerUnits).toHaveLength(0);

    // Cross-family collision (BattleMech vs Aerospace Tomahawk C) remains distinct
    act(() => {
      result.current.addPlayerUnit({
        unitId: 'tomahawk-c',
        designation: 'Tomahawk C',
        tonnage: 100,
        bv: 2500,
        pilot: null,
      });
      result.current.addPlayerUnit({
        unitId: 'aerospace:tomahawk-c',
        designation: 'Tomahawk C (aerospace)',
        tonnage: 45,
        bv: 1200,
        pilot: null,
      });
    });
    expect(result.current.playerUnits).toHaveLength(2);
  });
});

describe('G6: Trusted assigned-pilot SPA projection into combat launches', () => {
  it('projects trusted assigned pilot SPAs and designations into buildPreparedBattleData and InteractiveSession, filtering untrusted/prototype IDs', async () => {
    const pilot = makePilot('p-ace', {
      abilities: [
        {
          abilityId: 'weapon-specialist',
          acquiredDate: '2026-12-13T00:00:00.000Z',
          designation: {
            kind: 'weapon_type',
            weaponTypeId: 'medium_laser',
            displayLabel: 'Medium Laser',
          },
        },
        { abilityId: 'sniper', acquiredDate: '2026-12-13T00:00:00.000Z' },
        {
          abilityId: 'maneuvering_ace',
          acquiredDate: '2026-12-13T00:00:00.000Z',
        },
        {
          abilityId: 'forward_observer',
          acquiredDate: '2026-12-13T00:00:00.000Z',
        },
        {
          abilityId: 'cool-under-fire',
          acquiredDate: '2026-12-13T00:00:00.000Z',
        },
        { abilityId: 'sniper', acquiredDate: '2026-12-13T00:00:00.000Z' },
        {
          abilityId: 'bogus-untrusted-spa',
          acquiredDate: '2026-12-13T00:00:00.000Z',
          designation: {
            kind: 'weapon_category',
            category: 'energy',
            displayLabel: 'Energy',
          },
        },
        { abilityId: 'toString', acquiredDate: '2026-12-13T00:00:00.000Z' },
        { abilityId: '__proto__', acquiredDate: '2026-12-13T00:00:00.000Z' },
        {
          abilityId: 'edge_when_headhit',
          acquiredDate: '2026-12-13T00:00:00.000Z',
        },
      ],
    });

    const prepared = await buildPreparedBattleData({
      playerForce: makeForce('player', [
        { unitId: 'atlas-as7-d', pilotId: 'p-ace' },
      ]),
      opponentForce: OPPONENT_FORCE,
      pilots: [pilot],
    });

    expect(prepared.gameUnits[0]?.abilities).toEqual([
      'weapon-specialist',
      'sniper',
      'maneuvering_ace',
      'forward_observer',
      'cool-under-fire',
      'edge_when_headhit',
    ]);
    expect(prepared.gameUnits[0]?.designatedWeaponType).toBe('Medium Laser');
    expect(prepared.gameUnits[0]).not.toHaveProperty(
      'designatedWeaponCategory',
    );
    expect(prepared.gameUnits[1]).not.toHaveProperty('abilities');

    const engine = new GameEngine({ seed: 42, mapRadius: 5 });
    const interactive = engine.createInteractiveSession(
      prepared.playerAdapted,
      prepared.opponentAdapted,
      prepared.gameUnits,
    );
    const unitState =
      interactive.getSession().currentState.units[prepared.gameUnits[0].id];
    expect(unitState?.abilities).toEqual([
      'weapon-specialist',
      'sniper',
      'maneuvering_ace',
      'forward_observer',
      'cool-under-fire',
      'edge_when_headhit',
    ]);
    expect(unitState?.designatedWeaponType).toBe('Medium Laser');
    expect(unitState?.edgePointsRemaining).toBe(1);
  });

  it('preserves toughness and iron-will without collapsing into source-backed pain_resistance or iron_man relief', async () => {
    const pilot = makePilot('p-legacy', {
      abilities: [
        { abilityId: 'toughness', acquiredDate: '2026-12-13T00:00:00.000Z' },
        { abilityId: 'iron-will', acquiredDate: '2026-12-13T00:00:00.000Z' },
      ],
    });

    const prepared = await buildPreparedBattleData({
      playerForce: makeForce('player', [
        { unitId: 'atlas-as7-d', pilotId: 'p-legacy' },
      ]),
      opponentForce: OPPONENT_FORCE,
      pilots: [pilot],
    });

    const abilities = prepared.gameUnits[0]?.abilities ?? [];
    expect(abilities).toEqual(['toughness', 'iron-will']);
    expect(prepared.gameUnits[0]?.pilotToughness).toBeUndefined();
    expect(getConsciousnessCheckModifier(abilities)).toBe(0);
    expect(
      resolveBattleMechAmmoExplosionPilotDamage({
        totalDamage: 2,
        pilotAbilities: abilities,
      }),
    ).toBe(2);
  });

  it('projects trusted assigned pilot SPAs through usePreBattleSkirmish and buildFromSkirmishConfig into InteractiveSession', async () => {
    let launchedSession: InteractiveSession | undefined;
    const { result } = renderHook(() =>
      usePreBattleSkirmish({
        encounter: makeEncounter(),
        router: { push: jest.fn(async () => true) } as unknown as NextRouter,
        setInteractiveSession: (session) => {
          launchedSession = session;
        },
        showToast: jest.fn(),
        seedOverride: 99,
      }),
    );

    const playerPilot = makePilot('p-skirmish-spa', {
      abilities: [
        { abilityId: 'jumping-jack', acquiredDate: '2026-12-13T00:00:00.000Z' },
        {
          abilityId: 'range-master',
          acquiredDate: '2026-12-13T00:00:00.000Z',
          designation: {
            kind: 'range_bracket',
            bracket: 'long',
            displayLabel: 'Long Range',
          },
        },
        { abilityId: 'fake-spa', acquiredDate: '2026-12-13T00:00:00.000Z' },
        {
          abilityId: 'atow_combat_sense',
          acquiredDate: '2026-12-13T00:00:00.000Z',
        },
      ],
    });
    const opponentPilot = makePilot('p-opp-plain');

    act(() => {
      result.current.addPlayerUnit({
        unitId: 'atlas-as7-d',
        designation: 'Atlas AS7-D',
        tonnage: 100,
        bv: 1897,
        pilot: null,
      });
      result.current.addOpponentUnit({
        unitId: 'atlas-as7-d',
        designation: 'Atlas AS7-D',
        tonnage: 100,
        bv: 1897,
        pilot: null,
      });
      result.current.assignPlayerPilot('atlas-as7-d', playerPilot);
      result.current.assignOpponentPilot('atlas-as7-d', opponentPilot);
    });

    const config: ISkirmishLaunchConfig = {
      encounterId: 'enc-g5-g6',
      mapRadius: 5,
      terrainPreset: TerrainPreset.Clear,
      player: { units: result.current.playerUnits },
      opponent: { units: result.current.opponentUnits },
      turnLimit: 10,
    };

    await act(async () => result.current.launchSkirmish(config));

    const session = launchedSession?.getSession();
    expect(session?.units[0]?.abilities).toEqual([
      'jumping-jack',
      'range-master',
      'atow_combat_sense',
    ]);
    // The first unit of a side leads it.
    expect(session?.units[0]?.commandsForce).toBe(true);
    expect(session?.units[0]?.designatedRangeBracket).toBe(RangeBracket.Long);
    expect(session?.currentState.units[session.units[0].id]?.abilities).toEqual(
      ['jumping-jack', 'range-master', 'atow_combat_sense'],
    );
    expect(session?.units[1]).not.toHaveProperty('abilities');

    // Direct buildFromSkirmishConfig trust gate drops forged SPA ids
    const directSession = buildFromSkirmishConfig({
      ...config,
      player: {
        units: [
          {
            ...config.player.units[0],
            pilot: {
              ...config.player.units[0].pilot!,
              abilities: ['sniper', 'forged-spa', 'constructor'],
            },
          },
        ],
      },
    });
    expect(directSession.units[0]?.abilities).toEqual(['sniper']);
  });

  it('starts a skirmish played without Edge with no Edge points', async () => {
    let launchedSession: InteractiveSession | undefined;
    const { result } = renderHook(() =>
      usePreBattleSkirmish({
        encounter: makeEncounter(),
        router: { push: jest.fn(async () => true) } as unknown as NextRouter,
        setInteractiveSession: (session) => {
          launchedSession = session;
        },
        showToast: jest.fn(),
        seedOverride: 99,
      }),
    );
    const atlasSelection = {
      unitId: 'atlas-as7-d',
      designation: 'Atlas AS7-D',
      tonnage: 100,
      bv: 1897,
      pilot: {
        pilotId: 'p-edge',
        callsign: 'Edge',
        gunnery: 4,
        piloting: 5,
        abilities: ['edge_when_headhit'],
      },
    };

    await act(async () =>
      result.current.launchSkirmish({
        encounterId: 'enc-edge-off',
        mapRadius: 5,
        terrainPreset: TerrainPreset.Clear,
        player: { units: [atlasSelection] },
        opponent: { units: [atlasSelection] },
        turnLimit: 10,
        optionalRules: ['edge_off'],
      }),
    );

    const session = launchedSession!.getSession();
    expect(
      session.currentState.units[session.units[0].id].edgePointsRemaining,
    ).toBeUndefined();
  });

  it('projects trusted assigned pilot SPAs in buildGameUnitsFromEncounter', () => {
    const playerForce = makeForce('force-p', [
      { unitId: 'atlas-as7-d', pilotId: 'pilot-enc' },
    ]);
    const opponentForce = makeForce('force-o', [{ unitId: 'atlas-as7-d' }]);
    const pilot = makePilot('pilot-enc', {
      abilities: [
        { abilityId: 'sniper', acquiredDate: '2026-12-13T00:00:00.000Z' },
        {
          abilityId: 'not-a-real-spa',
          acquiredDate: '2026-12-13T00:00:00.000Z',
        },
      ],
    });
    const encounter: IEncounter = {
      ...makeEncounter(),
      playerForce: {
        forceId: 'force-p',
        forceName: 'Player',
        totalBV: 1897,
        unitCount: 1,
      },
      opponentForce: {
        forceId: 'force-o',
        forceName: 'Opponent',
        totalBV: 1897,
        unitCount: 1,
      },
    };

    const result = buildGameUnitsFromEncounter(encounter, {
      getForceById: (id) =>
        id === 'force-p'
          ? playerForce
          : id === 'force-o'
            ? opponentForce
            : null,
      getPilotById: (id) => (id === 'pilot-enc' ? pilot : null),
    });

    expect(result.errors).toEqual([]);
    expect(result.units[0]?.abilities).toEqual(['sniper']);
    expect(result.units[1]).not.toHaveProperty('abilities');
  });

  it('keeps pilotAbilityProjection pure and isolated from client/API/Zustand/server modules', () => {
    jest.isolateModules(() => {
      const failOnImport = () => {
        throw new Error(
          'Pilot projection must not load application services or stores',
        );
      };
      jest.doMock('@/services/units/CanonicalUnitService', failOnImport);
      jest.doMock('@/services/units/CustomUnitApiService', failOnImport);
      jest.doMock('@/lib/campaign/fetchAssignedDesign', failOnImport);
      jest.doMock('@/services/persistence/SQLiteService', failOnImport);
      jest.doMock('@/stores/useGameplayStore', failOnImport);
      jest.doMock('@/stores/campaign/useCampaignStore', failOnImport);
      const projection = jest.requireActual<
        typeof import('@/utils/gameplay/pilotAbilityProjection')
      >('@/utils/gameplay/pilotAbilityProjection');
      expect(
        projection.projectAssignedPilotAbilities({
          abilities: [
            { abilityId: 'sniper', acquiredDate: '2026-12-13T00:00:00.000Z' },
            { abilityId: 'toString', acquiredDate: '2026-12-13T00:00:00.000Z' },
          ],
        }),
      ).toEqual({ abilities: ['sniper'] });
    });
  });
});
