/**
 * The encounter detail page is where a co-op launch sends host and
 * guests. A hosted mission (its game session is a `coop-` match id) gets
 * the networked panel and never a local launch; every other encounter
 * keeps the page it had.
 *
 * Lives under src/__tests__/pages so Next's route validator ignores it.
 */
import '@testing-library/jest-dom';
import { act, render, screen } from '@testing-library/react';
import React from 'react';

import {
  EncounterStatus,
  ScenarioTemplateType,
  TerrainPreset,
  VictoryConditionType,
  type IEncounter,
} from '@/types/encounter';

const panelProps: Record<string, unknown>[] = [];

jest.mock('next/router', () => ({
  useRouter: () => ({
    push: jest.fn(),
    query: { id: 'enc-1', campaignId: 'campaign-1', missionId: 'mission-1' },
    asPath:
      '/gameplay/encounters/enc-1?campaignId=campaign-1&missionId=mission-1',
    pathname: '/gameplay/encounters/[id]',
  }),
}));

jest.mock(
  '@/pages-modules/gameplay/encounters/CoopMissionTacticalPanel',
  () => ({
    CoopMissionTacticalPanel: (props: Record<string, unknown>) => {
      panelProps.push(props);
      return <div data-testid="coop-panel-marker" />;
    },
  }),
);

import { ToastProvider } from '@/components/shared/Toast';
import EncounterDetailPage from '@/pages/gameplay/encounters/[id]';
import { useEncounterStore } from '@/stores/useEncounterStore';
import { useForceStore } from '@/stores/useForceStore';
import { usePilotStore } from '@/stores/usePilotStore';

const COOP_MATCH_ID = `coop-${'ab'.repeat(32)}`;

function makeEncounter(overrides: Partial<IEncounter> = {}): IEncounter {
  return {
    id: 'enc-1',
    name: 'Co-op Raid',
    status: EncounterStatus.Ready,
    template: ScenarioTemplateType.Custom,
    playerForce: undefined,
    opponentForce: undefined,
    opForConfig: undefined,
    mapConfig: {
      radius: 6,
      terrain: TerrainPreset.Clear,
      playerDeploymentZone: 'south',
      opponentDeploymentZone: 'north',
    },
    victoryConditions: [{ type: VictoryConditionType.DestroyAll }],
    optionalRules: [],
    campaignMeta: {
      campaignId: 'campaign-1',
      contractId: 'contract-1',
      scenarioId: 'scenario-1',
    },
    createdAt: '2026-04-01T00:00:00.000Z',
    updatedAt: '2026-04-01T00:00:00.000Z',
    ...overrides,
  };
}

async function renderWith(encounter: IEncounter): Promise<void> {
  useEncounterStore.setState({
    encounters: [encounter],
    rawForceIds: {},
    isLoading: false,
    error: null,
    validations: new Map([
      [encounter.id, { valid: true, errors: [], warnings: [] }],
    ]) as never,
    loadEncounters: jest.fn(async () => undefined) as never,
    validateEncounter: jest.fn(async () => undefined) as never,
  });
  useForceStore.setState({
    forces: [],
    loadForces: jest.fn(async () => undefined) as never,
  });
  usePilotStore.setState({
    pilots: [],
    loadPilots: jest.fn(async () => undefined) as never,
  });
  await act(async () => {
    render(
      <ToastProvider>
        <EncounterDetailPage />
      </ToastProvider>,
    );
  });
}

beforeEach(() => {
  panelProps.length = 0;
});

describe('encounter detail page co-op mission entry', () => {
  it('hands the hosted mission panel the encounter and route linkage', async () => {
    await renderWith(
      makeEncounter({
        status: EncounterStatus.Launched,
        gameSessionId: COOP_MATCH_ID,
      }),
    );
    expect(screen.getByTestId('coop-panel-marker')).toBeInTheDocument();
    expect(panelProps[panelProps.length - 1]).toMatchObject({
      gameSessionId: COOP_MATCH_ID,
      encounterCampaignId: 'campaign-1',
      routeCampaignId: 'campaign-1',
      routeMissionId: 'mission-1',
    });
  });

  it('never offers a local launch or setup for a hosted mission', async () => {
    await renderWith(makeEncounter({ gameSessionId: COOP_MATCH_ID }));
    expect(screen.queryByTestId('launch-encounter-btn')).toBeNull();
    expect(screen.queryByText('Select Player Force')).toBeNull();
    expect(screen.queryByTestId('quick-resolve-btn')).toBeNull();
  });

  it('keeps the local launch for an encounter that is not a hosted mission', async () => {
    await renderWith(makeEncounter({ gameSessionId: undefined }));
    expect(screen.getByTestId('launch-encounter-btn')).toBeInTheDocument();
    expect(screen.getByText('Select Player Force')).toBeInTheDocument();
    expect(panelProps[panelProps.length - 1]).toMatchObject({
      gameSessionId: undefined,
    });
  });
});
