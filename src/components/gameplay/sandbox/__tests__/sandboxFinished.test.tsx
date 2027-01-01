import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IGameEvent, IGameSession } from '@/types/gameplay';

import { ConcedeButton } from '@/components/gameplay/ConcedeButton';
import { RevealNotice } from '@/components/gameplay/RevealNotice';
import { buttonClasses } from '@/components/ui';
import { forgetHeldSandboxSetup } from '@/lib/sandbox/sandboxSetup';
import { saveSandboxSetup } from '@/lib/sandbox/sandboxSetup';
import { renderGameSessionBlockingSurface } from '@/pages-modules/gameplay/games/gameSessionPage.blocking';
import { InteractivePhase } from '@/stores/useGameplayStore';
import { TerrainPreset } from '@/types/encounter';
import { Facing, GamePhase, GameSide, GameStatus } from '@/types/gameplay';
import { createUnitRevealedEvent } from '@/utils/gameplay/gameEvents/unitRevealed';

let mockQuery: Record<string, string> = {};
jest.mock('next/router', () => ({
  useRouter: () => ({ push: jest.fn(), query: mockQuery }),
}));

const PICK = {
  unitId: 'atlas-as7-d',
  designation: 'Atlas AS7-D',
  tonnage: 100,
  bv: 1897,
  pilot: null,
};

afterEach(() => {
  localStorage.clear();
  forgetHeldSandboxSetup();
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

it('shows no Concede after the sandbox battle has ended', () => {
  concede('sandbox');
  expect(screen.queryByTestId('concede-button')).toBeNull();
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

describe('a sandbox battle opened without a setup', () => {
  const failed = () => {
    mockQuery = { id: 'sandbox' };
    render(surface('sandbox', 'There is no sandbox battle yet.'));
  };

  it('says so and offers the sandbox in yellow, with nothing to retry', () => {
    failed();
    expect(
      screen.getByRole('heading', { name: 'No Sandbox Battle Yet' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try Again' })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(
      screen.getByRole('link', { name: 'Back to Sandbox' }).className,
    ).toBe(buttonClasses('primary'));
  });

  it('keeps retry for a sandbox battle that has a setup and failed', () => {
    saveSandboxSetup({
      version: 1,
      player: [PICK],
      opponent: [PICK],
      map: {
        kind: 'preset',
        terrain: TerrainPreset.Clear,
        radius: 8,
      },
      seed: 1,
    });
    failed();
    expect(
      screen.getByRole('button', { name: 'Try Again' }),
    ).toBeInTheDocument();
  });
});

it('keeps Concede, disabled, after any other battle has ended', () => {
  concede('other');
  expect(screen.getByTestId('concede-button')).toBeDisabled();
});
