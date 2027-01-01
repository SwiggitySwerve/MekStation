import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import '@testing-library/jest-dom';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  IGameCreatedPayload,
  IGameEvent,
  IGameUnit,
  IMovementDeclaredPayload,
  MovementType,
} from '@/types/gameplay';
import { createGameSession } from '@/utils/gameplay/gameSessionCore';
import { SANDBOX_ONLY } from '@/utils/gameplay/rectangleDoors';

import { QuickGameReplayPanel } from '../QuickGameReplayPanel';

// =============================================================================
// Mock the heavy HexMapDisplay component so the test stays fast and
// asserts only the wiring contract — that QuickGameReplayPanel passes a
// non-empty token set + hex terrain + size into the map.
// =============================================================================

jest.mock('@/components/gameplay/HexMapDisplay/HexMapDisplay', () => ({
  HexMapDisplay: ({
    mapId,
    size,
    tokens,
    overlayChildren,
  }: {
    overlayChildren?: React.ReactNode;
    mapId?: string;
    size: { radius: number };
    tokens: readonly { unitId: string }[];
  }) => (
    <div
      data-testid="hex-map-display-mock"
      data-map-id={mapId}
      data-radius={size.radius}
      data-token-count={tokens.length}
    >
      {overlayChildren}
      {tokens.map((t) => (
        <span key={t.unitId} data-testid={`token-${t.unitId}`} />
      ))}
    </div>
  ),
}));

// =============================================================================
// Fixture helpers
// =============================================================================

function makeUnit(
  overrides: Partial<IGameUnit> & Pick<IGameUnit, 'id' | 'name' | 'side'>,
): IGameUnit {
  return {
    unitRef: 'atlas-as7-d',
    pilotRef: 'pilot-1',
    gunnery: 4,
    piloting: 5,
    ...overrides,
  };
}

function makeEvent(
  overrides: Partial<IGameEvent> &
    Pick<IGameEvent, 'type' | 'payload' | 'sequence'>,
): IGameEvent {
  return {
    id: `evt-${overrides.sequence}`,
    gameId: 'test-game',
    timestamp: '2026-05-07T00:00:00.000Z',
    turn: 1,
    phase: GamePhase.Movement,
    side: GameSide.Player,
    ...overrides,
  };
}

function makeStandardEvents(): readonly IGameEvent[] {
  const gameCreated: IGameCreatedPayload = {
    config: {
      mapRadius: 17,
      turnLimit: 0,
      victoryConditions: ['destruction'],
      optionalRules: [],
    },
    units: [
      makeUnit({ id: 'player-1', name: 'Atlas AS7-D', side: GameSide.Player }),
      makeUnit({
        id: 'opponent-1',
        name: 'Stalker STK-3F',
        side: GameSide.Opponent,
      }),
    ],
  };
  const move1: IMovementDeclaredPayload = {
    unitId: 'player-1',
    movementType: MovementType.Walk,
    from: { q: 0, r: 0 },
    to: { q: 1, r: 0 },
    facing: Facing.North,
    mpUsed: 1,
    heatGenerated: 1,
    path: [
      { q: 0, r: 0 },
      { q: 1, r: 0 },
    ],
  };
  return [
    makeEvent({
      sequence: 0,
      type: GameEventType.GameCreated,
      payload: gameCreated,
      phase: GamePhase.Initiative,
    }),
    makeEvent({
      sequence: 1,
      type: GameEventType.MovementDeclared,
      payload: move1,
      actorId: 'player-1',
    }),
  ];
}

// =============================================================================
// Tests
// =============================================================================

