import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import { useGameplayStore } from '@/stores/useGameplayStore';
import { GameSide, GameStatus } from '@/types/gameplay';

import { SpectatorView } from '../SpectatorView';
import {
  createDemoSession,
  createDemoMaxArmor,
  createDemoMaxStructure,
  createDemoPilotNames,
  createDemoHeatSinks,
  createDemoWeapons,
  openUnitSheet,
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
    const { unmount } = render(<SpectatorView unitWeapons={{}} />);
    expect(screen.getByTestId('compact-status')).toBeVisible();
    expect(
      screen.getByRole('heading', { name: /AI vs AI.*Spectator Mode.*Round/i }),
    ).toBeVisible();
    expect(screen.queryByTestId('spectator-roster')).toBeNull();
    expect(screen.queryByTestId('compact-orders')).toBeNull();
    const controls = screen.getByTestId('spectator-controls');
    expect(controls.closest('[data-battle-root]')).toBeTruthy();
    expect(controls).toHaveAttribute('data-map-fit-inset');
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
    currentState: {
      ...base.currentState,
      status: GameStatus.Completed,
      result: { winner: GameSide.Player, reason: 'destruction' as const },
    },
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
    const view = render(<SpectatorView unitWeapons={{}} />);
    expect(screen.getByTestId('spectator-results')).toHaveTextContent(
      'Last side standing',
    );
    // An observer sees the side that won, never a personal victory.
    expect(screen.getByTestId('phase-name')).toHaveTextContent(/^Player wins$/);
    expect(screen.getByTestId('compact-status')).toHaveAccessibleName(
      /Player wins/,
    );
    expect(
      view.container.querySelector('[data-icon-name="trophy"]'),
    ).toBeNull();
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

it('keeps the watched unit’s live armor and weapons open through an AI turn', () => {
  const session = createDemoSession();
  const before = useGameplayStore.getState();
  const id = 'unit-player-1';
  const weapons = createDemoWeapons();
  useGameplayStore.setState({
    session,
    interactiveSession: createInteractiveSessionStub(session),
    spectatorMode: { enabled: true, playing: false, speed: 1 },
    maxArmor: createDemoMaxArmor(),
    maxStructure: createDemoMaxStructure(),
    pilotNames: createDemoPilotNames(),
    heatSinks: createDemoHeatSinks(),
  });
  try {
    const view = render(<SpectatorView unitWeapons={weapons} />);
    const sheet = openUnitSheet(id);
    expect(sheet).toHaveTextContent(createDemoPilotNames()[id]);
    expect(sheet.querySelector('[data-armor-table]')).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole('tab', { name: 'Weapons' }));
    expect(
      within(sheet).getByTestId('weapon-name-' + weapons[id][0].id),
    ).toBeVisible();
    act(() =>
      useGameplayStore.setState({
        session: {
          ...session,
          currentState: {
            ...session.currentState,
            turn: session.currentState.turn + 1,
          },
        },
      }),
    );
    expect(sheet).toHaveAttribute('data-battle-panel', 'unit');
    expect(
      within(sheet).getByTestId('weapon-name-' + weapons[id][0].id),
    ).toBeVisible();
    view.unmount();
  } finally {
    act(() => useGameplayStore.setState(before, true));
  }
});
