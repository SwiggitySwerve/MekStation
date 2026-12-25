import type { NextRouter } from 'next/router';

import { act, render, renderHook, screen } from '@testing-library/react';
import { createElement } from 'react';

import { buildMissionReadinessProjection } from '@/lib/campaign/readiness/missionReadinessProjection';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { clientSafeStorage } from '@/stores/utils/clientSafeStorage';
import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { PilotStatus, PilotType, type IPilot } from '@/types/pilot';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import type {
  PilotAssignments,
  SelectedPilot,
  SelectedUnit,
} from '../CreateCampaignPage.types';

import scorpion from '../../../../../../public/data/units/vehicles/Scorpion Light Tank.json';
import { useCampaignRosterDraft } from '../CreateCampaignPage.hooks';
import { RosterStep } from '../CreateCampaignPage.RosterStep';
import {
  resetCampaignCreationSubmitState,
  submitCampaignCreation,
} from '../CreateCampaignPage.submit';

function makeRouter(): NextRouter {
  return {
    push: jest.fn().mockResolvedValue(true),
  } as unknown as NextRouter;
}

function resetWorld(): void {
  resetCampaignCreationSubmitState();
  resetCampaignStore();
  useCampaignPersistenceStore.getState().reset();
  useCampaignRosterStore.getState().reset();
  usePilotStore.setState({
    pilots: [],
    selectedPilotId: null,
    isLoading: false,
    error: null,
  });
  clientSafeStorage.removeItem('campaign-store');
  clientSafeStorage.removeItem('campaign-roster-store');
}

async function submitWizardRoster({
  pilotAssignments = {},
  selectedPilots,
  selectedUnits,
}: {
  pilotAssignments?: PilotAssignments;
  selectedPilots: SelectedPilot[];
  selectedUnits: SelectedUnit[];
}): Promise<void> {
  await submitCampaignCreation({
    campaignType: CampaignType.MERCENARY,
    description: '',
    startDate: '3025-01-01',
    name: 'Roster Persistence Co.',
    pilotAssignments,
    router: makeRouter(),
    selectedPilots,
    selectedPreset: CampaignPreset.STANDARD,
    selectedUnits,
    setIsSubmitting: jest.fn(),
    setLocalError: jest.fn(),
    showToast: jest.fn(),
    store: useCampaignStore(),
  });
}

const pilotOne: SelectedPilot = {
  id: 'pilot-one',
  name: 'MechWarrior 1',
};

const lightMech: SelectedUnit = {
  id: 'unit-light',
  name: 'Locust LCT-1V',
  tonnage: 25,
  unitRef: 'locust-lct-1v',
};

const mediumMech: SelectedUnit = {
  id: 'unit-medium',
  name: 'Hunchback HBK-4G',
  tonnage: 50,
  unitRef: 'hunchback-hbk-4g',
};

const originalFetch = global.fetch;

function makeVaultPilot(id: string, name: string): IPilot {
  const now = new Date().toISOString();
  return {
    id,
    name,
    type: PilotType.Persistent,
    status: PilotStatus.Active,
    skills: { gunnery: 4, piloting: 5 },
    wounds: 0,
    abilities: [],
    career: {
      missionsCompleted: 0,
      victories: 0,
      defeats: 0,
      draws: 0,
      totalKills: 0,
      killRecords: [],
      missionHistory: [],
      xp: 0,
      totalXpEarned: 0,
      rank: 'MechWarrior',
    },
    createdAt: now,
    updatedAt: now,
  };
}

function jsonResponse(body: unknown): Response {
  return {
    ok: true,
    status: 200,
    statusText: 'OK',
    json: async () => body,
  } as Response;
}

