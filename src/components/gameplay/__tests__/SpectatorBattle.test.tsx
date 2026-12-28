import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import { useGameplayStore } from '@/stores/useGameplayStore';
import { GameStatus } from '@/types/gameplay';

import { SpectatorView } from '../SpectatorView';
import {
  createDemoSession,
  createInteractiveSessionStub,
} from './addInteractiveCombatCoreUI.smoke.test-helpers';

jest.mock('next/router', () => ({
  useRouter: () => ({
    pathname: '/gameplay/games/[id]',
    query: { spectator: '1' },
    push: jest.fn(),
  }),
}));

it('watches the ordinary board without a second roster or a live scrubber', () => {
  const session = createDemoSession();
  const interactiveSession = createInteractiveSessionStub(session);
  const step = jest.fn(() => ({ continued: true }));
  const before = useGameplayStore.getState();
  useGameplayStore.setState({
    session,
    interactiveSession,
    stepSpectatorTurn: step,
    spectatorMode: { enabled: true, playing: false, speed: 1 },
  });
  try {
    const { unmount } = render(<SpectatorView />);
    expect(screen.getByTestId('compact-status')).toBeVisible();
    expect(
      screen.getByRole('heading', { name: /AI vs AI.*Spectator Mode.*Round/i }),
    ).toBeVisible();
    expect(screen.queryByTestId('spectator-roster')).toBeNull();
    expect(screen.queryByTestId('compact-orders')).toBeNull();
    const controls = screen.getByTestId('spectator-controls');
    expect(controls.querySelector('[data-battle-playback]')).toBeTruthy();
    expect(within(controls).queryByRole('slider')).toBeNull();
    const forward = within(controls).getByRole('button', {
      name: 'Step Forward',
    });
    fireEvent.click(forward);
    expect(step).toHaveBeenCalledTimes(1);
    fireEvent.click(within(controls).getByRole('button', { name: 'Play' }));
    expect(forward).toBeDisabled();
    fireEvent.click(within(controls).getByRole('button', { name: 'Pause' }));
    expect(forward).toBeEnabled();
    unmount();
  } finally {
    useGameplayStore.setState(before, true);
  }
});

it('never advances a completed battle, even if auto-play was saved on', () => {
  jest.useFakeTimers();
  const base = createDemoSession();
  const session = {
    ...base,
    currentState: { ...base.currentState, status: GameStatus.Completed },
  };
  const before = useGameplayStore.getState();
  const step = jest.fn(() => ({ continued: false }));
  useGameplayStore.setState({
    session,
    interactiveSession: createInteractiveSessionStub(session),
    stepSpectatorTurn: step,
    spectatorMode: { enabled: true, playing: true, speed: 1 },
  });
  try {
    const view = render(<SpectatorView />);
    expect(screen.getByTestId('spectator-replay-btn')).toHaveAttribute(
      'href',
      '/gameplay/games/' + session.id + '/replay',
    );
    expect(screen.queryByTestId('spectator-play-pause')).toBeNull();
    act(() => {
      jest.advanceTimersByTime(1500);
    });
    expect(step).not.toHaveBeenCalled();
    view.unmount();
  } finally {
    useGameplayStore.setState(before, true);
    jest.useRealTimers();
  }
});
