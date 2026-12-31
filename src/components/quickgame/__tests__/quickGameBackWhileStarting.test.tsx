/** Back while a battle starts gives it up, until it is being stored. */
import '@testing-library/jest-dom';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';

import { atlasQuickGameUnit } from '@/stores/__tests__/quickGameUnit.test-helpers';
import { useQuickGameStore } from '@/stores/useQuickGameStore';
import { GameStatus } from '@/types/gameplay';
import { createQuickGameInstance, QuickGameStep } from '@/types/quickgame';

import { QuickGameReview } from '../QuickGameReview';

interface IPending {
  resolve: () => void;
  reject: (error: Error) => void;
}
const mockPrepared: IPending[] = [];
const mockStored: IPending[] = [];
const mockOpened = jest.fn();
const mockWait = (list: IPending[]) =>
  new Promise<void>((resolve, reject) => {
    list.push({ resolve, reject });
  });

jest.mock('@/stores/useQuickGameStore.battle', () => ({
  prepareQuickGameBattle: async (game: unknown) => {
    await mockWait(mockPrepared);
    return { game };
  },
  createEngineForQuickGame: () => ({
    engine: {
      createInteractiveSession: () => ({ getSession: () => ({ id: 'match' }) }),
    },
    gameUnits: [],
  }),
  persistInteractiveLaunchRecoveryLog: () => mockWait(mockStored),
  useGameplayStore: {
    getState: () => ({
      setInteractiveSession: () => mockOpened('interactive'),
      setSpectatorMode: () => mockOpened('spectator'),
    }),
  },
}));

const store = () => useQuickGameStore.getState();
const settle = () =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
const back = () =>
  screen.getByRole('button', { name: 'Back to Configuration' });
const another = () => screen.getByRole('button', { name: 'Another Opponent' });
const starts = () =>
  ['watch-ai-battle-btn', 'interactive-skirmish-btn', 'start-game-btn'].map(
    (id) => screen.getByTestId(id),
  );

beforeEach(async () => {
  mockPrepared.length = 0;
  mockStored.length = 0;
  mockOpened.mockClear();
  store().startNewGame();
  store().addUnit(atlasQuickGameUnit());
  store().generateScenario();
  await act(async () => {
    while (store().isLoading)
      await new Promise((resolve) => setTimeout(resolve, 5));
  });
  useQuickGameStore.setState({
    game: { ...store().game!, step: QuickGameStep.Review },
  });
  render(<QuickGameReview />);
});

// A battle left being stored would refuse the next test's start.
afterEach(async () => {
  mockStored.forEach(({ resolve }) => resolve());
  await settle();
});

