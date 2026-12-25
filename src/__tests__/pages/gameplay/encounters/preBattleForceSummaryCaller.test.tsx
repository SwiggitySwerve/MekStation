import { cleanup, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IEncounter } from '@/types/encounter';
import type { IForce } from '@/types/force';

import { fetchAssignedDesign } from '@/lib/campaign/fetchAssignedDesign';
import PreBattlePage from '@/pages/gameplay/encounters/[id]/pre-battle';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { createContract } from '@/types/campaign/Mission';
import { TerrainPreset } from '@/types/encounter';
import { ForcePosition, ForceStatus, ForceType } from '@/types/force';
import { Era } from '@/types/temporal/Era';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { serializeCustomVehicleState } from '@/utils/serialization/CustomUnitSerializer';

let mockEncounter: IEncounter;
let mockForces: IForce[];
const mockCampaign = { id: 'camp-1', missions: new Map<string, unknown>() };
const mockCampaignState = { campaign: mockCampaign };

const encounterState = {
  getEncounter: jest.fn(() => mockEncounter),
  loadEncounters: jest.fn().mockResolvedValue(undefined),
  updateEncounter: jest.fn().mockResolvedValue(undefined),
  isLoading: false,
};

const forceState = {
  get forces() {
    return mockForces;
  },
  loadForces: jest.fn().mockResolvedValue(undefined),
};

const pilotState = {
  pilots: [],
  loadPilots: jest.fn().mockResolvedValue(undefined),
};

const gameplayState = {
  setSession: jest.fn(),
  setInteractiveSession: jest.fn(),
  setSpectatorMode: jest.fn(),
};

const syncRoomState = {
  createRoom: jest.fn(),
};

jest.mock('next/router', () => ({
  useRouter: () => ({
    query: { id: 'enc-1', campaignId: 'camp-1' },
    asPath: '/gameplay/encounters/enc-1/pre-battle?campaignId=camp-1',
    push: jest.fn(),
    isReady: true,
  }),
}));

jest.mock('@/components/shared/Toast', () => ({
  useToast: () => ({ showToast: jest.fn() }),
}));

jest.mock('@/stores/useEncounterStore', () => ({
  useEncounterSelector: (selector: (s: typeof encounterState) => unknown) =>
    selector(encounterState),
}));

jest.mock('@/stores/useForceStore', () => ({
  useForceSelector: (selector: (s: typeof forceState) => unknown) =>
    selector(forceState),
}));

jest.mock('@/stores/usePilotStore', () => ({
  usePilotSelector: (selector: (s: typeof pilotState) => unknown) =>
    selector(pilotState),
}));

jest.mock('@/stores/useGameplayStore', () => ({
  useGameplaySelector: (selector: (s: typeof gameplayState) => unknown) =>
    selector(gameplayState),
}));

jest.mock('@/lib/campaign/fetchAssignedDesign', () => ({
  fetchAssignedDesign: jest.fn(),
}));

jest.mock('@/stores/campaign/useCampaignStore', () => ({
  useCampaignStore: () => ({
    getState: () => mockCampaignState,
    getInitialState: () => mockCampaignState,
    subscribe: () => () => undefined,
  }),
}));

jest.mock('@/lib/p2p/useSyncRoomStore', () => ({
  useSyncRoomSelector: (selector: (s: typeof syncRoomState) => unknown) =>
    selector(syncRoomState),
}));

const nodeCatalog = getNodeCanonicalUnitService();

