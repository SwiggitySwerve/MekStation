import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import React from 'react';

import type { IBattleModifier } from '@/types/scenario';

import { AMBUSH, NIGHT_BATTLE } from '@/constants/scenario/modifiers';
import { navigateToGameSession } from '@/lib/battle-session/tacticalNavigation';

const mockRouterPush = jest.fn();
const mockNavigateToGameSession = navigateToGameSession as jest.MockedFunction<
  typeof navigateToGameSession
>;
jest.mock('next/router', () => ({
  useRouter: () => ({
    push: mockRouterPush,
    pathname: '/gameplay/quick',
    query: {},
    events: { on: jest.fn(), off: jest.fn() },
  }),
}));

jest.mock('@/lib/battle-session/tacticalNavigation', () => ({
  navigateToGameSession: jest.fn(),
}));

const mockStartGame = jest.fn<boolean, []>();
const mockStartBattle = jest.fn<Promise<void>, []>();
const mockStartSpectatorMode = jest.fn<Promise<void>, []>();
const mockStartInteractiveSkirmish = jest.fn<Promise<void>, []>();
const mockPreviousStep = jest.fn();
const mockGameplayState: {
  session: { id: string; matchId?: string } | null;
} = {
  session: null,
};

jest.mock('@/stores/useGameplayStore', () => ({
  useGameplayStore: {
    getState: () => mockGameplayState,
  },
}));

const mockQuickGameState = {
  game: {
    id: 'quick-game-1',
    playerForce: {
      name: 'Player Force',
      units: [
        {
          instanceId: 'atlas-1',
          sourceUnitId: 'atlas-as7-d',
          name: 'Atlas AS7-D',
          chassis: 'Atlas',
          variant: 'AS7-D',
          bv: 1897,
          tonnage: 100,
          gunnery: 4,
          piloting: 5,
        },
      ],
      totalBV: 1897,
      totalTonnage: 100,
    },
    opponentForce: {
      name: 'Opposition',
      units: [
        {
          instanceId: 'hunchback-1',
          sourceUnitId: 'hunchback-hbk-4g',
          name: 'Hunchback HBK-4G',
          chassis: 'Hunchback',
          variant: 'HBK-4G',
          bv: 1041,
          tonnage: 50,
          gunnery: 4,
          piloting: 5,
        },
      ],
      totalBV: 1041,
      totalTonnage: 50,
    },
    scenarioConfig: {} as {
      enemyFaction?: string;
      scenarioType?: 'ConvoyEscort';
    },
    scenario: {
      opFor: {
        units: [],
        totalBV: 1041,
        targetBV: 1041,
        metadata: { faction: 'PIRATES', difficultyMultiplier: 1 },
      },
      template: {
        defaultOpForMultiplier: 1,
        name: 'Training Skirmish',
        description: 'A small practice fight.',
        objectiveType: 'annihilation',
        victoryConditions: [{ description: 'Destroy the opposition.' }],
      },
      mapPreset: { name: 'Open Field', biome: 'grassland' },
      turnLimit: 10,
      modifiers: [] as IBattleModifier[],
    },
  },
  previousStep: mockPreviousStep,
  startGame: mockStartGame,
  startBattle: mockStartBattle,
  startSpectatorMode: mockStartSpectatorMode,
  startInteractiveSkirmish: mockStartInteractiveSkirmish,
  isLoading: false,
};

jest.mock('@/stores/useQuickGameStore', () => ({
  useQuickGameSelector: (
    selector: (state: typeof mockQuickGameState) => unknown,
  ) => selector(mockQuickGameState),
}));

import { QuickGameReview } from '../QuickGameReview';

