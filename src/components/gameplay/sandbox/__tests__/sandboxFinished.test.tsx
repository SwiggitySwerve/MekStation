import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IGameEvent, IGameSession } from '@/types/gameplay';

import { ConcedeButton } from '@/components/gameplay/ConcedeButton';
import { RevealNotice } from '@/components/gameplay/RevealNotice';
import { renderGameSessionBlockingSurface } from '@/pages-modules/gameplay/games/gameSessionPage.blocking';
import { InteractivePhase } from '@/stores/useGameplayStore';
import { Facing, GamePhase, GameSide, GameStatus } from '@/types/gameplay';
import { createUnitRevealedEvent } from '@/utils/gameplay/gameEvents/unitRevealed';

let mockQuery: Record<string, string> = {};
jest.mock('next/router', () => ({
  useRouter: () => ({ push: jest.fn(), query: mockQuery }),
}));

afterEach(() => {
  localStorage.clear();
  mockQuery = {};
});

const concede = (sessionId: string): jest.Mock => {
  jest.useFakeTimers();
  let ended = false;
  const session = {
    concede: () => {
      ended = true;
    },
    isGameOver: () => ended,
    getSession: () =>
      ({
        id: sessionId,
        events: ended ? [{ type: 'game_ended' }] : [],
      }) as unknown as IGameSession,
  } as unknown as InteractiveSession;
  const navigate = jest.fn();
  render(
    <ConcedeButton
      interactiveSession={session}
      sessionId={sessionId}
      playerSide={GameSide.Player}
      onNavigate={navigate}
    />,
  );
  fireEvent.click(screen.getByTestId('concede-button'));
  fireEvent.click(screen.getByTestId('concede-confirm'));
  act(() => jest.advanceTimersByTime(500));
  jest.useRealTimers();
  return navigate;
};

it('stays on the page after conceding the sandbox battle', () => {
  expect(concede('sandbox')).not.toHaveBeenCalled();
});

it('still goes to the victory page from any other battle', () => {
  expect(concede('other')).toHaveBeenCalledWith(
    '/gameplay/games/other/victory',
  );
});

const surface = (id: string, error: string | null = null) =>
  renderGameSessionBlockingSurface({
    isLoading: false,
    error,
    handleRetry: jest.fn(),
    session: {
      id,
      events: [],
      currentState: {
        status: GameStatus.Completed,
        result: { winner: GameSide.Player, reason: 'concede' },
      },
    } as unknown as IGameSession,
    interactivePhase: InteractivePhase.GameOver,
    interactiveSession: null,
    spectatorMode: null,
    unitWeapons: {},
    isSpectatorRoute: false,
  });

it('keeps the finished sandbox battle on the board', () => {
  expect(surface('sandbox')).toBeNull();
});

it('still shows the result page of any other finished battle', () => {
  expect(surface('other')).not.toBeNull();
});

it.each([
  ['sandbox', 'Back to Sandbox', '/gameplay/sandbox'],
  ['other', 'Back to Games', '/gameplay/games'],
])('offers the way back from a failed %s battle', (id, name, href) => {
  mockQuery = { id };
  render(surface(id, 'Nothing to load'));
  expect(screen.getByRole('link', { name })).toHaveAttribute('href', href);
});

it.each([
  [false, 0],
  [true, 1],
])('keeps an answered reveal only when asked: %s', (remember, stored) => {
  const event: IGameEvent = {
    ...createUnitRevealedEvent('sandbox', 1, 2, GamePhase.Movement, {
      unitId: 'red-1',
      detail: 'identified',
    }),
    id: 'shown',
  };
  render(
    <RevealNotice
      reader="reader"
      remember={remember}
      events={[event]}
      contacts={{
        'red-1': {
          detail: 'identified',
          seen: false,
          turn: 2,
          lastKnown: { position: { q: 1, r: 0 }, facing: Facing.North },
        },
      }}
      tokens={[]}
      locatedUnitIds={new Set()}
      onShow={jest.fn()}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Close reveal' }));
  expect(screen.queryByTestId('reveal-notice')).toBeNull();
  expect(localStorage).toHaveLength(stored);
});