describe('QuickGameReplayPanel', () => {
  const results = {
    title: 'Quick Game',
    returnTo: 'results',
    onClose: jest.fn(),
  } as const;
  it('closes only the top dialog on Escape', async () => {
    const user = userEvent.setup();
    const onClose = jest.fn();
    render(
      <QuickGameReplayPanel
        gameId="g-1"
        events={makeStandardEvents()}
        title="Replay"
        returnTo="library"
        onClose={onClose}
      />,
    );
    await user.click(
      screen.getByRole('button', { name: 'Show Keyboard Shortcuts' }),
    );
    const cancel = (name: string) =>
      fireEvent(
        screen.getByRole('dialog', { name }),
        new Event('cancel', { cancelable: true }),
      );
    cancel('Keyboard Shortcuts');
    expect(onClose).not.toHaveBeenCalled();
    expect(
      screen.queryByRole('dialog', { name: 'Keyboard Shortcuts' }),
    ).toBeNull();
    cancel('Replay');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps the recorded map and its way back together in the viewer', async () => {
    const user = userEvent.setup();
    const onClose = jest.fn();
    render(
      <QuickGameReplayPanel
        events={makeStandardEvents()}
        gameId="g-1"
        title="Library replay"
        returnTo="library"
        onClose={onClose}
      />,
    );
    const back = screen.getByRole('button', { name: 'Back to Library' });
    expect(screen.getByTestId('hex-map-display-mock')).toContainElement(back);
    await user.click(back);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  describe('Empty-events guard', () => {
    it('renders the placeholder when events.length === 0', () => {
      render(
        <QuickGameReplayPanel {...results} events={[]} gameId="g-empty" />,
      );

      expect(screen.getByText(/no events were recorded/i)).toBeInTheDocument();
      expect(
        screen.queryByTestId('hex-map-display-mock'),
      ).not.toBeInTheDocument();
    });
  });

  describe('Hex-map projection', () => {
    it('gives the map its own id, apart from the live-play default', () => {
      render(
        <QuickGameReplayPanel
          {...results}
          events={makeStandardEvents()}
          gameId="g-1"
        />,
      );

      expect(screen.getByTestId('hex-map-display-mock')).toHaveAttribute(
        'data-map-id',
        'quickgame-replay',
      );
    });

    it('mounts HexMapDisplay with tokens projected from useHexMapStateFromEvents', () => {
      const events = makeStandardEvents();
      render(
        <QuickGameReplayPanel {...results} events={events} gameId="g-1" />,
      );

      const map = screen.getByTestId('hex-map-display-mock');
      expect(map).toBeInTheDocument();
      expect(map).toContainElement(screen.getByTestId('replay-controls'));
      expect(
        screen.getByTestId('replay-controls').closest('[data-map-fit-inset]'),
      ).toBeTruthy();
      // GameCreated seeds 2 tokens (player-1 + opponent-1).
      expect(map).toHaveAttribute('data-token-count', '2');
      expect(screen.getByTestId('token-player-1')).toBeInTheDocument();
      expect(screen.getByTestId('token-opponent-1')).toBeInTheDocument();
      // mapRadius from GameCreated payload.
      expect(map).toHaveAttribute('data-radius', '17');
    });
  });

  it.each([
    ['long', { mapRadius: 19, mapHalfWidth: 11 }],
    ['wide', { mapRadius: 10, mapHalfWidth: 20 }],
    ['great long', { mapRadius: 23, mapHalfWidth: 16 }],
    ['great wide', { mapRadius: 12, mapHalfWidth: 30 }],
  ])('refuses a battle on a %s map instead of drawing a hexagon', (_, size) => {
    const { config, units } = makeStandardEvents()[0]!
      .payload as IGameCreatedPayload;
    const { events } = createGameSession({ ...config, ...size }, units);
    render(<QuickGameReplayPanel gameId="long" events={events} {...results} />);
    expect(screen.getByRole('alert')).toHaveTextContent(SANDBOX_ONLY);
    expect(screen.queryByTestId('hex-map-display-mock')).toBeNull();
  });

  describe('Scrubber state owned by useSharedReplayPlayer', () => {
    it('renders the transport controls (play / step) sourced from the shared player hook', () => {
      const events = makeStandardEvents();
      render(
        <QuickGameReplayPanel {...results} events={events} gameId="g-1" />,
      );

      // The shared ReplayControls component renders title-bearing
      // buttons. Their presence confirms the panel composed
      // useSharedReplayPlayer's actions correctly.
      expect(
        screen.getByRole('button', { name: /^play \(space\)/i }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /step forward/i }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /step backward/i }),
      ).toBeInTheDocument();
    });

    it('shows the stage at the cursor and only offers to start at the opening', async () => {
      const user = userEvent.setup();
      render(
        <QuickGameReplayPanel
          {...results}
          events={makeStandardEvents()}
          gameId="g-1"
        />,
      );
      await user.click(screen.getByRole('button', { name: /go to end/i }));
      expect(screen.queryByText(/press play to start/i)).toBeNull();
      expect(screen.getByText('Event 2 of 2')).toBeVisible();
      expect(screen.getByTestId('replay-current-stage')).toHaveTextContent(
        'Turn 1 · Movement',
      );
      await user.click(screen.getByRole('button', { name: /go to start/i }));
      expect(screen.getByTestId('replay-current-stage')).toHaveTextContent(
        'Turn 1 · Initiative',
      );
      expect(screen.getByText(/press play to start/i)).toBeVisible();
    });
  });
});
