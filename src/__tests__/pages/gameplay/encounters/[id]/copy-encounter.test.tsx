/**
 * The encounter detail page copies an encounter, including one already
 * played, and opens the copy.
 *
 * Lives under src/__tests__/pages so Next's route validator ignores it.
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { ToastProvider } from '@/components/shared/Toast';
import EncounterDetailPage from '@/pages/gameplay/encounters/[id]';
import { useEncounterStore } from '@/stores/useEncounterStore';
import { useForceStore } from '@/stores/useForceStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { EncounterStatus, TerrainPreset } from '@/types/encounter';

const mockPush = jest.fn();

jest.mock('next/router', () => ({
  useRouter: () => ({
    push: mockPush,
    query: { id: 'enc-1' },
    asPath: '/gameplay/encounters/enc-1',
    pathname: '/gameplay/encounters/[id]',
    isReady: true,
  }),
}));

jest.mock(
  '@/pages-modules/gameplay/encounters/CoopMissionTacticalPanel',
  () => ({ CoopMissionTacticalPanel: () => null }),
);

async function renderPlayedEncounter(
  cloneEncounter: (id: string, newName: string) => Promise<string | null>,
  loaded: { encounters?: []; error?: string | null } = {},
): Promise<void> {
  useEncounterStore.setState({
    encounters: [
      {
        id: 'enc-1',
        name: 'Night Raid',
        status: EncounterStatus.Completed,
        gameSessionId: 'session-played',
        mapConfig: {
          radius: 6,
          terrain: TerrainPreset.Clear,
          playerDeploymentZone: 'south',
          opponentDeploymentZone: 'north',
        },
        victoryConditions: [],
        optionalRules: [],
        createdAt: '2026-04-01T00:00:00.000Z',
        updatedAt: '2026-04-01T00:00:00.000Z',
      },
    ],
    rawForceIds: {},
    isLoading: false,
    error: null,
    validations: new Map(),
    loadEncounters: jest.fn(async () => undefined) as never,
    validateEncounter: jest.fn(async () => undefined) as never,
    cloneEncounter,
    ...loaded,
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

async function clickCopy(): Promise<void> {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Copy Encounter' }));
  });
}

beforeEach(() => mockPush.mockClear());

it('copies a played encounter and opens the copy', async () => {
  const cloneEncounter = jest.fn(async () => 'enc-2');
  await renderPlayedEncounter(cloneEncounter);

  await clickCopy();

  expect(cloneEncounter).toHaveBeenCalledWith('enc-1', 'Night Raid Copy');
  expect(mockPush).toHaveBeenCalledWith('/gameplay/encounters/enc-2');
  expect(screen.getByText('Encounter copied')).toBeInTheDocument();
});

it('says so and stays put when the copy fails', async () => {
  await renderPlayedEncounter(jest.fn(async () => null));

  await clickCopy();

  expect(screen.getByText('Failed to copy encounter')).toBeInTheDocument();
  expect(mockPush).not.toHaveBeenCalled();
});

it.each([
  ['Failed to load encounters', 'Could Not Load Encounter'],
  [null, 'Encounter Not Found'],
])('with load error %s the page says %s', async (error, title) => {
  await renderPlayedEncounter(jest.fn(), { encounters: [], error });
  expect(
    screen.getByRole('heading', { level: 1, name: title }),
  ).toBeInTheDocument();
  expect(screen.queryAllByRole('button', { name: 'Try Again' })).toHaveLength(
    error ? 1 : 0,
  );
});