describe('PreBattlePage caller — assigned campaign snapshots and custom units in ForceComparisonPanel', () => {
  const canonicalVehicle = nodeCatalog.getByIdSync('vehicles:ac-2-carrier')!;
  const tankState = mapToVehicleState(canonicalVehicle);
  const assignedSnapshotVehicle: IFullUnit = {
    ...(serializeCustomVehicleState(tankState, {
      id: 'custom-tank-1',
      chassis: 'AC/2 Carrier',
      variant: 'Assigned-V1',
      era: Era.CLAN_INVASION,
    }) as unknown as IFullUnit),
    id: 'custom-tank-1',
    chassis: 'AC/2 Carrier',
    variant: 'Assigned-V1',
  };
  const mutatedLatestVehicle: IFullUnit = {
    ...(serializeCustomVehicleState(
      { ...tankState, jumpMP: 3 },
      {
        id: 'custom-tank-1',
        chassis: 'AC/2 Carrier',
        variant: 'Mutated-V2',
        era: Era.CLAN_INVASION,
      },
    ) as unknown as IFullUnit),
    id: 'custom-tank-1',
    chassis: 'AC/2 Carrier',
    variant: 'Mutated-V2',
  };
  const opponentCustomVehicle: IFullUnit = {
    ...(serializeCustomVehicleState(
      { ...tankState, jumpMP: 2 },
      {
        id: 'custom-opfor-tank',
        chassis: 'AC/2 Carrier',
        variant: 'OpFor-V1',
        era: Era.CLAN_INVASION,
      },
    ) as unknown as IFullUnit),
    id: 'custom-opfor-tank',
    chassis: 'AC/2 Carrier',
    variant: 'OpFor-V1',
  };

  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    originalFetch = globalThis.fetch;
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => null,
    } satisfies Pick<Response, 'ok' | 'status' | 'json'>);
    resetCanonicalUnitService();

    const assignedBV = calculateUnitBV(assignedSnapshotVehicle);
    const opforBV = calculateUnitBV(opponentCustomVehicle);

    mockForces = [
      {
        id: 'force-player',
        name: 'Campaign Lance',
        forceType: ForceType.Lance,
        status: ForceStatus.Active,
        childIds: [],
        assignments: [
          {
            id: 'slot-1',
            pilotId: null,
            unitId: 'vehicles:custom-tank-1',
            position: ForcePosition.Lead,
            slot: 1,
            campaignId: 'camp-1',
            rosterUnitId: 'ru-1',
          },
        ],
        stats: {
          totalBV: assignedBV,
          totalTonnage: 60,
          assignedPilots: 0,
          assignedUnits: 1,
          emptySlots: 0,
          averageSkill: null,
        },
        createdAt: '2026-12-12T00:00:00.000Z',
        updatedAt: '2026-12-12T00:00:00.000Z',
      },
      {
        id: 'force-opponent',
        name: 'OpFor Lance',
        forceType: ForceType.Lance,
        status: ForceStatus.Active,
        childIds: [],
        assignments: [
          {
            id: 'op-slot-1',
            pilotId: null,
            unitId: 'vehicles:custom-opfor-tank',
            position: ForcePosition.Lead,
            slot: 1,
          },
        ],
        stats: {
          totalBV: opforBV,
          totalTonnage: 60,
          assignedPilots: 0,
          assignedUnits: 1,
          emptySlots: 0,
          averageSkill: null,
        },
        createdAt: '2026-12-12T00:00:00.000Z',
        updatedAt: '2026-12-12T00:00:00.000Z',
      },
    ];

    mockEncounter = {
      id: 'enc-1',
      name: 'Assigned Snapshot Clash',
      campaignMeta: { campaignId: 'camp-1' },
      playerForce: {
        forceId: 'force-player',
        forceName: 'Campaign Lance',
        totalBV: assignedBV,
        unitCount: 1,
      },
      opponentForce: {
        forceId: 'force-opponent',
        forceName: 'OpFor Lance',
        totalBV: opforBV,
        unitCount: 1,
      },
      mapConfig: {
        radius: 8,
        terrain: Object.values(TerrainPreset)[0],
        playerDeploymentZone: 'south',
        opponentDeploymentZone: 'north',
      },
      victoryConditions: [],
      optionalRules: [],
    } as unknown as IEncounter;

    useCampaignRosterStore.setState({
      campaignId: 'camp-1',
      units: [
        {
          unitId: 'ru-1',
          unitRef: 'vehicles:custom-tank-1',
          unitSource: 'custom',
          sourceVersion: 1,
        } as never,
      ],
    });
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
    mockCampaign.missions.clear();
    useCampaignRosterStore.setState({ campaignId: null, units: [] });
    resetCanonicalUnitService();
  });

  it('passes campaign snapshot identity to buildForceSummary so ForceComparisonPanel shows the assigned copy instead of the mutated library save', async () => {
    const assignedBV = calculateUnitBV(assignedSnapshotVehicle);
    const mutatedBV = calculateUnitBV(mutatedLatestVehicle);
    const opforBV = calculateUnitBV(opponentCustomVehicle);
    expect(assignedBV).not.toBe(mutatedBV);

    const fetchAssignedSpy = jest
      .mocked(fetchAssignedDesign)
      .mockResolvedValue({
        kind: 'bound',
        unitSource: 'custom',
        design: assignedSnapshotVehicle as Record<string, unknown>,
        digest: 'c'.repeat(64),
      });

    jest
      .spyOn(customUnitApiService, 'getById')
      .mockImplementation(async (id) => {
        if (id === 'custom-tank-1') return mutatedLatestVehicle;
        if (id === 'custom-opfor-tank') return opponentCustomVehicle;
        return null;
      });
    jest.spyOn(customUnitApiService, 'list').mockResolvedValue([]);

    render(<PreBattlePage />);

    await waitFor(() => {
      expect(
        screen.getByTestId('force-comparison-player-totalBV'),
      ).toHaveTextContent(assignedBV.toLocaleString());
    });
    expect(
      screen.getByTestId('force-comparison-opponent-totalBV'),
    ).toHaveTextContent(opforBV.toLocaleString());
    expect(
      screen.queryByText(/Force contains unknown units/i),
    ).not.toBeInTheDocument();
    expect(fetchAssignedSpy).toHaveBeenCalledWith(
      'camp-1',
      expect.objectContaining({
        unitId: 'ru-1',
        unitRef: 'vehicles:custom-tank-1',
        unitSource: 'custom',
        sourceVersion: 1,
      }),
    );
  });

  it('counts the employer’s unit on the player’s side', async () => {
    const ownBV = calculateUnitBV(assignedSnapshotVehicle);
    const allyBV = calculateUnitBV(opponentCustomVehicle);
    const battle = {
      id: 'battle-1',
      encounterId: 'enc-1',
      allies: [{ unitRef: 'vehicles:custom-opfor-tank', name: 'Lent Carrier' }],
    } as unknown as IContractBattle;
    mockCampaign.missions.set('contract-1', {
      ...createContract({
        id: 'contract-1',
        name: 'Garrison',
        employerId: 'Federated Suns',
        targetId: 'Capellan Confederation',
      }),
      battles: [battle],
    });
    jest.mocked(fetchAssignedDesign).mockResolvedValue({
      kind: 'bound',
      unitSource: 'custom',
      design: assignedSnapshotVehicle as Record<string, unknown>,
      digest: 'c'.repeat(64),
    });
    jest
      .spyOn(customUnitApiService, 'getById')
      .mockResolvedValue(opponentCustomVehicle);
    jest.spyOn(customUnitApiService, 'list').mockResolvedValue([]);

    render(<PreBattlePage />);

    const row = await screen.findByTestId('ally-row');
    expect(row).toHaveTextContent('Lent Carrier');
    expect(row).toHaveTextContent('Employer, played by the computer');
    expect(row).toHaveTextContent(`${allyBV.toLocaleString()} BV`);
    const both = (ownBV + allyBV).toLocaleString();
    expect(
      screen.getByTestId('force-comparison-player-totalBV'),
    ).toHaveTextContent(both);
    // The force card and the balance bar show the same sum.
    expect(screen.getAllByText(both, { exact: false }).length).toBeGreaterThan(
      2,
    );
  });
});
