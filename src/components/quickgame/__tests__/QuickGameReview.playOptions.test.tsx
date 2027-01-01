import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import React from 'react';

import type { IBattleModifier } from '@/types/scenario';

import {
  AMBUSH,
  BATTLE_MODIFIERS,
  NIGHT_BATTLE,
} from '@/constants/scenario/modifiers';

const mockStartGame = jest.fn<boolean, []>();
const mockStartBattle = jest.fn<Promise<void>, []>();
const mockStartSpectatorMode = jest.fn<Promise<void>, []>();
const mockStartInteractiveSkirmish = jest.fn<Promise<void>, []>();
const mockPreviousStep = jest.fn();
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
    mockStartGame.mockReset();
    mockStartGame.mockReturnValue(true);
    mockStartBattle.mockReset();
    mockStartBattle.mockResolvedValue(undefined);
    mockStartSpectatorMode.mockReset();
    mockStartInteractiveSkirmish.mockReset();
    mockStartSpectatorMode.mockResolvedValue(undefined);
    mockStartInteractiveSkirmish.mockResolvedValue(undefined);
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

  it('says whom each modifier helps, and calls what meets every unit both sides', () => {
    mockQuickGameState.game.scenario.modifiers = [...BATTLE_MODIFIERS];
    render(<QuickGameReview />);
    mockQuickGameState.game.scenario.modifiers = [];

    const side = (name: string) =>
      screen.getByText(name, { exact: true }).nextElementSibling?.textContent;
    expect(
      Object.fromEntries(
        [
          'Extreme Heat',
          'Freezing Conditions',
          'Night Battle',
          'Minefield',
          'Time Pressure',
          'Enemy Artillery',
          'Enemy Reinforcements',
          'Artillery Support',
        ].map((name) => [name, side(name)]),
      ),
    ).toEqual({
      'Extreme Heat': 'Both Sides',
      'Freezing Conditions': 'Both Sides',
      'Night Battle': 'Both Sides',
      Minefield: 'Both Sides',
      'Time Pressure': 'Both Sides',
      'Enemy Artillery': 'Against You',
      'Enemy Reinforcements': 'Against You',
      'Artillery Support': 'For You',
    });
  });

  it('keeps the ways to fight in the bar, playing it oneself last and marked', () => {
    render(<QuickGameReview />);
    const bar = screen
      .getByTestId('interactive-skirmish-btn')
      .closest<HTMLElement>('[data-action-bar]')!;
    const buttons = within(bar).getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual([
      'Back to Configuration',
      'Watch AI Battle',
      'Auto-Resolve',
      'Interactive Skirmish',
    ]);
    expect(
      buttons.filter((button) => button.classList.contains('bg-accent')),
    ).toEqual([buttons[3]]);
  });

  it('names what really ends the battle, not the template objective', () => {
    render(<QuickGameReview />);

    expect(screen.getByText('Destroy All Enemies')).toBeInTheDocument();
    expect(
      screen.getByText(
        'After turn 10 the battle is a draw if both sides still stand.',
      ),
    ).toBeInTheDocument();
    // The objective and the turn limit already say it all.
    expect(screen.queryByText('Victory Conditions')).not.toBeInTheDocument();
  });

  it('shows the convoy trucks and how the mission is won', () => {
    mockQuickGameState.game.scenarioConfig.scenarioType = 'ConvoyEscort';
    render(<QuickGameReview />);
    delete mockQuickGameState.game.scenarioConfig.scenarioType;

    expect(screen.getByText('4 Convoy Trucks')).toBeInTheDocument();
    expect(screen.getByText('Escort the Convoy')).toBeInTheDocument();
    expect(
      screen.getByRole('region', { name: 'Victory Conditions' }),
    ).toHaveTextContent(/3 of them must leave/);
    expect(screen.queryByText(/forced off the map/)).not.toBeInTheDocument();
    expect(screen.queryByText(/a draw if both sides/)).not.toBeInTheDocument();
  });

  it('says which information the battle hides, and nothing without it', () => {
    const { game } = mockQuickGameState;
    const { unmount } = render(<QuickGameReview />);
    expect(screen.queryByText(/Hidden Information/)).not.toBeInTheDocument();
    unmount();
    mockQuickGameState.game = {
      ...game,
      scenarioConfig: { ...game.scenarioConfig, hiddenInformation: 'contact' },
    } as typeof game;
    render(<QuickGameReview />);
    expect(screen.getByText(/Hidden Information, Position Only/)).toBeVisible();
    mockQuickGameState.game = game;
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
    });
  });

  it('leaves spectator navigation to the Playing step after launch', async () => {
    render(<QuickGameReview />);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /watch ai battle/i }));
    });

    await waitFor(() => {
      expect(mockStartSpectatorMode).toHaveBeenCalledTimes(1);
    });
  });
});