function installPilotVaultFetchMock(): jest.MockedFunction<typeof fetch> {
  const createdPilots: IPilot[] = [];
  const fetchMock = jest.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = (init?.method ?? 'GET').toUpperCase();

      if (url === '/api/pilots' && method === 'POST') {
        const body = JSON.parse(String(init?.body)) as {
          options: { identity: { name: string } };
        };
        const pilot = makeVaultPilot(
          `vault-pilot-${createdPilots.length + 1}`,
          body.options.identity.name,
        );
        createdPilots.push(pilot);
        return jsonResponse({ success: true, id: pilot.id, pilot });
      }

      if (url === '/api/pilots' && method === 'GET') {
        return jsonResponse({
          pilots: createdPilots,
          count: createdPilots.length,
        });
      }

      if (url.startsWith('/api/campaigns/') && method === 'PUT') {
        const body = JSON.parse(String(init?.body)) as { envelope: unknown };
        return jsonResponse(body.envelope);
      }

      return jsonResponse({ success: true });
    },
  ) as jest.MockedFunction<typeof fetch>;

  global.fetch = fetchMock;
  return fetchMock;
}

describe('CreateCampaignPage submit roster persistence', () => {
  beforeEach(() => {
    resetWorld();
    installPilotVaultFetchMock();
  });

  afterEach(() => {
    resetWorld();
    global.fetch = originalFetch;
  });

  it('adds pilots with distinct default names when add calls are batched', () => {
    const { result } = renderHook(() => useCampaignRosterDraft());

    act(() => {
      result.current.handleAddPilot();
      result.current.handleAddPilot();
      result.current.handleAddPilot();
      result.current.handleAddPilot();
    });

    expect(result.current.selectedPilots.map((pilot) => pilot.name)).toEqual([
      'MechWarrior 1',
      'MechWarrior 2',
      'MechWarrior 3',
      'MechWarrior 4',
    ]);
  });

  it('persists wizard units and pilots into the campaign roster store', async () => {
    const fetchMock = global.fetch as jest.MockedFunction<typeof fetch>;

    await submitWizardRoster({
      selectedUnits: [lightMech],
      selectedPilots: [pilotOne],
    });

    const roster = useCampaignRosterStore.getState();
    expect(roster.units).toHaveLength(1);
    expect(roster.pilots).toHaveLength(1);
    expect(roster.units[0]).toMatchObject({
      unitId: 'unit-light',
      unitName: 'Locust LCT-1V',
      unitRef: 'locust-lct-1v',
      sourceVersion: 1,
    });
    expect(roster.pilots[0]).toMatchObject({
      pilotId: 'vault-pilot-1',
      pilotName: 'MechWarrior 1',
    });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/pilots',
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining('"name":"MechWarrior 1"'),
      }),
    );
    expect(
      useCampaignStore().getState().getForcesStore()?.getState().getRootForce()
        ?.unitIds,
    ).toContain('unit-light');
  });

  it('enrolls by unitRef even when name and tonnage do not match templates', async () => {
    const oddball: SelectedUnit = {
      id: 'unit-oddball',
      name: 'Not A Stock Template',
      tonnage: 17,
      unitRef: 'locust-lct-1v',
      unitSource: 'canonical',
      sourceVersion: 1,
    };
    await submitWizardRoster({
      selectedUnits: [oddball],
      selectedPilots: [pilotOne],
    });
    expect(
      useCampaignStore().getState().getForcesStore()?.getState().getRootForce()
        ?.unitIds,
    ).toContain('unit-oddball');
    expect(useCampaignRosterStore.getState().units[0]).toMatchObject({
      unitId: 'unit-oddball',
      unitRef: 'locust-lct-1v',
      sourceVersion: 1,
    });
  });

  it('auto-assigns a lone wizard pilot to a lone wizard unit', async () => {
    await submitWizardRoster({
      selectedUnits: [lightMech],
      selectedPilots: [pilotOne],
    });

    const roster = useCampaignRosterStore.getState();
    expect(roster.units[0]?.pilotId).toBe('vault-pilot-1');
    expect(roster.pilots[0]?.assignedUnitId).toBe('unit-light');

    const projection = buildMissionReadinessProjection({
      campaignId: 'campaign-roster',
      mission: undefined,
      units: roster.units,
      pilots: roster.pilots,
      selectedRosterUnitIds: ['unit-light'],
      baseCampaignHref: '/gameplay/campaigns/campaign-roster',
    });

    expect(projection.canLaunch).toBe(true);
    expect(projection.warnings.map((reason) => reason.code)).not.toContain(
      'pilot_unassigned',
    );
  });

  it('gives the crew of a tank its trade, and a reserve the one chosen for them', async () => {
    const design = jest
      .spyOn(getCanonicalUnitService(), 'getById')
      .mockResolvedValue(scorpion as never);
    await submitWizardRoster({
      selectedUnits: [
        {
          id: 'tank',
          name: 'Scorpion Light Tank',
          tonnage: 25,
          unitRef: 'vehicles:scorpion-light-tank',
        },
      ],
      selectedPilots: [
        pilotOne,
        { id: 'pilot-two', name: 'MechWarrior 2' },
        {
          id: 'pilot-three',
          name: 'MechWarrior 3',
          trade: CampaignPersonnelRole.VEHICLE_CREW_VTOL,
        },
      ],
      pilotAssignments: { tank: 'pilot-two' },
    });
    design.mockRestore();
    expect(
      useCampaignRosterStore.getState().pilots.map((p) => p.primaryRole),
    ).toEqual(['Pilot', 'Vehicle Driver', 'VTOL Pilot']);
  });

  it('leaves multi-unit assignment explicit and preserves the readiness blocker', async () => {
    await submitWizardRoster({
      selectedUnits: [lightMech, mediumMech],
      selectedPilots: [pilotOne],
    });

    const roster = useCampaignRosterStore.getState();
    expect(roster.units.map((unit) => unit.pilotId)).toEqual([
      undefined,
      undefined,
    ]);
    expect(roster.pilots[0]?.assignedUnitId).toBeUndefined();

    const projection = buildMissionReadinessProjection({
      campaignId: 'campaign-roster',
      mission: undefined,
      units: roster.units,
      pilots: roster.pilots,
      selectedRosterUnitIds: ['unit-light'],
      baseCampaignHref: '/gameplay/campaigns/campaign-roster',
    });

    const missingPilot = projection.unresolvedBlockers.filter(
      (reason) => reason.code === 'pilot_unassigned',
    );
    expect(missingPilot).toEqual([
      {
        code: 'pilot_unassigned',
        severity: 'blocker',
        subjectId: 'unit-light',
        message: 'No pilot assigned. Assign one before launch.',
        actionLabel: 'Assign pilot',
        actionHref:
          '/gameplay/campaigns/campaign-roster/personnel?intent=assign-pilot&unit=unit-light',
      },
    ]);
    expect(
      projection.units[0].reasons.filter(
        (reason) => reason.code === 'pilot_unassigned',
      ),
    ).toEqual(missingPilot);
    expect(
      projection.warnings.some((reason) => reason.code === 'pilot_unassigned'),
    ).toBe(false);
    expect(projection.canLaunch).toBe(false);
  });

  it('keeps a freshly constructed mirrored roster eligible before any deployment', async () => {
    await submitWizardRoster({
      selectedUnits: [lightMech, { ...lightMech, id: 'unit-mirrored' }],
      selectedPilots: [pilotOne, { id: 'pilot-two', name: 'MechWarrior 2' }],
      pilotAssignments: {
        'unit-light': 'pilot-one',
        'unit-mirrored': 'pilot-two',
      },
    });
    const roster = useCampaignRosterStore.getState();
    const campaign = useCampaignStore().getState().campaign;
    expect(campaign?.unitCombatStates).toEqual({});
    const projection = buildMissionReadinessProjection({
      campaignId: campaign!.id,
      mission: undefined,
      campaign,
      units: roster.units,
      pilots: roster.pilots,
      authority: { kind: 'snapshot' },
    });
    expect(
      projection.units.map((unit) => ({
        status: unit.status,
        reasons: unit.reasons,
      })),
    ).toEqual([
      { status: 'eligible', reasons: [] },
      { status: 'eligible', reasons: [] },
    ]);
    expect(projection.selectedRosterUnitIds).toEqual([
      'unit-light',
      'unit-mirrored',
    ]);
    expect(projection.canLaunch).toBe(true);
  });

  it('registers multiple wizard pilots with vault ids and distinct submit-time names', async () => {
    await submitWizardRoster({
      selectedUnits: [lightMech, mediumMech],
      selectedPilots: [
        { id: 'pilot-one', name: 'MechWarrior 1' },
        { id: 'pilot-two', name: 'MechWarrior 1' },
      ],
      pilotAssignments: {
        'unit-light': 'pilot-one',
        'unit-medium': 'pilot-two',
      },
    });

    const roster = useCampaignRosterStore.getState();
    expect(roster.pilots.map((pilot) => pilot.pilotId)).toEqual([
      'vault-pilot-1',
      'vault-pilot-2',
    ]);
    expect(roster.pilots.map((pilot) => pilot.pilotName)).toEqual([
      'MechWarrior 1',
      'MechWarrior 2',
    ]);
    expect(roster.units.map((unit) => unit.pilotId)).toEqual([
      'vault-pilot-1',
      'vault-pilot-2',
    ]);

    const postBodies = (
      global.fetch as jest.MockedFunction<typeof fetch>
    ).mock.calls
      .filter(([url, init]) => url === '/api/pilots' && init?.method === 'POST')
      .map(([, init]) => JSON.parse(String(init?.body)));
    expect(postBodies.map((body) => body.options.identity.name)).toEqual([
      'MechWarrior 1',
      'MechWarrior 2',
    ]);
  });

  it('preserves saved-design identity through roster submit', async () => {
    const savedId = 'custom-whm-6r-saved';
    const name = 'Warhammer WHM-6R Custom';
    const customMech: SelectedUnit = {
      id: 'unit-custom-1',
      name,
      tonnage: 70,
      unitRef: savedId,
      unitSource: 'custom',
      sourceVersion: 1,
    };
    const { result } = renderHook(() => useCampaignRosterDraft());
    const add = (): void => {
      result.current.handleAddTemplateUnit(name, 70, savedId, 'custom', 1);
    };
    act(() => {
      add();
      add();
    });
    const [first, second] = result.current.selectedUnits;
    await submitWizardRoster({
      selectedUnits: [customMech],
      selectedPilots: [pilotOne],
    });
    const rosterUnit = useCampaignRosterStore.getState().units[0];
    const rootIds =
      useCampaignStore().getState().getForcesStore()?.getState().getRootForce()
        ?.unitIds ?? [];
    const noop = jest.fn();
    render(
      createElement(RosterStep, {
        startDate: '3025-01-01',
        selectedUnits: [customMech],
        selectedPilots: [],
        pilotAssignments: {},
        onAddTemplateUnit: noop,
        onRemoveUnit: noop,
        onAddPilot: noop,
        onRemovePilot: noop,
        onAssignPilot: noop,
        onSelectTrade: noop,
        loadSavedDesignIndex: async () => [
          { id: savedId, name, tonnage: 70, unitType: UnitType.BATTLEMECH },
        ],
      }),
    );
    expect(
      await screen.findByRole('button', { name: `Add saved design ${name}` }),
    ).toBeTruthy();
    expect(document.querySelector('.grid-cols-1')).toBeTruthy();
    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.getByText('Stock Templates')).toBeTruthy();
    expect(screen.getByText('Saved Designs')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: `Remove ${name} from roster` }),
    ).toBeTruthy();
    expect(rootIds).toContain(customMech.id);
    expect(first?.id).toBeTruthy();
    expect(first?.id).not.toBe(second?.id);
    expect(first?.id).not.toBe(savedId);
    expect(first?.unitRef).toBe(savedId);
    expect(rosterUnit?.unitRef).toBe(savedId);
    expect(rosterUnit?.unitSource).toBe('custom');
  });
});