describe('QuickGameReview play options', () => {
  beforeEach(() => {
    mockRouterPush.mockReset();
    mockNavigateToGameSession.mockReset();
    mockStartGame.mockReset();
    mockStartGame.mockReturnValue(true);
    mockStartBattle.mockReset();
    mockStartBattle.mockResolvedValue(undefined);
    mockStartSpectatorMode.mockReset();
    mockStartInteractiveSkirmish.mockReset();
    mockGameplayState.session = null;
    mockStartSpectatorMode.mockImplementation(async () => {
      mockGameplayState.session = {
        id: 'quick-session-1',
        matchId: 'quick-skirmish-1',
      };
    });
    mockStartInteractiveSkirmish.mockImplementation(async () => {
      mockGameplayState.session = {
        id: 'quick-session-1',
        matchId: 'quick-skirmish-1',
      };
    });
  });

  it('distinguishes Auto-Resolve, spectator, and interactive skirmish options', () => {
    render(<QuickGameReview />);

    expect(
      screen.getByRole('button', { name: /auto-resolve/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /watch ai battle/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /interactive skirmish/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /^start battle$/i }),
    ).not.toBeInTheDocument();
  });

  it('names the default enemy faction when the config has none', () => {
    render(<QuickGameReview />);

    const label = screen.getByText('Enemy Faction');
    expect(label.nextElementSibling).toHaveTextContent(/^Pirates$/);
  });

  it('lists only applied modifiers of a saved scenario, in current words', () => {
    mockQuickGameState.game.scenario.modifiers = [
      AMBUSH,
      { ...NIGHT_BATTLE, description: 'Saved earlier wording.' },
    ];
    render(<QuickGameReview />);
    mockQuickGameState.game.scenario.modifiers = [];

    expect(screen.queryByText(AMBUSH.name)).not.toBeInTheDocument();
    expect(screen.getByText(NIGHT_BATTLE.description)).toBeInTheDocument();
  });

  it('names what really ends the battle, not the template objective', () => {
    render(<QuickGameReview />);

    expect(screen.getByText('Destroy All Enemies')).toBeInTheDocument();
    expect(
      screen.getByText(
        'After turn 10 the battle is a draw if both sides still stand.',
      ),
    ).toBeInTheDocument();
  });

  it('shows the convoy trucks and how the mission is won', () => {
    mockQuickGameState.game.scenarioConfig.scenarioType = 'ConvoyEscort';
    render(<QuickGameReview />);
    delete mockQuickGameState.game.scenarioConfig.scenarioType;

    expect(screen.getByText('4 Convoy Trucks')).toBeInTheDocument();
    expect(screen.getByText('Escort the Convoy')).toBeInTheDocument();
    expect(screen.getByText(/3 of them must leave/)).toBeInTheDocument();
    expect(screen.queryByText(/a draw if both sides/)).not.toBeInTheDocument();
  });

  it('starts auto-resolve only from the explicit user action', () => {
    render(<QuickGameReview />);

    fireEvent.click(screen.getByRole('button', { name: /auto-resolve/i }));

    expect(mockStartGame).toHaveBeenCalledTimes(1);
    expect(mockStartBattle).toHaveBeenCalledTimes(1);
    expect(mockStartSpectatorMode).not.toHaveBeenCalled();
    expect(mockStartInteractiveSkirmish).not.toHaveBeenCalled();
  });

  it('does not auto-resolve when the setup transition fails validation', () => {
    mockStartGame.mockReturnValueOnce(false);
    render(<QuickGameReview />);

    fireEvent.click(screen.getByRole('button', { name: /auto-resolve/i }));

    expect(mockStartGame).toHaveBeenCalledTimes(1);
    expect(mockStartBattle).not.toHaveBeenCalled();
  });

  it('leaves interactive navigation to the Playing step after launch', async () => {
    render(<QuickGameReview />);

    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: /interactive skirmish/i }),
      );
    });

    await waitFor(() => {
      expect(mockStartInteractiveSkirmish).toHaveBeenCalledTimes(1);
      expect(mockStartSpectatorMode).not.toHaveBeenCalled();
      expect(mockNavigateToGameSession).not.toHaveBeenCalled();
    });
  });

  it('leaves spectator navigation to the Playing step after launch', async () => {
    render(<QuickGameReview />);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /watch ai battle/i }));
    });

    await waitFor(() => {
      expect(mockStartSpectatorMode).toHaveBeenCalledTimes(1);
      expect(mockNavigateToGameSession).not.toHaveBeenCalled();
    });
  });

  it.each([
    {
      buttonName: /watch ai battle/i,
      start: mockStartSpectatorMode,
    },
    {
      buttonName: /interactive skirmish/i,
      start: mockStartInteractiveSkirmish,
    },
  ])(
    'does not navigate a stale gameplay session when launch persistence fails',
    async ({ buttonName, start }) => {
      mockGameplayState.session = { id: 'stale-session' };
      start.mockResolvedValueOnce(undefined);
      render(<QuickGameReview />);

      fireEvent.click(screen.getByRole('button', { name: buttonName }));

      await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
      expect(mockNavigateToGameSession).not.toHaveBeenCalled();
    },
  );
});
