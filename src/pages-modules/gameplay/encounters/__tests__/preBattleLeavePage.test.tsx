import { act, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
/** The pre-battle page, left for another encounter while a battle is stored. */
import type { IGameSession } from '@/types/gameplay';

import PreBattlePage from '@/pages/gameplay/encounters/[id]/pre-battle';
import { linkEncounterSession } from '@/services/encounter/encounterLifecycleClient';
import { useGameplayStore } from '@/stores/useGameplayStore';
import {
  EncounterStatus,
  TerrainPreset,
  VictoryConditionType,
} from '@/types/encounter';

let mockShown = 'enc-a';
const mockPush = jest.fn(async (_href: string) => true);
const mockToast = jest.fn();

jest.mock('next/router', () => ({
  useRouter: () => ({
    query: { id: mockShown },
    asPath: `/gameplay/encounters/${mockShown}/pre-battle`,
    push: mockPush,
    isReady: true,
  }),
}));
jest.mock('@/components/shared/Toast', () => ({
  useToast: () => ({ showToast: mockToast }),
}));
jest.mock('@/pages-modules/gameplay/encounters/prepareEncounterBattle', () => ({
  prepareEncounterBattle: async () => ({ prepared: {}, engineConfig: {} }),
}));
jest.mock('@/lib/encounters/playRunsInWorker', () => ({
  playBattleInWorker: async () => ({
    id: 'battle-a',
    units: [],
    // The page looks in the opening for units without a start.
    events: [{ payload: { units: [], config: { mapRadius: 8 } } }],
    currentState: {},
  }),
}));
jest.mock('@/engine/InteractiveSession.persistence', () => ({
  ...jest.requireActual<object>('@/engine/InteractiveSession.persistence'),
  persistInteractiveLaunchRecoveryLog: jest.fn(async () => undefined),
}));
jest.mock('@/services/encounter/encounterLifecycleClient', () => ({
  linkEncounterSession: jest.fn(),
  completeEncounterSession: jest.fn(async () => undefined),
}));

const forceOf = (forceId: string) => ({
  forceId,
  forceName: forceId,
  totalBV: 1000,
  unitCount: 1,
});
const encounterOf = (id: string) => ({
  id,
  name: id,
  status: EncounterStatus.Ready,
  playerForce: forceOf('player'),
  opponentForce: forceOf('opponent'),
  mapConfig: {
    radius: 8,
    terrain: TerrainPreset.Clear,
    playerDeploymentZone: 'south',
    opponentDeploymentZone: 'north',
  },
  victoryConditions: [{ type: VictoryConditionType.DestroyAll }],
  optionalRules: [],
  createdAt: '2026-04-01T00:00:00.000Z',
  updatedAt: '2026-04-01T00:00:00.000Z',
});
const originalFetch = global.fetch;

beforeEach(() => {
  mockShown = 'enc-a';
  mockPush.mockClear();
  mockToast.mockClear();
  global.fetch = jest.fn(async (url: unknown) => ({
    ok: true,
    status: 200,
    json: async () =>
      String(url) === '/api/encounters'
        ? { encounters: [encounterOf('enc-a'), encounterOf('enc-b')] }
        : {
            forces: ['player', 'opponent'].map((id) => ({
              id,
              name: id,
              assignments: [],
            })),
            pilots: [],
            units: [],
          },
  })) as never;
});
afterEach(() => {
  global.fetch = originalFetch;
  useGameplayStore.getState().reset();
});

it('keeps the running battle and the page the player went to, and opens the stored one on return', async () => {
  const running = {
    id: 'running',
    units: [],
    currentState: {},
  } as unknown as IGameSession;
  useGameplayStore.setState({ session: running });
  const link = Promise.withResolvers<void>();
  jest.mocked(linkEncounterSession).mockReturnValueOnce(link.promise);
  const page = render(<PreBattlePage />);
  const turnTo = (encounterId: string) => {
    mockShown = encounterId;
    page.rerender(<PreBattlePage />);
  };
  const autoResolve = () => screen.getByTestId('auto-resolve-btn');
  await screen.findByTestId('auto-resolve-btn');
  await act(async () => {
    fireEvent.click(autoResolve());
  });
  expect(linkEncounterSession).toHaveBeenCalledTimes(1);
  expect(autoResolve()).toBeDisabled();

  turnTo('enc-b');
  await act(async () => link.resolve());
  expect(useGameplayStore.getState().session).toBe(running);
  expect(mockPush).not.toHaveBeenCalled();
  expect(mockToast).not.toHaveBeenCalled();
  // This encounter is free to start, and is offered nothing of the other one.
  expect(autoResolve()).toBeEnabled();
  expect(screen.queryByText('Retry Battle Launch')).not.toBeInTheDocument();

  turnTo('enc-a');
  await act(async () => {
    fireEvent.click(screen.getByText('Retry Battle Launch'));
  });
  expect(linkEncounterSession).toHaveBeenCalledTimes(1);
  expect(useGameplayStore.getState().session?.id).toBe('battle-a');
  expect(mockPush.mock.calls).toEqual([['/gameplay/games/battle-a']]);
  expect(mockToast).toHaveBeenCalledTimes(1);
});
