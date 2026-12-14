/**
 * Browser launch entry: a campaign-linked pre-battle launch binds each
 * roster-linked slot to its assigned revision through the real session
 * builder and adapter, and the launched session recovers that revision.
 *
 * @spec openspec/changes/preserve-design-and-campaign-unit-identity/specs/unit-entity-model/spec.md
 */

import type { NextRouter } from 'next/router';

import { act, renderHook } from '@testing-library/react';

import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { IGameSession, IGameUnit } from '@/types/gameplay';

import { persistInteractiveLaunchRecoveryLog } from '@/engine/InteractiveSession.persistence';
import { deriveAdaptedUnitsFromSession } from '@/engine/InteractiveSession.recovery';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { fetchAssignedDesign } from '@/services/campaignPersistence/fetchAssignedDesign';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { uninstallCampaignPersistenceWiring } from '@/stores/campaign/campaignPersistenceWiring';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import {
  ForcePosition,
  ForceStatus,
  ForceType,
  type IForce,
} from '@/types/force';
import { GameSide } from '@/types/gameplay';
import { createGameSession } from '@/utils/gameplay/gameSession';

import atlas from '../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import { usePreBattleLaunch, type BattleMode } from '../usePreBattleLaunch';

function sessionFrom(units: readonly IGameUnit[]): IGameSession {
  return createGameSession(
    {
      mapRadius: 7,
      turnLimit: 30,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    units,
    { id: 'revision-session', createdAt: '2026-12-12T00:00:00.000Z' },
  );
}

jest.mock('@/engine/GameEngine', () => ({
  GameEngine: jest.fn().mockImplementation(() => ({
    runToCompletion: (
      _player: unknown,
      _opponent: unknown,
      units: readonly IGameUnit[],
    ) => sessionFrom(units),
    createInteractiveSession: (
      _player: unknown,
      _opponent: unknown,
      units: readonly IGameUnit[],
    ) => {
      const session = sessionFrom(units);
      return { getSession: () => session };
    },
  })),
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
jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({
    getById: jest.fn(async (id: string) =>
      id === 'atlas-as7-d' ? { ...atlas, id } : null,
    ),
  }),
}));
jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: { getById: jest.fn(), getVersion: jest.fn() },
}));

const DESIGN = 'custom-launch-atlas';
jest.mock('@/services/campaignPersistence/fetchAssignedDesign', () => ({
  fetchAssignedDesign: jest.fn(),
}));
const CAMPAIGN = 'campaign-revision';

function revision(leftArm: number) {
  return {
    ...atlas,
    id: DESIGN,
    armor: {
      ...atlas.armor,
      allocation: { ...atlas.armor.allocation, LEFT_ARM: leftArm },
    },
  };
}

let latest = revision(30);

function force(id: string, unitId: string, rosterUnitId?: string): IForce {
  return {
    id,
    name: id,
    forceType: ForceType.Lance,
    status: ForceStatus.Active,
    childIds: [],
    assignments: [
      {
        id: `${id}-1`,
        pilotId: null,
        unitId,
        position: ForcePosition.Member,
        slot: 1,
        ...(rosterUnitId ? { rosterUnitId } : {}),
      },
    ],
    stats: {
      totalBV: 0,
      totalTonnage: 0,
      assignedPilots: 0,
      assignedUnits: 1,
      emptySlots: 3,
      averageSkill: { gunnery: 4, piloting: 5 },
    },
    createdAt: '2026-12-12T00:00:00.000Z',
    updatedAt: '2026-12-12T00:00:00.000Z',
  };
}

function loadRoster(campaignId: string): void {
  useCampaignRosterStore.setState({
    campaignId,
    units: [
      {
        unitId: 'roster-v1',
        unitRef: DESIGN,
        unitSource: 'custom',
        sourceVersion: 1,
        unitName: 'Pinned Atlas',
        chassisVariant: 'Atlas',
        readiness: 'Ready',
      } as IRosterUnitProjection,
    ],
  });
}

function launchHook(
  linkage?: { campaignId: string; scenarioId: string },
  ref = DESIGN,
) {
  const setSession = jest.fn();
  const setInteractiveSession = jest.fn();
  const showToast = jest.fn();
  const { result } = renderHook(() =>
    usePreBattleLaunch({
      playerForce: force('player', ref, 'roster-v1'),
      opponentForce: force('opfor', 'atlas-as7-d'),
      pilots: [],
      mapConfig: undefined,
      linkage,
      router: { push: jest.fn(async () => true) } as unknown as NextRouter,
      setSession,
      setInteractiveSession,
      setSpectatorMode: jest.fn(),
      setIsResolving: jest.fn(),
      showToast,
    }),
  );
  const launched = (): IGameSession | undefined =>
    setSession.mock.calls[0]?.[0] ??
    (
      setInteractiveSession.mock.calls[0]?.[0] as
        | { getSession(): IGameSession }
        | undefined
    )?.getSession();
  return { result, launched, showToast };
}