describe.each([
  ['interactive-skirmish-btn', 'interactive', 'Interactive Skirmish'],
  ['watch-ai-battle-btn', 'spectator', 'Watch AI Battle'],
] as const)('%s', (button, mode, name) => {
  const start = async () => {
    fireEvent.click(screen.getByTestId(button));
    await settle();
  };
  const finishLoading = async () => {
    mockPrepared.at(-1)!.resolve();
    await settle();
  };
  const linked = {
    status: GameStatus.Active,
    step: QuickGameStep.Playing,
    activeTacticalSession: { id: 'match', mode },
  };

  it('is given up by Back before anything is stored, and keeps later edits', async () => {
    await start();
    fireEvent.click(back());
    expect(store()).toMatchObject({ isLoading: false, error: null });
    act(() => store().setScenarioConfig({ aiTier: 'Elite' }));
    const edited = store().game;

    await finishLoading();
    expect(mockStored).toHaveLength(0);
    expect(mockOpened).not.toHaveBeenCalled();
    expect(store().game).toBe(edited);
    expect(edited).toMatchObject({ step: QuickGameStep.ConfigureScenario });
  });

  it('says beside every locked button what the player can do', async () => {
    for (const button of [back(), ...starts()])
      expect(button).not.toHaveAccessibleDescription();

    await start();
    const starting = `Starting ${name}. Back to Configuration stops it.`;
    expect(screen.getByText(starting)).toHaveAttribute('role', 'status');
    for (const button of starts())
      expect(button).toHaveAccessibleDescription(starting);
    expect(back()).not.toHaveAccessibleDescription();
    expect(another()).toHaveAccessibleDescription(starting);
    expect(screen.queryByRole('button', { name: 'Stop Drawing' })).toBeNull();

    await finishLoading();
    for (const button of [back(), another(), ...starts()]) {
      expect(button).toBeDisabled();
      expect(button).toHaveAccessibleDescription(
        'Saving the battle. It opens once it is saved.',
      );
    }
  });

  it('shows only on the pressed button that it is under way', async () => {
    const names = () => starts().map((start) => start.textContent);
    const idle = ['Watch AI Battle', 'Interactive Skirmish', 'Auto-Resolve'];
    const having = (text: string) =>
      idle.map((label) => (label === name ? text : label));
    expect(names()).toEqual(idle);
    await start();
    expect(names()).toEqual(having('Starting…'));
    await finishLoading();
    expect(names()).toEqual(having('Saving…'));
    mockStored[0]!.reject(new Error('no room'));
    await settle();
    expect(names()).toEqual(idle);
  });

  it('says it is being stored to a player who left and came back', async () => {
    await start();
    await finishLoading();
    cleanup();
    act(() => store().stopBattle());
    render(<QuickGameReview />);
    expect(back()).toHaveAccessibleDescription(
      'Saving the battle. It opens once it is saved.',
    );
  });

  it('cannot be left by Back once it is being stored, and then opens', async () => {
    await start();
    expect(back()).toBeEnabled();
    await finishLoading();
    expect(back()).toBeDisabled();
    act(() => store().previousStep());
    expect(store().game!.step).toBe(QuickGameStep.Review);

    mockStored[0]!.resolve();
    await settle();
    expect(mockOpened.mock.calls).toEqual([[mode]]);
    expect(store()).toMatchObject({
      game: linked,
      isLoading: false,
      isStoringBattle: false,
    });
  });

  it('stays with its game, unopened, when the page is left while it is stored', async () => {
    await start();
    await finishLoading();
    act(() => store().stopBattle());
    // Back on the page before it is stored: still no second start.
    expect(store().isLoading).toBe(true);
    act(() => void store().startInteractiveSkirmish());
    await settle();
    expect(mockPrepared).toHaveLength(1);

    mockStored[0]!.resolve();
    await settle();
    expect(mockOpened).not.toHaveBeenCalled();
    expect(store()).toMatchObject({
      game: linked,
      isLoading: false,
      isStoringBattle: false,
    });
  });

  it('reports a failed write after leaving only to the game that started it', async () => {
    const { game } = store();
    await start();
    await finishLoading();
    act(() => store().stopBattle());
    mockStored[0]!.reject(new Error('no room'));
    await settle();
    expect(store()).toMatchObject({
      error: 'no room',
      isLoading: false,
      isStoringBattle: false,
    });
    expect(store().game).toBe(game);
    expect(mockOpened).not.toHaveBeenCalled();

    await start();
    await finishLoading();
    expect(store().error).toBeNull();
    act(() => store().stopBattle());
    const other = createQuickGameInstance();
    act(() => useQuickGameStore.setState({ game: other }));
    mockStored[1]!.reject(new Error('write failed'));
    await settle();
    expect(store().error).toBeNull();
    expect(store().game).toBe(other);
    expect(mockOpened).not.toHaveBeenCalled();
  });

  it('gives the setup back when it cannot be stored, for another try', async () => {
    const { game } = store();
    await start();
    await finishLoading();
    mockStored[0]!.reject(new Error('no room'));
    await settle();
    expect(store()).toMatchObject({ error: 'no room', isLoading: false });
    expect(store().game).toBe(game);
    expect(back()).toBeEnabled();
    // The reason stands with the buttons that try again, not in the balance.
    const reason = screen.getByRole('alert');
    expect(reason).toHaveTextContent(`${name} did not startno room`);
    expect(reason.closest('[data-action-bar]')).toContainElement(starts()[0]!);
    expect(
      screen.getByRole('region', { name: 'Force Balance' }),
    ).not.toContainElement(reason);
    for (const button of starts())
      expect(button).not.toHaveAccessibleDescription();

    await start();
    await finishLoading();
    mockStored[1]!.resolve();
    await settle();
    expect(store().game).toMatchObject(linked);
  });

  it('brings a failure into view for a player who comes back to it', async () => {
    cleanup();
    act(() => useQuickGameStore.setState({ error: 'no room' }));
    const scrolled = jest.fn();
    Element.prototype.scrollIntoView = scrolled;
    render(<QuickGameReview />);
    expect(scrolled.mock.calls).toEqual([[{ block: 'nearest' }]]);
    expect(scrolled.mock.contexts[0]).toContainElement(
      screen.getByRole('alert'),
    );
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    act(() => store().clearError());
  });

  it('leaves a game that replaced it alone', async () => {
    await start();
    await finishLoading();
    const other = createQuickGameInstance();
    act(() => useQuickGameStore.setState({ game: other }));
    mockStored[0]!.resolve();
    await settle();
    expect(mockOpened).not.toHaveBeenCalled();
    expect(store().game).toBe(other);
    expect(store()).toMatchObject({ isLoading: false, isStoringBattle: false });
  });
});
