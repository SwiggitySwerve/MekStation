/**
 * Browser launch entry: a campaign-linked pre-battle launch binds each
 * roster-linked slot to its assigned revision through the real session
 * builder and adapter, and the launched session recovers that revision.
 */

import type { NextRouter } from 'next/router';

import '@/lib/p2p/localBattleHost';
import { act, renderHook } from '@testing-library/react';

import type { IAdaptedUnit } from '@/engine/types';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { IGameSession, IGameUnit } from '@/types/gameplay';
import type { IPilot } from '@/types/pilot';

import { persistInteractiveLaunchRecoveryLog } from '@/engine/InteractiveSession.persistence';
import { deriveAdaptedUnitsFromSession } from '@/engine/InteractiveSession.recovery';
import { gameUnitsWithAdaptedCombatSeeds } from '@/engine/InteractiveSession.setup';
import { fetchAssignedDesign } from '@/lib/campaign/fetchAssignedDesign';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { type BattleMode } from '@/pages-modules/gameplay/encounters/preBattleLaunchCommit';
import { usePreBattleLaunch } from '@/pages-modules/gameplay/encounters/usePreBattleLaunch';
import {
  linkEncounterSession,
  completeEncounterSession,
} from '@/services/encounter/encounterLifecycleClient';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { recordCampaignBattleUnitManifest } from '@/stores/campaign/campaignBattleUnitManifests';
import { uninstallCampaignPersistenceWiring } from '@/stores/campaign/campaignPersistenceWiring';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import {
  ForcePosition,
  ForceStatus,
  ForceType,
  type IForce,
} from '@/types/force';
import { GameSide } from '@/types/gameplay';
import { DEFAULT_HOUSE_RULES_DRAFT } from '@/types/gameplay/HouseRules';
import { PilotStatus, PilotType } from '@/types/pilot';
import { createGameSession } from '@/utils/gameplay/gameSession';

import atlas from '../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';

/** Like the real engine, gives each unit its construction before it opens. */
function sessionFrom(
  player: readonly IAdaptedUnit[],
  opponent: readonly IAdaptedUnit[],
  units: readonly IGameUnit[],
): IGameSession {
  return createGameSession(
    {
      mapRadius: 7,
      turnLimit: 30,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    gameUnitsWithAdaptedCombatSeeds(units, player, opponent),
    { id: 'revision-session', createdAt: '2026-12-12T00:00:00.000Z' },
  );
}

jest.mock('@/engine/GameEngine', () => ({
  GameEngine: jest.fn().mockImplementation(() => ({
    runToCompletion: (
      player: readonly IAdaptedUnit[],
      opponent: readonly IAdaptedUnit[],
      units: readonly IGameUnit[],
    ) => sessionFrom(player, opponent, units),
    createInteractiveSession: (
      player: readonly IAdaptedUnit[],
      opponent: readonly IAdaptedUnit[],
      units: readonly IGameUnit[],
    ) => {
      const session = sessionFrom(player, opponent, units);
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
    getIndex: async () => [],
    getById: jest.fn(async (id: string) =>
      id === 'atlas-as7-d' ? { ...atlas, id } : null,
    ),
  }),
}));
jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: { getById: jest.fn(), getVersion: jest.fn() },
}));