beforeEach(() => {
  jest
    .mocked(fetchAssignedDesign)
    .mockReset()
    .mockResolvedValue({ kind: 'unbound' });
  latest = revision(30);
  jest
    .mocked(customUnitApiService.getById)
    .mockReset()
    .mockImplementation(async () => latest as never);
  jest
    .mocked(customUnitApiService.getVersion)
    .mockReset()
    .mockImplementation(async (_id, version) =>
      version === 1 ? ({ version, data: revision(34) } as never) : null,
    );
  useCampaignRosterStore.getState().reset();
});

describe('usePreBattleLaunch campaign revision binding', () => {
  it.each<BattleMode>(['auto', 'interactive', 'spectator'])(
    'seeds the assigned built-in recovery identity before %s play',
    async (mode) => {
      loadRoster(CAMPAIGN);
      useCampaignStore().setState({
        campaign: { ...buildPopulatedCampaign(), id: CAMPAIGN },
      });
      const unit = {
        ...useCampaignRosterStore.getState().units[0],
        unitSource: 'canonical' as const,
        unitRef: atlas.id,
      };
      useCampaignRosterStore.setState({ units: [unit] });
      const digest = 'a'.repeat(64);
      jest.mocked(fetchAssignedDesign).mockResolvedValue({
        kind: 'bound',
        unitSource: 'canonical',
        design: atlas as never,
        digest,
      });
      const persist = jest.mocked(persistInteractiveLaunchRecoveryLog);
      persist.mockClear();
      const hook = launchHook(
        { campaignId: CAMPAIGN, scenarioId: 'scn-1' },
        atlas.id,
      );
      await act(async () => hook.result.current(mode));
      expect(hook.showToast).not.toHaveBeenCalledWith(
        expect.objectContaining({ variant: 'error' }),
      );
      expect(persist).toHaveBeenCalledTimes(1);
      const [session, , assignments] = persist.mock.calls[0];
      expect(assignments).toEqual([
        {
          sessionUnitId: session.units[0].id,
          unit: {
            unitId: unit.unitId,
            unitRef: atlas.id,
            unitSource: 'canonical',
            sourceVersion: 1,
          },
          digest,
        },
      ]);
    },
  );
  it('can launch a deleted library design from the stored campaign copy', async () => {
    loadRoster(CAMPAIGN);
    useCampaignStore().setState({
      campaign: { ...buildPopulatedCampaign(), id: CAMPAIGN },
    });
    jest.mocked(customUnitApiService.getVersion).mockResolvedValue(null);
    jest.mocked(fetchAssignedDesign).mockResolvedValue({
      kind: 'bound',
      unitSource: 'custom',
      design: revision(25),
      digest: 'a'.repeat(64),
    });
    const hook = launchHook({ campaignId: CAMPAIGN, scenarioId: 'scn-1' });
    await act(async () => hook.result.current('interactive'));
    expect(fetchAssignedDesign).toHaveBeenCalledWith(
      CAMPAIGN,
      expect.objectContaining({ unitId: 'roster-v1' }),
    );
    expect(hook.launched()?.units[0].customUnitDefinition).toMatchObject({
      armor: { allocation: { LEFT_ARM: 25 } },
    });
    expect(customUnitApiService.getVersion).not.toHaveBeenCalled();
  });
  afterEach(() => {
    uninstallCampaignPersistenceWiring();
    useCampaignPersistenceStore.getState().reset();
    resetCampaignStore();
    localStorage.clear();
    jest.restoreAllMocks();
  });

  describe('direct encounter links', () => {
    it('stops before reading a design if the campaign cannot be loaded', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValue({ ok: false, status: 404 } as Response);
      const hook = launchHook({ campaignId: CAMPAIGN, scenarioId: 'scn-1' });
      await act(async () => hook.result.current('interactive'));
      expect(hook.launched()).toBeUndefined();
      expect(hook.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: 'error' }),
      );
      expect(customUnitApiService.getById).not.toHaveBeenCalled();
      expect(customUnitApiService.getVersion).not.toHaveBeenCalled();
    });

    it.each([
      ['canonical', 'atlas-as7-d', 'neither'],
      ['custom', DESIGN, 'neither'],
      ['custom', DESIGN, 'campaign'],
      ['custom', DESIGN, 'roster'],
    ] as const)(
      'loads the missing %s roster before launch (ref %s, cached %s)',
      async (unitSource, unitRef, cached) => {
        const campaign = { ...buildPopulatedCampaign(), id: CAMPAIGN };
        loadRoster(CAMPAIGN);
        const unit = useCampaignRosterStore.getState().units[0];
        if (cached !== 'roster') useCampaignRosterStore.getState().reset();
        const saved = buildSerializedCampaign(campaign, 'device', 4, {
          campaignId: CAMPAIGN,
          units: [{ ...unit, unitSource, unitRef }],
          pilots: [],
          missions: [],
          activeMissionId: null,
          missionCount: 0,
        });
        if (cached === 'campaign')
          useCampaignStore().setState({
            campaign,
            cachedCampaignKey: {
              instanceId: saved.instanceId,
              revision: saved.version,
            },
          });
        const fetch = jest.spyOn(global, 'fetch').mockResolvedValue({
          ok: true,
          status: 200,
          json: async () => saved,
        } as Response);
        const hook = launchHook(
          { campaignId: CAMPAIGN, scenarioId: 'scn-1' },
          unitRef,
        );
        await act(async () => hook.result.current('interactive'));
        expect(fetch).toHaveBeenCalledWith(
          '/api/campaigns/' + CAMPAIGN,
          expect.anything(),
        );
        expect(useCampaignStore().getState().campaign?.id).toBe(CAMPAIGN);
        expect(useCampaignRosterStore.getState().campaignId).toBe(CAMPAIGN);
        const player = hook
          .launched()
          ?.units.find((unit) => unit.side === GameSide.Player);
        expect(player?.unitRef).toBe(unitRef);
        if (unitSource === 'custom')
          expect(player?.customUnitDefinition).toMatchObject({
            armor: { allocation: { LEFT_ARM: 34 } },
          });
        expect(customUnitApiService.getById).not.toHaveBeenCalled();
      },
    );
  });

  it.each<BattleMode>(['auto', 'interactive'])(
    '%s launch fights the assigned v1 and recovers it after the latest save changes',
    async (mode) => {
      loadRoster(CAMPAIGN);
      useCampaignStore().setState({
        campaign: { ...buildPopulatedCampaign(), id: CAMPAIGN },
      });
      const hook = launchHook({ campaignId: CAMPAIGN, scenarioId: 'scn-1' });

      await act(async () => hook.result.current(mode));

      const session = hook.launched();
      expect(hook.showToast).not.toHaveBeenCalledWith(
        expect.objectContaining({ variant: 'error' }),
      );
      const player = session?.units.find(
        (unit) => unit.side === GameSide.Player,
      );
      expect(player?.customUnitDefinition).toMatchObject({
        armor: { allocation: { LEFT_ARM: 34 } },
      });
      expect(customUnitApiService.getVersion).toHaveBeenCalledWith(DESIGN, 1);
      expect(customUnitApiService.getById).not.toHaveBeenCalled();

      latest = revision(12);
      jest.mocked(customUnitApiService.getVersion).mockResolvedValue(null);
      const recovered = await deriveAdaptedUnitsFromSession(
        session as IGameSession,
        () => Promise.resolve(latest),
      );
      expect(
        recovered.find((unit) => unit.side === GameSide.Player)?.armor.left_arm,
      ).toBe(34);
    },
  );

  it('refuses a roster-linked slot when the loaded roster belongs to another campaign', async () => {
    loadRoster('some-other-campaign');
    const hook = launchHook({ campaignId: CAMPAIGN, scenarioId: 'scn-1' });

    await act(async () => hook.result.current('auto'));

    expect(hook.launched()).toBeUndefined();
    expect(hook.showToast).toHaveBeenCalledWith({
      message: expect.stringMatching(/linked campaign roster is not loaded/),
      variant: 'error',
    });
    expect(customUnitApiService.getById).not.toHaveBeenCalled();
  });

  it('keeps a launch with no campaign link on the current save', async () => {
    loadRoster(CAMPAIGN);
    const hook = launchHook();

    await act(async () => hook.result.current('auto'));

    expect(
      hook.launched()?.units.find((unit) => unit.side === GameSide.Player)
        ?.customUnitDefinition,
    ).toMatchObject({ armor: { allocation: { LEFT_ARM: 30 } } });
    expect(customUnitApiService.getVersion).not.toHaveBeenCalled();
  });
});
