import type { IGameSession } from '@/types/gameplay';

import { GameStatus } from '@/types/gameplay';
import {
  createQuickGameInstance,
  createQuickGameUnit,
  QuickGameStep,
} from '@/types/quickgame';

import { useQuickGameStore } from '../useQuickGameStore';

const mockSetSession = jest.fn();
const mockBattles: ((session?: IGameSession) => void)[] = [];

jest.mock('../useQuickGameStore.battle', () => ({
  prepareQuickGameBattle: async (game: unknown) => ({ game }),
  automaticQuickGame: () => ({}),
  // Ends when the test says so, or with nothing once it is given up.
  playBattleInWorker: (_battle: unknown, signal: AbortSignal) =>
    new Promise((resolve) => {
      mockBattles.push(resolve);
      if (signal.aborted) resolve(undefined);
      signal.addEventListener('abort', () => resolve(undefined));
    }),
  useGameplayStore: { getState: () => ({ setSession: mockSetSession }) },
}));

const session = {
  id: 'fought',
  events: [{ id: 'only-event' }],
  currentState: {
    turn: 7,
    result: { winner: 'player', reason: 'destruction' },
  },
} as unknown as IGameSession;

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  mockBattles.length = 0;
  mockSetSession.mockClear();
  const force = {
    name: 'Force',
    units: [
      createQuickGameUnit({
        sourceUnitId: 'atlas-as7-d',
        name: 'Atlas AS7-D',
        chassis: 'Atlas',
        variant: 'AS7-D',
        bv: 1897,
        tonnage: 100,
        gunnery: 4,
        piloting: 5,
        maxArmor: { head: 9 },
        maxStructure: { head: 3 },
      }),
    ],
    totalBV: 1897,
    totalTonnage: 100,
  };
  useQuickGameStore.setState({
    game: {
      ...createQuickGameInstance(),
      status: GameStatus.Active,
      step: QuickGameStep.Playing,
      playerForce: force,
      opponentForce: force,
    },
    isLoading: false,
    error: null,
  });
});

it('records nothing of a battle the player left, and can play it again', async () => {
  const { game, startBattle, stopBattle } = useQuickGameStore.getState();
  const left = startBattle();
  await settle();
  stopBattle();
  mockBattles[0]!(session);
  await left;

  expect(mockSetSession).not.toHaveBeenCalled();
  expect(useQuickGameStore.getState()).toMatchObject({
    isLoading: false,
    error: null,
  });
  expect(useQuickGameStore.getState().game).toBe(game);

  const again = startBattle();
  await settle();
  mockBattles[1]!(session);
  await again;
  expect(mockSetSession).toHaveBeenCalledTimes(1);
  expect(useQuickGameStore.getState().game).toMatchObject({
    status: GameStatus.Completed,
    turn: 7,
    events: session.events,
  });
});

it('gives up a battle that was left before it began', async () => {
  const { startBattle, stopBattle } = useQuickGameStore.getState();
  const left = startBattle();
  stopBattle();
  await left;
  expect(mockSetSession).not.toHaveBeenCalled();
  expect(useQuickGameStore.getState().isLoading).toBe(false);
});

it('records one battle when a second start replaces the first', async () => {
  const { startBattle } = useQuickGameStore.getState();
  const first = startBattle();
  await settle();
  const second = startBattle();
  await first;
  expect(useQuickGameStore.getState().isLoading).toBe(true);
  await settle();
  mockBattles[1]!(session);
  await second;
  expect(mockSetSession).toHaveBeenCalledTimes(1);
  expect(useQuickGameStore.getState().isLoading).toBe(false);
});

it('leaves a finished battle alone when the page closes', async () => {
  const { startBattle, stopBattle } = useQuickGameStore.getState();
  const played = startBattle();
  await settle();
  mockBattles[0]!(session);
  await played;
  const recorded = useQuickGameStore.getState().game;
  stopBattle();
  expect(useQuickGameStore.getState().game).toBe(recorded);
});