const DESIGN = 'custom-launch-atlas';
jest.mock('@/lib/campaign/fetchAssignedDesign', () => ({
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

/** The campaign's roster, with the same campaign open in the store. */
function loadLinkedCampaign(): void {
  loadRoster(CAMPAIGN);
  useCampaignStore().setState({
    campaign: { ...buildPopulatedCampaign(), id: CAMPAIGN },
  });
}

function launchHook(
  linkage?: { campaignId: string; scenarioId: string },
  ref = DESIGN,
  pilot?: IPilot,
) {
  const setSession = jest.fn();
  const setInteractiveSession = jest.fn();
  const showToast = jest.fn();
  const push = jest.fn(async () => true);
  const onRetryChange = jest.fn();
  const refreshReview = jest.fn();
  const playerForce = force('player', ref, 'roster-v1');
  const { result, rerender } = renderHook(() =>
    usePreBattleLaunch({
      playerForce: {
        ...playerForce,
        assignments: playerForce.assignments.map((slot) => ({
          ...slot,
          pilotId: pilot?.id ?? null,
        })),
      },
      opponentForce: force('opfor', 'atlas-as7-d'),
      pilots: pilot ? [pilot] : [],
      mapConfig: undefined,
      linkage: linkage ? { ...linkage, encounterId: 'enc-test' } : undefined,
      reviewedRules: linkage
        ? {
            campaignId: linkage.campaignId,
            encounterId: 'enc-test',
            selection: { ...DEFAULT_HOUSE_RULES_DRAFT, revision: 3 },
          }
        : undefined,
      router: { push } as unknown as NextRouter,
      onRetryChange,
      refreshReview,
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
  return {
    result,
    launched,
    showToast,
    push,
    rerender,
    onRetryChange,
    refreshReview,
  };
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
      loadLinkedCampaign();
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
  it.each<BattleMode>(['interactive', 'auto', 'spectator'])(
    'does not record a manifest or publish a rejected campaign %s launch',
    async (mode) => {
      loadLinkedCampaign();
      jest
        .mocked(linkEncounterSession)
        .mockRejectedValueOnce(new Error('Review the saved rules.'));
      jest.mocked(recordCampaignBattleUnitManifest).mockClear();
      jest.mocked(persistInteractiveLaunchRecoveryLog).mockClear();
      const hook = launchHook({ campaignId: CAMPAIGN, scenarioId: 'scn-1' });
      await act(async () => hook.result.current(mode));
      expect(hook.showToast).toHaveBeenCalledWith({
        variant: 'error',
        message: 'Review the saved rules.',
      });
      // One that was fought is stored first: its link may only seem rejected.
      expect(persistInteractiveLaunchRecoveryLog).toHaveBeenCalledTimes(
        mode === 'auto' ? 1 : 0,
      );
      expect(recordCampaignBattleUnitManifest).not.toHaveBeenCalled();
      expect(hook.launched()).toBeUndefined();
    },
  );

  describe('campaign launch acknowledgements', () => {
    beforeEach(() => {
      loadLinkedCampaign();
      jest.mocked(linkEncounterSession).mockClear();
      jest.mocked(completeEncounterSession).mockClear();
      jest.mocked(recordCampaignBattleUnitManifest).mockClear();
      jest.mocked(persistInteractiveLaunchRecoveryLog).mockClear();
    });
    it.each<BattleMode>(['interactive', 'auto', 'spectator'])(
      'retries the same %s launch after a lost acknowledgement',
      async (mode) => {
        const hook = launchHook({ campaignId: CAMPAIGN, scenarioId: 'scn-1' });
        const link = jest.mocked(linkEncounterSession);
        link.mockRejectedValueOnce(new TypeError('Connection lost'));
        await act(async () => hook.result.current(mode));
        const original = link.mock.calls[0][0];
        expect(hook.onRetryChange).toHaveBeenCalledWith({
          encounterId: 'enc-test',
          mode,
        });
        expect(hook.refreshReview).not.toHaveBeenCalled();
        expect(hook.push).not.toHaveBeenCalled();
        hook.rerender();
        await act(async () => hook.result.current(mode));
        expect(link).toHaveBeenCalledTimes(2);
        expect(link.mock.calls[1][0]).toBe(original);
        expect(fetchAssignedDesign).toHaveBeenCalledTimes(1);
        expect(hook.push).toHaveBeenCalledTimes(1);
        expect(hook.onRetryChange).toHaveBeenLastCalledWith(null);
        expect(recordCampaignBattleUnitManifest).toHaveBeenCalledTimes(1);
        expect(persistInteractiveLaunchRecoveryLog).toHaveBeenCalledTimes(1);
      },
    );

    it('retries completion and navigation without re-creating the launch or replaying the outcome', async () => {
      const hook = launchHook({ campaignId: CAMPAIGN, scenarioId: 'scn-1' });
      jest
        .mocked(completeEncounterSession)
        .mockRejectedValueOnce(new TypeError('Lost completion reply'));
      hook.push.mockResolvedValueOnce(false);
      await act(async () => hook.result.current('auto'));
      expect(hook.push).not.toHaveBeenCalled();
      await act(async () => hook.result.current('auto'));
      await act(async () => hook.result.current('auto'));
      expect(linkEncounterSession).toHaveBeenCalledTimes(1);
      expect(completeEncounterSession).toHaveBeenCalledTimes(2);
      expect(hook.push).toHaveBeenCalledTimes(2);
      expect(recordCampaignBattleUnitManifest).toHaveBeenCalledTimes(1);
      expect(persistInteractiveLaunchRecoveryLog).toHaveBeenCalledTimes(1);
    });

    it('keeps recovery writes before the manifest and resumes without issuing a second accepted link', async () => {
      const hook = launchHook({ campaignId: CAMPAIGN, scenarioId: 'scn-1' });
      jest
        .mocked(persistInteractiveLaunchRecoveryLog)
        .mockRejectedValueOnce(new Error('Storage unavailable'));
      await act(async () => hook.result.current('interactive'));
      expect(recordCampaignBattleUnitManifest).not.toHaveBeenCalled();
      await act(async () => hook.result.current('interactive'));
      expect(linkEncounterSession).toHaveBeenCalledTimes(1);
      expect(recordCampaignBattleUnitManifest).toHaveBeenCalledTimes(1);
      expect(persistInteractiveLaunchRecoveryLog).toHaveBeenCalledTimes(2);
    });

    it.each([
      {
        answer: 'a reason',
        status: 409,
        body: '{"success":false,"error":"Review the saved rules."}',
        message: 'Review the saved rules.',
        first: 'interactive',
      },
      {
        answer: 'plain text, before the route runs',
        status: 413,
        body: 'Body exceeded 16mb limit',
        message:
          'The battle could not be saved, because its record is too large.',
        first: 'auto',
      },
    ] as const)(
      'discards a launch refused with $answer and requests a fresh review before building a new attempt',
      async ({ status, body, message, first }) => {
        const hook = launchHook({ campaignId: CAMPAIGN, scenarioId: 'scn-1' });
        const real = jest.requireActual<
          typeof import('@/services/encounter/encounterLifecycleClient')
        >('@/services/encounter/encounterLifecycleClient');
        const link = jest.mocked(linkEncounterSession);
        link.mockImplementationOnce((session, options) =>
          real.linkEncounterSession(
            {
              ...session,
              config: { ...session.config, encounterId: 'enc-test' },
            },
            options,
            async () =>
              ({
                ok: false,
                status,
                json: async () => JSON.parse(body),
              }) as Response,
          ),
        );
        await act(async () => hook.result.current(first));
        expect(hook.refreshReview).toHaveBeenCalledTimes(1);
        expect(hook.showToast).toHaveBeenCalledWith({
          variant: 'error',
          message,
        });
        expect(hook.onRetryChange).toHaveBeenLastCalledWith(null);
        // One that was fought is stored first: its link may only seem refused.
        expect(persistInteractiveLaunchRecoveryLog).toHaveBeenCalledTimes(
          first === 'auto' ? 1 : 0,
        );
        expect(recordCampaignBattleUnitManifest).not.toHaveBeenCalled();
        hook.rerender();
        await act(async () => hook.result.current('interactive'));
        expect(link).toHaveBeenCalledTimes(2);
        expect(link.mock.calls[1][0]).not.toBe(link.mock.calls[0][0]);
        expect(fetchAssignedDesign).toHaveBeenCalledTimes(2);
        expect(completeEncounterSession).not.toHaveBeenCalled();
        expect(hook.showToast).toHaveBeenLastCalledWith({
          variant: 'success',
          message: 'Launching interactive battle...',
        });
        expect(hook.push).toHaveBeenCalledTimes(1);
      },
    );
  });

  it('can launch a deleted library design from the stored campaign copy', async () => {
    loadLinkedCampaign();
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
    // Leave it, or its browser copy is put aside in the next test.
    useCampaignStore().setState({ campaign: null });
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
      ['custom', DESIGN, 'another campaign'],
      ['custom', DESIGN, 'another roster'],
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
        if (cached === 'another campaign')
          useCampaignStore().setState({
            campaign: { ...buildPopulatedCampaign(), id: 'other' },
          });
        if (cached.startsWith('another')) loadRoster('other');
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
      loadLinkedCampaign();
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

  it.each([
    [true, { gunnery: 6, piloting: 7 }],
    [false, { gunnery: 3, piloting: 4 }],
  ])(
    'fights with the skills of the unit’s trade only with the option (%s)',
    async (useTradeSkills, skills) => {
      loadRoster(CAMPAIGN);
      const campaign = buildPopulatedCampaign();
      const entry = {
        pilotId: 'mara',
        pilotName: 'Mara Voss',
        status: CampaignPilotStatus.Active,
        wounds: 0,
        recoveryTime: 0,
        xp: 0,
        campaignXpEarned: 0,
        campaignKills: 0,
        campaignMissions: 0,
        hireDate: new Date('3025-01-01'),
        rankIndex: 0,
        primaryRole: CampaignPersonnelRole.PILOT,
        secondaryRole: CampaignPersonnelRole.VEHICLE_DRIVER,
        tradeSkills: { 'Gunnery/Vehicle': 6, 'Piloting/Ground': 7 },
      };
      useCampaignRosterStore.setState(({ units }) => ({
        units: units.map((unit) => ({ ...unit, pilotId: 'mara' })),
        pilots: [entry],
      }));
      useCampaignStore().setState({
        campaign: {
          ...campaign,
          id: CAMPAIGN,
          options: { ...campaign.options, useTradeSkills },
          unitMaxStates: {
            'roster-v1': {
              unitId: 'roster-v1',
              maxArmorPerLocation: {},
              maxStructurePerLocation: {},
              maxAmmoPerBin: {},
              crewRole: CampaignPersonnelRole.VEHICLE_DRIVER,
            },
          },
        },
      });
      const hook = launchHook(
        { campaignId: CAMPAIGN, scenarioId: 'scn-1' },
        DESIGN,
        {
          id: 'mara',
          name: 'Mara Voss',
          type: PilotType.Persistent,
          status: PilotStatus.Active,
          skills: { gunnery: 3, piloting: 4 },
          wounds: 0,
          abilities: [],
          createdAt: '2026-12-12T00:00:00.000Z',
          updatedAt: '2026-12-12T00:00:00.000Z',
        },
      );
      await act(async () => hook.result.current('interactive'));
      expect(
        hook.launched()?.units.find((unit) => unit.side === GameSide.Player),
      ).toMatchObject(skills);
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

  it('says which changes keep another campaign open and leads to its save card', async () => {
    const other = { ...buildPopulatedCampaign(), id: 'other', name: 'Other' };
    useCampaignStore().setState({ campaign: other });
    loadRoster('other');
    useCampaignPersistenceStore.getState().markDirty();
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: false,
      status: 409,
      json: async () => ({
        kind: 'conflict',
        reason: 'base-state-unavailable',
        recoveryAction: 'resync-to-active-head',
        conflictingFields: [],
        currentVersion: 5,
        current: buildSerializedCampaign(other, 'elsewhere', 5),
      }),
    } as Response);
    const hook = launchHook({ campaignId: CAMPAIGN, scenarioId: 'scn-1' });

    await act(async () => hook.result.current('auto'));

    expect(hook.launched()).toBeUndefined();
    const toast = hook.showToast.mock.lastCall?.[0];
    expect(toast).toMatchObject({
      message: expect.stringMatching(
        /“Other” has unsaved changes that conflict with a newer version/,
      ),
      variant: 'error',
    });
    toast.action.onClick();
    expect(hook.push).toHaveBeenCalledWith(
      '/gameplay/campaigns/other#campaign-save-status',
    );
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
